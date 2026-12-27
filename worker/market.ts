import { neighboring } from "../shared/routes";
import { fields } from "../shared/mapEditor";
import { capitalMarket } from "../shared/capitals";
import { marketOres } from "../shared/mining";
import { mineRatesKey, parseMineRates } from "./mineRates";
import { campaignZone, worldMoment } from "../shared/worldClock";
import {
  marketConditions,
  type MarketForecast,
  type MarketOrder,
} from "../shared/market";
import {
  countyLinks,
  countyVolumes,
  type District,
  type CountyCell,
} from "./county";
import { publicAtlas } from "./geography";
import { playerOwnedSQL } from "./ownership";
import { ApiError } from "./errors";
import type { HoldingRecord } from "../shared/holding";
import type { WorldCalendar } from "../shared/worldClock";
import type { Passage } from "../shared/water";
import {
  freightGraph,
  inboundRoutes,
  outboundRoutes,
  landFreight,
} from "./freightRoutes";
import type { Source } from "./freight";
import { cropOutlook } from "./orchards";
import { supplyOutlook, priceBackups } from "./supply";

function month(at: number) {
  // The shared calendar uses Eastern civil month boundaries.
  const d = worldMoment(
    { zone: campaignZone, epochYear: 2000, startYear: 2000 },
    at,
  );
  return d.year * 12 + d.month - 1;
}

// Store only the economic inputs from the first publication's predecessor
// each month. The live publication automatically takes over next month.
// No draft, site prose, map reference, or player discovery enters the book.
const recorded = `(SELECT json_group_object(j.key, json_object(
  'residents',json_extract(j.value,'$.hexPopulation'),
  'terrain',json_extract(j.value,'$.terrain'),
  'farm',coalesce(json_extract(j.value,'$.drawing'),0) & ${fields},
  'tiers',json((SELECT json_group_array(kind) FROM (
    SELECT json_extract(j.value,'$.landmark') AS kind
    UNION ALL SELECT json_extract(s.value,'$.landmark') FROM json_each(j.value,'$.sites') s
  ) WHERE kind IS NOT NULL))))
 FROM json_each(m.published,'$.cells') j)`;
export function preserveMarket(
  db: D1Database,
  hexId: string,
  version: number,
  base: number,
  at: number,
) {
  return db
    .prepare(
      `INSERT INTO settings(key,value)
  SELECT 'market.open.'||m.hex_id,json_object('month',?,'cells',json(${recorded}))
  FROM geo_editor_maps m WHERE m.hex_id=? AND m.version=?
  AND (SELECT coalesce(max(id),0) FROM geo_sight_facts WHERE hex_id=m.hex_id AND cell_key IS NOT NULL)=?
  ON CONFLICT(key) DO UPDATE SET value=excluded.value
  WHERE json_extract(settings.value,'$.month')<>json_extract(excluded.value,'$.month')`,
    )
    .bind(month(at), hexId, version, base);
}

// Cache only the public geometry. Never cache an owner's projection, trade
// volumes, published cells or the referee's market setting in the isolate.
let geometry:
  | {
      signature: string;
      links: ReturnType<typeof countyLinks>;
      land?: ReturnType<typeof landFreight>;
    }
  | undefined;
async function county(db: D1Database, hexId: string) {
  const atlas = await publicAtlas(db).catch((error) => {
    if (error instanceof ApiError && error.status === 503) return;
    throw error;
  });
  if (!atlas) return;
  const { hexes } = atlas;
  const signature = JSON.stringify(hexes);
  if (geometry?.signature !== signature)
    geometry = { signature, links: countyLinks(hexes) };
  const { links } = geometry;
  const home = hexes.find((h) => h.hexId === hexId);
  const link = home && links.get(home.code);
  if (!link) return;
  const members = hexes.filter(
    (h) => links.get(h.code)?.hub.hexId === link.hub.hexId,
  );
  return { ...link, members, hexes, links, home: home!, geometry };
}

const settingKey = (code: string) => "market.condition.damocles/" + code;
export async function marketSetting(
  db: D1Database,
  hexId: string,
  o: MarketOrder,
) {
  const local = await county(db, hexId);
  const hub =
    o.targetHub === undefined
      ? local?.hub
      : local?.hexes.find(
          (h) => h.siteId && h.caption && h.code === o.targetHub,
        );
  if (
    !hub ||
    !local ||
    local.hub.code !== o.hub ||
    typeof o.condition !== "string" ||
    !Object.hasOwn(marketConditions, o.condition) ||
    !Number.isSafeInteger(o.version) ||
    o.version < 0
  )
    throw new ApiError(400, "Choose a valid condition for this county market.");
  const key = settingKey(hub.code);
  return {
    key,
    write: db
      .prepare(
        "INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      )
      .bind(
        key,
        JSON.stringify({ version: o.version + 1, condition: o.condition }),
      ),
  };
}

export async function marketFor(
  db: D1Database,
  hexId: string,
  at: number,
  dm: boolean,
): Promise<MarketForecast | undefined> {
  return (await marketOutlook(db, hexId, at, dm)).market ?? undefined;
}

export async function marketOutlook(
  db: D1Database,
  hexId: string,
  at: number,
  dm: boolean,
  input?: {
    record: HoldingRecord;
    calendar: WorldCalendar;
    newArea?: number;
    network?: MarketNetwork;
    preview?: boolean;
  },
): Promise<
  Pick<HoldingRecord, "market" | "freight" | "harvest" | "supplyPlan">
> {
  const f = input?.record.harvest;
  const network =
    input?.network ?? (await marketNetwork(db, hexId, at, dm, !!f));
  if (!network)
    return {
      market: null,
      ...(input && f
        ? cropOutlook(
            input.record,
            input.calendar,
            at,
            "",
            [],
            input.newArea,
            input.preview,
          )
        : {}),
    };
  const { market, sources } = network;
  if (!input || !f) return { market };
  const { supplyPlan, commitments, mine } = await supplyOutlook(
    db,
    network,
    input.record,
    input.calendar,
    at,
    dm,
    undefined,
    input.preview,
  );
  const forecast = cropOutlook(
    input.record,
    input.calendar,
    at,
    market.hub,
    sources,
    input.newArea,
    input.preview,
    commitments,
  );
  await priceBackups(forecast.freight, mine);
  return { market, ...forecast, ...(input.preview ? { supplyPlan } : {}) };
}

export type MarketNetwork = NonNullable<
  Awaited<ReturnType<typeof marketNetwork>>
>;
export async function marketNetwork(
  db: D1Database,
  hexId: string,
  at: number,
  dm: boolean,
  compare: boolean,
) {
  const link = await county(db, hexId);
  if (!link) return;
  const { hub, miles, hexes, links, home } = link;
  // A single batch for the supply plan, irrespective of the number of hubs.
  // A self-sufficient holding may still need distant buyers.
  const members = compare
    ? hexes.filter((h) => links.has(h.code))
    : link.members;
  const ids = JSON.stringify(members.map((h) => h.hexId));
  const [maps, grants, damage, work, settings, passages] = await db.batch<{
    hex_id: string;
    cell: string;
    data: string;
  }>([
    db
      .prepare(
        `SELECT m.hex_id,CASE WHEN json_extract(s.value,'$.month')=?
      THEN json_extract(s.value,'$.cells') ELSE ${recorded} END data
      FROM geo_editor_maps m LEFT JOIN settings s ON s.key='market.open.'||m.hex_id
      WHERE m.hex_id IN (SELECT value FROM json_each(?)) AND m.published IS NOT NULL`,
      )
      .bind(month(at), ids),
    db
      .prepare(
        `SELECT g.hex_id,g.cell_key cell FROM geo_holding_control g JOIN territories t ON t.id=g.territory_id
      WHERE g.hex_id IN (SELECT value FROM json_each(?)) AND ${playerOwnedSQL}`,
      )
      .bind(ids),
    db
      .prepare(
        "SELECT hex_id,cell_key cell FROM geo_razed_fields WHERE hex_id IN (SELECT value FROM json_each(?))",
      )
      .bind(ids),
    db
      .prepare(
        `SELECT hex_id,cell_key cell,json_object('kind',json_extract(data,'$.kind'),
      'area',json_extract(data,'$.area'),'mix',json_extract(data,'$.mix'),
      'mineral',json_extract(data,'$.deposit.mineral')) data
      FROM geo_land_current AS w WHERE hex_id IN (SELECT value FROM json_each(?))
      AND json_extract(data,'$.status')='done'
      AND (json_extract(data,'$.kind')<>'mine' OR EXISTS (
        SELECT 1 FROM geo_land_current v WHERE v.project=json_extract(w.data,'$.vein')
          AND v.hex_id=w.hex_id AND v.cell_key=w.cell_key AND json_extract(v.data,'$.kind')='prospect'
          AND json_extract(v.data,'$.status')='done' AND json_extract(v.data,'$.vein')=v.project))
      AND json_extract(data,'$.kind') IN ('field','pasture','orchard','timber','mine')`,
      )
      .bind(ids),
    db
      .prepare(
        "SELECT key cell,value data FROM settings WHERE key IN (SELECT value FROM json_each(?))",
      )
      .bind(
        JSON.stringify(
          (dm ? hexes : members)
            .filter((h) => h.siteId)
            .map((h) => settingKey(h.code))
            .concat(mineRatesKey),
        ),
      ),
    ...(compare
      ? [
          db.prepare(
            "SELECT details data FROM geo_water_routes WHERE json_extract(details,'$.open')=1 ORDER BY id",
          ),
        ]
      : []),
  ]);
  const districts = new Map<string, District>(
    members.map((hex) => [
      hex.hexId,
      { hex, cells: {}, controlled: new Set() },
    ]),
  );
  for (const r of maps.results)
    districts.get(r.hex_id)!.cells = JSON.parse(r.data);
  for (const r of grants.results)
    districts.get(r.hex_id)!.controlled.add(r.cell);
  const cell = (hex: string, key: string): CountyCell =>
    (districts.get(hex)!.cells[key] ??= {});
  for (const r of damage.results) cell(r.hex_id, r.cell).burned = true;
  for (const r of work.results)
    (cell(r.hex_id, r.cell).work ??= []).push(JSON.parse(r.data));
  const rules = new Map(settings.results.map((r) => [r.cell, r.data]));
  const mineRates = parseMineRates(rules.get(mineRatesKey));
  const groups = new Map<string, District[]>();
  for (const d of districts.values()) {
    const code = links.get(d.hex.code)!.hub.code;
    const group = groups.get(code) ?? [];
    group.push(d);
    groups.set(code, group);
  }
  function ruleFor(code: string): NonNullable<MarketForecast["override"]> {
    return JSON.parse(
      rules.get(settingKey(code)) ?? '{"version":0,"condition":"normal"}',
    );
  }
  function book(center: typeof hub, distance: number): MarketForecast {
    const rule = ruleFor(center.code);
    const quotes = countyVolumes(groups.get(center.code)!, rule.condition);
    for (const mineral of marketOres)
      quotes[mineral].baseCp = mineRates.prices[mineral];
    return {
      hub: center.code,
      name: center.caption!,
      miles: distance,
      closed: rule.condition === "closed",
      quotes,
      ...(dm && center === hub ? { override: rule } : {}),
    };
  }
  const market = book(hub, miles);
  if (dm)
    market.otherMarkets = hexes
      .filter((h) => h.siteId && h.caption && h.code !== hub.code)
      .map((h) => ({ hub: h.code, name: h.caption!, ...ruleFor(h.code) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  const sources: Source[] = [];
  const books = new Map([[market.hub, market]]);
  let graph: ReturnType<typeof freightGraph> | undefined;
  if (compare) {
    const water: Passage[] = passages.results.map((r) => JSON.parse(r.data));
    graph = freightGraph(
      hexes,
      water,
      (link.geometry.land ??= landFreight(hexes)),
    );
    const cheap = inboundRoutes(graph, home.code, "cost");
    const fast = inboundRoutes(graph, home.code, "time");
    const outbound = outboundRoutes(graph, home.code);
    const express = outboundRoutes(graph, home.code, "time");
    for (const center of members) {
      const path = cheap.get(center.code);
      const out = outbound.get(center.code);
      if (!center.siteId) continue;
      const b =
        center.code === hub.code
          ? market
          : book(center, (path ?? out)?.miles ?? 0);
      books.set(b.hub, b);
      if (b.closed || (!path && !out)) continue;
      // Shared merchant loads. Neither a second route nor a second
      // commodity grants more space or increases an individual vehicle's load.
      sources.push({
        book: b,
        paths: path ? [path, fast.get(center.code)!] : [],
        outbound: out,
        express: express.get(center.code),
        loadsPerDay: capitalMarket(center.code).loads,
      });
    }
  }
  const versions = new Map(
    [...books.keys()].map((code) => [code, ruleFor(code).version]),
  );
  // A capital has its own fixed staple surplus. Keep neighboring farms in
  // separate, finite pools, outside the list of named trading partners.
  // Reuse the same pool for all buyers and for earlier reserved offers.
  const farms = new Map<string, MarketForecast>();
  const byCode = new Map([...districts.values()].map((d) => [d.hex.code, d]));
  function farm(code: string) {
    const d = byCode.get(code);
    if (!d || d.hex.siteId) return;
    if (!farms.has(code)) {
      const condition = ruleFor(links.get(code)!.hub.code).condition;
      const quotes = countyVolumes([d], condition);
      const factor = {
        normal: 1,
        poor: 0.5,
        bumper: 1.5,
        closed: 0,
        depleted: 0,
      }[condition];
      for (const good of ["grain", "pastureFood"] as const) {
        const q = quotes[good];
        q.supply =
          q.demand + Math.floor(Math.max(0, q.supply - q.demand) * factor);
      }
      farms.set(code, {
        hub: code,
        name: "Local farms",
        miles: 0,
        closed: !factor,
        quotes,
      });
    }
    return farms.get(code);
  }
  function adjacent(code: string) {
    const from = byCode.get(code)?.hex;
    if (!from) return [];
    return members.filter((h) => neighboring(from, h)).map((h) => h.code);
  }
  return {
    market,
    sources,
    books,
    graph,
    versions,
    links,
    mineRates,
    farm,
    adjacent,
  };
}
