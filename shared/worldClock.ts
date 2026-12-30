// Version 1 follows Gregorian civil dates, including February 29. The
// campaign epoch is January 1. Civil day numbers are independent of DST.
export const campaignZone = "America/New_York";

export type Holiday = {
  title: string;
  description: string;
  month: number;
  place?: string;
  harvest?: boolean;
  days?: number;
} & ({ day: number } | { ordinal: number; weekday: number });

export type WorldCalendar = {
  version: 1;
  zone: string;
  era: string;
  epochYear: number;
  startYear: number;
  newMoon: string;
  months: string[];
  weekdays: string[];
  holidays: Holiday[];
};

export type CalendarSnapshot = {
  calendar: WorldCalendar;
  asOf: number;
  today: WorldMoment;
};

export type WorldMoment = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
};

let formatter: Intl.DateTimeFormat | undefined;
let zone: string | undefined;

// Read the same instant in the campaign's zone on every device. Never use
// session, training or order timeouts as an in-world year or day counter.
export function worldMoment(
  c: Pick<WorldCalendar, "zone" | "epochYear" | "startYear">,
  ms: number,
): WorldMoment {
  const real = civilMoment(c.zone, ms);
  return { ...real, year: real.year - c.epochYear + c.startYear };
}
function civilMoment(timeZone: string, ms: number): WorldMoment {
  if (!formatter || timeZone !== zone) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      hourCycle: "h23",
    });
    zone = timeZone;
  }
  const { year, month, day, hour, minute } = Object.fromEntries(
    formatter.formatToParts(ms).map((p) => [p.type, Number(p.value)]),
  );
  return { year, month, day, hour, minute };
}

export const civilDayMs = 86400000;

// Civil YYYY-MM-DD in the campaign zone. UTC dates roll forward in the
// Eastern evening, so finance and due dates must not use toISOString().
export function campaignDay(
  at: number | Date = Date.now(),
  timeZone: string = campaignZone,
): string {
  const ms = at instanceof Date ? at.getTime() : at;
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    })
      .formatToParts(ms)
      .map((part) => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function nextCivilDay(day: string): string {
  return new Date(Date.parse(day + "T00:00:00Z") + civilDayMs)
    .toISOString()
    .slice(0, 10);
}
type DateCalendar = Pick<
  WorldCalendar,
  "zone" | "epochYear" | "startYear" | "months" | "era"
>;
let realDate: Intl.DateTimeFormat | undefined;
// Even when the calendar has not loaded, do not fall back to the device zone.
export function deadlineLabel(c: DateCalendar | undefined, at: number) {
  if (!Number.isFinite(at) || !Number.isFinite(new Date(at).getTime()))
    return "Date unavailable";
  realDate ??= new Intl.DateTimeFormat("en-US", {
    timeZone: campaignZone,
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  const real = realDate.format(at) + " ET";
  if (!c) return real;
  const d = worldMoment(c, at);
  return (
    c.months[d.month - 1] +
    " " +
    d.day +
    ", " +
    c.era +
    " " +
    d.year +
    " · " +
    real
  );
}
// A real date on the shared calendar, with no implicit host time zone.
export function calendarDay(c: WorldCalendar, value: string) {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\d$/.test(value)) return;
  const ms = Date.parse(value);
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== value)
    return;
  const index = ms / civilDayMs;
  const d = dateAt(c, index);
  if (d.year < 1) return;
  return {
    index,
    label: c.months[d.month - 1] + " " + d.day + ", " + c.era + " " + d.year,
  };
}
export function ordinalDay(
  c: WorldCalendar,
  year: number,
  month: number,
  day: number,
) {
  return (
    Date.UTC(year - c.startYear + c.epochYear, month - 1, day) / civilDayMs
  );
}
export function dateAt(c: WorldCalendar, index: number) {
  const d = new Date(index * civilDayMs);
  return {
    year: d.getUTCFullYear() - c.epochYear + c.startYear,
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
  };
}
export function dayOfWeek(index: number) {
  // 1970-01-01 was Thursday. Morndas is weekday 1.
  return ((((index + 3) % 7) + 7) % 7) + 1;
}
export function moonIndex(c: WorldCalendar, index: number) {
  const days = index - Date.parse(c.newMoon) / civilDayMs;
  return ((days % 8) + 8) % 8;
}

// Resolve midnight by comparing civil dates. Adding a fixed 24 hours
// across a daylight saving transition would release a PC at the wrong hour.
export function startOfWorldDay(c: Pick<WorldCalendar, "zone">, index: number) {
  if (!Number.isSafeInteger(index))
    throw new RangeError("Invalid campaign day");
  let low = (index - 1) * civilDayMs,
    high = (index + 1) * civilDayMs;
  while (high - low > 1) {
    const mid = Math.floor((low + high) / 2);
    const { year, month, day } = civilMoment(c.zone, mid);
    if (Date.UTC(year, month - 1, day) / civilDayMs < index) low = mid;
    else high = mid;
  }
  return high;
}

export function holidaysFor(c: WorldCalendar, year: number) {
  return c.holidays
    .map((holiday) => {
      const start = ordinalDay(c, year, holiday.month, 1);
      const offset =
        "day" in holiday
          ? holiday.day - 1
          : (holiday.ordinal - 1) * 7 +
            ((holiday.weekday - dayOfWeek(start) + 7) % 7);
      const first = start + offset;
      return { holiday, first, last: first + (holiday.days ?? 1) - 1 };
    })
    .filter(({ first, holiday }) => dateAt(c, first).month === holiday.month)
    .sort((a, b) => a.first - b.first);
}
