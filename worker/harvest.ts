import type { RentOrder } from "../shared/rent";
import {
  forecast,
  nextCropYear,
  productiveFields,
  carryFood,
  growthSpace,
  foodBalance,
  foodThrough,
  type FoodFlow,
  type FoodReport,
  type ReserveDelivery,
  creditedReserve,
  reserveInstallment,
  campaignMonth,
  type AttractionOrder,
  type FoodCheckpoint,
  harvestLabel,
  harvestWindow,
  maxReserve,
  usualPlan,
  type ForecastOrder,
  type HarvestPlan,
  type ReserveCount,
} from "../shared/harvest";
import type { HoldingRecord } from "../shared/holding";
import { civilDayMs, type WorldCalendar } from "../shared/worldClock";
import { ApiError } from "./errors";
import { shiftTerms } from "./tradeBook";
import { parseCalendar, readWorldCalendar } from "./worldCalendar";

export type Settings = HarvestPlan & {
  share?: number;
  count?: ReserveCount;
  attraction?: {
    gp: number;
    months: number;
    start: number;
    authorized?: boolean;
    paid?: number;
  };
};
export type HouseholdRecord = {
  day?: number;
  active?: boolean;
  owner?: FoodCheckpoint;
  dm?: FoodCheckpoint;
  flows?: FoodFlow[];
  reserves?: ReserveDelivery[];
  lastMonth?: FoodReport;
  accounts?: import("../shared/holdingAccounts").AccountState;
  rentSnapshot?: {
    day: number;
    delivery: import("../shared/rent").Rent["delivery"];
  };
};
export const foodKey =
  "'jobs.household.'||json_array(t.character_id,t.id,l.hex_id)";

// This lookup stays in the holding's existing snapshot. A change of owner
// or a relink to another hex cannot reveal the former owner's forecast.
export const forecastColumns = `
  (SELECT value FROM settings WHERE key='world.calendar') AS calendar,
  (SELECT value FROM settings WHERE key=${foodKey}) AS food_checkpoint,
  (SELECT s.data FROM geo_land_settings s WHERE s.character_id=t.character_id
    AND s.force_id=json_array('forecast',t.id,l.hex_id) ORDER BY s.id DESC LIMIT 1) AS farm_plan`;

// Ignore the interval spent setting up the holding. Rebase the estimate to
// today's calendar without gathering harvests or consuming reserves in between.
function rebase(
  calendar: WorldCalendar,
  at: number,
  held: number,
  plan: Settings,
  stored: HouseholdRecord,
) {
  const then = harvestWindow(calendar, Math.min(held, at));
  const now = harvestWindow(calendar, at);
  if (!then || !now) return;
  if (plan.attraction)
    plan.attraction.start +=
      campaignMonth(now.today + (plan.attraction.authorized ? 1 : 0)) -
      campaignMonth(then.today + (plan.attraction.authorized ? 1 : 0));
  // A count superseded by a harvest before the pause must stay expired.
  // A DM can also enter a new count while the holding is on hold.
  if (plan.count && plan.count.harvest >= then.next) {
    const elapsed = Math.max(0, then.today - plan.count.day);
    plan.count = { ...plan.count, day: now.today - elapsed, harvest: now.next };
  }
  const wait = now.today - then.today;
  for (const r of stored.reserves ?? [])
    r.start += campaignMonth(now.today) - campaignMonth(then.today);
  for (const flow of stored.flows ?? []) flow.day += wait;
  for (const previous of [stored.owner, stored.dm]) {
    if (!previous) continue;
    previous.missing =
      foodThrough(calendar, previous, then.today)?.missing ?? previous.missing;
    previous.amount =
      carryFood(calendar, previous, then.today) ?? previous.amount;
    previous.closed = false;
    delete previous.trade;
    previous.day = now.today;
    previous.harvest = now.next;
  }
}
export async function resumeEstimates(
  db: D1Database,
  pc: string,
  territory: string,
  hex: string,
  actor: string,
  held: number,
  at: number,
) {
  const key = JSON.stringify(["forecast", territory, hex]);
  const food = "jobs.household." + JSON.stringify([pc, territory, hex]);
  const [planRow, snapshot] = await Promise.all([
    db
      .prepare(
        "SELECT data FROM geo_land_settings WHERE character_id=? AND force_id=? ORDER BY id DESC LIMIT 1",
      )
      .bind(pc, key)
      .first<{ data: string }>(),
    db
      .prepare("SELECT value FROM settings WHERE key=?")
      .bind(food)
      .first<{ value: string }>(),
  ]);
  const statements: D1PreparedStatement[] = [];
  const { calendar } = await readWorldCalendar(db);
  const first = nextCropYear(calendar, held);
  const current = nextCropYear(calendar, at);
  // Preserve original confirmation dates and skip paused harvests.
  if (first != null && current != null && current > first)
    statements.push(
      shiftTerms(db, pc, actor, territory, first, current),
      db
        .prepare(
          `INSERT INTO geo_land_log(project,character_id,territory_id,hex_id,cell_key,actor_id,operation,data,private_data)
      SELECT project,character_id,territory_id,hex_id,cell_key,?1,'activate',
        json_set(data,'$.firstCropYear',json_extract(data,'$.firstCropYear')+?2),private_data
      FROM geo_land_current WHERE territory_id=?3 AND hex_id=?4
        AND json_extract(data,'$.status')='done' AND json_extract(data,'$.kind')='orchard'
        AND json_extract(data,'$.firstCropYear')>?5`,
        )
        .bind(actor, current - first, territory, hex, first - 2),
    );
  if (!planRow && !snapshot) return statements;
  const plan = planRow ? JSON.parse(planRow.data) : { ...usualPlan };
  const stored = snapshot ? JSON.parse(snapshot.value) : {};
  rebase(calendar, at, held, plan, stored);
  delete stored.rentSnapshot;
  stored.day = 0;
  if (planRow)
    statements.push(
      db
        .prepare(
          "INSERT INTO geo_land_settings(character_id,force_id,actor_id,data) VALUES(?,?,?,?)",
        )
        .bind(pc, key, actor, JSON.stringify(plan)),
    );
  if (snapshot)
    statements.push(
      db
        .prepare("UPDATE settings SET value=? WHERE key=?")
        .bind(JSON.stringify(stored), food),
    );
  return statements;
}
export function holdingForecast(
  record: HoldingRecord,
  raw: string | null,
  saved: string | null,
  at: number,
  annualBasisPoints: number,
  snapshot?: string | null,
) {
  if (!raw || !record.capacity) return;
  // An incomplete calendar must not block the rest of the register.
  let calendar: WorldCalendar;
  try {
    calendar = parseCalendar(raw);
  } catch (error) {
    if (error instanceof ApiError) return;
    throw error;
  }
  const window = harvestWindow(calendar, at);
  if (!window) return;
  const settings: Settings = saved
    ? { ...usualPlan, ...JSON.parse(saved) }
    : { ...usualPlan };
  const stored: HouseholdRecord = snapshot ? JSON.parse(snapshot) : {};
  if (record.heldAt != null)
    rebase(calendar, at, record.heldAt, settings, stored);
  const { soil, help, count, attraction } = settings;
  const elapsed = attraction
    ? attraction.authorized
      ? (attraction.paid ?? 0)
      : campaignMonth(window.today) - attraction.start
    : 0;
  // Never use private map totals or taxable headcounts to estimate demand.
  const residents = record.review
    ? record.review.current
    : record.workforce?.residents;
  const previous = record.review ? stored.dm : stored.owner;
  const cropYear = nextCropYear(calendar, Math.min(at, record.heldAt ?? at));
  if (cropYear == null) return;
  const { fields, policies } = productiveFields(record.capacity, cropYear);
  const f = forecast({
    ...window,
    residents,
    fields,
    orchards: { policies, buyers: 0 },
    dues: {
      taxable: record.workforce?.taxable,
      rateSp: record.taxRateSp ?? 0,
      share: settings.share,
      roll: record.rentRoll,
    },
    plan: { soil, help },
    count,
    carried: previous ? carryFood(calendar, previous, window.today) : undefined,
  });
  // Project the same month-end decision as the job. The supply planner
  // may also include quotes and cargo which have not arrived yet.
  function projectedRoom() {
    if (f.residents == null || f.opening == null) return;
    const date = new Date(f.today * civilDayMs);
    const end =
      Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1) / civilDayMs;
    const nextWindow = harvestWindow(calendar, end * civilDayMs + 12 * 3600000);
    if (!nextWindow) return;
    const current = previous && foodThrough(calendar, previous, f.today);
    const start = previous?.closed && previous.day === end ? end : f.today;
    const remaining = foodBalance(start, end, f.residents, f.opening, [
      { day: f.next, amount: Math.max(0, f.food - (current?.exported ?? 0)) },
    ]);
    if (current?.missing || remaining.missing) return 0;
    return growthSpace(
      end,
      f.residents,
      remaining.closing,
      f.food,
      nextWindow.next,
      nextWindow.following,
      stored.flows,
    );
  }
  const label = (day: number) => harvestLabel(calendar, day);
  const deliveries = stored.reserves?.filter((r) => !r.paused) ?? [];
  const upcoming = campaignMonth(
    f.today + (stored.lastMonth?.date === label(f.today) ? 1 : 0),
  );
  return {
    ...f,
    reserveDue: deliveries.reduce(
      (n, r) => n + reserveInstallment(r, upcoming),
      0,
    ),
    reserveRemaining: deliveries.reduce(
      (n, r) => n + r.units - creditedReserve(r),
      0,
    ),
    exported: previous?.harvest === window.next ? previous.exported : undefined,
    cropYear,
    annualBasisPoints,
    lastMonth: stored.lastMonth,
    deliveredThisMonth: (stored.flows ?? []).reduce(
      (n, r) =>
        r.amount > 0 &&
        r.day <= f.today &&
        campaignMonth(r.day) === campaignMonth(f.today)
          ? n + r.amount
          : n,
      0,
    ),
    growthRoom: projectedRoom(),
    attraction:
      attraction && elapsed >= 0 && elapsed < attraction.months
        ? {
            gp: attraction.gp,
            months: attraction.months,
            remaining: attraction.months - elapsed,
            ...(attraction.authorized ? { authorized: true } : {}),
          }
        : undefined,
    date: label(window.today),
    harvestDate: label(window.next),
    followingDate: label(window.following),
    shortageDate: f.supply?.first != null ? label(f.supply.first) : undefined,
    recordedDate: f.recorded ? label(f.recorded.day) : undefined,
  };
}

export async function saveForecast(
  db: D1Database,
  characterId: string,
  actor: string,
  territoryId: string,
  hexId: string,
  o: ForecastOrder | AttractionOrder | RentOrder,
) {
  if (
    o.op === "forecast" &&
    ((o.soil !== "common" && o.soil !== "rich") ||
      !["none", "clerical", "druidic"].includes(o.help) ||
      (o.reserves != null &&
        (!Number.isSafeInteger(o.reserves) ||
          o.reserves < 0 ||
          o.reserves > maxReserve)))
  )
    throw new ApiError(
      400,
      "Choose one soil type, one form of help and a nonnegative whole reserve count.",
    );
  const { calendar, asOf } = await readWorldCalendar(db);
  const window = harvestWindow(calendar, asOf);
  if (!window || o.today !== window.today || o.harvest !== window.next)
    throw new ApiError(
      409,
      "The forecast date changed. Refresh the holding before saving.",
    );
  if (
    o.op === "attract" &&
    o.budget !== null &&
    (!o.budget ||
      !Number.isSafeInteger(o.budget.gp) ||
      o.budget.gp <= 0 ||
      !Number.isSafeInteger(o.budget.months) ||
      o.budget.months <= 0 ||
      !Number.isSafeInteger(o.budget.gp * o.budget.months))
  )
    throw new ApiError(400, "Enter positive whole gold pieces and months.");
  if (
    o.op === "attract" &&
    o.authorize !== undefined &&
    typeof o.authorize !== "boolean"
  )
    throw new ApiError(400, "Confirm the monthly treasury budget.");
  if (
    o.op === "rent" &&
    (!Number.isInteger(o.share) || o.share < 0 || o.share > 10)
  )
    throw new ApiError(400, "Choose a whole farm share from 0% to 10%.");
  const food =
    "jobs.household." + JSON.stringify([characterId, territoryId, hexId]);
  const changes: D1PreparedStatement[] = [];
  if (o.op === "attract" && o.budget) {
    const current = await db
      .prepare(
        "SELECT data FROM geo_land_settings WHERE character_id=? AND force_id=json_array('forecast',?,?) ORDER BY id DESC LIMIT 1",
      )
      .bind(characterId, territoryId, hexId)
      .first<{ data: string }>();
    const plan: Settings["attraction"] =
      current && JSON.parse(current.data).attraction;
    if (plan?.authorized && (plan.paid ?? 0) < plan.months)
      throw new ApiError(
        409,
        "Stop the active settler order before replacing it.",
      );
  }
  if (o.op === "forecast" && o.reserves !== undefined) {
    const prior = await db
      .prepare(
        `SELECT value, EXISTS(SELECT 1 FROM geo_paused_holdings WHERE territory_id=?) held
      FROM settings WHERE key=?`,
      )
      .bind(territoryId, food)
      .first<{ value: string; held: number }>();
    if (prior) {
      const stored: HouseholdRecord = JSON.parse(prior.value);
      for (const side of ["owner", "dm"] as const) {
        const old = stored[side];
        if (!old) continue;
        if (prior.held) {
          // The new dated count is rebased when the DM activates the holding.
          delete stored[side];
          continue;
        }
        const current = foodThrough(calendar, old, window.today);
        stored[side] = {
          ...old,
          day: window.today,
          harvest: window.next,
          amount: o.reserves ?? (window.next - window.today) * old.residents,
          missing: current?.missing ?? old.missing,
          closed: false,
          trade: current?.trade.filter((r) => r.day > window.today),
          exported: old.harvest === window.next ? old.exported : undefined,
        };
      }
      // Re-read the updated yield at the next rotation without resetting
      // the month's shortages, delivered imports or previous report.
      stored.day = 0;
      changes.push(
        db
          .prepare("UPDATE settings SET value=? WHERE key=?")
          .bind(JSON.stringify(stored), food),
      );
    }
  }
  const patch =
    o.op === "rent"
      ? { share: o.share }
      : o.op === "attract"
        ? {
            attraction:
              o.budget === null
                ? null
                : {
                    gp: o.budget.gp,
                    months: o.budget.months,
                    // Month end is assessed on the last Eastern day. Orders
                    // accepted that day first run the following month.
                    start: campaignMonth(window.today + (o.authorize ? 1 : 0)),
                    authorized: o.authorize === true,
                    paid: 0,
                  },
          }
        : {
            soil: o.soil,
            help: o.help,
            count:
              o.reserves === undefined
                ? undefined
                : o.reserves === null
                  ? null
                  : {
                      day: window.today,
                      amount: o.reserves,
                      harvest: window.next,
                    },
          };
  return [
    db
      .prepare(
        `INSERT INTO geo_land_settings(character_id,force_id,actor_id,data)
       SELECT ?1,?2,?3,json_patch(coalesce((SELECT data FROM geo_land_settings
           WHERE character_id=?1 AND force_id=?2 ORDER BY id DESC LIMIT 1),'{}'),?4)`,
      )
      .bind(
        characterId,
        JSON.stringify(["forecast", territoryId, hexId]),
        actor,
        JSON.stringify(patch),
      ),
    ...changes,
    db
      .prepare(
        "INSERT INTO campaign_clocks(character_id,revision) VALUES(?,1) ON CONFLICT(character_id) DO UPDATE SET revision=revision+1",
      )
      .bind(characterId),
  ];
}
