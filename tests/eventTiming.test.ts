import { it, expect } from "vitest";
import {
  eventOccurrence,
  validTiming,
  type EventTiming,
} from "../shared/eventTiming";
const timing = (
  when: string,
  unit: "day" | "week" | "month" | "year",
  every = 1,
): EventTiming => ({
  firstMs: Date.parse(when),
  zone: "America/New_York",
  repeat: { unit, every },
});
it("06.3a keeps the original month day and honors an inclusive local end", () => {
  const t = timing("2028-01-31T18:00:00Z", "month");
  t.repeat!.end = "2028-03-31";
  expect(eventOccurrence(t, 1)).toBe(Date.parse("2028-02-29T18:00Z"));
  expect(eventOccurrence(t, 2)).toBe(Date.parse("2028-03-31T17:00Z"));
  expect(eventOccurrence(t, 3)).toBeNull();
  const leap = timing("2028-02-29T12:00Z", "year");
  expect(eventOccurrence(leap, 1)).toBe(Date.parse("2029-02-28T12:00Z"));
  expect(eventOccurrence(leap, 4)).toBe(Date.parse("2032-02-29T12:00Z"));
});
it("06.3a skips no days and delivers once across daylight saving changes", () => {
  const gap = timing("2026-03-07T07:30Z", "day");
  expect(eventOccurrence(gap, 1)).toBe(Date.parse("2026-03-08T07:30Z"));
  expect(eventOccurrence(gap, 2)).toBe(Date.parse("2026-03-09T06:30Z"));
  const fold = timing("2026-10-31T05:30Z", "day");
  expect(eventOccurrence(fold, 1)).toBe(Date.parse("2026-11-01T05:30Z"));
  expect(eventOccurrence(fold, 2)).toBe(Date.parse("2026-11-02T06:30Z"));
  expect(eventOccurrence(timing("2026-03-01T12:00Z", "week", 2), 1)).toBe(
    Date.parse("2026-03-15T11:00Z"),
  );
});
it("06.3a rejects invalid dates, zones and intervals", () => {
  const t = timing("2026-10-31T05:30Z", "day");
  expect(validTiming(t)).toBe(true);
  expect(validTiming({ ...t, zone: "Invalid/Region" })).toBe(false);
  expect(validTiming({ ...t, repeat: { unit: "day", every: 0 } })).toBe(false);
  for (const end of ["2026-10-30", "2026-11-31"])
    expect(validTiming({ ...t, repeat: { ...t.repeat!, end } })).toBe(false);
  expect(eventOccurrence({ ...t, repeat: undefined }, 1)).toBeNull();
});
