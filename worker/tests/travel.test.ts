import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { expect, it, describe } from "vitest";
import {
  channels,
  vessels,
  waterRate,
  walkingRates,
  grades,
  groundRate,
  transportRows,
} from "../../shared/travelRates";
import {
  arrivalTime,
  travelTime,
  journeyAt,
  travelProgress,
} from "../../shared/travelTime";
import type { WorldCalendar } from "../../shared/worldClock";
import {
  sailingTime,
  delayedStart,
  sailingRate,
  type Craft,
} from "../../shared/water";
import {
  nearSettlement,
  regionalWalk,
  previewWalk,
  localWalk,
} from "../../shared/walkPlanner";
import type { SharedHex } from "../../shared/geography";
import { localKey, localRowWidths } from "../../shared/geography";
import { emptyNetwork, stepFrom } from "../../shared/routes";
import type { MapDraft } from "../../shared/mapEditor";
import {
  groundType,
  landLegs,
  localConnection,
  localLink,
  localSteps,
  type LandLink,
} from "../../shared/travelMap";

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

const t = Date.parse;

it("09.9 keeps wind independent of flow, preserves the lake ranges and delays storms without stacking speeds", () => {
  const boat: Craft = {
    vessel: "Small galley",
    propulsion: "Sail",
    capacity: 20,
    wagons: false,
    mounts: false,
  };
  const rolls = [5, 6, 25, 26, 80, 81, 100];
  expect(rolls.map((n) => sailingRate(boat, "Lake", 0, n).speed)).toEqual([
    67.5, 63, 63, 67.5, 67.5, 72, 72,
  ]);
  expect(rolls.map((n) => sailingRate(boat, "River", -1, n).speed)).toEqual([
    46, 32.5, 32.5, 46, 46, 59.5, 59.5,
  ]);
  for (const roll of rolls) {
    const result = sailingRate(
      { ...boat, propulsion: "Oars" },
      "River",
      1,
      roll,
    );
    expect(result.speed).toBe(44);
    expect(result.storm).toBe(roll <= 5);
  }
});
it("09.9 preserves the booked Eastern hour through clock changes and late starts", () => {
  const morning = t("2026-10-31T14:00:00Z"),
    tomorrow = t("2026-11-01T15:00:00Z");
  expect(sailingTime(c, morning - 1, 10)).toBe(morning);
  expect(sailingTime(c, morning, 10)).toBe(tomorrow);
  expect(delayedStart(c, morning)).toBe(tomorrow);
  expect(sailingTime(c, t("2026-10-31T22:00:00Z"))).toBe(
    t("2026-11-01T13:00:00Z"),
  );
});

describe("09.5", () => {
  const hex = (
    code: string,
    column: number,
    halfRow: number,
    named = false,
  ): SharedHex => ({
    hexId: "damocles/" + code,
    code,
    column,
    halfRow,
    siteId: named ? "printed/" + code : null,
    caption: named ? "A keep" : null,
  });
  const a = hex("V3", 21, 18),
    b = hex("W2", 22, 17),
    d = hex("X2", 23, 18, true);
  const road = regionalWalk([a, b, d], 12);
  const no = () => false;
  it("plans exactly one inn per overnight, including partial days and spring forward", () => {
    const before = t("2027-03-13T10:00Z");
    const simple = previewWalk(road, ["V3", "W2"], c, before, no)!;
    expect(simple).toMatchObject({
      miles: 27,
      days: 1,
      arrival: t("2027-03-13T22:00Z"),
      stays: [],
    });
    const late = previewWalk(
      road,
      ["V3", "W2", "X2"],
      c,
      t("2027-03-13T19:00Z"),
      no,
    )!;
    expect(late.arrival).toBe(t("2027-03-15T18:00Z"));
    expect(late.stays).toHaveLength(2);
    expect(late.stays.map((s) => s.lodging)).toEqual(["inn", "inn"]);
    expect(late.stays[0].fraction).toBeCloseTo(1 / 3);
    const next = previewWalk(
      road,
      ["V3", "X2"],
      c,
      t("2027-03-13T22:00Z"),
      no,
    )!;
    expect(next.arrival).toBe(t("2027-03-15T21:00Z"));
    expect(next.stays).toEqual([
      { lodging: "inn", hex: "W2", count: 1, edge: 0, fraction: 1 },
    ]);
    expect(next.crossings).toEqual([{ edge: 1, label: "Bridge at X2" }]);
  });
  it("uses every named location within two world steps, with no stacking or rolls", () => {
    expect(nearSettlement(a, [d])).toBe(true);
    expect(nearSettlement(hex("U1", 20, 17), [d])).toBe(false);
    expect(nearSettlement(a, [a, b])).toBe(false);
    const walk = localWalk(
      a,
      { cells: { "4.4": { terrain: "Marsh" }, "5.4": { terrain: "Marsh" } } },
      3,
    );
    const path = ["4.4", "5.4"],
      start = t("2027-10-01T12:00Z");
    const camp = previewWalk(walk, path, c, start, no)!;
    expect(camp.stays.reduce((sum, s) => sum + s.count, 0)).toBe(3);
    expect(camp.stays.every((s) => s.lodging === "camp")).toBe(true);
    const near = () => nearSettlement(a, [d, { ...b, siteId: "printed/W2" }]);
    const lodging = previewWalk(walk, path, c, start, near)!;
    expect(lodging.stays).toEqual(
      camp.stays.map((s) => ({ ...s, lodging: "possible" })),
    );
    expect(lodging).toEqual(previewWalk(walk, path, c, start, near));
  });
  it("keeps one marching window across stops, allows river passage and blocks open water", () => {
    const from = t("2027-11-06T20:00Z");
    const graph = localWalk(
      a,
      {
        cells: {
          "4.4": { terrain: "Plain" },
          "5.4": { terrain: "Plain" },
          "6.4": { terrain: "Plain" },
          "7.4": { terrain: "Pond" },
        },
      },
      12,
    );
    const direct = previewWalk(graph, ["4.4", "6.4"], c, from, no);
    expect(previewWalk(graph, ["4.4", "5.4", "6.4"], c, from, no)).toEqual(
      direct,
    );
    expect(direct?.stays).toEqual([
      { lodging: "camp", hex: "5.4", count: 1, edge: 0, fraction: 1 },
    ]);
    expect(direct?.arrival).toBe(t("2027-11-07T14:00Z"));
    expect(previewWalk(graph, ["4.4", "7.4"], c, from, no)).toBeUndefined();
    expect(
      previewWalk(
        regionalWalk([hex("X1", 23, 16), d], 12),
        ["X1", "X2"],
        c,
        from,
        no,
      ),
    ).toMatchObject({ miles: 27, days: 1.5, crossings: [], roads: [] });
  });
});

describe("09.4", () => {
  it("matches all four audited tables, including blank entries and sailing ranges", () => {
    const source = readFileSync("docs/architecture/travel-rates.md", "utf8");
    function rows(header: string) {
      return source
        .split(header)[1]
        .trim()
        .split("\n")
        .slice(2)
        .map((line) => line.trim())
        .filter((line) => line.startsWith("|"))
        .map((line) =>
          line
            .split("|")
            .slice(1, -1)
            .map((s) => s.trim()),
        );
    }
    for (const [movement, ...values] of rows("## On foot").slice(0, 3)) {
      expect(walkingRates(parseInt(movement))).toEqual(values.map(Number));
    }
    expect(walkingRates(3)).toEqual([4.5, 2.25, 0.9]);
    expect(walkingRates(16)).toEqual([36, 24, 12]);
    for (const n of [0, -1, 8, Infinity, NaN, 12.5])
      expect(walkingRates(n)).toBeUndefined();
    for (const [i, mode] of (
      Object.keys(transportRows) as Array<keyof typeof transportRows>
    ).entries()) {
      const [label, ...cells] = rows("## Horses and vehicles")[i];
      expect(label).toBe(mode);
      grades.forEach((g, j) =>
        expect(groundRate({ mode, load: 0 }, g)).toEqual(
          cells[j] === "—"
            ? { reason: expect.any(String) }
            : { milesPerDay: Number(cells[j]) },
        ),
      );
    }
    for (const propulsion of ["Sail", "Oars"] as const) {
      const table = rows(
        propulsion === "Oars" ? "### Oars or sculling" : "### Sail",
      );
      vessels.forEach((vessel, i) => {
        expect(table[i][0]).toBe(vessel);
        channels.forEach((channel, j) => {
          const value = table[i][1 + j],
            [minimum, maximum = minimum] = value.split("–").map(Number);
          expect(
            waterRate({ vessel, propulsion, channel, navigable: true }),
          ).toEqual(
            value === "—"
              ? { reason: expect.any(String) }
              : { minimum, maximum },
          );
        });
      });
    }
  });
  it("applies carried horse weight and river current once and refuses impossible legs", () => {
    const horse = { mode: "Light horse", load: 3000 } as const;
    expect(groundRate(horse, "Rugged")).toEqual({ milesPerDay: 22.5 });
    for (const load of [3001, 5000])
      expect(groundRate({ ...horse, load }, "Rugged")).toEqual({
        milesPerDay: 11.25,
      });
    expect(groundRate({ ...horse, load: 5001 }, "Normal")).toHaveProperty(
      "reason",
    );
    expect(groundRate({ mode: "Wagon", load: 15001 }, "Normal")).toHaveProperty(
      "reason",
    );
    const boat = {
      vessel: "Small boat",
      propulsion: "Oars",
      channel: "River",
      navigable: true,
    } as const;
    for (const currentMph of [1, -1])
      expect(waterRate({ ...boat, currentMph })).toEqual({
        minimum: 31.5 + 8 * currentMph,
        maximum: 31.5 + 8 * currentMph,
      });
    expect(waterRate({ ...boat, navigable: false })).toHaveProperty("reason");
    expect(waterRate({ ...boat, currentMph: -4 })).toHaveProperty("reason");
  });
  it("keeps fractional progress across changing grades, many legs and overnight rests", () => {
    const start = t("2027-01-08T13:00Z");
    const one = [
      { miles: 9, milesPerDay: 27 },
      { miles: 12, milesPerDay: 18 },
    ];
    expect(journeyAt(c, one, start, t("2027-01-08T16:00Z"))).toMatchObject({
      covered: 9,
      days: 1,
      arrival: t("2027-01-08T22:00Z"),
      rests: 0,
    });
    const slow = [{ miles: 3, milesPerDay: 1.8 }];
    const trip = journeyAt(c, slow, start, t("2027-01-09T10:00Z"));
    expect(trip).toMatchObject({
      covered: 1.8,
      remaining: 1.2,
      completed: 0,
      arrival: t("2027-01-09T19:00Z"),
      rests: 1,
    });
    expect(journeyAt(c, slow, start, trip.arrival)).toMatchObject({
      remaining: 0,
      completed: 1,
    });
    const long = Array(900).fill({ miles: 3, milesPerDay: 27 });
    expect(travelProgress(long, 100)).toMatchObject({
      days: 100,
      remaining: 0,
      completed: 900,
    });
    expect(
      travelProgress(
        [
          { miles: 27, milesPerDay: 18 },
          { miles: 27, milesPerDay: 18 },
        ],
        2,
      ),
    ).toMatchObject({ days: 3, covered: 36, remaining: 18, completed: 1 });
    expect(() => travelProgress([{ miles: 1, milesPerDay: 0 }])).toThrow();
  });
  it("uses Eastern wall time through both clock changes, late starts, leap day and New Year", () => {
    for (const [start, finish, days] of [
      ["2027-03-13T21:00Z", "2027-03-14T20:00Z", 1],
      ["2027-11-06T20:00Z", "2027-11-07T21:00Z", 1],
      ["2027-11-06T21:00Z", "2027-11-07T22:00Z", 1],
      ["2027-12-31T23:00Z", "2028-01-01T17:30Z", 0.5],
      ["2028-02-28T11:30Z", "2028-02-29T17:30Z", 1.5],
    ] as const) {
      expect(new Date(arrivalTime(c, t(start), days)).toISOString()).toBe(
        new Date(finish).toISOString(),
      );
      expect(travelTime(c, t(start), t(finish))).toBe(days);
    }
    expect(travelTime(c, t("2027-03-13T22:00Z"), t("2027-03-14T12:00Z"))).toBe(
      0,
    );
  });
  it("uses the terrain under each half-step, the slowest speed and suitable roads", () => {
    expect(
      [
        "Plain",
        "Fields",
        "Pine forest",
        "Woods",
        "Forest",
        "Hills",
        "Scrub",
        "Depression",
        "Rough",
        "Marsh",
        "Mountains",
        "Pond",
        "Ocean",
        "Lake",
      ].map((name) => groundType(name as LandLink["from"])),
    ).toEqual([
      "Normal",
      "Normal",
      ...Array(7).fill("Rugged"),
      "Very rugged",
      "Very rugged",
      null,
      null,
      null,
    ]);
    const wagon = { mode: "Wagon", load: 15000 } as const;
    const mixed = { miles: 27, from: "Woods", to: "Plain" } as const;
    const foot = { mode: "Foot", inches: 12 } as const;
    const trip = landLegs(mixed, [foot]);
    if ("reason" in trip) throw Error(trip.reason);
    expect(travelProgress(trip.legs).days).toBe(1.25);
    expect(landLegs(mixed, [wagon])).toHaveProperty("reason");
    expect(landLegs({ ...mixed, road: "Trail" }, [wagon])).toHaveProperty(
      "reason",
    );
    expect(
      landLegs({ ...mixed, road: "Dirt", crossing: "Ford" }, [wagon]),
    ).toHaveProperty("reason");
    expect(
      landLegs({ ...mixed, road: "Dirt", crossing: "Bridge" }, [wagon, foot]),
    ).toEqual({
      legs: [
        { miles: 13.5, milesPerDay: 9 },
        { miles: 13.5, milesPerDay: 22.5 },
      ],
    });
  });
  it("09.8a counts valleys as rugged and mountains as very rugged on local steps", () => {
    const mixed = { miles: 3, from: "Valley", to: "Mountains" } as const;
    const cart = { mode: "Wagon", load: 15000 } as const;
    expect(landLegs(mixed, [{ mode: "Foot", inches: 12 }])).toEqual({
      legs: [
        { miles: 1.5, milesPerDay: 18 },
        { miles: 1.5, milesPerDay: 9 },
      ],
    });
    expect(landLegs(mixed, [cart])).toHaveProperty("reason");
    expect(landLegs({ ...mixed, road: "Dirt" }, [cart])).toHaveProperty(
      "reason",
    );
    expect(landLegs({ ...mixed, to: "Plain" }, [cart])).toHaveProperty(
      "reason",
    );
    expect(landLegs({ ...mixed, to: "Plain", road: "Dirt" }, [cart])).toEqual({
      legs: [
        { miles: 1.5, milesPerDay: 9 },
        { miles: 1.5, milesPerDay: 22.5 },
      ],
    });
    expect(landLegs({ ...mixed, road: "Kingsroad" }, [cart])).toEqual({
      legs: Array(2).fill({ miles: 1.5, milesPerDay: 22.5 }),
    });
  });
  it("matches all 61 local cells and both directions of every local step", () => {
    const cells = localRowWidths.flatMap((w, row) =>
      Array.from({ length: w }, (_, i) => localKey(row, i)!),
    );
    let adjacent = 0;
    for (const a of cells) {
      const targets = Array.from({ length: 6 }, (_, i) =>
        stepFrom(a, i),
      ).filter(Boolean);
      for (const b of cells) {
        const n = localSteps(a, b);
        if (n === 1) adjacent++;
        if (n !== localSteps(b, a) || targets.includes(b) !== (n === 1))
          throw Error(a + " to " + b);
      }
    }
    expect(adjacent).toBe(312);
    expect(localSteps("0.4", "8.4")).toBe(8);
    expect(localSteps("0.0", "4.4")).toBeUndefined();
  });
  it("assumes river passage without exposing a hidden crossing and still requires paired roads and reciprocal exits", () => {
    const hex = {
      hexId: "damocles/F5",
      code: "F5",
      column: 5,
      halfRow: 32,
      siteId: null,
      caption: null,
    };
    const map: MapDraft = {
      cells: {
        "4.4": { terrain: "Plain", drawing: 513 },
        "3.4": { terrain: "Forest", drawing: 64 },
        "5.4": { terrain: "Hills" },
        "4.0": { terrain: "Plain" },
      },
      network: emptyNetwork(),
    };
    const a = { hex, map, key: "4.4" },
      b = { hex, map, key: "5.4" };
    expect(localConnection(a, b, "Road")).toBeUndefined();
    map.cells["5.4"].drawing = 8;
    map.network!.routes.push({
      id: "rd",
      kind: "Road",
      name: "Pass",
      quality: "Paved",
      links: ["4.4/5.4"],
    });
    const passage = localLink(a, b);
    expect(passage).toMatchObject({ miles: 3, road: "Paved" });
    expect(passage).not.toHaveProperty("crossing");
    map.network!.crossings.push({ at: a.key, kind: "Bridge", secret: true });
    expect(localLink(a, b)).toEqual(passage);
    map.network!.crossings[0].secret = false;
    expect(localLink(b, a)).toMatchObject({
      miles: 3,
      crossing: "Bridge",
      road: "Paved",
    });
    map.network!.routes[0].secret = true;
    expect(localLink(a, b)).not.toHaveProperty("road");
    const x = { ...a, key: "4.0" },
      y = {
        hex: { ...hex, hexId: "damocles/F4", code: "F4", halfRow: 30 },
        key: "4.8",
        map: {
          cells: { "4.8": { terrain: "Plain" as const } },
          network: emptyNetwork(),
        },
      };
    map.network!.exits.push({
      at: x.key,
      direction: "N",
      toHexId: y.hex.hexId,
      toKey: y.key,
      kind: "Road",
    });
    expect(localLink(x, y)).toHaveProperty("reason");
    y.map.network.exits.push({
      at: y.key,
      direction: "S",
      toHexId: x.hex.hexId,
      toKey: x.key,
      kind: "Road",
    });
    expect(localLink(x, y)).toMatchObject({ miles: 3, road: "Ungraded" });
    y.map.network.exits[0].secret = true;
    expect(localLink(x, y)).toHaveProperty("reason");
  });
});
