import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";
import { campaignMonth, carryFood, harvestWindow } from "../../shared/harvest";
import { holdingForecast } from "../harvest";
import type { HoldingRecord } from "../../shared/holding";
import {
  dateAt,
  dayOfWeek,
  holidaysFor,
  moonIndex,
  ordinalDay,
  startOfWorldDay,
  worldMoment,
  type WorldCalendar,
} from "../../shared/worldClock";

function load() {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(
      "CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);",
    );
    db.exec(readFileSync("worker/migrations/0062_world_calendar.sql", "utf8"));
    return JSON.parse(
      db.prepare("SELECT value FROM settings WHERE key='world.calendar'").get()!
        .value as string,
    ) as WorldCalendar;
  } finally {
    db.close();
  }
}
const c = load();
it("10.5 accumulates several actual harvests and gives no credit to an upcoming one", () => {
  const dates = [2027, 2028, 2029, 2030].map(
    (y) => harvestWindow(c, Date.UTC(y, 0, 10, 12))!.next,
  );
  const snapshot = {
    day: dates[0],
    harvest: dates[0],
    amount: 0,
    food: 40000,
    residents: 100,
  };
  for (const [i, d] of dates.entries()) {
    expect(carryFood(c, snapshot, d)).toBe(i * 40000 - 100 * (d - dates[0]));
  }
  const remaining = carryFood(c, snapshot, dates[3])!;
  const burned = {
    ...snapshot,
    amount: remaining,
    food: 0,
    day: dates[3],
    harvest: dates[3],
  };
  expect(carryFood(c, burned, dates[3] + 10)).toBe(remaining - 1000);
});
it("10.5 expires the settler preview at the selected Eastern month boundary", () => {
  const record = {
    capacity: { fields: { cereal: 10000, cotton: 0, pasture: 0, orchard: 0 } },
    workforce: { residents: 3 },
  } as HoldingRecord;
  const start = campaignMonth(ordinalDay(c, 132, 12, 14));
  const read = (at: string) =>
    holdingForecast(
      record,
      JSON.stringify(c),
      JSON.stringify({ attraction: { gp: 1, months: 3, start } }),
      Date.parse(at),
      100,
    )?.attraction?.remaining;
  expect(read("2027-12-14T09:00:00Z")).toBe(3);
  expect(read("2028-01-01T05:00:00Z")).toBe(2);
  expect(read("2028-03-01T04:59:59Z")).toBe(1);
  expect(read("2028-03-01T05:00:00Z")).toBeUndefined();
});
it("10.5 uses one All-Harvest per year, even with three festivals, leap days and clock changes", () => {
  const window = (iso: string) => harvestWindow(c, Date.parse(iso))!;
  const year = window("2027-01-01T05:00:00Z");
  expect(year.following - year.next).toBe(364);
  const leap = window("2028-02-29T05:00:00Z");
  expect(leap.following - leap.next).toBe(371);
  const day = window("2027-10-24T04:00:00Z");
  expect(day.today).toBe(day.next);
  expect(window("2027-10-25T03:59:00Z")).toEqual(day);
  expect(window("2027-10-25T04:00:00Z").next).toBe(day.following);
  expect(
    harvestWindow(
      { ...c, holidays: c.holidays.filter((h) => h.title !== "All-Harvest") },
      Date.now(),
    ),
  ).toBeUndefined();
});
const at = (iso: string) => worldMoment(c, Date.parse(iso));
const index = (year: number, month: number, day: number) =>
  ordinalDay(c, year, month, day);
it("09.2 anchors Damland to Eastern midnight and survives restarts across years without counting ticks", () => {
  expect(at("2026-01-01T04:59:59Z")).toEqual({
    year: 130,
    month: 12,
    day: 31,
    hour: 23,
    minute: 59,
  });
  expect(at("2026-01-01T05:00:00Z")).toEqual({
    year: 131,
    month: 1,
    day: 1,
    hour: 0,
    minute: 0,
  });
  expect(c.weekdays[dayOfWeek(index(131, 1, 1)) - 1]).toBe("Turdas");
  expect(at("2028-02-29T05:00:00Z")).toMatchObject({
    year: 133,
    month: 2,
    day: 29,
  });
  expect(at("2028-03-01T05:00:00Z")).toMatchObject({
    year: 133,
    month: 3,
    day: 1,
  });
  expect(worldMoment(load(), Date.parse("2031-12-25T05:00:00Z"))).toEqual({
    year: 136,
    month: 12,
    day: 25,
    hour: 0,
    minute: 0,
  });
  expect(dateAt(c, index(133, 2, 28) + 1)).toMatchObject({ month: 2, day: 29 });
  expect(dateAt(c, index(205, 2, 28) + 1)).toMatchObject({ month: 3, day: 1 }); // 2100
});
it("09.2 counts civil days across 23 and 25 hour days without creating two midnights", () => {
  for (const [month, day, hours] of [
    [3, 8, 23],
    [11, 1, 25],
  ]) {
    const i = index(131, month, day);
    const first = startOfWorldDay(c, i),
      next = startOfWorldDay(c, i + 1);
    expect(next - first).toBe(hours * 3600000);
    expect(worldMoment(c, next - 1)).toMatchObject({
      day,
      hour: 23,
      minute: 59,
    });
    expect(worldMoment(c, next)).toMatchObject({
      day: day + 1,
      hour: 0,
      minute: 0,
    });
  }
  expect(at("2026-03-08T07:00:00Z").hour).toBe(3);
  expect(at("2026-11-01T05:30:00Z")).toEqual(at("2026-11-01T06:30:00Z"));
});
it("09.2 keeps the eight phases continuous across months, leap days and New Year", () => {
  expect(moonIndex(c, index(131, 12, 2))).toBe(0);
  expect(moonIndex(c, index(131, 12, 20))).toBe(2);
  for (const i of [index(131, 12, 31), index(133, 2, 28), index(133, 2, 29)]) {
    expect(moonIndex(c, i + 1)).toBe((moonIndex(c, i) + 1) % 8);
    expect(moonIndex(c, i + 8)).toBe(moonIndex(c, i));
  }
});
it("09.2 recalculates weekday observances after leap days, keeps fixed holidays and labels local and two-day celebrations", () => {
  const all = [131, 132, 133, 134, 135, 136].map((y) => holidaysFor(c, y));
  for (const year of all) {
    expect(year).toHaveLength(14);
    expect(year.filter(({ holiday: h }) => "day" in h)).toHaveLength(9);
    expect(year.filter(({ holiday: h }) => h.harvest)).toHaveLength(3);
    expect(
      year.filter(({ holiday: h }) => h.place).map((e) => e.holiday.place),
    ).toEqual(["Winterfell"]);
    expect(
      year
        .filter((e) => e.last !== e.first)
        .map((e) => [e.holiday.title, e.last - e.first]),
    ).toEqual([["St. Elysia's Bounty", 1]]);
    for (const { holiday: h, first } of year)
      if ("day" in h)
        expect(dateAt(c, first)).toMatchObject({ month: h.month, day: h.day });
  }
  for (const [title, days] of Object.entries({
    Theodalia: [23, 22, 28, 26, 25, 24],
    "Lorgar's Pardon": [6, 5, 3, 2, 1, 7],
    "St. Elysia's Bounty": [24, 23, 28, 27, 26, 25],
    "Lord's Day": [3, 2, 7, 6, 5, 4],
    "All-Harvest": [25, 24, 22, 28, 27, 26],
  })) {
    expect(
      all.map(
        (events) =>
          dateAt(c, events.find((e) => e.holiday.title === title)!.first).day,
      ),
    ).toEqual(days);
  }
});
