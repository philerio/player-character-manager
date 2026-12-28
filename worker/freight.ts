import { foodTransportCp, reserveForShortfall } from "../shared/freight";
import type {
  FreightForecast,
  ImportEstimate,
  FoodDelivery,
  Load,
} from "../shared/freight";
import type { SupplyPolicy, AgreementView } from "../shared/supply";
import {
  foodBalance,
  harvestLabel,
  type HarvestForecast,
} from "../shared/harvest";
import { marketQuote, type MarketForecast } from "../shared/market";
import { arrivalTime, marchingStart } from "../shared/travelTime";
import {
  worldMoment,
  ordinalDay,
  type WorldCalendar,
} from "../shared/worldClock";
import type { FreightPath } from "./freightRoutes";
import { staple } from "../shared/supply";

export type Source = {
  book: MarketForecast;
  paths: FreightPath[];
  loadsPerDay?: number;
  outbound?: FreightPath;
  express?: FreightPath;
  inboundUsed?: number[];
  outboundUsed?: number[];
  earlyUsed?: number[];
  earlyReserved?: Partial<Record<"grain" | "pastureFood", number>>;
};
// Server-only cargo schedules are tied to the quote objects, never supplied by a client.
export const departures = new WeakMap<FoodDelivery, Load[]>();
export type Commitments = {
  nearby?: { farms: Source[]; neighbors: string[] };
  early?: { day: number; amount: number }[];
  paid?: { day: number; amount: number }[];
  policy: SupplyPolicy;
  sales: AgreementView[];
  food: FoodDelivery[];
  receipts: { day: number; amount: number }[];
};
type Window = {
  start: number;
  end: number;
  opening: number;
  residents: number;
  annual: boolean;
  commitments?: Commitments;
};
type Route = FreightPath & {
  ready: number;
  booked?: number[];
  cursor: number;
  loaded: number;
};

// Reuse the same Eastern departure and arrivals across all alternatives in
// one forecast. Each plan still gets its own stock and carrier accounting.
export function arrivalDays(calendar: WorldCalendar, at: number) {
  const departure = marchingStart(calendar, at).departure;
  const arrivals = new Map<number, number>();
  return (days: number) => {
    const cached = arrivals.get(days);
    if (cached != null) return cached;
    const moment = worldMoment(
      calendar,
      days ? arrivalTime(calendar, departure, days) : at,
    );
    const date = ordinalDay(calendar, moment.year, moment.month, moment.day);
    arrivals.set(days, date);
    return date;
  };
}

function options(
  source: Source,
  arrival: (days: number) => number,
  window: Window,
  deadline: number,
) {
  const routes: Route[] = [];
  for (const path of source.paths) {
    const ready = Math.max(window.start, arrival(path.days));
    if (ready < window.end)
      routes.push({
        ...path,
        ready,
        booked: window.annual ? source.inboundUsed : source.earlyUsed,
        cursor: ready,
        loaded: 0,
        daily: path.days ? path.daily * (source.loadsPerDay ?? 1) : path.daily,
      });
  }
  // Use the less expensive relay when it can arrive in time. Otherwise
  // prefer the earliest arrival. Two routes never duplicate this market.
  return routes.sort(
    (a, b) =>
      Math.max(0, a.ready - deadline) - Math.max(0, b.ready - deadline) ||
      a.freightPerUnit - b.freightPerUnit ||
      a.days - b.days,
  )[0];
}

// An allocation can draw on earlier daily deliveries held in storage.
// A later convoy cannot feed anyone retroactively. No slot, receipt or
// agreement is written while preparing this comparison.
export function planImports(
  calendar: WorldCalendar,
  at: number,
  home: string,
  window: Window,
  sources: Source[],
  arrival = arrivalDays(calendar, at),
): ImportEstimate {
  const { start, end, residents } = window;
  const now = worldMoment(calendar, at);
  const worldToday = ordinalDay(calendar, now.year, now.month, now.day);
  const label = (day: number) => harvestLabel(calendar, day);
  const committed = window.commitments;
  const target = (committed?.policy.reserveDays ?? 0) * residents;
  const exports =
    committed?.sales.reduce(
      (n, d) => n + (staple(d.good) ? d.planned : 0),
      0,
    ) ?? 0;
  // A hypothetical smaller harvest can lose its export surplus. Keep
  // domestic needs protected even in the farm-versus-orchard comparison.
  const opening =
    window.opening -
    Math.min(
      exports,
      Math.max(0, window.opening - residents * (end - start) - target),
    );
  const orders = committed?.food ?? [];
  const promised = new Map<number, number>();
  for (const { day, amount } of committed?.receipts ?? [])
    promised.set(day, (promised.get(day) ?? 0) + amount);
  const initial = foodBalance(
    start,
    end,
    residents,
    opening,
    committed?.receipts,
  );
  // Cover actual missing meals first. Extra stores are a separate purchase.
  const nearby = initial.missing ? committed?.nearby : undefined;
  const goal = nearby ? 0 : Math.max(0, target - initial.closing);
  const deadline = initial.first ?? end - 1;
  const plan: ImportEstimate = {
    start: label(start),
    end: label(end - 1),
    gap: Math.max(0, initial.need - opening),
    missing: initial.missing,
    closing: initial.closing,
    target,
    foodCp: orders.reduce((n, o) => n + o.foodCp, 0),
    freightCp: orders.reduce((n, o) => n + o.freightCp, 0),
    deliveries: [...orders],
  };
  if (committed) {
    if (window.opening > opening)
      plan.committedExports = window.opening - opening;
    plan.fundedUnits = (committed.paid ?? []).reduce(
      (n, r) => n + (r.day >= start && r.day < end ? r.amount : 0),
      0,
    );
    plan.uncovered = foodBalance(
      start,
      end,
      residents,
      opening,
      committed.paid,
    ).missing;
  }
  if (initial.first == null && !goal) return plan;

  const seen = new Set<string>();
  const offers = [];
  // Only a proportional part of this year's surplus remains available
  // before the next harvest. Use one fresh annual pool for the next year.
  const fraction = window.annual ? 1 : Math.min(1, (end - start) / 365);
  for (const source of nearby ? [...nearby.farms, ...sources] : sources) {
    const { book } = source;
    if (book.closed || seen.has(book.hub)) continue;
    const route = options(source, arrival, window, deadline);
    if (!route) continue;
    seen.add(book.hub);
    for (const good of ["grain", "pastureFood"] as const) {
      const pool = book.quotes[good];
      const available = window.annual
        ? marketQuote(good, pool).selling
        : Math.floor(
            marketQuote(good, { ...pool, reserved: 0 }).selling * fraction,
          ) - (source.earlyReserved?.[good] ?? 0);
      if (available < 1) continue;
      const request = Math.min(
        initial.missing + goal,
        available,
        route.daily * (end - route.ready),
      );
      const { priceCp } = marketQuote(good, pool, [], 0, request);
      offers.push({
        book,
        good,
        route,
        available,
        priceCp,
        local: !!nearby?.neighbors.includes(book.hub),
        delivered: priceCp + route.freightPerUnit,
        loads: [] as Load[],
        used: 0,
        first: 0,
        last: 0,
      });
    }
  }
  offers.sort(
    (a, b) =>
      Number(b.local) - Number(a.local) ||
      Number(b.book.hub === home) - Number(a.book.hub === home) ||
      a.delivered - b.delivered ||
      a.route.days - b.route.days ||
      a.book.hub.localeCompare(b.book.hub),
  );

  // Both staples draw down the same carrier's daily space. Stock lots
  // remain separate. Allocate only what can be eaten by the closing date.
  const receipts = new Map(promised);
  let stock = opening;
  for (let day = start; day < end; day++) {
    stock += promised.get(day) ?? 0;
    const shortToday = Math.max(0, residents - stock);
    stock = Math.max(0, stock - residents);
    let short = shortToday + (day === end - 1 ? goal : 0);
    if (!short) continue;
    for (const o of offers) {
      if (!short) break;
      const r = o.route;
      if (day < r.ready || o.used >= o.available) continue;
      while (short > 0 && o.available > o.used && r.cursor <= day) {
        const arrival = r.days === 0 ? day : r.cursor;
        const slots =
          r.days === 0
            ? r.daily
            : Math.floor(
                (1 - (r.booked?.[r.cursor - r.ready] ?? 0)) * r.daily + 1e-7,
              );
        const n = Math.min(short, o.available - o.used, slots - r.loaded);
        if (n <= 0) {
          r.cursor++;
          r.loaded = 0;
          continue;
        }
        if (!o.used) o.first = arrival;
        o.last = arrival;
        receipts.set(arrival, (receipts.get(arrival) ?? 0) + n);
        const dispatch =
          r.days === 0
            ? arrival
            : Math.max(
                arrival - Math.ceil(r.days - 1e-9) + 1,
                window.annual
                  ? arrival - r.ready + worldToday
                  : start + arrival - r.ready,
              );
        const last = o.loads.at(-1);
        if (last && last[0] === dispatch) last[2] += n;
        else o.loads.push([dispatch, arrival, n, r.days ? r.daily : 0]);
        o.used += n;
        r.loaded += n;
        short -= n;
      }
    }
  }
  const balance = foodBalance(
    start,
    end,
    residents,
    opening,
    [...receipts]
      .sort(([a], [b]) => a - b)
      .map(([day, amount]) => ({ day, amount })),
  );
  plan.missing = balance.missing;
  plan.closing = balance.closing;
  if (balance.first != null) plan.firstShort = label(balance.first);
  const backup = offers.reduce((n, o) => n + o.used, 0);
  if (backup)
    plan.backup = {
      quote: "",
      units: backup,
      ...(nearby ? { reserveUnits: reserveForShortfall(backup) } : {}),
      costCp: 0,
      missing: initial.missing,
      closing: initial.closing,
      firstShort: initial.first == null ? undefined : label(initial.first),
    };
  let quoted = 0;
  for (const o of offers) {
    if (!o.used) continue;
    const { route: r } = o;
    // Households pay for staples. Split the holding's one transport bill
    // across the actual shipments, so refunds and the quote agree exactly.
    const foodCp = nearby ? 0 : Math.ceil(o.priceCp * o.used);
    const beforeReserve = reserveForShortfall(quoted);
    const afterReserve = reserveForShortfall(quoted + o.used);
    const freightCp = nearby
      ? foodTransportCp(quoted + o.used + afterReserve) -
        foodTransportCp(quoted + beforeReserve)
      : Math.ceil(o.used * r.freightPerUnit - 1e-8) || 0;
    quoted += o.used;
    plan.foodCp += foodCp;
    plan.freightCp += freightCp;
    if (plan.backup) plan.backup.costCp += foodCp + freightCp;
    plan.deliveries.push({
      ...(nearby
        ? {
            householdPurchase: true,
            reserveUnits: afterReserve - beforeReserve,
          }
        : {}),
      supplier: o.book.name,
      hub: o.book.hub,
      good: o.good,
      via: r.modes.join(" → ") || "Local",
      miles: r.miles,
      days: Math.ceil(r.days * 100 - 1e-8) / 100,
      daily: r.days ? r.daily : undefined,
      first: label(o.first),
      last: label(o.last),
      amount: o.used,
      unitCp: o.priceCp,
      foodCp,
      freightCp,
    });
    departures.set(plan.deliveries.at(-1)!, o.loads);
  }
  return plan;
}

export function importForecast(
  calendar: WorldCalendar,
  at: number,
  home: string,
  f: HarvestForecast,
  sources: Source[],
  arrival = arrivalDays(calendar, at),
  commitments?: Commitments,
): FreightForecast | undefined {
  if (!f.supply || f.residents == null || f.opening == null || !f.rent) return;
  const residents = f.residents;
  const result: FreightForecast = {
    year: planImports(
      calendar,
      at,
      home,
      {
        residents,
        start: f.next,
        end: f.following,
        opening: f.supply.stored,
        annual: true,
        commitments,
      },
      sources,
      arrival,
    ),
  };
  if (f.supply.before.missing)
    result.before = planImports(
      calendar,
      at,
      home,
      {
        residents,
        start: f.today,
        end: f.next,
        opening: f.opening,
        annual: false,
        commitments: commitments
          ? {
              policy: { reserveDays: 0, sellSurplus: false },
              sales: [],
              food: [],
              nearby: commitments.nearby,
              receipts: commitments.early ?? [],
              paid: commitments.early,
            }
          : undefined,
      },
      sources,
      arrival,
    );
  return result;
}
