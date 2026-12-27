import type {
  CalendarSnapshot,
  Holiday,
  WorldCalendar,
} from "../shared/worldClock";
import { campaignZone, worldMoment } from "../shared/worldClock";
import { ApiError } from "./errors";

const text = (s: unknown) => typeof s === "string" && s.trim().length > 0;
const names = (value: unknown, count: number) =>
  Array.isArray(value) && value.length === count && value.every(text);
const inRange = (n: number, min: number, max: number) =>
  Number.isInteger(n) && n >= min && n <= max;
function validHoliday(h: Holiday) {
  if (
    !h ||
    !text(h.title) ||
    !text(h.description) ||
    !inRange(h.month, 1, 12) ||
    (h.place !== undefined && !text(h.place)) ||
    (h.harvest !== undefined && typeof h.harvest !== "boolean") ||
    (h.days !== undefined && !inRange(h.days, 1, 31))
  )
    return false;
  return "day" in h
    ? inRange(h.day, 1, new Date(Date.UTC(2000, h.month, 0)).getUTCDate())
    : inRange(h.ordinal, 1, 5) && inRange(h.weekday, 1, 7);
}

export function parseCalendar(raw: string): WorldCalendar {
  const invalid = new ApiError(
    503,
    "The campaign calendar configuration is unavailable.",
  );
  let c: WorldCalendar;
  try {
    c = JSON.parse(raw);
  } catch {
    throw invalid;
  }
  if (
    c?.version !== 1 ||
    c.zone !== campaignZone ||
    !text(c.era) ||
    !inRange(c.epochYear, 1000, 9999) ||
    !inRange(c.startYear, 1, c.epochYear - 999) ||
    !names(c.months, 12) ||
    !names(c.weekdays, 7) ||
    !Array.isArray(c.holidays) ||
    !c.holidays.every(validHoliday) ||
    typeof c.newMoon !== "string" ||
    !/^\d{4}-\d\d-\d\d$/.test(c.newMoon) ||
    !Number.isFinite(Date.parse(c.newMoon)) ||
    new Date(c.newMoon).toISOString().slice(0, 10) !== c.newMoon
  )
    throw invalid;
  return c;
}

// This setting is the entire public calendar. Never merge the general
// settings map, DM reminders, scheduled events or raw imported notes here.
export async function readWorldCalendar(
  db: D1Database,
): Promise<CalendarSnapshot> {
  const row = await db
    .prepare("SELECT value FROM settings WHERE key='world.calendar'")
    .first<{ value: string }>();
  if (!row) throw new ApiError(503, "The campaign calendar is not configured.");
  const c = parseCalendar(row.value);
  const calendar: WorldCalendar = {
    version: c.version,
    zone: c.zone,
    era: c.era,
    startYear: c.startYear,
    epochYear: c.epochYear,
    newMoon: c.newMoon,
    months: c.months,
    weekdays: c.weekdays,
    holidays: c.holidays.map((h) => ({
      title: h.title,
      description: h.description,
      month: h.month,
      ...(h.days ? { days: h.days } : {}),
      ...(h.harvest ? { harvest: true } : {}),
      ...(h.place ? { place: h.place } : {}),
      ...("day" in h
        ? { day: h.day }
        : { ordinal: h.ordinal, weekday: h.weekday }),
    })),
  };
  const asOf = Date.now();
  return { calendar, asOf, today: worldMoment(calendar, asOf) };
}
