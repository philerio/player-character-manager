import { expect, it } from "vitest";
import {
  discoverOre,
  quality,
  fullGradeLb,
  oreForProject,
  reservedOre,
} from "../../shared/mining";
import { countyVolumes } from "../county";
import { mineMonth, minePreviewSources, type Mine } from "../mining";
import { parseMineRates } from "../mineRates";
import { clearMineMonth } from "../../shared/mineSales";
import type { Source } from "../freight";

it("10.10 uses the DM's exact d12 faces and rolls an independent d100", () => {
  const faces = [
    "iron",
    "iron",
    "iron",
    "iron",
    "adamantite",
    "mithral",
    "copper",
    "copper",
    "coldIron",
    "silver",
    "gold",
    "platinum",
  ];
  faces.forEach((mineral, i) => {
    const rolls = [(i + 0.5) / 12, i % 2 ? 0 : 0.999999];
    expect(discoverOre(() => rolls.shift()!)).toEqual({
      mineral,
      grade: i % 2 ? 1 : 100,
    });
    expect(rolls).toHaveLength(0);
  });
  expect([1, 10, 11, 25, 26, 40, 41, 60, 61, 80, 81, 100].map(quality)).toEqual(
    ["Poor", "Low grade", "Common", "Rich", "Exceptional", "Legendary"].flatMap(
      (x) => [x, x],
    ),
  );
});
function county(code: string, closed = false) {
  const hex = {
    hexId: code,
    siteId: code,
    code,
    caption: code,
    column: 12,
    halfRow: 27,
  };
  return countyVolumes(
    [{ hex, cells: {}, controlled: new Set() }],
    closed ? "closed" : "normal",
  );
}
it("10.10 scales specialist metal orders across towns, keeps and cities", () => {
  for (const code of ["N5", "K9"]) {
    const q = county(code);
    expect([q.coldIron.demand, q.adamantite.demand, q.mithral.demand]).toEqual([
      360, 60, 36,
    ]);
    expect(county(code, true).coldIron.demand).toBe(0);
  }
  const q = county("F1");
  expect([q.coldIron.demand, q.adamantite.demand, q.mithral.demand]).toEqual([
    1440, 240, 144,
  ]);
  expect(county("I5").mithral.demand).toBe(864);
  expect(county("I5", true).mithral.demand).toBe(0);
});

const mine: Mine = {
  id: "one",
  cell: "2.1",
  deposit: { mineral: "iron", grade: 100 },
  miners: 1,
  engineer: "standard",
  since: 0,
  stock: [],
};
function buyer(demand: number, freightPerUnit: number): Source {
  const quotes = countyVolumes([], "normal");
  quotes.iron.demand = demand;
  return {
    book: { hub: "N5", name: "Buyer", closed: false, miles: 27, quotes },
    paths: [],
    outbound: {
      days: 1,
      daily: 650,
      freightPerUnit,
      modes: ["Wagon"],
      miles: 27,
    },
  };
}
it("10.10 converts project requirements to the least sufficient physical ore weight", () => {
  expect([100, 50, 25, 33, 1].map((grade) => oreForProject(10, grade))).toEqual(
    [10, 20, 40, 30.4, 1000],
  );
  expect(oreForProject(0.014, 7)).toBe(0.2);
  expect(fullGradeLb(0.2, 1)).toBe(0.002);
  for (let grade = 1; grade <= 100; grade++) {
    for (const required of [0.001, 0.4, 1, 10, 26.363]) {
      const lb = oreForProject(required, grade)!;
      expect(fullGradeLb(lb, grade)).toBeGreaterThanOrEqual(required);
      expect(fullGradeLb(lb - 0.2, grade)).toBeLessThan(required);
    }
  }
  for (const invalid of [0, -1, Infinity, NaN, 0.0001])
    expect(oreForProject(invalid, 50)).toBeUndefined();
  for (const invalid of [0, 101, 3.5, NaN])
    expect(oreForProject(1, invalid)).toBeUndefined();
});
it("10.10 protects only the chosen ore and quality before both sales rounds, without regrading old stock", () => {
  const far = buyer(7200, 0);
  far.book.hub = "K9";
  far.outbound!.miles = 189;
  const near = buyer(1200, 0);
  const old = { ...mine.deposit, grade: 50, lb: 25 };
  const other = { mineral: "mithral" as const, grade: 50, lb: 3 };
  const held: Mine = {
    ...mine,
    stock: [old, other],
    reserves: [
      { ...mine.deposit, lb: 400 },
      { ...old, lb: "all" },
    ],
  };
  const [r] = mineMonth([held], [far, near], 0);
  expect(r.sales).toMatchObject([
    { lb: 100, grade: 100, longHaul: false, commissionCp: 0 },
    { lb: 100, grade: 100, longHaul: true },
  ]);
  expect(r.commissionCp).toBe(Math.ceil(r.sales[1].grossCp / 10));
  expect(r.stock).toEqual([old, other, { ...mine.deposit, lb: 400 }]);
  expect(reservedOre(r.stock, r.reserves)).toEqual([
    { ...mine.deposit, lb: 400 },
    old,
  ]);
  expect(held.stock).toEqual([old, other]);
  const [idle] = mineMonth([{ ...held, miners: 0, stock: r.stock }], [near], 1);
  expect(idle.sales).toEqual([]);
  const [released] = mineMonth(
    [
      {
        ...held,
        miners: 0,
        stock: r.stock,
        reserves: held.reserves!.slice(0, 1),
      },
    ],
    [near],
    1,
  );
  expect(released.sales).toMatchObject([{ grade: 50, lb: 25 }]);
});
it("10.10 stockpiles without consuming shared demand and keeps fractional pounds out of whole-pound bids", () => {
  const all: Mine = { ...mine, reserves: [{ ...mine.deposit, lb: "all" }] };
  const [held, competitor] = mineMonth(
    [all, { ...mine, id: "second" }],
    [buyer(7200, 0)],
    0,
  );
  expect(held.stock).toEqual([{ ...mine.deposit, lb: 600 }]);
  expect(held.sales).toEqual([]);
  expect(competitor.sales[0].lb).toBe(600);
  const [partial] = mineMonth(
    [
      {
        ...all,
        stock: held.stock,
        miners: 0,
        reserves: [{ ...mine.deposit, lb: 1.2 }],
      },
    ],
    [buyer(7200, 0)],
    1,
  );
  expect(partial.sales[0].lb).toBe(598);
  expect(partial.stock[0].lb).toBe(2);
  expect(reservedOre(partial.stock, partial.reserves)[0].lb).toBe(1.2);
});
it("10.10 lets towns and keeps buy specialist metals from either crew, reserving guild orders for cities", () => {
  for (const hub of ["N5", "K9", "F1"]) {
    const market = buyer(0, 0);
    market.book = { ...market.book, hub, quotes: county(hub) };
    for (const [mineral, monthly] of [
      ["coldIron", 30],
      ["adamantite", 5],
      ["mithral", 3],
    ] as const) {
      for (const engineer of ["standard", "dwarven"] as const) {
        const full = {
          ...mine,
          miners: 30,
          deposit: { mineral, grade: 50 },
          engineer,
        };
        const [result] = mineMonth([full], [market], 0);
        const city = hub === "F1";
        const guild = city && engineer === "dwarven";
        expect(result.sales.find((s) => s.buyer === "Buyer")?.lb).toBe(
          monthly * (city ? 4 : 1),
        );
        expect(
          result.sales
            .filter((s) => s.buyer.includes("guild"))
            .map((s) => s.lb),
        ).toEqual(guild ? [monthly * 2] : []);
        expect(mineMonth([full], minePreviewSources([market]), 0)[0]).toEqual(
          result,
        );
      }
    }
  }
});
it("10.10 prices the grade once without adjusting weight or freight, and shares finite demand", () => {
  const buyers = [buyer(7200, 2)];
  const [rich] = mineMonth([mine], buyers, 0);
  expect(rich).toMatchObject({
    grossCp: 6000,
    freightCp: 600,
    extractedLb: 600,
    engineerCp: 30000,
    netCp: -27400,
  });
  for (const report of mineMonth([mine, { ...mine, id: "two" }], buyers, 0))
    expect(report).toMatchObject({
      grossCp: 3000,
      stock: [{ ...mine.deposit, lb: 300 }],
      engineerCp: 30000,
      netCp: -30100,
    });
  const [half] = mineMonth(
    [{ ...mine, deposit: { mineral: "iron", grade: 50 } }],
    buyers,
    0,
  );
  expect(half).toMatchObject({
    grossCp: 3000,
    freightCp: 600,
    extractedLb: 600,
    netCp: -30400,
  });
  expect(mineMonth([mine], [buyer(7200, 20)], 0)[0].sales).toHaveLength(0);
});
it("10.10 splits buyer openings by freight, returns unused shares and respects earlier loads", () => {
  const sellers = [
    { mine, sources: [buyer(7200, 0)] },
    { mine: { ...mine, id: "two" }, sources: [buyer(7200, 2)] },
  ];
  const reports = clearMineMonth(sellers, 0);
  expect(reports.map((r) => r.sales[0].lb)).toEqual([400, 200]);
  expect(clearMineMonth([...sellers].reverse(), 0).reverse()).toEqual(reports);
  const used = { "N5/iron": 300, N5: 300 };
  expect(clearMineMonth(sellers, 0, used).map((r) => r.sales[0].lb)).toEqual([
    200, 100,
  ]);
  expect(used).toEqual({ "N5/iron": 600, N5: 600 });
  const small = { ...mine, miners: 0, stock: [{ ...mine.deposit, lb: 10 }] };
  expect(
    clearMineMonth([{ ...sellers[0], mine: small }, sellers[1]], 0).map(
      (r) => r.sales[0].lb,
    ),
  ).toEqual([10, 590]);
});
it("10.10 shares finite guild contracts between hired dwarves, even on stopped mines", () => {
  const city = buyer(0, 0);
  city.book.hub = "F1";
  const saved: Mine = {
    ...mine,
    miners: 0,
    engineer: "dwarven",
    stock: [{ mineral: "copper", grade: 50, lb: 300 }],
  };
  const [ordinary, a, b] = mineMonth(
    [
      { ...saved, id: "std", engineer: "standard", dwarfAvailable: true },
      saved,
      { ...saved, id: "b" },
    ],
    [city],
    0,
  );
  expect(ordinary.sales).toEqual([]);
  for (const r of [a, b]) {
    expect(r.sales).toMatchObject([
      { buyer: "Buyer · Dwarven guild", lb: 125, grossCp: 3125 },
    ]);
    expect(r.stock[0].lb).toBe(175);
  }
  expect(mineMonth([{ ...saved, since: 1 }], [city], 0)[0].sales).toEqual([]);
  city.book.closed = true;
  expect(mineMonth([saved], [city], 0)[0].sales).toEqual([]);
  expect(mineMonth([saved], [buyer(0, 0)], 0)[0].sales).toEqual([]);
});
it("10.10 prefers a better local return to an expensive guild run and shares route capacity", () => {
  const city = buyer(7200, 8);
  city.book.hub = "F1";
  const dwarf: Mine = { ...mine, engineer: "dwarven" };
  const [r] = mineMonth([dwarf], [city, buyer(7200, 0)], 0);
  expect(r.sales).toMatchObject([
    { buyer: "Buyer", lb: 600 },
    { buyer: "Buyer · Dwarven guild", lb: 120 },
  ]);
  city.outbound!.daily = 1;
  expect(mineMonth([dwarf], [city], 0)[0].sales).toMatchObject([{ lb: 62 }]);
});
it("10.10 settles six-step local routes before distant sellers can claim remaining demand", () => {
  const near = buyer(7200, 2),
    far = buyer(7200, 2);
  near.outbound!.miles = 162;
  far.outbound!.miles = 432;
  const reports = clearMineMonth(
    [
      { mine, sources: [near] },
      { mine: { ...mine, id: "two" }, sources: [far] },
    ],
    0,
  );
  expect(reports[0].sales[0]).toMatchObject({
    lb: 600,
    freightCp: 600,
    longHaul: false,
    miles: 162,
    premiumPercent: 0,
  });
  expect(reports[1].sales).toEqual([]);
  const remaining = clearMineMonth(
    [
      {
        mine: { ...mine, miners: 0, stock: [{ ...mine.deposit, lb: 360 }] },
        sources: [near],
      },
      { mine: { ...mine, id: "two" }, sources: [far] },
    ],
    0,
  );
  expect(remaining[1].sales[0]).toMatchObject({
    lb: 240,
    freightCp: 480,
    longHaul: true,
    miles: 432,
    premiumPercent: 100,
  });
  far.outbound!.miles = 189;
  const [r] = mineMonth([mine], [far], 0);
  expect(r.sales[0]).toMatchObject({ freightCp: 660, premiumPercent: 10 });
  expect(mineMonth([mine], minePreviewSources([far]), 0)[0]).toEqual(r);
  far.outbound!.freightPerUnit = 19;
  expect(mineMonth([mine], [far], 0)[0].sales).toEqual([]);
});
it("10.10 shares carrier space across both rounds and weights competing distant bids by freight", () => {
  const near = buyer(7200, 2),
    far = buyer(7200, 2);
  near.outbound!.daily = far.outbound!.daily = 1;
  far.outbound!.miles = 432;
  const remote = { mine: { ...mine, id: "two" }, sources: [far] };
  const local = {
    mine: { ...mine, miners: 0, stock: [{ ...mine.deposit, lb: 50 }] },
    sources: [near],
  };
  const reports = clearMineMonth([remote, local], 0);
  expect(reports.map((r) => r.sales[0].lb)).toEqual([12, 50]);
  expect(clearMineMonth([local, remote], 0)).toEqual([...reports].reverse());
  near.outbound!.daily = far.outbound!.daily = 650;
  near.outbound!.miles = 189;
  const shared = clearMineMonth([remote, { mine, sources: [near] }], 0);
  expect(shared.map((r) => r.sales[0].lb)).toEqual([247, 353]);
});
it("10.10 adds profitable surplus sales without repricing or displacing local sales", () => {
  const local = buyer(2400, 4),
    distant = buyer(3600, 1);
  distant.book.hub = "K9";
  distant.outbound!.miles = 189;
  const routes = [distant, local];
  const [off] = mineMonth([{ ...mine, longHaul: false }], routes, 0);
  expect(off.stock[0].lb).toBe(400);
  const [on] = mineMonth([mine], routes, 0);
  expect(on.sales[0]).toEqual(off.sales[0]);
  expect(on.sales).toMatchObject([
    { lb: 200, longHaul: false, commissionCp: 0 },
    { lb: 300, longHaul: true, grossCp: 3000, commissionCp: 300 },
  ]);
  expect(on.commissionCp).toBe(300);
  expect(on.netCp - off.netCp).toBe(3000 - 300 - 165);
  expect(on.stock[0].lb).toBe(100);
  expect(on.netCp).toBeGreaterThan(off.netCp);
  const [idle] = mineMonth(
    [{ ...mine, engineer: undefined, miners: 0, stock: off.stock }],
    routes,
    1,
  );
  expect(idle.sales.map((s) => s.lb)).toEqual([200, 200]);
  expect(idle.stock).toEqual([]);
  expect(idle.netCp).toBe(idle.grossCp - idle.freightCp - idle.commissionCp!);
});
it("10.10 checks caravan commission and whole-copper freight before moving stock or using buyer capacity", () => {
  const route = buyer(7200, 17);
  route.outbound!.miles = 189;
  const used = {};
  const [blocked] = mineMonth([mine], [route], 0, used);
  expect(blocked.sales).toEqual([]);
  expect(blocked.stock[0].lb).toBe(600);
  expect(used).toEqual({});
  const waived = { ...parseMineRates(), commissionPercent: 0 };
  const [sold] = mineMonth([mine], [route], 0, {}, waived);
  expect(sold).toMatchObject({
    grossCp: 6000,
    freightCp: 5610,
    commissionCp: 0,
    stock: [],
  });
  route.outbound!.miles = 162;
  expect(mineMonth([mine], [route], 0)[0]).toMatchObject({
    grossCp: 6000,
    freightCp: 5100,
    commissionCp: 0,
    stock: [],
  });
  const idle = { ...mine, miners: 0, stock: [{ ...mine.deposit, lb: 1 }] };
  route.outbound!.miles = 189;
  route.book.quotes.iron.demand = 12;
  route.outbound!.freightPerUnit = 15;
  expect(mineMonth([idle], [route], 0)[0].stock).toEqual(idle.stock);
  route.outbound!.freightPerUnit = 14;
  expect(mineMonth([idle], [route], 0)[0]).toMatchObject({
    grossCp: 10,
    freightCp: 8,
    commissionCp: 1,
    stock: [],
  });
});
it("10.10 sends copper to profitable county, guild and mint buyers without reusing cargo or haul space", () => {
  const capital = buyer(0, 2),
    local = buyer(0, 0);
  capital.book.hub = "I5";
  capital.book.name = "Damocles";
  local.book.quotes.copper.demand = 1200;
  const copper: Mine = {
    ...mine,
    miners: 1,
    deposit: { mineral: "copper", grade: 50 },
  };
  const [r] = mineMonth([copper], [capital, local], 0);
  expect(r.sales).toMatchObject([
    { buyer: "Buyer", lb: 100, grossCp: 2000 },
    { buyer: "Damocles royal mint", lb: 200, grossCp: 4000, freightCp: 200 },
  ]);
  expect(r.stock).toEqual([]);
  expect(
    mineMonth([copper], minePreviewSources([capital, local]), 0)[0],
  ).toEqual(r);
  capital.outbound!.daily = 1;
  const [d] = mineMonth([{ ...copper, engineer: "dwarven" }], [capital], 0);
  expect(d.sales).toMatchObject([
    { buyer: "Damocles · Dwarven guild", lb: 62, grossCp: 1550 },
  ]);
  expect(d.stock[0].lb).toBe(298);
  capital.book.closed = true;
  expect(mineMonth([copper], [capital, local], 0)[0].stock[0].lb).toBe(200);
});
it("10.10 prices existing and newly recorded platinum at the mints and preserves older DM rates", () => {
  const rates = parseMineRates(
    JSON.stringify({
      version: 2,
      prices: { gold: 6000, copper: 45 },
      yields: { gold: 6 },
    }),
  );
  expect(rates).toMatchObject({
    version: 2,
    commissionPercent: 10,
    prices: { gold: 6000, platinum: 30000, copper: 45 },
    yields: { gold: 6, platinum: 5 },
  });
  const platinum: Mine = {
    ...mine,
    deposit: { mineral: "platinum", grade: 50 },
    stock: [{ mineral: "platinum", grade: 20, lb: 3 }],
  };
  const mint = buyer(0, 0);
  mint.book.hub = "AA10";
  mint.book.name = "Beryll";
  const [r] = mineMonth([platinum], [mint], 0, {}, rates);
  expect(r.sales).toMatchObject([
    { buyer: "Beryll royal mint", lb: 5, grossCp: 75000 },
    { buyer: "Beryll royal mint", lb: 3, grossCp: 18000 },
  ]);
  expect(r.stock).toEqual([]);
  expect(mineMonth([platinum], [buyer(0, 0)], 0)[0].sales).toEqual([]);
});
it("10.10 sends precious ore to the cheapest open mint at a fixed price, sharing haul space", () => {
  const near = buyer(0, 2),
    far = buyer(0, 4),
    local = buyer(0, 0);
  near.book.hub = "I5";
  near.book.name = "Damocles";
  far.book.hub = "AA10";
  far.book.name = "Beryll";
  local.book.quotes.gold.demand = 1000000;
  near.outbound!.daily = 1;
  const gold: Mine = {
    ...mine,
    deposit: { mineral: "gold", grade: 50 },
    miners: 30,
  };
  const [first, second] = mineMonth(
    [gold, { ...gold, id: "two" }],
    [local, far, near],
    2027 * 12,
  );
  expect(first.sales).toMatchObject([
    { buyer: "Damocles royal mint", lb: 31 },
    { buyer: "Beryll royal mint", lb: 179 },
  ]);
  expect(first).toMatchObject({ grossCp: 525000, freightCp: 389, stock: [] });
  expect(second.sales).toEqual(first.sales);
  far.book.closed = true;
  delete near.outbound;
  const [blocked] = mineMonth([gold], [local, near, far], 0);
  expect(blocked.stock).toEqual([{ ...gold.deposit, lb: 210 }]);
  expect(blocked.grossCp).toBe(0);
  far.book.closed = false;
  const [idle] = mineMonth(
    [{ ...gold, stock: blocked.stock, miners: 0, engineer: undefined }],
    [far],
    1,
  );
  expect(idle).toMatchObject({ netCp: 524580, stock: [] });
});
it("10.10 rewards a dwarf on rich silver and caps competing specialist sales", () => {
  const city = buyer(0, 0);
  city.book.hub = "I5";
  city.book.quotes = county("I5");
  const silver: Mine = {
    ...mine,
    deposit: { mineral: "silver", grade: 50 },
    miners: 30,
  };
  const [standard, dwarf] = mineMonth(
    [silver, { ...silver, engineer: "dwarven" }],
    [city],
    0,
  );
  expect(standard).toMatchObject({ extractedLb: 1050, netCp: 206500 });
  expect(dwarf).toMatchObject({ extractedLb: 1260, netCp: 229000 });
  const rare: Mine = {
    ...mine,
    deposit: { mineral: "mithral", grade: 100 },
    miners: 12,
  };
  const [one, two] = mineMonth([rare, { ...rare, id: "two" }], [city], 0);
  expect(one).toMatchObject({ grossCp: 450000, stock: [{ lb: 24 }] });
  expect(two.sales).toEqual(one.sales);
});
it("10.10 employs one engineer per working mine regardless of crew size", () => {
  const [full, idle, future] = mineMonth(
    [
      { ...mine, miners: 30, deposit: { mineral: "iron", grade: 50 } },
      { ...mine, miners: 0, engineer: undefined },
      { ...mine, since: 1 },
    ],
    [buyer(216000, 0)],
    0,
  );
  expect(full).toMatchObject({
    grossCp: 90000,
    engineerCp: 30000,
    wagesCp: 24000,
    maintenanceCp: 2000,
    netCp: 34000,
  });
  for (const r of [idle, future])
    expect(r).toMatchObject({ engineerCp: 0, extractedLb: 0, netCp: 0 });
});
it("10.10 requires a hired engineer and applies dwarven efficiency to new production only", () => {
  const stock = [{ ...mine.deposit, lb: 250 }];
  const [legacy, dwarf] = mineMonth(
    [
      { ...mine, miners: 30, engineer: undefined },
      { ...mine, miners: 30, engineer: "dwarven", stock },
    ],
    [],
    0,
  );
  expect(legacy).toMatchObject({
    miners: 0,
    engineerCp: 0,
    extractedLb: 0,
    netCp: 0,
  });
  expect(dwarf).toMatchObject({
    miners: 30,
    engineerCp: 60000,
    wagesCp: 24000,
    maintenanceCp: 2000,
    extractedLb: 21600,
    stock: [{ lb: 21850 }],
    netCp: -86000,
  });
});
it("10.10 keeps old stock at its original grade through corrections, and carries small demand across months", () => {
  const saved = {
    ...mine,
    miners: 0,
    engineer: undefined,
    deposit: { mineral: "gold" as const, grade: 95 },
    stock: [{ ...mine.deposit, lb: 3 }],
  };
  const buyers = [buyer(6, 1)];
  expect(mineMonth([saved], buyers, 0)[0].sales).toHaveLength(0);
  const [report] = mineMonth([saved], buyers, 1);
  expect(report.sales[0]).toMatchObject({ ...mine.deposit, lb: 1 });
  expect(report.stock).toEqual([{ ...mine.deposit, lb: 2 }]);
  expect(saved.stock[0].lb).toBe(3);
});
