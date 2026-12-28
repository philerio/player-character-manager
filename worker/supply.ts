import { netRentDelivery, textileBalance } from "../shared/rent";
import { storeView } from "./stores";
import type { HoldingRecord } from "../shared/holding";
import { fruitTravelDays, type FreightForecast } from "../shared/freight";
import {
  allocateFruit,
  harvestLabel,
  productiveFields,
  type HarvestGood,
} from "../shared/harvest";
import { capitalMarket } from "../shared/capitals";
import { marketQuote, fruitDemand } from "../shared/market";
import {
  staple,
  lotCost,
  type SupplyPlan,
  type TradePartner,
  type AgreementView,
} from "../shared/supply";
import type { WorldCalendar } from "../shared/worldClock";
import type { Load } from "../shared/freight";
import { belongs, cargoView, frozen } from "./shipmentCargo";
import {
  departures,
  importForecast,
  type Commitments,
  type Source,
} from "./freight";
import {
  inboundRoutes,
  outboundRoutes,
  type FreightPath,
} from "./freightRoutes";
import { cropOutlook } from "./orchards";
import { readRecord } from "./holding";
import type { MarketNetwork } from "./market";
import { commandHash } from "./game";
import {
  readTrade,
  refreshTrade,
  type TradeBook,
  type Party,
  type Plan,
} from "./tradeBook";

const empty = () => ({
  grain: 0,
  pastureFood: 0,
  wool: 0,
  cotton: 0,
  fruit: 0,
});

// Reserve household staples before promising any exports. No old storage,
// purchases, private census totals or future income can be resold.
export function tradeStock(record: HoldingRecord, days: number) {
  const f = record.harvest;
  const sell = empty(),
    buy = empty();
  if (!f?.supply || !f.rent || f.residents == null || !record.capacity)
    return { sell, buy, extra: 0, rent: empty() };
  const local = f.residents,
    owed = f.rent.delivery;
  const staples = f.goods.grain + f.goods.pastureFood - f.rent.food;
  const extra = Math.max(0, staples - f.supply.year.need - days * local);
  for (const good of ["grain", "pastureFood"] as const) {
    sell[good] = Math.min(extra, f.goods[good] - owed[good]);
  }
  for (const good of ["wool", "cotton"] as const) {
    const { surplus: left } = textileBalance(
      good,
      local,
      f.goods[good],
      owed[good],
    );
    sell[good] = Math.max(0, Math.floor(left));
    buy[good] = Math.max(0, Math.floor(-left));
  }
  const { policies } = productiveFields(record.capacity, f.cropYear!);
  sell.fruit = allocateFruit(
    policies,
    f.plan,
    Math.max(0, f.supply.year.need - staples),
    Number.MAX_SAFE_INTEGER,
  ).offer;
  buy.fruit = Math.max(0, Math.floor(fruitDemand(local) - f.goods.fruit));
  const rent = empty();
  const delivered = netRentDelivery(owed, record.payChurchTithe);
  for (const good of ["grain", "pastureFood", "wool", "cotton"] as const)
    rent[good] = Math.floor(delivered[good]);
  return { sell, buy, extra, rent };
}

type PathPair = { path?: FreightPath; fast?: FreightPath };
const best = (
  { path, fast }: PathPair,
  good: HarvestGood,
  day: number,
  days: number,
) => {
  const remaining = (good === "fruit" ? fruitTravelDays : days) - day;
  return [path, fast].find((r) => r && r.days <= remaining + 1e-9);
};
// Fractions of a departure, shared even by differently sized vehicles.
// A path, a faster alternative and a second good share one daily allowance.
export function reserveRoute(
  pair: PathPair,
  good: HarvestGood,
  quantity: number,
  days: number,
  loads: number,
  used: number[],
) {
  const weight = staple(good) ? 1 : 0.5;
  const receipts: { day: number; amount: number }[] = [];
  const loadsUsed: Load[] = [];
  let amount = 0,
    freight = 0;
  const modes = new Set<string>();
  for (let day = 0; day < days && amount < quantity; day++) {
    const route = best(pair, good, day, days);
    if (!route) break;
    const capacity = (route.daily * loads) / weight;
    const room = route.days
      ? Math.floor((1 - (used[day] ?? 0)) * capacity + 1e-7)
      : quantity;
    const n = Math.min(quantity - amount, room);
    if (n <= 0) continue;
    if (route.days) used[day] = Math.min(1, (used[day] ?? 0) + n / capacity);
    const arrival = day + Math.max(0, Math.ceil(route.days - 1e-9) - 1);
    receipts.push({ day: arrival, amount: n });
    loadsUsed.push([day, arrival, n, route.days ? capacity : 0]);
    modes.add(route.modes.join(" → ") || "Local");
    freight += n * weight * route.freightPerUnit;
    amount += n;
  }
  return {
    amount,
    receipts,
    loadsUsed,
    via: [...modes].join(" / "),
    freightCp: Math.ceil(freight - 1e-8) || 0,
  };
}
export const agreementLoads = new WeakMap<AgreementView, Load[]>();
function publicPartner({
  book,
  paths,
  outbound,
  express,
}: MarketNetwork["sources"][number]): TradePartner {
  const route = (p?: FreightPath) =>
    p && { days: p.days, rate: p.freightPerUnit };
  const { grain, pastureFood, wool, cotton, fruit } = book.quotes;
  return {
    name: book.name,
    hub: book.hub,
    quotes: { grain, pastureFood, wool, cotton, fruit },
    inbound: route(paths[0]),
    outbound: route(outbound),
    express: route(express),
  };
}

export async function supplyOutlook(
  db: D1Database,
  network: MarketNetwork,
  record: HoldingRecord,
  calendar: WorldCalendar,
  at: number,
  dm: boolean,
  existing?: TradeBook,
  withStores = false,
) {
  const ledger = existing ?? (await readTrade(db, calendar, at));
  const me = ledger.all.get(record.territoryId);
  if (!me || me.pc !== record.characterId || me.hex !== record.hexId)
    throw refreshTrade();
  const mine = ledger.plan(me);
  const f = record.harvest!;
  const days = f.following - f.next;
  const name = (day: number) => harvestLabel(calendar, f.next + day);
  const obligations = new Map<string, Commitments>();
  function orders(p: Party) {
    if (!obligations.has(p.id))
      obligations.set(p.id, {
        policy: ledger.plan(p).policy,
        sales: [],
        food: [],
        receipts: [],
      });
    return obligations.get(p.id)!;
  }
  const commitments = orders(me);
  const agreements: AgreementView[] = [];
  const { sources, graph, books } = network;
  const slots = new Map<string, number[]>();
  function allowance(key: string) {
    if (!slots.has(key)) slots.set(key, []);
    return slots.get(key)!;
  }
  const routes = new Map<string, ReturnType<typeof inboundRoutes>>();
  function path(a: string, b: string, priority: "cost" | "time") {
    const key = b + priority;
    if (!routes.has(key)) routes.set(key, inboundRoutes(graph!, b, priority));
    return routes.get(key)!.get(a);
  }
  const stocks = new Map<string, ReturnType<typeof tradeStock>>();
  const records = new Map<string, HoldingRecord>();
  if (!record.review) records.set(me.id, record);
  async function local(p: Party) {
    if (!records.has(p.id))
      records.set(
        p.id,
        await readRecord(
          db,
          p.id,
          false,
          at,
          { characterId: p.pc, hexId: p.hex },
          undefined,
          undefined,
          undefined,
          true,
        ),
      );
    return records.get(p.id)!;
  }
  async function stock(p: Party) {
    if (!stocks.has(p.id))
      stocks.set(
        p.id,
        tradeStock(await local(p), ledger.plan(p).policy.reserveDays),
      );
    return stocks.get(p.id)!;
  }
  // Book paid cargo first, even if the standing terms have since ended.
  const early = new Map<string, NonNullable<Source["earlyReserved"]>>();
  const shipments = ledger.shipments.map((row) => row.value);
  for (const s of shipments) {
    const buyer = s.buyer && ledger.all.get(s.buyer.id);
    const seller = s.seller && ledger.all.get(s.seller.id);
    const annual = s.cycle === f.next && s.period !== "before";
    // A sale from stores also uses this harvest year's finite buyer demand.
    const storedSale =
      s.stored &&
      !s.transfer &&
      !s.buyer &&
      s.cycle <= f.next &&
      ledger.year(s.cycle * 86400000 + 43200000) === ledger.now;
    if (!annual && !storedSale && s.loads.at(-1)![1] < f.today && s.result)
      continue;
    const n = s.result === "returned" ? s.received : s.amount;
    if (!n) continue;
    if (!s.transfer && (!s.seller || !s.buyer)) {
      if (annual || storedSale) {
        const pool = (books.get(s.hub) ?? network.farm(s.hub))?.quotes[s.good];
        if (pool) pool.reserved = (pool.reserved ?? 0) + n;
      } else if (!seller && (s.good === "grain" || s.good === "pastureFood")) {
        const pool = early.get(s.hub) ?? {};
        pool[s.good] = (pool[s.good] ?? 0) + n;
        early.set(s.hub, pool);
      }
    }
    const key =
      s.seller && s.buyer
        ? "direct/" + s.seller.id
        : s.seller
          ? "out/" + s.hub
          : (annual ? "in/" : "early/") + s.hub;
    const used = allowance(key);
    let total = 0;
    for (const [dispatch, arrive, amount, cap] of s.loads) {
      total += amount;
      if (total > n) break;
      const offset = dispatch - (annual || s.seller ? f.next : f.today);
      if (cap && offset >= 0 && offset < days)
        used[offset] = Math.min(1, (used[offset] ?? 0) + amount / cap);
      if (
        !s.transfer &&
        buyer &&
        staple(s.good) &&
        total > s.received &&
        !s.result &&
        s.stopped == null &&
        !frozen(ledger, s)
      ) {
        const order = orders(buyer);
        const day = Math.max(f.today, arrive);
        if (day >= f.next) {
          order.receipts.push({ day, amount });
          (order.paid ??= []).push({ day, amount });
        } else (order.early ??= []).push({ day, amount });
      }
    }
    if (!annual || s.transfer) continue;
    if (buyer && !staple(s.good)) {
      const buy = (await stock(buyer)).buy;
      buy[s.good] = Math.max(0, buy[s.good] - n);
    }
    if (!seller || s.stored) continue;
    const inv = await stock(seller);
    const pool = s.rent ? inv.rent : inv.sell;
    pool[s.good] = Math.max(0, pool[s.good] - n);
    if (staple(s.good) && !s.rent) {
      inv.extra = Math.max(0, inv.extra - n);
      for (const good of ["grain", "pastureFood"] as const)
        inv.sell[good] = Math.min(inv.sell[good], inv.extra);
    }
  }
  const deals = [...ledger.deals].sort(
    (a, b) => (a.value.priority ?? a.version) - (b.value.priority ?? b.version),
  );
  for (const { value: d, remaining } of deals) {
    const from = ledger.all.get(d.initiator.id)!,
      peer = d.other && ledger.all.get(d.other.id)!;
    const self = from.id === me.id;
    const involved = self || peer?.id === me.id;
    const other = self ? peer : from;
    const buying = self ? d.buying : !d.buying;
    const book = peer ? undefined : books.get(d.hub);
    const status = remaining === 0 ? "expired" : d.status;
    const view: AgreementView = {
      id: d.id,
      partner: other?.name ?? book?.name ?? d.hub,
      hub: other?.code ?? d.hub,
      good: d.good,
      amount: d.amount,
      priceCp: d.priceCp,
      included: d.included,
      harvests: d.harvests,
      remaining,
      custom: d.custom,
      buying,
      direct: !!peer,
      status,
      respond: status === "pending" && (peer ? d.waiting === me.id : dm),
      planned: 0,
      freightCp: 0,
    };
    view.rent = d.rent;
    view.authorized = buying || !peer ? !!d.auto : !!d.sellerOK;
    view.needsSeller = !!peer && buying && !d.sellerOK;
    view.issueFunding = d.auto?.issue;
    view.canContinue =
      !!d.auto?.issue &&
      (buying || !d.other) &&
      !shipments.some(
        (s) => s.agreement === d.id && !s.result && s.stopped != null,
      );
    if (involved) agreements.push(view);
    const paid = shipments.find(
      (s) => s.agreement === d.id && s.cycle === f.next,
    );
    if (paid) {
      view.funded = true;
      view.planned = paid.result === "returned" ? paid.received : paid.amount;
      view.freightCp = paid.freight;
      view.via = paid.via;
      view.first = name(paid.loads[0][1] - f.next);
      view.last = name(paid.loads.at(-1)![1] - f.next);
      if (!paid.rent && paid.seller && view.planned) {
        const seller = ledger.all.get(paid.seller.id);
        if (seller) orders(seller).sales.push(view);
      }
      continue;
    }
    if (status !== "active" && (status !== "pending" || !involved)) continue;
    if ((from.held != null || peer?.held != null) && !involved) continue;
    if (other?.held != null && me.held == null) {
      view.issue = "Trading partner on hold.";
      continue;
    }
    const buyer = d.buying ? from : peer,
      seller = d.buying ? peer : from;
    const a = seller?.code ?? d.hub,
      b = buyer?.code ?? d.hub;
    const pair = { path: path(a, b, "cost"), fast: path(a, b, "time") };
    const route = best(pair, d.good, 0, days);
    if (!peer && (!book || book.closed)) {
      view.issue = "County market closed or unavailable.";
      continue;
    }
    if (!route) {
      view.issue =
        d.good === "fruit" ? "No route within three days." : "No open route.";
      continue;
    }
    if (status === "pending") {
      // Show prospective transport before accepting a proposal. A request
      // cannot be used to inspect another holding's surplus or census.
      const estimate = reserveRoute(
        pair,
        d.good,
        d.amount,
        days,
        peer ? 1 : capitalMarket(d.hub).loads,
        [],
      );
      view.freightCp = estimate.freightCp;
      view.via = estimate.via;
      if (estimate.amount < d.amount)
        view.issue = "Insufficient carrying capacity.";
      continue;
    }
    const inventory = seller && (await stock(seller));
    const selling = d.rent ? inventory?.rent : inventory?.sell;
    const purchasing =
      buyer && !staple(d.good) ? (await stock(buyer)).buy : undefined;
    const pool = book?.quotes[d.good];
    const opening = pool && marketQuote(d.good, pool);
    const need = Math.min(
      d.amount,
      selling?.[d.good] ?? Infinity,
      purchasing?.[d.good] ?? Infinity,
      opening ? (d.buying ? opening.selling : opening.buying) : Infinity,
    );
    const key = peer
      ? "direct/" + seller!.id
      : (d.buying ? "in/" : "out/") + d.hub;
    const booking = reserveRoute(
      pair,
      d.good,
      need,
      days,
      peer ? 1 : capitalMarket(d.hub).loads,
      allowance(key),
    );
    const n = booking.amount;
    if (n < d.amount)
      view.issue =
        need < d.amount
          ? "Insufficient surplus or demand."
          : "Insufficient carrying capacity.";
    if (!n) continue;
    if (selling) selling[d.good] -= n;
    if (inventory && !d.rent && staple(d.good)) {
      inventory.extra -= n;
      for (const id of ["grain", "pastureFood"] as const)
        inventory.sell[id] = Math.min(inventory.sell[id], inventory.extra);
    }
    if (purchasing) purchasing[d.good] -= n;
    if (pool) pool.reserved = (pool.reserved ?? 0) + n;
    agreementLoads.set(
      view,
      booking.loadsUsed.map(([start, end, qty, cap]) => [
        start + f.next,
        end + f.next,
        qty,
        cap,
      ]),
    );
    view.planned = n;
    view.freightCp = booking.freightCp;
    view.via = booking.via;
    view.first = name(booking.receipts[0].day);
    view.last = name(booking.receipts.at(-1)!.day);
    if (involved)
      view.quote = await commandHash({
        id: d.id,
        cycle: f.next,
        amount: n,
        price: d.priceCp,
        rent: !!d.rent,
        freight: view.freightCp,
        via: view.via,
        loads: booking.loadsUsed,
      });
    if (seller && !d.rent) orders(seller).sales.push(view);
    if (buyer && (d.good === "grain" || d.good === "pastureFood")) {
      const incoming = orders(buyer);
      for (const r of booking.receipts)
        incoming.receipts.push({ day: r.day + f.next, amount: r.amount });
      incoming.food.push({
        agreement: d.id,
        supplier: seller?.name ?? book!.name,
        hub: a,
        good: d.good,
        amount: n,
        unitCp: d.priceCp,
        foodCp: lotCost(n, d.priceCp),
        freightCp: d.included ? 0 : view.freightCp,
        via: booking.via,
        miles: route.miles,
        days: route.days,
        first: view.first,
        last: view.last,
      });
    }
  }
  // Reprice earlier accepted fallback offers in order. If a party loses a
  // farm, changes its mind or sees a new quote, do not keep stale reservations.
  function applySlots(s: Source) {
    const hub = s.book.hub;
    s.inboundUsed = slots.get("in/" + hub);
    s.outboundUsed = slots.get("out/" + hub);
    s.earlyUsed = slots.get("early/" + hub);
    s.earlyReserved = early.get(hub);
    return s;
  }
  function nearby(p: Party) {
    const farms: Source[] = [];
    const neighbors = network.adjacent(p.code);
    for (const code of neighbors) {
      const book = network.farm(code);
      if (!book || book.closed) continue;
      const cheap = path(code, p.code, "cost");
      if (cheap)
        farms.push(
          applySlots({ book, paths: [cheap, path(code, p.code, "time")!] }),
        );
    }
    return { farms, neighbors };
  }
  for (const period of ["year", "before"] as const) {
    const selected = mine[period];
    const prior = [...ledger.plans.values()]
      .map((p) => p.value)
      .filter((p) => {
        const d = p[period];
        return (
          p.owner.id !== me.id &&
          d?.accept &&
          !shipments.some(
            (s) =>
              s.buyer?.id === p.owner.id &&
              s.period === period &&
              s.cycle === f.next,
          ) &&
          d.next === f.next &&
          ledger.all.get(p.owner.id)?.held == null &&
          (!selected?.accept ||
            selected.next !== f.next ||
            d.priority < selected.priority)
        );
      })
      .sort((a, b) => a[period]!.priority - b[period]!.priority);
    for (const plan of prior) {
      const p = ledger.all.get(plan.owner.id)!;
      const home = network.links.get(p.code)?.hub.code;
      if (!home) continue;
      const state = await local(p);
      if (!state.harvest?.supply || !state.harvest.rent) continue;
      const out = outboundRoutes(graph!, p.code),
        express = outboundRoutes(graph!, p.code, "time");
      const choices: Source[] = [];
      for (const book of books.values()) {
        if (book.closed) continue;
        const hub = book.hub;
        const cheap = path(hub, p.code, "cost");
        choices.push(
          applySlots({
            book,
            paths: cheap ? [cheap, path(hub, p.code, "time")!] : [],
            outbound: out.get(hub),
            express: express.get(hub),
            loadsPerDay: capitalMarket(hub).loads,
          }),
        );
      }
      orders(p).nearby = nearby(p);
      const crop = cropOutlook(
        state,
        calendar,
        at,
        home,
        choices,
        undefined,
        false,
        orders(p),
      ).harvest;
      if (!crop) continue;
      const test = importForecast(
        calendar,
        at,
        home,
        crop,
        choices,
        undefined,
        orders(p),
      );
      await priceBackups(test, plan);
      const quote = test?.[period];
      if (!quote?.backup?.accepted) continue;
      for (const d of quote.deliveries) {
        if (d.agreement) continue;
        if (period === "year") {
          const q = (books.get(d.hub) ?? network.farm(d.hub))!.quotes[d.good];
          q.reserved = (q.reserved ?? 0) + d.amount;
        } else {
          const pool = early.get(d.hub) ?? {};
          pool[d.good] = (pool[d.good] ?? 0) + d.amount;
          early.set(d.hub, pool);
        }
        if (!d.daily) continue;
        const used = allowance((period === "year" ? "in/" : "early/") + d.hub);
        let left = d.amount;
        for (let i = 0; i < days && left; i++) {
          const n = Math.min(
            left,
            Math.floor((1 - (used[i] ?? 0)) * d.daily + 1e-7),
          );
          used[i] = Math.min(1, (used[i] ?? 0) + n / d.daily);
          left -= n;
        }
      }
    }
  }
  sources.forEach(applySlots);
  commitments.nearby = nearby(me);
  const supplyPlan: SupplyPlan = {
    ...(withStores
      ? {
          commodities: await storeView(
            db,
            ledger,
            me,
            network,
            f.today,
            record.monthlyAccounts?.next.mines,
            dm,
          ),
        }
      : {}),
    policy: mine.policy,
    agreements,
    version: ledger.version(me),
    available: (await stock(me)).sell,
    stores: ledger.stores.get(me.id)?.value.goods,
    rentStock: (await stock(me)).rent,
    shipments: shipments
      .filter(
        (s) =>
          belongs(s, me.id) &&
          (s.seller?.id === me.id ? s.seller.pc : s.buyer?.pc) === me.pc,
      )
      .reverse()
      .map((s) => cargoView(s, me, calendar)),
    own: [...ledger.all.values()]
      .filter((p) => p.id !== me.id && p.pc === me.pc)
      .map((p) => ({ name: p.name, hub: p.code })),
    partners: sources
      .map((source) => {
        const p = publicPartner(source);
        if (p.outbound && source.outbound) {
          const used = shipments
            .filter(
              (s) =>
                s.seller &&
                !s.buyer &&
                s.hub === p.hub &&
                s.result !== "returned",
            )
            .reduce(
              (total, s) =>
                total +
                s.loads.reduce(
                  (a, [day, , qty, cap]) =>
                    a + (day === f.today && cap ? qty / cap : 0),
                  0,
                ),
              0,
            );
          p.outbound.room = p.outbound.days
            ? Math.max(
                0,
                (1 - used) * source.outbound.daily * capitalMarket(p.hub).loads,
              )
            : 100000000;
        }
        return p;
      })
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
  return { supplyPlan, commitments, mine };
}

export async function priceBackups(
  freight: FreightForecast | undefined,
  plan: Plan,
) {
  for (const period of ["before", "year"] as const) {
    const estimate = freight?.[period];
    if (!estimate?.backup) continue;
    const q = estimate.backup;
    q.quote = await commandHash({
      period,
      start: estimate.start,
      end: estimate.end,
      deliveries: estimate.deliveries,
      schedule: estimate.deliveries.map((d) => departures.get(d)),
      units: q.units,
      cost: q.costCp,
    });
    const saved = plan[period];
    if (saved?.quote === q.quote) q.accepted = saved.accept;
  }
}
