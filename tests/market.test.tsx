import { expect, it, vi, afterEach } from "vitest";
import { screen, render, fireEvent, waitFor } from "@testing-library/react";
import {
  marketQuote,
  marketPrices,
  harvestTrade,
  type MarketForecast,
} from "../shared/market";
import { countyLinks, countyVolumes, type District } from "../worker/county";
import { addresses } from "../shared/mapEditor";
import { capitalKind, capitalMarket } from "../shared/capitals";
import { regionHexes } from "../src/app/worldAtlas";
import { forecast, production, usualPlan } from "../shared/harvest";
import { areaUnits } from "../shared/capacity";
import type { HoldingRecord } from "../shared/holding";
import { CountyMarket } from "../src/components/CountyMarket";
import { MineSettingsPanel } from "../src/components/MineSettingsPanel";
import { defaultMineRates } from "../shared/mining";
import { LandPanel } from "../src/components/LandOrders";
import { CapacityPanel } from "../src/components/CapacityPanel";
import { defaultWorkRates } from "../shared/land";
import type { PropertyMap } from "../shared/legacyScouting";
import * as api from "../src/google-sheets-api";

afterEach(() => vi.restoreAllMocks());
const quote = (supply: number, demand = 100) =>
  marketQuote("grain", { supply, demand });
it("prices finite supply near each trial boundary and never pays for unsold goods", () => {
  expect(
    [0, 49, 50, 89, 90, 100, 110, 111, 149, 150].map((n) => quote(n).percent),
  ).toEqual([150, 150, 125, 125, 100, 100, 100, 75, 75, 50]);
  expect(quote(0, 0)).toMatchObject({ band: "No market", percent: 0 });
  expect(quote(100, 0)).toMatchObject({
    priceCp: 0.5,
    buying: 0,
    selling: 100,
  });
  expect(quote(99)).toMatchObject({ priceCp: 1, buying: 1, selling: 0 });
  expect(quote(0)).toMatchObject({ priceCp: 1.5, selling: 0 });
});
it("shares an opening across direct and hub offers, counting a shipment against its contract once", () => {
  const book = { supply: 70, demand: 100 };
  const sold = { id: "contract", amount: 20 };
  expect(marketQuote("fruit", book).buying).toBe(30);
  const result = marketQuote("fruit", book, [sold, sold], 1000);
  expect(result).toMatchObject({
    buying: 10,
    selling: 0,
    band: "Saturated",
    priceCp: 6.25,
  });
  expect(
    marketQuote("fruit", book, [sold, { ...sold, id: "second" }]).buying,
  ).toBe(0);
  expect(
    marketQuote("grain", { supply: 1000, demand: 600 }, [
      { id: "promised", amount: 250 },
    ]).selling,
  ).toBe(150);
  expect(
    marketQuote("fruit", { supply: 0, demand: 115 }, [
      { id: "direct", amount: 10 },
    ]).buying,
  ).toBe(105);
});
const hex = {
  code: "M4",
  hexId: "damocles/M4",
  siteId: null,
  caption: null,
  column: 12,
  halfRow: 27,
};
const district: District = { hex, controlled: new Set(), cells: {} };
it("classifies all 40 printed markets independently of artwork", () => {
  const names = (kind: string) =>
    regionHexes
      .filter((h) => h.name && capitalKind(h.id) === kind)
      .map((h) => h.name)
      .sort();
  expect(names("Small city")).toEqual(["Seameet"]);
  expect(names("Medium city")).toEqual(["Everwinter"]);
  expect(names("Capital city")).toEqual(["Beryll", "Damocles"]);
  expect(names("Large city")).toEqual(
    ["Porcity", "Varum", "Stauple", "Charm", "Roses", "Winterfell"].sort(),
  );
  expect(names("Keep")).toEqual(
    ["Kingswatch", "Swordbreak Keep", "Saker Keep"].sort(),
  );
  expect(names("Town")).toHaveLength(27);
});
it("gives keeps town food needs, smaller civilian demand and a finite export after local use", () => {
  const controlled = new Set(addresses.filter((id) => id !== "4.4"));
  function market(
    code: string,
    condition: NonNullable<MarketForecast["override"]>["condition"] = "normal",
  ) {
    const hub = {
      ...hex,
      code,
      hexId: "damocles/" + code,
      caption: "Renamed",
      siteId: "printed/" + code,
    };
    return countyVolumes([{ hex: hub, cells: {}, controlled }], condition);
  }
  const keep = market("K9"),
    town = market("N5"),
    city = market("B1");
  expect(keep.grain.demand).toBe(town.grain.demand);
  expect(keep.pastureFood.demand).toBe(town.pastureFood.demand);
  expect(keep.iron.demand).toBe(town.iron.demand);
  expect(
    [
      keep,
      town,
      market("F1"),
      market("R1"),
      city,
      market("I5"),
      market("AA10"),
    ].map((x) => x.fruit.demand),
  ).toEqual([5000, 10000, 80000, 120000, 200000, 480000, 480000]);
  for (const [id, people, loads] of [
    ["K9", 500, 1],
    ["N5", 1000, 2],
    ["F1", 2000, 4],
    ["R1", 3000, 6],
    ["B1", 5000, 10],
    ["I5", 12000, 24],
    ["AA10", 12000, 24],
  ] as const) {
    expect(capitalMarket(id).loads).toBe(loads);
    for (const [condition, multiplier] of [
      ["normal", 1],
      ["poor", 0.5],
      ["depleted", 0],
      ["bumper", 1.5],
      ["closed", 0],
    ] as const) {
      const book = market(id, condition);
      expect(book.grain.supply - book.grain.demand).toBe(
        people * 292 * multiplier,
      );
      expect(book.pastureFood.supply - book.pastureFood.demand).toBe(
        people * 73 * multiplier,
      );
      expect(book.fruit.demand > 0).toBe(condition !== "closed");
    }
  }
});
it("assigns shared territory to one printed hub and respects missing route links", () => {
  const node = (code: string, halfRow: number, hub: boolean) => ({
    ...hex,
    code,
    hexId: "damocles/" + code,
    halfRow,
    siteId: hub ? code : null,
    caption: hub ? code : null,
  });
  const nodes = [
    node("M2", 23, true),
    node("M3", 25, false),
    node("M4", 27, true),
    node("M8", 35, false),
  ];
  const links = countyLinks(nodes);
  expect(links.get("M3")?.miles).toBe(27);
  expect(links.get("M3")?.hub.code).toBe(
    countyLinks([...nodes].reverse()).get("M3")?.hub.code,
  );
  expect(links.has("M8")).toBe(false);
});
it("keeps unrolled portions and suppresses controlled land, duplicated routes and confirmed zeros", () => {
  const estimated = countyVolumes([district], "normal");
  expect(estimated.grain.demand).toBeGreaterThan(0);
  expect(countyVolumes([district, district], "normal")).toEqual(estimated);
  const empty = countyVolumes([], "normal");
  const cells = Object.fromEntries(
    addresses.map((key) => [key, { residents: 0 }]),
  );
  expect(countyVolumes([{ ...district, cells }], "normal")).toEqual(empty);
  const controlled = new Set(addresses);
  expect(countyVolumes([{ ...district, controlled }], "normal")).toEqual(empty);
  const partial = countyVolumes(
    [{ ...district, cells: { "4.4": { residents: 0 } } }],
    "normal",
  );
  expect(partial.grain.demand).toBeGreaterThan(0);
  expect(partial.grain.demand).toBeLessThan(estimated.grain.demand);
});
it("uses a recorded population once across sites, falls back to tier and replaces mapped fields with finished work", () => {
  const controlled = new Set(addresses.filter((key) => key !== "4.4"));
  const one = (c: District["cells"][string]) =>
    countyVolumes([{ ...district, controlled, cells: { "4.4": c } }], "normal");
  const village = one({ residents: 750, tiers: ["Town", "City"] });
  expect(village.copper.demand).toBe(450);
  expect(one({ residents: 750, terrain: "Plain" }).copper.supply).toBe(180);
  expect(village.fruit.demand).toBe(750);
  expect(one({ tiers: ["Town"] }).fruit.demand).toBeGreaterThan(
    village.fruit.demand,
  );
  expect(one({ residents: 0, tiers: ["Town"] }).fruit.demand).toBe(0);
  const hills = one({ residents: 600, terrain: "Hills" });
  const fields = one({ residents: 600, terrain: "Fields" });
  expect(hills.wool.supply).toBeGreaterThan(hills.wool.demand);
  expect(hills.grain.supply).toBeLessThan(hills.grain.demand);
  expect(fields.wool.supply).toBeLessThan(fields.wool.demand);
  expect(fields.grain.supply).toBeGreaterThan(fields.grain.demand);
  const farm = { farm: 4096, residents: 0 };
  expect(one(farm).grain.supply).toBeGreaterThan(0);
  expect(one({ ...farm, work: [{ kind: "field", area: 100 }] })).toEqual(
    one(farm),
  );
  expect(one({ ...farm, burned: true }).grain.supply).toBe(0);
  expect(
    one({ work: [{ kind: "mine", area: 1, mineral: "iron" }] }).iron.supply,
  ).toBeGreaterThan(0);
});
const fields = {
  cereal: areaUnits(60),
  cotton: areaUnits(10),
  pasture: areaUnits(30),
  orchard: 0,
  idle: 0,
};
it("values an orchard above a mixed farm but below cotton at the current base prices", () => {
  const { goods } = production(fields, usualPlan);
  const normal = Object.entries(goods).reduce(
    (v, [k, n]) => v + n * marketPrices[k as keyof typeof goods],
    0,
  );
  const orchard = (areaUnits(100) / 10000) * 2000 * marketPrices.fruit;
  expect(normal).toBe(182440);
  expect(orchard).toBe(200000);
  expect(orchard).toBeGreaterThan(normal);
  expect(orchard).toBeLessThan(
    (areaUnits(100) / 10000) * 365 * marketPrices.cotton,
  );
});
function sample(residents: number, dm = false) {
  const market: MarketForecast = {
    name: "Stonebridge",
    hub: "N5",
    miles: 27,
    closed: false,
    quotes: {
      ...countyVolumes([], "normal"),
      grain: { supply: 200, demand: 100 },
      pastureFood: { supply: 180, demand: 100 },
      cotton: { supply: 0, demand: 30 },
    },
    ...(dm ? { override: { version: 0, condition: "normal" as const } } : {}),
  };
  return {
    hexId: hex.hexId,
    characterId: "pc",
    territoryId: "land",
    controlled: true,
    market,
    capacity: { revision: 2 },
    review: dm ? {} : undefined,
    harvest: {
      ...forecast({
        residents,
        today: 1,
        next: 31,
        following: 396,
        fields,
        plan: usualPlan,
        dues: { rateSp: 7, taxable: residents },
      }),
      date: "Today",
      harvestDate: "All-Harvest",
      followingDate: "Next year",
      annualBasisPoints: 100,
    },
  } as HoldingRecord;
}
it("keeps food and rent out of sales and limits imports to real openings, with no effect on stores", () => {
  const data = sample(300);
  const f = data.harvest!;
  const before = JSON.stringify(f);
  const trade = harvestTrade(data.market!, f)!;
  expect(trade.gap).toBe(f.rent!.food);
  expect(trade.need).toBe(trade.gap - 180);
  expect(trade.exports.map((r) => r.good)).not.toContain("grain");
  expect(trade.exports.find((r) => r.good === "cotton")?.matched).toBe(30);
  expect(JSON.stringify(f)).toBe(before);
  const surplus = sample(90);
  const sale = harvestTrade(surplus.market!, surplus.harvest!)!;
  expect(sale.exports.find((r) => r.good === "grain")?.valueCp).toBe(0);
  expect(
    sale.exports
      .filter((r) => r.good === "grain" || r.good === "pastureFood")
      .reduce((s, r) => s + r.amount, 0),
  ).toBe(surplus.harvest!.food - 90 * 365);
});
it("explains market limits and disconnected or closed markets without player controls", () => {
  const data = sample(300);
  const { rerender } = render(<CountyMarket data={data} refresh={vi.fn()} />);
  expect(screen.getByText("Stonebridge market")).toBeTruthy();
  expect(screen.getByText(/180 of .* food units available/)).toBeTruthy();
  expect(screen.queryByLabelText("County conditions")).toBeNull();
  expect(screen.queryAllByRole("button")).toHaveLength(0);
  rerender(<CountyMarket data={{ ...data, market: null }} refresh={vi.fn()} />);
  expect(screen.getByText(/No land route/)).toBeTruthy();
  rerender(
    <CountyMarket
      data={{ ...data, market: { ...data.market!, closed: true } }}
      refresh={vi.fn()}
    />,
  );
  expect(screen.getByText(/market is closed/)).toBeTruthy();
  expect(screen.queryByText(/Potential sales/)).toBeNull();
});
it("shows alternate imports, freight and remaining hunger even if the nearby market closes", () => {
  const data = sample(300);
  data.market!.closed = true;
  const farm = {
    supported: 280,
    gap: 2000,
    missing: 800,
    foodCp: 1200,
    freightCp: 300,
    farmSalesCp: 0,
    fruitSalesCp: 0,
    salesFreightCp: 0,
    fruitLb: 0,
    eatenLb: 0,
    soldLb: 0,
    leftoverLb: 0,
    buyers: 0,
    netCp: -1500,
  };
  const mature = {
    ...farm,
    foodCp: 2000,
    freightCp: 800,
    gap: 3000,
    missing: 1500,
    netCp: -2800,
  };
  data.freight = {
    year: {
      start: "Autumn",
      end: "Summer",
      gap: 2000,
      missing: 800,
      firstShort: "Winter",
      foodCp: 1200,
      freightCp: 300,
      deliveries: [
        {
          hub: "J2",
          supplier: "Helmfirth",
          good: "grain",
          amount: 1200,
          unitCp: 1,
          via: "Wagon",
          miles: 81,
          days: 3.6,
          daily: 650,
          first: "Autumn",
          last: "Winter",
          foodCp: 1200,
          freightCp: 300,
        },
      ],
    },
    orchard: {
      cell: "4.4",
      area: 100,
      plantingCp: 100000,
      demand: 400,
      supplied: 400,
      available: 0,
      current: farm,
      farm,
      stages: {
        feed: [farm, farm, mature],
        sell: [farm, farm, farm],
        cash: [farm, farm, farm],
      },
    },
  };
  render(<CountyMarket data={data} refresh={vi.fn()} />);
  expect(screen.getByText(/market is closed/)).toBeTruthy();
  expect(screen.getByText("800 food units still needed")).toBeTruthy();
  expect(screen.getByText("First shortage · Winter")).toBeTruthy();
  fireEvent.click(screen.getByText("Deliveries from 1 market"));
  expect(screen.getByText("Helmfirth · J2")).toBeTruthy();
  expect(screen.getByText("150 sp delivered")).toBeTruthy();
  expect(screen.getByText(/81 mi · 3.6 travel days/)).toBeTruthy();
  fireEvent.click(screen.getByText("Farm or orchard · 4.4"));
  fireEvent.click(screen.getByText("Mature · 100%"));
  expect(
    screen.getByText("6.5 gp more for delivered food than with fields."),
  ).toBeTruthy();
  expect(screen.getByText("-500 gp", { selector: "summary b" })).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Compare fruit use"), {
    target: { value: "cash" },
  });
  expect(screen.queryByText(/more for delivered food/)).toBeNull();
  expect(screen.queryAllByRole("button")).toHaveLength(0);
});
it("explains the estimated local shortage, actual supplier and unfunded imports without spending", () => {
  const data = sample(1120);
  const market = data.market!;
  market.quotes.grain = { supply: 266000, demand: 315000 };
  market.quotes.pastureFood = { supply: 55000, demand: 79000 };
  data.treasury = {
    accountId: "keep",
    balance: { pp: 0, gp: 2840, sp: 0, cp: 0 },
  };
  const delivery = {
    supplier: "Damocles",
    hub: "I5",
    good: "grain" as const,
    via: "Wagon",
    miles: 189,
    days: 8.7,
    first: "Autumn",
    last: "Summer",
    amount: 100000,
    unitCp: 1,
    foodCp: 100000,
    freightCp: 150000,
  };
  data.freight = {
    year: {
      start: "Autumn",
      end: "Summer",
      gap: 296573,
      missing: 0,
      foodCp: 296573,
      freightCp: 509866,
      deliveries: [
        { ...delivery, supplier: "Other", hub: "A1", miles: 108 },
        { ...delivery, amount: 96573, foodCp: 96573, freightCp: 209866 },
        { ...delivery, good: "pastureFood" },
      ],
    },
  };
  const original = JSON.stringify(data);
  const { rerender } = render(<CountyMarket data={data} refresh={vi.fn()} />);
  expect(screen.getByText(/1 regional hex · 27 miles/)).toBeTruthy();
  expect(screen.getByText(/independent of farms/)).toBeTruthy();
  expect(
    screen.getByText(/Stonebridge county estimate leaves no spare/),
  ).toBeTruthy();
  expect(
    screen.getByText(/Damocles would supply 196,573 units over 189 miles/),
  ).toBeTruthy();
  expect(screen.getByText("4,032.195 gp")).toBeTruthy();
  expect(screen.getByText(/1,192.195 gp short/)).toBeTruthy();
  expect(screen.getByText(/Without a subsidy/)).toBeTruthy();
  expect(
    screen.getByText(data.harvest!.supply!.leaving + " residents"),
  ).toBeTruthy();
  expect(JSON.stringify(data)).toBe(original);
  const funded = {
    ...data,
    treasury: { ...data.treasury, balance: { pp: 1, gp: 4027, sp: 3, cp: 9 } },
  };
  rerender(<CountyMarket data={funded} refresh={vi.fn()} />);
  expect(screen.getByText(/Enough for the quoted deliveries/)).toBeTruthy();
  const before = {
    ...data.freight.year,
    gap: 1,
    foodCp: 1,
    freightCp: 0,
    deliveries: [{ ...delivery, amount: 1, foodCp: 1, freightCp: 0 }],
  };
  rerender(
    <CountyMarket
      data={{ ...funded, freight: { ...data.freight, before } }}
      refresh={vi.fn()}
    />,
  );
  expect(screen.getByText(/0.005 gp short/)).toBeTruthy();
  expect(screen.getByText(/Both periods together/)).toBeTruthy();
  rerender(
    <CountyMarket
      data={{
        ...data,
        freight: {
          year: {
            ...data.freight.year,
            gap: 0,
            foodCp: 0,
            freightCp: 0,
            deliveries: [],
          },
        },
      }}
      refresh={vi.fn()}
    />,
  );
  expect(screen.queryByText(/Without a subsidy/)).toBeNull();
  expect(screen.queryByText(/no spare/)).toBeNull();
});
it("applies a DM change to the selected market using that market's revision", async () => {
  const send = vi.spyOn(api, "postSheetAction").mockResolvedValue({ ok: true });
  const data = sample(100, true);
  data.market!.otherMarkets = [
    { hub: "J2", name: "Helmfirth", condition: "poor", version: 8 },
  ];
  render(<CountyMarket data={data} refresh={vi.fn()} />);
  fireEvent.change(screen.getByLabelText("County capital"), {
    target: { value: "J2" },
  });
  expect(
    (screen.getByLabelText("County conditions") as HTMLSelectElement).value,
  ).toBe("poor");
  fireEvent.change(screen.getByLabelText("County conditions"), {
    target: { value: "depleted" },
  });
  expect(send).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Apply to county"));
  await waitFor(() =>
    expect(send).toHaveBeenCalledWith(
      "world.order",
      expect.objectContaining({
        order: {
          op: "market",
          hub: "N5",
          targetHub: "J2",
          condition: "depleted",
          version: 8,
        },
      }),
    ),
  );
});
it("previews the order area separately and sends the choice only when the lord starts planting", async () => {
  const data = sample(300);
  const send = vi
    .spyOn(api, "postSheetAction")
    .mockResolvedValueOnce({ ...data, ok: true })
    .mockResolvedValue({ ok: true });
  const property = {
    ...data,
    memories: [{ cellKey: "4.4", terrain: "Plain" }],
    cells: ["4.4"],
    code: "M4",
    land: {
      revision: 2,
      projects: [],
      farms: [],
      forces: [],
      labor: 50,
      reserved: 0,
      rates: defaultWorkRates,
      asOf: Date.now(),
    },
  } as unknown as PropertyMap;
  const refresh = vi.fn();
  render(<LandPanel data={property} cell="4.4" refresh={refresh} />);
  fireEvent.click(screen.getAllByText("Plant orchard")[0]);
  await waitFor(() =>
    expect(send).toHaveBeenCalledWith(
      "world.holding",
      expect.objectContaining({ orchardArea: 100 }),
    ),
  );
  fireEvent.change(screen.getByLabelText("Use of fruit"), {
    target: { value: "cash" },
  });
  fireEvent.change(screen.getByLabelText("Workers"), {
    target: { value: "5" },
  });
  expect(send).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText("Review order"));
  expect(send).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText("Edit"));
  expect((screen.getByLabelText("Workers") as HTMLInputElement).value).toBe(
    "5",
  );
  fireEvent.click(screen.getByText("Review order"));
  fireEvent.click(screen.getByText("Submit order"));
  await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
  expect(send).toHaveBeenCalledWith(
    "world.order",
    expect.objectContaining({
      order: expect.objectContaining({
        op: "create",
        orchardPolicy: "cash",
        area: 100,
        workers: 5,
      }),
    }),
  );
});
it("10.10 tests mine profits in the DM holding record without changing the campaign until save", async () => {
  const dm = sample(300, true);
  dm.name = "Ignis Keep";
  dm.review!.mineRates = { ...defaultMineRates, version: 2 };
  dm.review!.minePreview = {
    month: 2027 * 12,
    sources: [
      {
        book: { hub: "I5", name: "Damocles", closed: false, quotes: {} },
        outbound: { daily: 650, freightPerUnit: 0, miles: 189 },
      },
    ],
  };
  const send = vi.spyOn(api, "postSheetAction").mockResolvedValue({ ok: true });
  const refresh = vi.fn();
  const { rerender } = render(
    <MineSettingsPanel data={sample(300)} refresh={refresh} />,
  );
  expect(screen.queryByText(/Mine production/)).toBeNull();
  rerender(<MineSettingsPanel data={dm} refresh={refresh} />);
  fireEvent.click(screen.getByText(/Mine production/));
  const input = await screen.findByLabelText("Gold lb/miner");
  const result = () =>
    screen.getByLabelText("Gold with standard engineer").textContent;
  const commission = screen.getByLabelText(/Long-haul merchant commission/);
  expect(result()).toContain("+2,082.5 gp");
  const freight = screen.getByLabelText(/Include long-haul surplus sales/);
  fireEvent.click(freight);
  expect(result()).toContain("-280 gp");
  fireEvent.click(freight);
  fireEvent.change(commission, { target: { value: "0" } });
  expect(result()).toContain("+2,345 gp");
  expect(
    screen.getByText(/Dwarven engineers also bring guild orders/),
  ).toBeTruthy();
  expect(
    screen.getByLabelText("Copper with standard engineer").textContent,
  ).toContain("+620 gp");
  expect(
    screen.getByLabelText("Copper with dwarven engineer").textContent,
  ).toContain("+687.5 gp");
  expect(
    screen.getByLabelText("Platinum with standard engineer").textContent,
  ).toContain("+9,095 gp");
  fireEvent.change(input, { target: { value: "14" } });
  expect(result()).toContain("+4,970 gp");
  fireEvent.click(screen.getByText("Use defaults"));
  expect(result()).toContain("+2,082.5 gp");
  fireEvent.change(commission, { target: { value: "15" } });
  fireEvent.change(screen.getByLabelText("Ore quality (%)"), {
    target: { value: "100" },
  });
  expect(result()).toContain("+4,182.5 gp");
  fireEvent.change(screen.getByLabelText("Gold cp/lb"), {
    target: { value: "6000" },
  });
  expect(send).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Save campaign rates"));
  await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
  expect(send).toHaveBeenCalledWith(
    "world.order",
    expect.objectContaining({
      order: {
        op: "mineRates",
        version: 2,
        commissionPercent: 15,
        yields: defaultMineRates.yields,
        prices: { ...defaultMineRates.prices, gold: 6000 },
      },
    }),
  );
});
it("10.10 lets only the DM record a tabletop vein on a held subhex and correct it before construction", async () => {
  const data = sample(300, true);
  data.heldAt = 1;
  data.parcels = [{ key: "4.4", work: [] }];
  data.capacity = {
    revision: 2,
    fields,
    sites: [],
    goods: [],
    provisional: [],
    inProgress: 0,
    timberArea: 0,
    legacyFields: 0,
  };
  const send = vi.spyOn(api, "postSheetAction").mockResolvedValue({ ok: true });
  const refresh = vi.fn();
  const { rerender } = render(<CapacityPanel data={data} refresh={refresh} />);
  fireEvent.click(screen.getByText(/Ore veins/));
  fireEvent.change(screen.getByLabelText("Subhex"), {
    target: { value: "4.4" },
  });
  fireEvent.change(screen.getByLabelText("Mineral"), {
    target: { value: "copper" },
  });
  fireEvent.change(screen.getByLabelText("Ore grade (%)"), {
    target: { value: "40" },
  });
  fireEvent.click(screen.getByText("Record vein"));
  await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
  const deposit = { mineral: "copper" as const, grade: 40 };
  expect(send).toHaveBeenCalledWith(
    "world.order",
    expect.objectContaining({
      order: { op: "recordVein", cell: "4.4", deposit },
    }),
  );
  data.parcels[0].work.push({
    id: "vein",
    kind: "prospect",
    discovered: true,
    deposit,
    status: "done",
    revision: 3,
    area: 0,
    progress: 100,
  });
  rerender(<CapacityPanel data={data} refresh={refresh} />);
  fireEvent.change(screen.getByLabelText("Ore grade (%)"), {
    target: { value: "73" },
  });
  fireEvent.click(screen.getByText("Save mineral and grade"));
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(2));
  expect(send).toHaveBeenLastCalledWith(
    "world.order",
    expect.objectContaining({
      order: { op: "deposit", id: "vein", deposit: { ...deposit, grade: 73 } },
    }),
  );
  rerender(
    <CapacityPanel data={{ ...data, review: undefined }} refresh={refresh} />,
  );
  expect(screen.queryByText(/Ore veins/)).toBeNull();
});
it("saves one completed orchard through the holding record and respects the setup freeze", async () => {
  const data = sample(300);
  data.capacity = {
    revision: 2,
    fields: { ...fields, orchard: areaUnits(100) },
    sites: [
      {
        id: "grove",
        cell: "2.1",
        kind: "orchard",
        area: 100,
        editable: true,
        orchardPolicy: "feed",
      },
    ],
    goods: ["fruit"],
    provisional: [],
    inProgress: 0,
    timberArea: 0,
    legacyFields: 0,
  };
  const send = vi.spyOn(api, "postSheetAction").mockResolvedValue({ ok: true });
  const refresh = vi.fn();
  const { rerender } = render(<CapacityPanel data={data} refresh={refresh} />);
  fireEvent.click(screen.getByText(/Completed sites/));
  fireEvent.change(screen.getByLabelText("Use of fruit · 2.1"), {
    target: { value: "sell" },
  });
  expect(send).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Save fruit use"));
  await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
  expect(send).toHaveBeenCalledWith(
    "world.order",
    expect.objectContaining({
      revision: 2,
      order: { op: "orchardPolicy", id: "grove", policy: "sell" },
    }),
  );
  rerender(<CapacityPanel data={{ ...data, heldAt: 1 }} refresh={refresh} />);
  expect(screen.queryByText("Save fruit use")).toBeNull();
});
it("10.8d keeps a held plan read-only and sends only the specific terms a player chose", async () => {
  const data = sample(300);
  data.supplyPlan = {
    version: 4,
    agreements: [],
    partners: [{ ...data.market!, inbound: { days: 2, rate: 0.3 } }],
    policy: { reserveDays: 0, sellSurplus: true },
    own: [],
    available: { grain: 0, pastureFood: 0, cotton: 0, wool: 0, fruit: 0 },
  };
  const send = vi.spyOn(api, "postSheetAction").mockResolvedValue({ ok: true });
  const refresh = vi.fn();
  const { rerender } = render(
    <CountyMarket data={{ ...data, heldAt: 1 }} refresh={refresh} />,
  );
  expect(screen.queryByText("New agreement")).toBeNull();
  rerender(<CountyMarket data={data} refresh={refresh} />);
  fireEvent.click(screen.getByText("New agreement"));
  fireEvent.change(screen.getByLabelText(/Quantity per harvest/), {
    target: { value: "45" },
  });
  fireEvent.change(screen.getByLabelText("Harvests"), {
    target: { value: "2" },
  });
  fireEvent.click(screen.getByLabelText(/Custom terms/));
  fireEvent.change(screen.getByLabelText(/Price in cp/), {
    target: { value: "1.25" },
  });
  fireEvent.click(screen.getByLabelText(/Freight included/));
  expect(send).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Request DM approval"));
  await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
  expect(send).toHaveBeenCalledWith(
    "world.order",
    expect.objectContaining({
      order: {
        op: "supply",
        action: "offer",
        custom: true,
        hub: "N5",
        buying: true,
        version: 4,
        harvest: 31,
        terms: {
          amount: 45,
          harvests: 2,
          good: "grain",
          priceCp: 1.25,
          included: true,
        },
      },
    }),
  );
});
it.each([false, true])(
  "separates active terms, proposals and read-only trade history (DM %s)",
  (dm) => {
    const data = sample(300, dm);
    const terms = {
      hub: "N5",
      amount: 450,
      planned: 0,
      good: "grain" as const,
      harvests: null,
      remaining: null,
      freightCp: 0,
      priceCp: 1,
      included: false,
      custom: true,
      buying: true,
      direct: true,
      respond: false,
    };
    data.supplyPlan = {
      version: 4,
      partners: [],
      own: [],
      policy: { reserveDays: 0, sellSurplus: true },
      available: { grain: 0, pastureFood: 0, wool: 0, cotton: 0, fruit: 0 },
      agreements: [
        {
          ...terms,
          id: "live",
          partner: "Mill Farm",
          status: "active",
          issueFunding: "Payment due",
        },
        { ...terms, id: "sent", partner: "Long Hill", status: "pending" },
        {
          ...terms,
          id: "reply",
          partner: "Old Fort",
          status: "pending",
          respond: true,
        },
        {
          ...terms,
          id: "ended",
          partner: "East Port",
          status: "canceled",
          issueFunding: "Old issue",
        },
        { ...terms, id: "lost", partner: "Red River", status: "declined" },
        {
          ...terms,
          id: "over",
          partner: "Lakeside",
          status: "expired",
          remaining: 0,
        },
      ],
    };
    const { container } = render(
      <CountyMarket data={data} refresh={vi.fn()} />,
    );
    const visible = () =>
      Array.from(container.querySelectorAll("[data-agreement]"), (row) =>
        row.getAttribute("data-agreement"),
      );
    expect(visible()).toEqual(["live", "reply", "sent"]);
    expect(screen.getByText("Pending proposals")).toBeTruthy();
    expect(screen.getByText("Accept")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Trade history" }));
    expect(visible()).toEqual(["ended", "lost", "over"]);
    expect(container.querySelector("[data-agreement] button")).toBeNull();
    expect(
      container.querySelector("[data-agreement]")!.textContent,
    ).not.toMatch(/Old issue|Until canceled/);
    expect(screen.queryByText("Pending proposals")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Back to agreements" }));
    expect(visible()).toEqual(["live", "reply", "sent"]);
  },
);

it("10.8e reviews a treasury commitment separately from an agreement and blocks an unaffordable order", async () => {
  const data = sample(300);
  data.treasury = {
    accountId: "test",
    balance: { gp: 2, pp: 0, sp: 0, cp: 0 },
  };
  data.supplyPlan = {
    version: 4,
    partners: [],
    own: [],
    policy: { reserveDays: 0, sellSurplus: true },
    available: { grain: 0, pastureFood: 0, wool: 0, cotton: 0, fruit: 0 },
    agreements: [
      {
        id: "a",
        hub: "N5",
        partner: "Stonebridge",
        amount: 1000,
        planned: 1000,
        good: "grain",
        harvests: null,
        remaining: null,
        freightCp: 400,
        priceCp: 1,
        included: false,
        custom: false,
        buying: true,
        respond: false,
        direct: false,
        status: "active",
        quote: "offer",
      },
    ],
  };
  const send = vi.spyOn(api, "postSheetAction").mockResolvedValue({ ok: true });
  const refresh = vi.fn();
  const { rerender } = render(<CountyMarket data={data} refresh={refresh} />);
  fireEvent.click(screen.getByText("Start deliveries"));
  expect(screen.getByText("5 gp short in the treasury")).toBeTruthy();
  fireEvent.click(screen.getByText("Confirm 7 gp"));
  expect(send).not.toHaveBeenCalled();
  rerender(
    <CountyMarket
      data={{
        ...data,
        treasury: {
          accountId: "test",
          balance: { gp: 10, pp: 0, sp: 0, cp: 0 },
        },
      }}
      refresh={refresh}
    />,
  );
  expect(screen.getByText("Treasury 10 gp → 3 gp")).toBeTruthy();
  fireEvent.click(screen.getByText("Confirm 7 gp"));
  await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
  expect(send).toHaveBeenCalledWith(
    "world.order",
    expect.objectContaining({
      order: expect.objectContaining({
        action: "startTrade",
        id: "a",
        quote: "offer",
      }),
    }),
  );
});
it("saves the DM's condition only on explicit request", async () => {
  const send = vi.spyOn(api, "postSheetAction").mockResolvedValue({ ok: true });
  const refresh = vi.fn();
  render(<CountyMarket data={sample(100, true)} refresh={refresh} />);
  fireEvent.click(screen.getByText(/DM · County markets/));
  fireEvent.change(screen.getByLabelText("County conditions"), {
    target: { value: "closed" },
  });
  expect(send).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Apply to county"));
  await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
  expect(send).toHaveBeenCalledWith(
    "world.order",
    expect.objectContaining({
      order: { op: "market", hub: "N5", version: 0, condition: "closed" },
    }),
  );
});
