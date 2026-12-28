import { assessRent, type RentRow } from "./rent";
export { trialPrices } from "./rent";
import {
  fieldUnit,
  areaUnits,
  defaultOrchardPolicy,
  type OrchardPolicy,
  type LandCapacity,
} from "./capacity";
import {
  dateAt,
  holidaysFor,
  ordinalDay,
  worldMoment,
  type WorldCalendar,
} from "./worldClock";

export type HarvestPlan = {
  soil: "common" | "rich";
  help: "none" | "druidic" | "clerical";
};
export type ForecastOrder = HarvestPlan & {
  op: "forecast";
  today: number;
  harvest: number;
  // Omitted leaves the dated count intact. Null restores the estimate.
  reserves?: number | null;
};
export type AttractionOrder = {
  op: "attract";
  authorize?: boolean;
  today: number;
  harvest: number;
  budget: { gp: number; months: number } | null;
};
export function campaignMonth(day: number) {
  const date = new Date(day * 86400000);
  return date.getUTCFullYear() * 12 + date.getUTCMonth();
}
export type ReserveCount = { day: number; amount: number; harvest: number };
export const usualPlan: HarvestPlan = { soil: "common", help: "none" };
export const maxReserve = 10_000_000_000_000;
export const harvestGoods = [
  "grain",
  "pastureFood",
  "cotton",
  "wool",
  "fruit",
] as const;
export type HarvestGood = (typeof harvestGoods)[number];

// Game estimates per field per standard year, net of seed and ordinary losses.
// Wool represents one annual clip of 100 sheep. Fruit is not a staple ration.
export const annualRates = {
  common: { grain: 50 * 365, pastureFood: 25 * 365 },
  rich: { grain: 61 * 365, pastureFood: 32 * 365 },
  cotton: 365,
  wool: 140,
  fruit: 2000,
};

function harvestDay(calendar: WorldCalendar, year: number) {
  const days = holidaysFor(calendar, year).filter(
    ({ holiday }) => holiday.title === "All-Harvest" && holiday.harvest,
  );
  return days.length === 1 ? days[0].first : undefined;
}
export function harvestWindow(calendar: WorldCalendar, now: number) {
  const d = worldMoment(calendar, now);
  const today = ordinalDay(calendar, d.year, d.month, d.day);
  const harvest = (year: number) => harvestDay(calendar, year);
  let year = d.year;
  let next = harvest(year);
  if (next === undefined) return;
  if (next < today) next = harvest(++year);
  const following = harvest(year + 1);
  if (next === undefined || following === undefined || following <= next)
    return;
  return { today, next, following };
}
export function harvestLabel(calendar: WorldCalendar, index: number) {
  const d = dateAt(calendar, index);
  return (
    calendar.months[d.month - 1] +
    " " +
    d.day +
    ", " +
    calendar.era +
    " " +
    d.year
  );
}

export function nextCropYear(calendar: WorldCalendar, at: number) {
  const window = harvestWindow(calendar, at);
  return window && dateAt(calendar, window.next).year;
}

export const orchardYields = [25, 60, 100] as const;
export function orchardYield(first: number | undefined, year: number) {
  if (first == null || year >= first + 2) return orchardYields[2];
  return year === first + 1 ? orchardYields[1] : orchardYields[0];
}

// Weight each planting separately without changing its occupied land.
export function productiveFields(capacity: LandCapacity, year: number) {
  const fields = { ...capacity.fields };
  const policies = { feed: 0, sell: 0, cash: 0 };
  for (const site of capacity.sites ?? []) {
    if (site.kind !== "orchard") continue;
    const percent = orchardYield(site.firstCropYear, year);
    fields.orchard -= (areaUnits(site.area) * (100 - percent)) / 100;
    policies[site.orchardPolicy ?? defaultOrchardPolicy] +=
      (areaUnits(site.area) * percent) / 100;
  }
  return { fields, policies };
}

type OrchardAreas = Record<OrchardPolicy, number>;
const orchardPounds = (area: number, plan: HarvestPlan) =>
  Math.floor(
    (area * annualRates.fruit * (plan.help === "none" ? 10 : 11) * 10) /
      fieldUnit,
  );

// A full orchard feeds 150 for a standard year if the whole crop is eaten.
// Keep hundredths of a pound until offering whole pounds to merchants.
export function allocateFruit(
  areas: OrchardAreas,
  plan: HarvestPlan,
  gap: number,
  buyers: number,
) {
  const feed = orchardPounds(areas.feed, plan);
  const sell = orchardPounds(areas.sell, plan);
  const cash = orchardPounds(areas.cash, plan);
  const total = feed + sell + cash;
  const required = Math.ceil((gap * 1600000) / 54750);
  const first = Math.min(required, feed);
  // Sell dedicated cash crops and excess food first, using each buyer once.
  const fixed = cash + feed - first;
  const sold = Math.min(Math.floor((fixed + sell) / 100), buyers);
  const unsold = sell - Math.max(0, sold * 100 - fixed);
  const eaten = first + Math.min(required - first, unsold);
  return {
    eaten: eaten / 100,
    food: Math.floor((eaten * 54750) / 1600000),
    sold,
    leftover: (total - eaten - sold * 100) / 100,
    offer: Math.floor((total - eaten) / 100),
  };
}

export function production(fields: LandCapacity["fields"], plan: HarvestPlan) {
  const rates = annualRates[plan.soil];
  // Apply a single benefit before rounding. Keep weight to hundredths of
  // a pound and combine edible fractions before counting full meals.
  const multiplier = plan.help === "none" ? 10 : 11;
  const tenths = (area: number, rate: number) => area * rate * multiplier;
  const grain = tenths(fields.cereal, rates.grain);
  const pasture = tenths(fields.pasture, rates.pastureFood);
  const units = fieldUnit * 10;
  const food = Math.floor((grain + pasture) / units);
  const lb = (area: number, rate: number) =>
    Math.floor((tenths(area, rate) * 100) / units) / 100;
  const goods = {
    grain: Math.floor(grain / units),
    pastureFood: food - Math.floor(grain / units),
    cotton: lb(fields.cotton, annualRates.cotton),
    wool: lb(fields.pasture, annualRates.wool),
    fruit: lb(fields.orchard, annualRates.fruit),
  };
  return { goods, food };
}

// Forecast [start, end) in civil days. Deliveries arrive before the day's
// consumption. A later receipt can never erase a shortage that already occurred.
export function foodBalance(
  start: number,
  end: number,
  residents: number,
  opening: number,
  receipts: { day: number; amount: number }[] = [],
) {
  let day = start,
    stock = opening,
    missing = 0,
    first: number | undefined;
  function consume(until: number) {
    const need = (until - day) * residents;
    if (need > stock) {
      first ??= day + Math.floor(stock / residents);
      missing += need - stock;
    }
    stock = Math.max(0, stock - need);
    day = until;
  }
  for (const r of [...receipts].sort((a, b) => a.day - b.day)) {
    if (r.day < start || r.day >= end) continue;
    consume(r.day);
    stock += r.amount;
  }
  consume(end);
  return { need: (end - start) * residents, closing: stock, missing, first };
}

export function availableForExport(
  stock: number,
  protectedFood: number,
  committed: number,
) {
  return Math.max(0, stock - protectedFood - committed);
}

// Express the missing meals as residents' shares of a month's food. Partial
// months of hunger must not trigger a full month's worth of departures.
export function departures(residents: number, missing: number, days: number) {
  return Math.min(Math.floor(residents / 10), Math.ceil(missing / days));
}
function firstDepartures(
  first: number,
  residents: number,
  today: number,
  opening: number,
  next: number,
  food: number,
  following: number,
) {
  const date = new Date(first * 86400000);
  const end =
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1) / 86400000;
  const days = end - first + date.getUTCDate() - 1;
  const { missing } = foodBalance(
    today,
    Math.min(end, following),
    residents,
    opening,
    [{ day: next, amount: food }],
  );
  return departures(residents, missing, days);
}

// The campaign price is proportional, including the last partial group of
// fifty. One gp per resident buys the full 50% boost to normal growth.
export function settlers(
  residents: number,
  annualBasisPoints: number,
  room: number,
  gp: number,
  treasury: number,
) {
  const cost = Math.min(residents, gp);
  const base = Math.max(0, (residents * annualBasisPoints) / 120000);
  const reason = !residents
    ? "No residents yet."
    : room <= 0
      ? "A reliable food surplus is required."
      : !base
        ? "The current growth rate must be positive."
        : base >= room
          ? "Normal growth already fills the available food supply."
          : undefined;
  const funded = treasury >= cost;
  const bonus = reason ? 0 : (50 * cost) / residents;
  const normal = Math.min(base, Math.max(0, room));
  const total = Math.min(normal * (1 + bonus / 100), Math.max(0, room));
  return {
    normal,
    bonus,
    total,
    reason,
    funded,
    cost: reason || !funded ? 0 : cost,
  };
}

// Household stores are never spendable inventory. Reuse the last
// observed rate across an outage so new fields cannot earn past harvests.
export type FoodCheckpoint = ReserveCount & {
  residents: number;
  food: number;
  exported?: number;
  // Unserved meals since the last month end, including before a harvest.
  missing?: number;
  closed?: boolean;
  trade?: { day: number; amount: number }[];
};
// Advance to the opening of a day without discarding later deliveries.
export function foodThrough(
  calendar: WorldCalendar,
  saved: FoodCheckpoint,
  today: number,
) {
  if (today < saved.day) return;
  const receipts: { day: number; amount: number }[] = [];
  let year = dateAt(calendar, saved.harvest).year;
  for (
    let day: number | undefined = saved.harvest;
    day != null && day < today;
    day = harvestDay(calendar, ++year)
  ) {
    receipts.push({
      day,
      amount: Math.max(
        0,
        saved.food - (day === saved.harvest ? (saved.exported ?? 0) : 0),
      ),
    });
  }
  // Move dated trade once. Today's arrivals are available before consumption.
  const trade = saved.trade ?? [];
  const balance = foodBalance(saved.day, today, saved.residents, saved.amount, [
    ...receipts,
    ...trade,
  ]);
  return {
    ...saved,
    day: today,
    amount: Math.max(0, balance.closing),
    missing: (saved.missing ?? 0) + balance.missing,
    trade: trade.filter((r) => r.day >= today),
    harvest: receipts.length
      ? (harvestDay(calendar, year) ?? saved.harvest)
      : saved.harvest,
    exported: receipts.length ? undefined : saved.exported,
    closed: false,
  };
}

export function carryFood(
  calendar: WorldCalendar,
  saved: FoodCheckpoint,
  today: number,
) {
  // The month-end job has already assessed the final day's meals.
  if (saved.closed && today === saved.day - 1) return saved.amount;
  const row = foodThrough(calendar, saved, today);
  if (!row) return;
  return Math.max(
    0,
    row.amount +
      row.trade.reduce((n, r) => (r.day === today ? n + r.amount : n), 0),
  );
}

// Only actual staple deliveries extend local capacity. A one-off correction
// to the amount in storage cannot create lasting capacity. Require enough
// food in hand for the next month as well, including any harvest due then.
export type FoodFlow = { day: number; amount: number };
export function growthSpace(
  day: number,
  residents: number,
  opening: number,
  food: number,
  next: number,
  following: number,
  flows: FoodFlow[] = [],
) {
  // Snapshot at the opening of the new month. Outstanding loads and
  // arrivals in that new month must not affect a catch-up assessment.
  const month = campaignMonth(day);
  const net = flows.reduce(
    (n, r) =>
      r.day < day && campaignMonth(r.day) >= month - 12 ? n + r.amount : n,
    0,
  );
  const capacity = Math.floor(Math.max(0, food + net) / (following - next));
  const d = new Date(day * 86400000);
  const end = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) / 86400000;
  const days = end - day;
  const before = Math.min(next - day, days);
  const stock = Math.floor((opening + (next < end ? food : 0)) / days);
  return Math.max(
    0,
    Math.min(capacity, stock, before ? Math.floor(opening / before) : stock) -
      residents,
  );
}

export type HarvestInput = {
  orchards?: { policies: OrchardAreas; buyers: number };
  today: number;
  next: number;
  following: number;
  residents?: number;
  fields: LandCapacity["fields"];
  plan: HarvestPlan;
  count?: ReserveCount;
  carried?: number;
  dues?: { taxable?: number; rateSp: number; share?: number; roll?: RentRow[] };
};
export function forecast({
  orchards,
  today,
  next,
  following,
  residents,
  fields,
  plan,
  count,
  carried,
  dues,
}: HarvestInput) {
  const { goods, food: produced } = production(fields, plan);
  const rent = dues
    ? assessRent(goods, dues.taxable, dues.rateSp, dues.share, dues.roll)
    : undefined;
  const staples = produced - (rent?.food ?? 0);
  const fruit =
    orchards && goods.fruit > 0 && residents != null
      ? allocateFruit(
          orchards.policies,
          plan,
          Math.max(0, residents * (following - next) - staples),
          orchards.buyers,
        )
      : undefined;
  const food = staples + (fruit?.food ?? 0);
  const recorded =
    count?.harvest === next && count.day <= today ? count : undefined;
  const opening =
    carried ??
    (recorded
      ? residents != null
        ? Math.max(0, recorded.amount - (today - recorded.day) * residents)
        : recorded.day === today
          ? recorded.amount
          : undefined
      : residents != null
        ? (next - today) * residents
        : undefined);
  // Compare recurring production with the whole interval between harvests.
  // One-time reserves can close a gap without increasing that capacity.
  const supported = Math.floor(food / (following - next));
  const output = {
    today,
    next,
    following,
    plan,
    recorded,
    carried: carried != null,
    opening,
    goods,
    fruit,
    food,
    rent,
    residents,
    supported,
  };
  if (residents == null || opening == null)
    return { ...output, supply: undefined };
  const before = foodBalance(today, next, residents, opening);
  const stored = before.closing + food;
  const year = foodBalance(next, following, residents, stored);
  const first = before.first ?? year.first;
  return {
    ...output,
    supply: {
      before,
      leaving:
        first != null
          ? firstDepartures(
              first,
              residents,
              today,
              opening,
              next,
              food,
              following,
            )
          : 0,
      bufferDays: residents
        ? Math.floor(before.closing / residents)
        : undefined,
      stored,
      year,
      first,
      shortfall: before.missing + year.missing,
      surplus: availableForExport(stored, year.need, 0),
      coverage: residents ? Math.floor(stored / residents) : undefined,
    },
  };
}
export type ReserveDelivery = {
  shipment: string;
  offset: number;
  units: number;
  start: number;
  months: number;
  paused?: boolean;
};
// Distribute whole units across all twelve months of the order. Each supplier
// continues where the previous one left off, even though lots can pause separately.
export function creditedReserve(r: ReserveDelivery, months = r.months) {
  const prefix = (units: number) =>
    Math.floor(units / 12) * months + Math.min(units % 12, months);
  return prefix(r.offset + r.units) - prefix(r.offset);
}
export function reserveInstallment(r: ReserveDelivery, month: number) {
  if (r.paused || month < r.start || r.months >= 12) return 0;
  return creditedReserve(r, r.months + 1) - creditedReserve(r);
}
export type FoodReport = {
  reserveAdded?: number;
  date: string;
  residents: number;
  missing: number;
  departures: number;
  growth: number;
  paid: number;
  bonus: number;
  skipped?: string;
  delivered: number;
  closing: number;
};
export type HarvestForecast = ReturnType<typeof forecast> & {
  lastMonth?: FoodReport;
  growthRoom?: number;
  deliveredThisMonth?: number;
  reserveDue?: number;
  reserveRemaining?: number;
  exported?: number;
  cropYear?: number;
  annualBasisPoints: number;
  attraction?: {
    gp: number;
    months: number;
    remaining: number;
    authorized?: boolean;
  };
  date: string;
  harvestDate: string;
  followingDate: string;
  shortageDate?: string;
  recordedDate?: string;
};
