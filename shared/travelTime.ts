import {
  civilDayMs,
  ordinalDay,
  worldMoment,
  type WorldCalendar,
} from "./worldClock";

export const marchingHours = { start: 8, end: 17 } as const;
const hourMs = 3_600_000;
export const dayEffort = (marchingHours.end - marchingHours.start) * hourMs;
export type Leg = { miles: number; milesPerDay: number };

export function dayNumber(calendar: WorldCalendar, ms: number) {
  const d = worldMoment(calendar, ms);
  return ordinalDay(calendar, d.year, d.month, d.day);
}
// At 12:00 UTC on an Eastern date it is 07:00 or 08:00 locally. Both
// are past the clock change. Never add 24 hours to yesterday's start.
export function opens(calendar: WorldCalendar, day: number) {
  const noon = day * civilDayMs + 12 * hourMs;
  return (
    noon + (marchingHours.start - worldMoment(calendar, noon).hour) * hourMs
  );
}
// A search starting at 08:00 ends at 08:00 on a later campaign date.
// Both endpoints are within marching hours, after any clock transition.
export function afterSearch(
  calendar: WorldCalendar,
  arrival: number,
  days: number,
) {
  const day = dayNumber(calendar, arrival);
  return opens(calendar, day + days) + (arrival - opens(calendar, day));
}
// Waiting for the next start at the origin is not a night on the road.
export function marchingStart(calendar: WorldCalendar, now: number) {
  const today = dayNumber(calendar, now);
  const morning = opens(calendar, today);
  const departure =
    now >= morning + dayEffort
      ? opens(calendar, today + 1)
      : Math.max(now, morning);
  return {
    departure,
    firstDayMs: departure > now ? dayEffort : morning + dayEffort - departure,
  };
}
function used(calendar: WorldCalendar, day: number, at: number) {
  return Math.min(dayEffort, Math.max(0, at - opens(calendar, day)));
}
// Strictly after the supplied instant, so an already recorded sunset cannot
// be charged again on resumption, including on clock-change weekends.
export function nextSunset(calendar: WorldCalendar, at: number) {
  const day = dayNumber(calendar, at);
  const tonight = opens(calendar, day) + dayEffort;
  return at < tonight ? tonight : opens(calendar, day + 1) + dayEffort;
}
export function travelTime(
  calendar: WorldCalendar,
  start: number,
  end: number,
) {
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end))
    throw RangeError("Invalid travel time.");
  if (end <= start) return 0;
  const first = dayNumber(calendar, start),
    last = dayNumber(calendar, end);
  return (
    ((last - first) * dayEffort +
      used(calendar, last, end) -
      used(calendar, first, start)) /
    dayEffort
  );
}
export function arrivalTime(
  calendar: WorldCalendar,
  start: number,
  days: number,
) {
  if (!Number.isSafeInteger(start) || !Number.isFinite(days) || days < 0)
    throw RangeError("Invalid travel interval.");
  if (!days) return start;
  const first = dayNumber(calendar, start);
  // Round once at clock precision. A finish at closing time belongs to
  // the final marching day, even when another leg would start tomorrow.
  const effort =
    used(calendar, first, start) + Math.max(1, Math.round(days * dayEffort));
  if (!Number.isSafeInteger(effort))
    throw RangeError("Travel interval too long.");
  const offset = Math.floor((effort - 1) / dayEffort);
  return opens(calendar, first + offset) + effort - offset * dayEffort;
}
// Recompute from the original distance and departure. Never feed displayed
// miles or the last rounded arrival back into the calculation.
export function travelProgress(legs: readonly Leg[], elapsedDays = 0) {
  if (!Number.isFinite(elapsedDays) || elapsedDays < 0)
    throw RangeError("Invalid elapsed travel.");
  let miles = 0,
    days = 0,
    balance = 0,
    completed = 0,
    covered = 0;
  for (const leg of legs) {
    if (
      !Number.isFinite(leg.miles) ||
      !Number.isFinite(leg.milesPerDay) ||
      leg.miles <= 0 ||
      leg.milesPerDay <= 0
    )
      throw RangeError("Each leg needs a positive distance and daily rate.");
    // Compensated addition preserves small fractions over long routes.
    const before = days,
      delta = leg.miles / leg.milesPerDay - balance;
    days = before + delta;
    balance = days - before - delta;
    miles += leg.miles;
    if (!Number.isFinite(miles) || !Number.isFinite(days))
      throw RangeError("Travel interval too long.");
    if (Math.round(days * dayEffort) <= Math.round(elapsedDays * dayEffort)) {
      covered = miles;
      completed++;
    } else if (elapsedDays > before) {
      covered += Math.min(leg.miles, (elapsedDays - before) * leg.milesPerDay);
    }
  }
  return {
    miles,
    days,
    covered,
    remaining: Math.max(0, miles - covered),
    completed,
  };
}
export function journeyAt(
  calendar: WorldCalendar,
  legs: readonly Leg[],
  start: number,
  asOf: number,
) {
  const result = travelProgress(legs, travelTime(calendar, start, asOf));
  const arrival = arrivalTime(calendar, start, result.days);
  const rests = dayNumber(calendar, arrival) - dayNumber(calendar, start);
  return { ...result, arrival, rests };
}
