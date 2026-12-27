export const eventUnits = ["day", "week", "month", "year"] as const;
export type EventRepeat = {
  unit: (typeof eventUnits)[number];
  every: number;
  end?: string;
};
export type EventTiming = {
  firstMs: number;
  zone: string;
  repeat?: EventRepeat;
};
export type EventPlan = { timing: EventTiming; choices?: string[] };
export type ScheduledContent = {
  title: string;
  choices?: string[];
  outcomes: {
    characterId: string;
    outcome: string;
    fee: import("./rulings").RulingFee | null;
  }[];
};
export type UpcomingEvent = {
  id: string;
  version: number;
  characterId: string;
  playerId: string;
  title: string;
  dueMs: number;
  timing: EventTiming;
  kind: "question" | "outcome";
  blocked: boolean;
  recipients?: number;
  preview?: {
    content?: ScheduledContent;
    body: string;
    choices?: string[];
    others?: { name: string; body: string }[];
  };
};
export type EventChange = { id: string; expectedVersion: number } & (
  | { operation: "edit"; content: ScheduledContent; commandId: string }
  | { operation: "cancel" | "now" }
  | { operation: "reschedule"; timing: EventTiming }
);
export function repeatLabel(t: EventTiming) {
  const r = t.repeat;
  return r
    ? "Every " +
        (r.every === 1 ? r.unit : r.every + " " + r.unit + "s") +
        (r.end ? " through " + r.end : "") +
        " · " +
        t.zone
    : "Once";
}

function localClock(zone: string) {
  const format = new Intl.DateTimeFormat("en-GB", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  return (ms: number) => {
    const parts = Object.fromEntries(
      format.formatToParts(ms).map((p) => [p.type, Number(p.value)]),
    );
    return Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
      parts.second,
      ms % 1000,
    );
  };
}

export function zonedMinute(ms: number, zone: string) {
  return new Date(localClock(zone)(ms)).toISOString().slice(0, 16);
}

/** Resolve a datetime-local entry independently of the current browser.
 * Reject skipped minutes. Retain an unchanged saved instant in a repeated hour. */
export function enteredMinute(value: string, zone: string, saved?: number) {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value)) return;
  const target = Date.parse(value + "Z");
  if (
    !Number.isFinite(target) ||
    new Date(target).toISOString().slice(0, 16) !== value
  )
    return;
  const wall = localClock(zone);
  if (saved !== undefined && Math.floor(wall(saved) / 60000) * 60000 === target)
    return saved;
  return resolveWall(target, wall, false);
}

export function validTiming(t: EventTiming) {
  if (
    !t ||
    !Number.isSafeInteger(t.firstMs) ||
    t.firstMs <= 0 ||
    t.firstMs > 253402214399999 ||
    typeof t.zone !== "string" ||
    !t.zone ||
    t.zone.length > 100
  )
    return false;
  try {
    const first = new Date(localClock(t.zone)(t.firstMs))
      .toISOString()
      .slice(0, 10);
    const r = t.repeat;
    if (r === undefined) return true;
    return (
      !!r &&
      eventUnits.includes(r.unit) &&
      Number.isSafeInteger(r.every) &&
      r.every > 0 &&
      (r.end === undefined ||
        (typeof r.end === "string" &&
          /^\d{4}-\d{2}-\d{2}$/.test(r.end) &&
          r.end >= first &&
          new Date(r.end).toISOString().slice(0, 10) === r.end))
    );
  } catch {
    return false;
  }
}

// Calculate from the original wall clock every time. February must not turn
// a January 31 series into a permanent 28th-of-the-month series.
export function eventOccurrence(
  t: EventTiming,
  position: number,
): number | null {
  if (!position) return t.firstMs;
  const r = t.repeat;
  if (!r) return null;
  const wall = localClock(t.zone);
  const date = new Date(wall(t.firstMs));
  const n = r.every * position;
  if (r.unit === "week" || r.unit === "day")
    date.setUTCDate(date.getUTCDate() + n * (r.unit === "week" ? 7 : 1));
  else {
    const day = date.getUTCDate();
    date.setUTCMonth(date.getUTCMonth() + n * (r.unit === "year" ? 12 : 1), 1);
    const last = new Date(
      Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0),
    ).getUTCDate();
    date.setUTCDate(Math.min(day, last));
  }
  const target = date.getTime();
  if (
    !Number.isFinite(target) ||
    date.getUTCFullYear() > 9999 ||
    (r.end && date.toISOString().slice(0, 10) > r.end)
  )
    return null;
  return resolveWall(target, wall, true) ?? null;
}

function resolveWall(
  target: number,
  wall: (ms: number) => number,
  advanceGap: boolean,
) {
  // At a repeated hour use the earlier instant. At a skipped hour move
  // forward by the gap for this occurrence only.
  const candidates = [-36, 36]
    .map((hours) => {
      const sample = target + hours * 3600000;
      return target + sample - wall(sample);
    })
    .sort((a, b) => a - b);
  return (
    candidates.find((ms) => wall(ms) === target) ??
    (advanceGap ? candidates[1] : undefined)
  );
}
