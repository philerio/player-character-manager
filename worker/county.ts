import type { SharedHex } from "../shared/geography";
import { capitalMarket } from "../shared/capitals";
import { specialistOrders } from "../shared/mining";
import { regionalWalk } from "../shared/walkPlanner";
import { regionTerrain } from "../shared/travelMap";
import { addresses } from "../shared/mapEditor";
import { defaultMix, areaUnits, validMix, type Mix } from "../shared/capacity";
import { production, usualPlan } from "../shared/harvest";
import {
  capitalSurplus,
  marketGoods,
  fruitDemand,
  type MarketForecast,
  type MarketGood,
} from "../shared/market";

// County catchments are provisional trading links, not political boundaries.
// One multi-source search over the same public graph used by the trip planner.
// Foot access permits pack traffic. This is not a claim that wagons can pass.
type Link = { hub: SharedHex; time: number; miles: number };
export function countyLinks(hexes: SharedHex[]) {
  const graph = regionalWalk(hexes, 12);
  const links = new Map<string, Link>();
  const pending = new Set<string>();
  for (const h of hexes)
    if (h.siteId && h.caption) {
      links.set(h.code, { hub: h, time: 0, miles: 0 });
      pending.add(h.code);
    }
  const earlier = (a: Link, b: Link) =>
    a.time < b.time - 1e-9 ||
    (Math.abs(a.time - b.time) < 1e-9 &&
      (a.miles < b.miles || (a.miles === b.miles && a.hub.code < b.hub.code)));
  while (pending.size) {
    let code = pending.values().next().value!;
    for (const c of pending)
      if (earlier(links.get(c)!, links.get(code)!)) code = c;
    pending.delete(code);
    const current = links.get(code)!;
    for (const edge of graph.get(code) ?? []) {
      const next = {
        hub: current.hub,
        time: current.time + edge.time,
        miles: current.miles + edge.link.miles,
      };
      const old = links.get(edge.to);
      if (!old || earlier(next, old)) {
        links.set(edge.to, next);
        pending.add(edge.to);
      }
    }
  }
  return links;
}

type Volumes = MarketForecast["quotes"];
export type CountyCell = {
  residents?: number | null;
  tiers?: string[];
  terrain?: string | null;
  farm?: number;
  burned?: boolean;
  work?: { kind: string; area: number; mix?: Mix; mineral?: string }[];
};
export type District = {
  hex: SharedHex;
  cells: Record<string, CountyCell>;
  controlled: Set<string>;
};
const approximate = new Map(
  Object.entries({
    Dwelling: 6,
    Thorp: 40,
    Hamlet: 200,
    Village: 700,
    Town: 2500,
    City: 12000,
    Fort: 100,
    Keep: 150,
    Castle: 250,
    Tower: 30,
    Settlement: 100,
  }),
);

function profile(terrain?: string | null) {
  switch (terrain) {
    // Estimated residents, fraction of dietary needs grown, and raw
    // materials available in an otherwise unrecorded regional hex.
    case "Fields":
      return { people: 450, food: 1.9, grazing: 0.9, wood: 0.2, ore: 0.2 };
    case "Plain":
    case "Valley":
      return { people: 240, food: 1.25, grazing: 1.15, wood: 0.5, ore: 0.4 };
    case "Woods":
    case "Forest":
    case "Pine forest":
      return { people: 120, food: 0.9, grazing: 0.6, wood: 4, ore: 0.5 };
    case "Hills":
    case "Mountains":
    case "Rough":
      return { people: 90, food: 0.75, grazing: 1.6, wood: 0.4, ore: 4 };
    case "Ocean":
    case "Pond":
    case "Lake":
      return { people: 0, food: 0, grazing: 0, wood: 0, ore: 0 };
    default:
      return { people: 100, food: 1, grazing: 1, wood: 1, ore: 1 };
  }
}

function addLand(q: Volumes, cell: CountyCell) {
  const work = cell.work ?? [];
  const mapped =
    cell.farm &&
    !cell.burned &&
    !["Pond", "Ocean"].includes(cell.terrain ?? "") &&
    !work.some((w) =>
      ["field", "pasture", "orchard", "timber"].includes(w.kind),
    );
  const plots = mapped ? [...work, { kind: "field", area: 100 }] : work;
  for (const w of plots) {
    const area = areaUnits(w.area);
    if (w.kind === "timber") q.timber.supply += 100 * w.area;
    if (
      w.kind === "mine" &&
      (w.mineral === "iron" ||
        w.mineral === "copper" ||
        w.mineral === "silver" ||
        w.mineral === "gold")
    )
      q[w.mineral].supply += { iron: 1200, copper: 700, silver: 140, gold: 28 }[
        w.mineral
      ];
    if (!["field", "pasture", "orchard"].includes(w.kind)) continue;
    const mix = w.mix && validMix(w.mix) ? w.mix : defaultMix;
    const crop = (k: keyof Mix) =>
      w.kind === "field" ? (area * mix[k]) / 100 : 0;
    const { goods } = production(
      {
        cereal: crop("cereal"),
        cotton: crop("cotton"),
        pasture: w.kind === "pasture" ? area : crop("pasture"),
        orchard: w.kind === "orchard" ? area : 0,
        idle: 0,
      },
      usualPlan,
    );
    for (const good of Object.keys(goods) as (keyof typeof goods)[])
      q[good].supply += goods[good];
  }
  return plots.some((w) => ["field", "pasture", "orchard"].includes(w.kind));
}

// Estimate one annual flow. A worksheet population is already the combined
// resident count. Use settlement tiers only where this number is missing.
export function countyVolumes(
  districts: District[],
  condition: NonNullable<MarketForecast["override"]>["condition"],
) {
  const q = Object.fromEntries(
    marketGoods.map((id) => [id, { supply: 0, demand: 0 }]),
  ) as Volumes;
  const add = (id: MarketGood, supply: number, demand: number) => {
    q[id].supply += supply;
    q[id].demand += demand;
  };
  const seen = new Set<string>();
  for (const { hex, cells, controlled } of districts) {
    if (seen.has(hex.hexId)) continue;
    seen.add(hex.hexId);
    const regional = regionTerrain(hex);
    const hub = hex.siteId && hex.caption ? capitalMarket(hex.code) : undefined;
    // A printed hub supplies a standard demand until a local one is
    // recorded. It is never a second population beside a local settlement.
    const center = Object.entries(cells).some(
      ([key, c]) =>
        !controlled.has(key) &&
        ((c.residents ?? 0) > 0 || c.tiers?.some((t) => approximate.has(t))),
    )
      ? undefined
      : hub;
    // All 61 provisional shares have the same terrain. Sum the rural
    // portion once while leaving any assumed capital community separate.
    const unrolled = controlled.size === 0 && !Object.keys(cells).length;
    const keys = unrolled ? (center ? ["4.4", "rural"] : ["rural"]) : addresses;
    for (const key of keys) {
      if (controlled.has(key)) continue;
      const cell = cells[key] ?? {};
      const land = profile(cell.terrain ?? regional);
      const tiers = (cell.tiers ?? [])
        .map((t) => approximate.get(t) ?? 0)
        .filter((n) => n);
      const farms = addLand(q, cell);
      const estimated = cell.residents == null && !tiers.length;
      const residents =
        cell.residents ??
        (estimated
          ? center && key === "4.4"
            ? center.demand
            : (land.people *
                (unrolled ? addresses.length - Number(!!center) : 1)) /
              addresses.length
          : tiers.reduce((a, b) => a + b, 0));
      if (!residents) continue;
      // The garrison eats and supplies itself at town strength. A keep
      // attracts fewer buyers of fruit, cotton and precious metals.
      const civilian =
        hub && ((center && key === "4.4") || cell.tiers?.includes("Keep"))
          ? hub.civilian
          : 1;
      const fruit =
        cell.residents == null && tiers.length
          ? tiers.reduce((sum, n) => sum + fruitDemand(n), 0)
          : fruitDemand(residents);
      // Larger towns rely more on incoming goods. Explicit farms already
      // contributed above. Do not infer a second harvest on the same land.
      const scale =
        residents >= 10000
          ? 0.55
          : residents >= 1500
            ? 0.75
            : residents >= 600
              ? 0.92
              : 1;
      const harvest = farms || cell.burned ? 0 : land.food * scale;
      // Hill grazing can support flocks even where grain grows poorly.
      const pasture = farms || cell.burned ? 0 : land.grazing * scale;
      const food = residents * 365;
      add("grain", food * 0.8 * harvest * 0.9, food * 0.8);
      add("pastureFood", food * 0.2 * pasture, food * 0.2);
      add("fruit", residents * 0.55 * harvest, fruit * civilian);
      add("cotton", residents * 0.2 * harvest, residents * 0.25 * civilian);
      add("wool", residents * 0.95 * pasture, residents);
      add("timber", residents * 20 * land.wood, residents * 20);
      add("iron", residents * 8 * land.ore, residents * 8);
      const copper = residents * 0.6;
      add("copper", copper * land.ore, copper);
      add("silver", 0, residents * 0.01 * civilian);
      add("gold", 0, residents * 0.001 * civilian);
    }
  }
  // A printed capital brokers food from the wider county. Replace the
  // provisional farm balance once, even if the entire plate is mapped.
  const capital = districts.find(({ hex }) => hex.siteId && hex.caption)?.hex;
  if (capital) {
    // Ordinary smiths, outfitters and garrisons buy through every county
    // market. The separate dwarven guild channel remains city-only.
    const size = capitalMarket(capital.code).demand;
    for (const good of Object.keys(
      specialistOrders,
    ) as (keyof typeof specialistOrders)[])
      add(good, 0, (size / 10000) * specialistOrders[good]);
  }
  for (const id of marketGoods) {
    const item = q[id];
    const staple = id === "grain" || id === "pastureFood";
    // Publish approximate county lots only. Never send cell counts, private
    // names, partial map coverage, or the identities of other owners.
    const lot = staple
      ? 1000
      : id === "timber"
        ? 100
        : ["gold", "silver", "coldIron", "adamantite", "mithral"].includes(id)
          ? 1
          : 10;
    for (const key of ["demand", "supply"] as const)
      item[key] =
        condition === "closed" ? 0 : Math.round(item[key] / lot) * lot;
    if (capital && staple)
      item.supply =
        item.demand +
        capitalSurplus(capital.code, condition) * (id === "grain" ? 292 : 73);
  }
  return q;
}
