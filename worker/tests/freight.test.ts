import { describe, expect, it } from "vitest";
import { edge } from "../../shared/routes";
import {
  allocateFruit,
  harvestLabel,
  forecast,
  usualPlan,
} from "../../shared/harvest";
import { areaUnits, defaultMix } from "../../shared/capacity";
import type { WorldCalendar } from "../../shared/worldClock";
import type { Passage } from "../../shared/water";
import type { HoldingRecord } from "../../shared/holding";
import type { HarvestForecast } from "../../shared/harvest";
import { countyVolumes } from "../county";
import { planImports, type Source } from "../freight";
import { cropOutlook } from "../orchards";
import {
  freightGraph,
  inboundRoutes,
  outboundRoutes,
  landFreight,
  type FreightPath,
} from "../freightRoutes";

const calendar = {
  zone: "America/New_York",
  epochYear: 2026,
  startYear: 131,
  months: Array.from({ length: 12 }, (_, i) => "Month " + (i + 1)),
  era: "2E",
} as WorldCalendar;
const now = Date.parse("2027-03-13T13:00Z");
const start = Math.floor(now / 86400000);
const window = {
  start,
  end: start + 10,
  opening: 0,
  residents: 100,
  annual: true,
};
function route(days: number, freightPerUnit = 0.2, daily = 650): FreightPath {
  return { modes: ["Wagon"], miles: 27, days, daily, freightPerUnit };
}
function source(
  hub: string,
  supply: number,
  path: FreightPath,
  second = 0,
): Source {
  const quotes = countyVolumes([], "normal");
  quotes.grain.supply = supply;
  quotes.pastureFood.supply = second;
  return {
    book: { hub, name: "Hub " + hub, closed: false, miles: path.miles, quotes },
    paths: [path],
  };
}
function hex(code: string, column: number, halfRow: number) {
  return {
    hexId: "damocles/" + code,
    code,
    column,
    halfRow,
    siteId: "printed/" + code,
    caption: code,
  };
}

describe("10.8d supply planning", () => {
  it("uses adjacent farms first and bills transport once including the extra tenth", () => {
    const local = source("A2", 211, route(1, 12));
    const county = source("N5", 789, route(1, 3));
    const commitments = {
      policy: { reserveDays: 0, sellSurplus: false },
      nearby: { farms: [local], neighbors: ["A2"] },
      sales: [],
      food: [],
      receipts: [],
    };
    const quote = () =>
      planImports(
        calendar,
        now,
        "N5",
        { ...window, commitments },
        [county],
        () => start,
      );
    const plan = quote();
    expect(plan.backup).toMatchObject({
      units: 1000,
      reserveUnits: 100,
      costCp: 55,
    });
    expect(plan.deliveries.map((d) => [d.hub, d.amount])).toEqual([
      ["A2", 211],
      ["N5", 789],
    ]);
    expect(plan.foodCp).toBe(0);
    expect(plan.freightCp).toBe(55);
    county.book.closed = true;
    expect(quote()).toMatchObject({
      missing: 789,
      backup: { units: 211, reserveUnits: 21, costCp: 12 },
    });
  });
  it("meets a month-end reserve goal while reporting the first uncovered day of late trade", () => {
    const test = (offset: number, extra: boolean) => {
      const commitments = {
        policy: { reserveDays: 3, sellSurplus: true },
        sales: [],
        food: [],
        receipts: [
          { day: start + offset, amount: 1500 },
          ...(extra ? [] : [{ day: start + 11, amount: 1200 }]),
        ],
      };
      return planImports(
        calendar,
        now,
        "N5",
        { ...window, end: start + 30, opening: 600, commitments },
        extra ? [source("N5", 1200, route(12))] : [],
        () => start + 11,
      );
    };
    const ok = test(3, true);
    expect(ok).toMatchObject({
      closing: 300,
      missing: 0,
      backup: { units: 1200, missing: 900 },
    });
    expect(ok.deliveries[0].first).toBe(harvestLabel(calendar, start + 11));
    const late = test(7, false);
    expect(late).toMatchObject({
      closing: 400,
      missing: 100,
      firstShort: harvestLabel(calendar, start + 6),
    });
  });
  it("reserves full and partial dispatch days for agreed cargo before quoting the spare room", () => {
    const market = source("N5", 1000, route(1, 0.2, 100));
    market.inboundUsed = [1, 0.5];
    const p = planImports(calendar, now, "N5", window, [market], () => start);
    expect(p).toMatchObject({ missing: 150, backup: { units: 850 } });
    expect(p.deliveries[0].first).toBe(harvestLabel(calendar, start + 1));
  });
});
describe("10.8b merchant routes", () => {
  const road = [
    hex("V3", 21, 18),
    hex("W2", 22, 17),
    hex("X2", 23, 18),
    hex("Y4", 24, 17),
  ];
  it("charges for one and three Kingsroad steps once and checks a blocked bridge again", () => {
    const graph = freightGraph(road, []);
    const paths = inboundRoutes(graph, "V3", "cost");
    const near = paths.get("W2")!,
      far = paths.get("Y4")!;
    expect(near).toMatchObject({ miles: 27, daily: 650, modes: ["Wagon"] });
    expect(near.days).toBeCloseTo(1.2);
    expect(far.miles).toBe(81);
    expect(far.freightPerUnit).toBeCloseTo(3 * near.freightPerUnit);
    const quote = (p: FreightPath) =>
      planImports(calendar, now, "V3", { ...window, start: start + 5 }, [
        source("Y4", 500, p),
      ]);
    expect(quote(near)).toMatchObject({
      gap: 500,
      missing: 0,
      foodCp: 500,
      freightCp: 111,
    });
    expect(quote(far)).toMatchObject({
      gap: 500,
      missing: 0,
      foodCp: 500,
      freightCp: 333,
    });
    expect(
      inboundRoutes(
        landFreight(road, new Set([edge("W2", "X2")])),
        "V3",
        "cost",
      ).has("Y4"),
    ).toBe(false);
    expect(paths.get("Y4")!.miles).toBe(81);
  });
  it("uses only open and cleared merchant waterways, no passenger seats or impossible upstream progress", () => {
    const ports = [road[0], road[3]];
    const river: Passage = {
      name: "River",
      channel: "River",
      cleared: ["Barge"],
      miles: 54,
      open: true,
      currentMph: 3,
      from: ports[0].hexId,
      to: ports[1].hexId,
    };
    const plan = (overrides: Partial<Passage>) =>
      freightGraph(ports, [{ ...river, ...overrides }]);
    const get = (values: Partial<Passage>) =>
      inboundRoutes(plan(values), "Y4", "cost").get("V3");
    expect(get({})).toMatchObject({ daily: 3000, miles: 54, modes: ["Barge"] });
    expect(get({})!.days).toBeCloseTo(54 / 42);
    expect(inboundRoutes(plan({}), "V3", "cost").has("Y4")).toBe(false);
    expect(outboundRoutes(plan({}), "V3").get("Y4")).toEqual(get({}));
    expect(outboundRoutes(plan({}), "Y4").has("V3")).toBe(false);
    expect(get({ open: false })).toBeUndefined();
    expect(
      get({ restrictions: [{ name: "SECRET", blocked: ["Barge"] }] }),
    ).toBeUndefined();
    expect(get({ cleared: ["Small boat"] })).toBeUndefined();
  });
  it("uses pack loads for rough land, without assuming wagon access", () => {
    const paths = inboundRoutes(
      landFreight([hex("M4", 12, 27), hex("M3", 12, 25)]),
      "M4",
      "cost",
    );
    expect(paths.get("M3")).toMatchObject({
      daily: 540,
      modes: ["Pack train"],
    });
  });
});
describe("10.8c orchard comparisons", () => {
  function compare(markets: Source[], residents = 300) {
    const fields = { cereal: 0, cotton: 0, orchard: 0, pasture: 0, idle: 0 };
    const f = forecast({
      today: start,
      next: start + 30,
      following: start + 395,
      residents,
      plan: usualPlan,
      fields,
      dues: { rateSp: 0, taxable: 0 },
    });
    const record = {
      harvest: f,
      capacity: { fields, sites: [] },
    } as unknown as HoldingRecord;
    return cropOutlook(record, calendar, now, "N5", markets, 100).freight!
      .orchard!;
  }
  function customer(hub: string, demand: number, supply = 0, daily = 3000) {
    const path = route(1, 0.2, daily);
    const out = source(hub, 200000, path);
    out.outbound = path;
    out.book.quotes.fruit = { supply, demand };
    return out;
  }
  it("uses the same finite market once for multiple orchards and routes, sells to a second buyer and pays freight", () => {
    const n = customer("N5", 10000, 4000);
    const x = customer("X2", 7000, 5000);
    const preview = compare([n, n, x]);
    expect(preview).toMatchObject({
      demand: 17000,
      supplied: 9000,
      available: 8000,
      plantingCp: 100000,
    });
    expect(preview.stages.feed[2]).toMatchObject({
      soldLb: 0,
      eatenLb: 16000,
      gap: 54750,
      fruitSalesCp: 0,
    });
    expect(preview.stages.sell[2]).toMatchObject({
      buyers: 2,
      soldLb: 8000,
      eatenLb: 8000,
      gap: 82125,
      fruitSalesCp: 100000,
      salesFreightCp: 800,
    });
    expect(preview.stages.cash[2]).toMatchObject({
      soldLb: 8000,
      leftoverLb: 8000,
      eatenLb: 0,
      gap: 109500,
      singleSupplier: "Hub N5",
    });
    expect(compare([n, n, x])).toEqual(preview);
    expect(n.book.quotes.fruit).toEqual({ supply: 4000, demand: 10000 });
  });
  it("caps sales at the carrier limit, excludes blocked routes, closed and saturated markets and leaves missing staples visible", () => {
    const blocked = customer("A1", 60000);
    blocked.outbound = undefined;
    blocked.paths = [];
    const closed = customer("B2", 60000);
    closed.book.closed = true;
    const full = customer("C3", 300, 800);
    full.paths = [];
    const flooded = compare([blocked, closed, full]);
    expect(flooded.stages.sell[2]).toMatchObject({
      soldLb: 0,
      eatenLb: 16000,
      missing: 54750,
      buyers: 0,
    });
    expect(flooded.stages.cash[2]).toMatchObject({
      fruitSalesCp: 0,
      eatenLb: 0,
      missing: 109500,
      leftoverLb: 16000,
    });
    const small = customer("D4", 70000, 0, 1);
    expect(compare([small]).stages.cash[2]).toMatchObject({
      soldLb: 6,
      buyers: 1,
      mainBuyer: "Hub D4",
    });
  });
  it("allows three days from harvest to buyer, sharing dispatch slots between cheap and express routes", () => {
    const county = customer("N5", 30000, 0, 650);
    county.outbound = route(3.01);
    expect(compare([county]).available).toBe(0);
    county.outbound = route(3);
    expect(compare([county]).available).toBe(1300);
    county.outbound = route(2);
    county.loadsPerDay = 2;
    expect(compare([county]).available).toBe(5200);
    county.express = route(1, 0.4, 540);
    const quote = compare([county]);
    expect(quote.available).toBe(7360);
    expect(quote.stages.cash[2]).toMatchObject({
      soldLb: 7360,
      salesFreightCp: 952,
    });
    expect(quote.stages.cash[2].missing).toBe(0);
    county.outbound = route(0, 0);
    expect(compare([county]).available).toBe(30000);
  });
  it("shares buyers across policies without eating sold or dedicated cash fruit, with one blessing", () => {
    const areas = {
      feed: areaUnits(25),
      sell: areaUnits(25),
      cash: areaUnits(50),
    };
    for (const help of ["clerical", "druidic"] as const) {
      const f = allocateFruit(areas, { soil: "common", help }, 200000, 11000);
      expect(f).toMatchObject({ eaten: 6600, sold: 11000, leftover: 0 });
      expect(f.food).toBe(Math.floor((54750 * 6600) / 16000));
    }
    expect(allocateFruit(areas, usualPlan, 100000, 0)).toMatchObject({
      eaten: 8000,
      sold: 0,
      leftover: 8000,
    });
  });
  it("accounts for lost farm income, delivery and merchant capacity on new land", () => {
    const city = customer("B4", 480000);
    city.book.quotes.cotton = { supply: 0, demand: 10000 };
    city.book.quotes.wool = { supply: 0, demand: 10000 };
    const p = compare([city], 40);
    expect(p.farm.farmSalesCp).toBeGreaterThan(0);
    const y = p.stages.cash[2];
    expect(y.farmSalesCp).toBe(0);
    expect(y.netCp).toBe(
      y.fruitSalesCp - y.salesFreightCp - y.foodCp - y.freightCp,
    );
    expect(y.netCp).toBeGreaterThan(p.farm.netCp);
    expect(
      p.stages.feed[2].soldLb + p.stages.feed[2].eatenLb,
    ).toBeLessThanOrEqual(16000);
  });
});
describe("10.8b import forecasts", () => {
  it("can cover Ignis from one neighboring market with two shared pack trains with meat at 2 cp", () => {
    const home = source(
      "N5",
      292000,
      {
        modes: ["Pack train"],
        days: 2,
        miles: 27,
        daily: 540,
        freightPerUnit: 320 / 540,
      },
      73000,
    );
    home.loadsPerDay = 2;
    const year = {
      start: start + 30,
      end: start + 393,
      opening: 59130,
      residents: 1120,
      annual: true,
    };
    const result = planImports(calendar, now, "N5", year, [home]);
    expect(result).toMatchObject({
      gap: 347430,
      missing: 0,
      foodCp: 402860,
      freightCp: 205886,
    });
    expect(result.deliveries.map((d) => [d.daily, d.amount])).toEqual([
      [1080, 292000],
      [1080, 55430],
    ]);
    const single = planImports(calendar, now, "N5", year, [
      { ...home, loadsPerDay: 1 },
    ]);
    expect(single.missing).toBeGreaterThan(0);
  });
  it("prioritizes home, then price, caps sales and avoids duplicate suppliers", () => {
    const home = source("N5", 100, route(1, 0.5));
    const cheap = source("M2", 300, route(1, 0.1));
    const other = source("J2", 2000, route(1, 0.9));
    const closed = source("P2", 9999, route(1, 0));
    closed.book.closed = true;
    const result = planImports(calendar, now, "N5", window, [
      closed,
      other,
      cheap,
      home,
      cheap,
    ]);
    expect(result.missing).toBe(0);
    expect(result.deliveries.map((d) => [d.hub, d.amount])).toEqual([
      ["N5", 100],
      ["M2", 300],
      ["J2", 600],
    ]);
    expect(result.freightCp).toBe(620);
    expect(result.foodCp).toBe(
      result.deliveries.reduce((v, d) => v + d.foodCp, 0),
    );
  });
  it("reserves one daily load across both staples and leaves shortages visible", () => {
    // At equal prices grain fills the first five loads. The second
    // staple still has 400 units on offer but only five loads left.
    const offer = source("N5", 250, route(1, 0.1, 50), 400);
    const result = planImports(calendar, now, "N5", window, [offer]);
    expect(result.missing).toBe(500);
    expect(result.deliveries.map((d) => d.amount)).toEqual([250, 250]);
    expect(result.firstShort).toBe(harvestLabel(calendar, start));
    expect(result.deliveries[1].first).toBe(harvestLabel(calendar, start + 5));
    expect(planImports(calendar, now, "N5", window, [offer])).toEqual(result);
  });
  it("never covers yesterday's hunger with today's food, including across daylight saving", () => {
    const plan = (days: number, at = now) =>
      planImports(calendar, at, "N5", { ...window, opening: 600 }, [
        source("N5", 5000, route(days)),
      ]);
    expect(plan(7).missing).toBe(0);
    const late = plan(8);
    expect(late.firstShort).toBe(harvestLabel(calendar, start + 6));
    expect(late.missing).toBe(100);
    expect(late.deliveries[0]).toMatchObject({
      amount: 300,
      first: harvestLabel(calendar, start + 7),
    });
    expect(plan(7, now + 9 * 3600000).missing).toBe(100);
    expect(plan(11)).toMatchObject({
      missing: 400,
      foodCp: 0,
      freightCp: 0,
      deliveries: [],
    });
  });
  it("can take a faster route rather than wait for a cheaper one that arrives late", () => {
    const supply = source("N5", 1000, route(7, 0.01));
    supply.paths.push(route(1, 0.15));
    expect(planImports(calendar, now, "N5", window, [supply])).toMatchObject({
      missing: 0,
      freightCp: 150,
    });
    expect(
      planImports(calendar, now, "N5", { ...window, opening: 700 }, [supply]),
    ).toMatchObject({ missing: 0, freightCp: 3 });
  });
  it("separates the pre-harvest gap from the next harvest year and compares an existing farm with a mature orchard", () => {
    const fields = {
      cereal: areaUnits(60),
      cotton: areaUnits(10),
      pasture: areaUnits(30),
      orchard: 0,
      idle: 0,
    };
    const f = forecast({
      today: start,
      next: start + 30,
      following: start + 395,
      plan: usualPlan,
      residents: 300,
      fields,
      dues: { rateSp: 0, taxable: 0 },
      count: { day: start, harvest: start + 30, amount: 0 },
    }) as HarvestForecast;
    const record = {
      harvest: f,
      capacity: {
        fields,
        sites: [{ kind: "field", cell: "2.2", area: 100, mix: defaultMix }],
      },
    } as HoldingRecord;
    const before = JSON.stringify(record);
    const estimate = cropOutlook(record, calendar, now, "N5", [
      source("N5", 1000000, route(1)),
    ]).freight!;
    expect(estimate.before).toMatchObject({ gap: 9000, missing: 0 });
    expect(estimate.year).toMatchObject({ gap: 0, deliveries: [] });
    expect(estimate.orchard!.cell).toBe("2.2");
    expect(estimate.orchard!.stages.feed[2]).toMatchObject({
      gap: 150 * 365,
      missing: 0,
    });
    expect(estimate.orchard!.stages.feed.map((y) => y.fruitLb)).toEqual([
      4000, 9600, 16000,
    ]);
    expect(estimate.orchard!.stages.cash[2].gap).toBe(300 * 365);
    expect(JSON.stringify(record)).toBe(before);
  });
});
