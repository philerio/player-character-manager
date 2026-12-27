import {
  crewSize,
  defaultWorkRates,
  remainingWork,
  workDuration,
  type MapWork,
  type Project,
  type WorkRates,
  type WorkTimer,
} from "../shared/land";
import { readWorldCalendar } from "./worldCalendar";

// The immutable log contains the schedule. Compute the effective state at
// read time so a sleeping server cannot hold a crew or duplicate a decision.
// The legacy view includes manual reviews. Apply this filter everywhere
// soldiers or labor are reserved, using the same instant as the property.
export const reservedCrews = (now: string) =>
  `SELECT territory_id,cell_key,data FROM geo_land_crews WHERE character_id=?1
   AND json_extract(data,'$.status')='active'
   AND (json_extract(data,'$.timer.due') IS NULL OR json_extract(data,'$.timer.due')>
     min(${now},coalesce((SELECT held_ms FROM geo_paused_holdings q WHERE q.territory_id=geo_land_crews.territory_id),${now})))`;

export const dueForReview = `(json_extract(l.data,'$.status')='active'
 AND json_extract(l.data,'$.timer.due')<=?6)`;

export function workAtTime(
  p: Pick<MapWork, "progress" | "status"> & {
    timer?: WorkTimer;
    readyAt?: number;
  },
  now: number,
) {
  const t = p.timer;
  if (p.status !== "active" || !t?.due) return;
  if (now >= t.due) {
    p.status = "review";
    p.progress = 100;
    p.readyAt = t.due;
  } else {
    p.progress = Math.min(
      99,
      Math.floor(((t.total - remainingWork(t, now)) * 100) / t.total),
    );
  }
}

// Reschedule only the outstanding portion. A DM correction is the one
// operation that deliberately replaces earned work with a percentage.
export function scheduleWork(
  p: Project,
  now: number,
  budget = p.timer?.total,
  correct = false,
) {
  if (!budget) return;
  const old = p.timer;
  const remaining =
    !old || correct
      ? Math.round((budget * (100 - p.progress)) / 100)
      : Math.round(budget * (remainingWork(old, now) / old.total));
  p.timer = { total: budget, remaining: Math.max(0, remaining), since: now };
  if (p.status === "active") {
    p.timer.remaining = Math.max(1, remaining);
    p.timer.due =
      now + workDuration(p.timer.remaining, crewSize(p.workers, p.allocations));
  }
}

export const rateFilter =
  "character_id IS NULL AND json_type(data,'$.workRates')='object'";
export const oddsFilter =
  "character_id IS NULL AND json_type(data,'$.workRates') IS NULL";
export async function workRates(db: D1Database) {
  const row = await db
    .prepare(
      `SELECT id,data FROM geo_land_settings WHERE ${rateFilter} ORDER BY id DESC LIMIT 1`,
    )
    .first<{ id: number; data: string }>();
  const saved = row ? JSON.parse(row.data).workRates : {};
  // Never include ore chances or other referee settings in the price of work.
  const rates = { ...defaultWorkRates };
  for (const kind of Object.keys(rates) as (keyof WorkRates)[])
    if (Number.isSafeInteger(saved[kind]) && saved[kind] > 0)
      rates[kind] = saved[kind];
  return { rates, rateVersion: row?.id ?? 0 };
}

export async function projectCalendar(db: D1Database) {
  const {
    calendar: { months, zone, era, startYear, epochYear },
  } = await readWorldCalendar(db);
  return { months, zone, era, startYear, epochYear };
}
