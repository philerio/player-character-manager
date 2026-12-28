import { harvestWindow, campaignMonth } from "../shared/harvest";
import {
  lotCost,
  staple,
  tradeQuote,
  type ShipmentAction,
} from "../shared/supply";
import type { WorldCalendar } from "../shared/worldClock";
import { ApiError } from "./errors";
import { marketNetwork } from "./market";
import { agreementLoads, supplyOutlook, priceBackups } from "./supply";
import { cropOutlook } from "./orchards";
import { departures } from "./freight";
import {
  writeTrade,
  ownKey,
  stamp,
  refreshTrade,
  contractKey,
  shipmentKey,
  type Party,
  type TradeBook,
  type Deal,
  type Shipment,
} from "./tradeBook";
import {
  checkOwner,
  inventory,
  saveStores,
  foodMovement,
  changeReserves,
  post,
  routeNote,
  localRecord,
  type Batch,
  type Guard,
} from "./shipmentPostings";
import { belongs, charge } from "./shipmentCargo";
import { ruleShipment } from "./shipmentRules";

export function saveDeal(
  db: D1Database,
  d: Deal,
  actor: string,
  version: number,
) {
  return writeTrade(db, d.initiator.pc, actor, contractKey(d.id), {
    ...d,
    priority: d.priority ?? version,
  });
}
export function saveCargo(db: D1Database, s: Shipment, actor: string) {
  return writeTrade(db, (s.buyer ?? s.seller)!.pc, actor, shipmentKey(s.id), s);
}

export async function shipmentOrder(
  db: D1Database,
  book: TradeBook,
  me: Party,
  actor: string,
  dm: boolean,
  calendar: WorldCalendar,
  at: number,
  o: ShipmentAction,
  guard: Guard,
  renew = false,
) {
  const batch: Batch = [];
  const window = harvestWindow(calendar, at)!;
  if (me.held != null)
    throw new ApiError(409, "Trade is frozen during holding setup.");
  if (o.action === "rule") {
    if (!dm) throw new ApiError(403, "Only the DM can rule on a shipment.");
    const s = book.shipments.find((row) => row.value.id === o.id)?.value;
    if (!s || !belongs(s, me.id) || s.result) throw refreshTrade();
    return ruleShipment(db, book, s, actor, calendar, at, o.ruling, guard);
  }
  if (dm)
    throw new ApiError(
      403,
      "Only the lord can authorize spending or release goods.",
    );
  if (o.action === "useStock") {
    const stock = inventory(book, me);
    if (
      !staple(o.good) ||
      !Number.isSafeInteger(o.amount) ||
      o.amount < 1 ||
      o.amount > stock.goods[o.good]
    )
      throw new ApiError(400, "Choose available food from your stores.");
    stock.goods[o.good] -= o.amount;
    batch.push(saveStores(db, me, actor, stock));
    await foodMovement(db, batch, guard, me, calendar, at, [
      { day: window.today, amount: o.amount },
    ]);
    return batch;
  }
  const entry =
    o.action !== "fundOffer" &&
    o.action !== "coverShortfall" &&
    o.action !== "sellStock"
      ? book.deals.find(
          ({ value: d }) =>
            d.id === o.id &&
            (d.initiator.id === me.id || d.other?.id === me.id),
        )
      : undefined;
  if (o.action === "continueTrade") {
    if (
      !entry?.value.auto?.issue ||
      entry.value.status !== "active" ||
      entry.remaining === 0
    )
      throw refreshTrade();
    const d = entry.value;
    const controller = d.buying ? d.initiator : (d.other ?? d.initiator);
    if (
      controller.id !== me.id ||
      book.shipments.some(
        (r) =>
          r.value.agreement === d.id &&
          !r.value.result &&
          r.value.stopped != null,
      )
    )
      throw new ApiError(409, "Resolve interrupted shipments first.");
    return [
      saveDeal(
        db,
        {
          ...d,
          auto: { ...d.auto!, issue: undefined, actor, next: window.following },
        },
        actor,
        entry.version,
      ),
    ];
  }
  if (o.action === "haltTrade") {
    if (!entry || (!entry.value.auto && !entry.value.sellerOK))
      throw refreshTrade();
    return [
      saveDeal(
        db,
        { ...entry.value, auto: undefined, sellerOK: undefined },
        actor,
        entry.version,
      ),
    ];
  }
  const network = await marketNetwork(db, me.hex, at, false, true);
  const record = await localRecord(db, me, at);
  if (!network?.graph || !record.harvest?.supply || !record.harvest.rent)
    throw new ApiError(409, "Review the census and the trade route.");
  const { supplyPlan, commitments, mine } = await supplyOutlook(
    db,
    network,
    record,
    calendar,
    at,
    false,
    book,
  );
  const lockMarket = (hub: string) =>
    guard(
      "coalesce((SELECT json_extract(value,'$.version') FROM settings WHERE key=?),0)=?",
      "market.condition.damocles/" + hub,
      network.versions.get(hub),
    );
  const cycle = window.next;
  if (o.action === "sellStock") {
    const stock = inventory(book, me);
    const partner = supplyPlan.partners.find((p) => p.hub === o.hub);
    const route = partner?.outbound;
    if (
      !partner ||
      !route ||
      o.today !== window.today ||
      o.days !== route.days ||
      !Object.hasOwn(stock.goods, o.good) ||
      !Number.isSafeInteger(o.amount) ||
      o.amount < 1 ||
      o.amount > stock.goods[o.good]
    )
      throw refreshTrade();
    const quote = tradeQuote(partner, o.good, false, o.amount);
    const weight = staple(o.good) ? 1 : 0.5;
    if (
      o.amount > quote.limit ||
      o.amount * weight > (route.room ?? 0) ||
      o.priceCp !== quote.priceCp
    )
      throw refreshTrade();
    lockMarket(o.hub);
    const carrier = network.sources.find((x) => x.book.hub === o.hub)!;
    const arrival = o.today + Math.max(0, Math.ceil(route.days - 1e-9) - 1);
    const s: Shipment = {
      id: crypto.randomUUID(),
      cycle: o.today,
      stored: true,
      seller: stamp(me),
      from: me.name,
      to: partner.name,
      hub: o.hub,
      actor,
      good: o.good,
      amount: o.amount,
      rent: true,
      via: carrier.outbound!.modes.join(" → ") || "Local",
      price: lotCost(o.amount, o.priceCp),
      freight: Math.ceil(route.rate * o.amount * weight - 1e-8) || 0,
      included: false,
      loads: [
        [
          o.today,
          arrival,
          o.amount,
          route.days
            ? (carrier.outbound!.daily * carrier.loadsPerDay!) / weight
            : 0,
        ],
      ],
      sent: 0,
      received: 0,
    };
    stock.goods[o.good] -= o.amount;
    return [saveStores(db, me, actor, stock), saveCargo(db, s, actor)];
  }
  if (o.action === "fundOffer" || o.action === "coverShortfall") {
    if (o.period !== "year" && o.period !== "before") throw refreshTrade();
    const { freight } = cropOutlook(
      record,
      calendar,
      at,
      network.market.hub,
      network.sources,
      undefined,
      true,
      commitments,
    );
    await priceBackups(freight, mine);
    const estimate = freight?.[o.period],
      q = estimate?.backup;
    // A one-time purchase authorizes this exact delivered quote in the same
    // transaction. The older two-step flow still requires prior acceptance.
    if (
      !estimate ||
      !q ||
      q.quote !== o.quote ||
      (o.action === "fundOffer" ? !q.accepted : !q.missing)
    )
      throw refreshTrade();
    const lots: Shipment[] = [];
    const reserves: import("../shared/harvest").ReserveDelivery[] = [];
    let offset = 0;
    for (const d of estimate.deliveries) {
      if (d.agreement) continue;
      lockMarket(network.links.get(d.hub)?.hub.code ?? d.hub);
      const loads = departures.get(d);
      if (!loads?.length) throw refreshTrade();
      const id = crypto.randomUUID();
      if (d.reserveUnits) {
        reserves.push({
          offset,
          shipment: id,
          units: d.reserveUnits,
          months: 0,
          start: campaignMonth(window.today + 1),
        });
        offset += d.reserveUnits;
      }
      lots.push({
        id,
        period: o.period,
        cycle,
        buyer: stamp(me),
        from: d.supplier,
        to: me.name,
        hub: d.hub,
        actor,
        good: d.good,
        amount: d.amount,
        rent: false,
        via: d.via,
        price: d.foodCp,
        freight: d.freightCp,
        included: false,
        loads,
        sent: 0,
        received: 0,
      });
    }
    if (!lots.length || lots.reduce((n, s) => n + charge(s), 0) !== q.costCp)
      throw refreshTrade();
    await post(
      db,
      batch,
      me,
      actor,
      lots[0].id,
      "Food imports · funds reserved",
      lots.map(routeNote).join(", ").slice(0, 500),
      -q.costCp,
    );
    if (reserves.length)
      await changeReserves(db, batch, guard, me, (rows) =>
        rows.push(...reserves),
      );
    delete mine[o.period];
    return [
      ...batch,
      writeTrade(db, me.pc, actor, ownKey(me.id), mine),
      ...lots.map((s) => saveCargo(db, s, actor)),
    ];
  }
  if (!entry || entry.value.status !== "active" || entry.remaining === 0)
    throw refreshTrade();
  const d = { ...entry.value };
  const view = supplyPlan.agreements.find((v) => v.id === d.id);
  if (
    !view ||
    !view.quote ||
    (!renew && view.quote !== o.quote) ||
    view.funded ||
    !view.planned ||
    view.status !== "active"
  )
    throw refreshTrade();
  const buyer = d.buying ? d.initiator : d.other,
    seller = d.buying ? d.other : d.initiator;
  const buyerParty = buyer && checkOwner(book, guard, buyer);
  const sellerParty = seller && checkOwner(book, guard, seller);
  if (!d.other) lockMarket(d.hub);
  const loads = agreementLoads.get(view)!;
  const s: Shipment = {
    id: crypto.randomUUID(),
    agreement: d.id,
    cycle,
    buyer,
    seller,
    from: sellerParty?.name ?? view.partner,
    to: buyerParty?.name ?? view.partner,
    hub: d.hub,
    actor,
    good: d.good,
    amount: view.planned,
    rent: !!d.rent,
    via: view.via!,
    price: lotCost(view.planned, d.priceCp),
    freight: view.freightCp,
    included: d.included,
    loads,
    sent: 0,
    received: 0,
  };
  if (s.included && s.price < s.freight && seller)
    throw new ApiError(
      409,
      "Freight exceeds the sale price. Review the terms.",
    );
  if (d.other && seller?.id === me.id) {
    if (d.sellerOK) throw refreshTrade();
    d.sellerOK = actor;
    return [saveDeal(db, d, actor, entry.version)];
  }
  if (d.other && !d.sellerOK)
    throw new ApiError(409, "The seller must authorize their goods first.");
  if (!renew && d.auto && !d.auto.issue) throw refreshTrade();
  if (renew) {
    if (
      !d.auto ||
      d.auto.issue ||
      d.auto.next !== cycle ||
      view.planned !== d.amount ||
      d.auto.ceiling !== s.freight ||
      s.amount !== d.auto.amount ||
      s.via !== d.auto.via
    )
      throw new ApiError(
        409,
        "The amount or freight changed. Review the revised terms.",
      );
  }
  // After collection on harvest day the same rent goods live in stores.
  if (sellerParty && s.rent) {
    const stock = inventory(book, sellerParty);
    if (stock.through >= cycle) {
      if (stock.goods[s.good] < s.amount)
        throw new ApiError(409, "The rent goods are no longer in stores.");
      stock.goods[s.good] -= s.amount;
      batch.push(saveStores(db, sellerParty, actor, stock));
    }
  }
  if (buyer)
    await post(
      db,
      batch,
      buyer,
      actor,
      s.id,
      "Standing trade · funds reserved",
      routeNote(s),
      -charge(s),
    );
  d.auto = {
    actor,
    next: window.following,
    ceiling: s.freight,
    amount: s.amount,
    via: s.via,
  };
  batch.push(saveDeal(db, d, actor, entry.version), saveCargo(db, s, actor));
  return batch;
}
