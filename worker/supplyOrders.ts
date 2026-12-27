import { shipmentOrder } from "./shipmentOrders";
import { storeOrder } from "./stores";
import { harvestGoods, harvestWindow } from "../shared/harvest";
import type { Holding } from "../shared/legacyScouting";
import {
  tradeQuote,
  staple,
  type TradeAction,
  type TradeTerms,
} from "../shared/supply";
import { ApiError } from "./errors";
import { readRecord } from "./holding";
import { readWorldCalendar } from "./worldCalendar";
import { marketNetwork, marketOutlook } from "./market";
import { supplyOutlook } from "./supply";
import {
  readTrade,
  tradeClock,
  partiesSql,
  ownKey,
  contractKey,
  stamp,
  refreshTrade,
  writeTrade,
  type Party,
  type Deal,
} from "./tradeBook";

function invalid(reason: string): never {
  throw new ApiError(400, reason);
}
function terms(input: TradeTerms): TradeTerms {
  if (
    !input ||
    !harvestGoods.includes(input.good) ||
    !Number.isSafeInteger(input.amount) ||
    input.amount < 1 ||
    input.amount > 100_000_000 ||
    typeof input.included !== "boolean" ||
    typeof input.priceCp !== "number" ||
    !(input.priceCp > 0 && input.priceCp <= 100000) ||
    Math.round(input.priceCp * 100) / 100 !== input.priceCp ||
    (input.harvests !== null &&
      (!Number.isSafeInteger(input.harvests) ||
        input.harvests < 1 ||
        input.harvests > 100))
  )
    invalid(
      "Choose a crop, a whole quantity, a positive price and a valid term.",
    );
  return {
    good: input.good,
    ...(input.rent === true ? { rent: true } : {}),
    amount: input.amount,
    priceCp: input.priceCp,
    included: input.included,
    harvests: input.harvests,
  };
}
export async function saveSupply(
  db: D1Database,
  h: Holding,
  actor: string,
  dm: boolean,
  at: number,
  o: TradeAction,
  guard: (sql: string, ...args: unknown[]) => void,
) {
  const { calendar } = await readWorldCalendar(db);
  const ledger = await readTrade(db, calendar, at);
  const me = ledger.all.get(h.territoryId);
  if (
    !me ||
    me.pc !== h.characterId ||
    me.hex !== h.hexId ||
    ledger.version(me) !== o.version ||
    harvestWindow(calendar, at)?.next !== o.harvest
  )
    throw refreshTrade();
  guard(tradeClock + "=?", ledger.clock);
  const check = (p: Party) =>
    guard(
      "EXISTS(SELECT 1 FROM (" +
        partiesSql +
        ") WHERE id=? AND pc=? AND hex=? AND revision=? AND held IS ? AND name=?)",
      p.id,
      p.pc,
      p.hex,
      p.revision,
      p.held,
      p.name,
    );
  check(me);
  if (
    o.action === "stockPolicy" ||
    o.action === "resolveStock" ||
    o.action === "allocateStock" ||
    o.action === "giveStock" ||
    o.action === "moveStock"
  )
    return storeOrder(db, ledger, me, actor, dm, at, calendar, o, guard);
  if (
    o.action === "startTrade" ||
    o.action === "fundOffer" ||
    o.action === "coverShortfall" ||
    o.action === "haltTrade" ||
    o.action === "continueTrade" ||
    o.action === "rule" ||
    o.action === "useStock" ||
    o.action === "sellStock"
  )
    return shipmentOrder(db, ledger, me, actor, dm, calendar, at, o, guard);
  const mine = ledger.plan(me);
  if (dm && me.held == null && o.action === "backup")
    throw new ApiError(403, "The holding’s lord decides on merchant offers.");
  const writePlan = () => writeTrade(db, me.pc, actor, ownKey(me.id), mine);
  if (o.action === "policy") {
    const p = o.policy;
    if (
      !p ||
      !Number.isSafeInteger(p.reserveDays) ||
      p.reserveDays < 0 ||
      p.reserveDays > 365 ||
      typeof p.sellSurplus !== "boolean"
    )
      invalid("Choose a closing reserve between 0 and 365 days.");
    mine.policy = { reserveDays: p.reserveDays, sellSurplus: p.sellSurplus };
    return writePlan();
  }
  const local = () =>
    readRecord(
      db,
      me.id,
      false,
      at,
      { characterId: me.pc, hexId: me.hex },
      undefined,
      undefined,
      undefined,
      true,
    );
  if (o.action === "backup") {
    if (
      (o.period !== "year" && o.period !== "before") ||
      typeof o.accept !== "boolean"
    )
      invalid("Choose a valid offer.");
    const record = dm
      ? await readRecord(
          db,
          me.id,
          true,
          at,
          undefined,
          undefined,
          undefined,
          undefined,
          true,
        )
      : await local();
    const estimate = (
      await marketOutlook(db, me.hex, at, dm, {
        record,
        calendar,
        preview: true,
      })
    ).freight?.[o.period];
    if (!estimate?.backup || estimate.backup.quote !== o.quote)
      throw refreshTrade();
    mine[o.period] = {
      quote: o.quote,
      accept: o.accept,
      next: o.harvest,
      priority: ledger.clock + 1,
    };
    return writePlan();
  }
  const write = (d: Deal) => writeTrade(db, me.pc, actor, contractKey(d.id), d);
  let deal: Deal, peer: Party | undefined;
  if (o.action === "offer") {
    const t = terms(o.terms);
    if (
      typeof o.buying !== "boolean" ||
      typeof o.custom !== "boolean" ||
      typeof o.hub !== "string" ||
      !o.hub
    )
      invalid("Choose a trading partner.");
    if (o.partner !== undefined) {
      if (typeof o.partner !== "string" || !o.partner.trim() || !o.custom)
        invalid("Enter the other holding’s name and terms.");
      const matches = [...ledger.all.values()].filter(
        (p) =>
          p.id !== me.id &&
          p.code === o.hub &&
          p.name?.toLowerCase() === o.partner!.trim().toLowerCase(),
      );
      if (matches.length !== 1)
        invalid("Check the other holding’s exact name and regional hex.");
      peer = matches[0];
      if (!dm && peer.held != null)
        invalid("The other holding is on hold for setup.");
    } else if (o.buying && !staple(t.good))
      invalid("Only staple food can be imported from counties.");
    if (t.rent && (o.buying || t.good === "fruit"))
      invalid("Select your own rent goods for sale.");
    const pending = peer ? !(dm && me.held != null) : o.custom && !dm;
    deal = {
      ...t,
      id: crypto.randomUUID(),
      initiator: stamp(me),
      other: peer && stamp(peer),
      buying: o.buying,
      hub: o.hub,
      waiting: pending && peer ? peer.id : null,
      status: pending ? "pending" : "active",
      custom: o.custom,
      first: ledger.year(me.held),
    };
  } else {
    const entry = ledger.deals.find(
      (d) =>
        d.value.id === o.id &&
        (d.value.initiator.id === me.id || d.value.other?.id === me.id),
    );
    if (!entry || entry.remaining === 0) throw refreshTrade();
    deal = { ...entry.value };
    const self = deal.initiator.id === me.id;
    if (deal.other)
      peer = ledger.all.get(self ? deal.other.id : deal.initiator.id);
    if (
      o.action === "cancel" &&
      (deal.status === "active" || deal.status === "pending") &&
      (dm || deal.status === "active" || (peer ? deal.waiting !== me.id : self))
    )
      return write({ ...deal, status: "canceled", waiting: null });
    if (deal.status !== "pending" || !(peer ? deal.waiting === me.id : dm))
      throw new ApiError(403, "Only the recipient can answer this proposal.");
    if (o.action === "decline")
      return write({ ...deal, status: "declined", waiting: null });
    if (o.action === "counter" && peer) {
      deal = { ...deal, ...terms(o.terms), rent: deal.rent, waiting: peer.id };
    } else if (o.action === "accept") {
      deal.status = "active";
      deal.first = ledger.year(me.held);
      deal.waiting = null;
    } else invalid("Choose a valid response.");
    ledger.deals = ledger.deals.filter((d) => d !== entry);
  }
  if (peer) {
    check(peer);
    if (!dm && peer.held != null)
      invalid("The other holding is on hold for setup.");
  }
  const network = await marketNetwork(db, me.hex, at, false, true);
  const record = await local();
  if (
    !record.harvest ||
    (!record.harvest.supply && !(dm && me.held != null)) ||
    !network?.graph
  )
    invalid("Confirm this holding’s census and route first.");
  if (deal.status === "active")
    ledger.deals.push({
      value: deal,
      version: ledger.clock + 1,
      remaining: deal.harvests,
    });
  const { supplyPlan } = await supplyOutlook(
    db,
    network,
    record,
    calendar,
    at,
    dm,
    ledger,
  );
  if (!peer) {
    const p = supplyPlan.partners.find((q) => q.hub === deal.hub);
    if (!p || !(deal.buying ? p.inbound : p.outbound))
      invalid("Choose an open county with a route.");
    const q = tradeQuote(p, deal.good, deal.buying, deal.amount);
    if (!deal.custom && (deal.included || deal.priceCp !== q.priceCp))
      throw refreshTrade();
    guard(
      "coalesce((SELECT json_extract(value,'$.version') FROM settings WHERE key=?),0)=?",
      "market.condition.damocles/" + p.hub,
      network.versions.get(p.hub),
    );
  }
  if (deal.status === "active") {
    const match = supplyPlan.agreements.find((a) => a.id === deal.id);
    if (!match || match.planned < deal.amount)
      invalid(
        (match?.issue ?? "This agreement cannot be covered.") +
          " Available for this agreement · " +
          (match?.planned ?? 0) +
          ".",
      );
  }
  return write(deal);
}
