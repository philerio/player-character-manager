import { it, expect } from "vitest";
import {
  enteredMinute,
  eventOccurrence,
  zonedMinute,
} from "../shared/eventTiming";
import { deadlineLabel, campaignZone } from "../shared/worldClock";
import { timeFields, planTime } from "../src/components/EventTiming";

it("enters events in Eastern time, rejects nonexistent minutes and keeps local times through DST", () => {
  const form = {
    ...timeFields(),
    time: "2028-03-11T08:00",
    unit: "day" as const,
  };
  const t = planTime(form)!;
  expect(t.zone).toBe(campaignZone);
  expect(t.firstMs).toBe(Date.parse("2028-03-11T13:00Z"));
  expect(eventOccurrence(t, 1)).toBe(Date.parse("2028-03-12T12:00Z"));
  expect(planTime({ ...form, time: "2028-03-12T02:15" })).toBeUndefined();
  expect(planTime({ ...form, time: "2027-02-29T08:00" })).toBeUndefined();
  expect(planTime({ ...form, time: "2028-02-29T08:00" })).toBeDefined();
});
it("preserves the saved time zone, seconds and exact repeated minute when editing a series", () => {
  const instant = Date.parse("2028-11-05T06:30:24.123Z");
  const minute = zonedMinute(instant, campaignZone);
  expect(minute).toBe("2028-11-05T01:30");
  expect(enteredMinute(minute, campaignZone)).toBe(
    Date.parse("2028-11-05T05:30Z"),
  );
  for (const zone of [
    campaignZone,
    "UTC",
    "Europe/Berlin",
    "Pacific/Honolulu",
  ]) {
    const saved = {
      firstMs: instant,
      zone,
      repeat: { unit: "week" as const, every: 3, end: "2029-01-01" },
    };
    expect(planTime(timeFields(saved))).toEqual(saved);
  }
});
it("shows one Eastern and in-world deadline on both sides of midnight", () => {
  const c = {
    zone: campaignZone,
    months: Array.from({ length: 12 }, (_, i) => "Month " + (i + 1)),
    epochYear: 2026,
    startYear: 131,
    era: "2E",
  };
  const midnight = Date.parse("2028-03-01T05:00:00Z");
  expect(deadlineLabel(c, midnight - 1)).toMatch(
    /^Month 2 29, 2E 133 · Feb 29, 2028.*ET$/,
  );
  expect(deadlineLabel(c, midnight)).toMatch(
    /^Month 3 1, 2E 133 · Mar 1, 2028.*ET$/,
  );
  expect(deadlineLabel(undefined, midnight - 1)).toMatch(/^Feb 29, 2028.*ET$/);
});
