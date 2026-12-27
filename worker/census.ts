import { validGroups } from "../shared/population";
import { rentRow } from "../shared/rent";
import { legacyLocalKey } from "../shared/geography";
import {
  startingRate,
  workforce,
  type CensusOrder,
  type CellCount,
  type CensusReview,
  type PopulationChange,
} from "../shared/census";
import { campaignZone } from "../shared/worldClock";
import { formatDate, type Row } from "./ruleContext";
import { ApiError } from "./errors";
import { distribute, monthlyFood } from "./settlementGrowth";

import { playerOwnedSQL } from "./ownership";

// A single query for all holdings of the selected character. Never read draft
// maps or prose here. Knowledge is separate from the private census.
const sql = `SELECT t.id, t.character_id, l.hex_id, log.id AS version, log.state, log.through_month,
 coalesce(custody.since_ms,pause.held_ms) held_ms,
 (SELECT json_group_object(j.key,json_extract(j.value,'$.populationGroups'))
  FROM geo_editor_maps p,json_each(p.published,'$.cells') j
  WHERE p.hex_id=l.hex_id AND json_type(j.value,'$.populationGroups')='array') communities,
 (SELECT json_group_array(cell_key) FROM geo_domain_cells g WHERE g.territory_id=t.id) controlled_cells,
 coalesce((SELECT revision FROM campaign_clocks WHERE character_id=t.character_id),0) revision,
 (SELECT json_extract(s.data,'$.residents') FROM geo_land_settings s
   WHERE s.character_id=t.character_id AND s.force_id='census:'||t.id
   AND json_extract(s.data,'$.hexId')=l.hex_id ORDER BY s.id DESC LIMIT 1) controlled,
 (SELECT json_group_array(json_object('key',r.hex_key,'coord',json_extract(r.data,'$.hexNumber'),
  'n',json_extract(r.data,'$.hexPopulationValue'),'tax',json_extract(r.data,'$.taxablePopulation'),
  'groups',json_extract(r.data,'$.populationGroups'),
  'incoming',json_extract(r.data,'$.submittedPopulation'),'incomingTaxable',json_extract(r.data,'$.submittedTaxable'),
  'revealed',json_extract(r.data,'$.dmRevealed'),'captured',json_extract(r.data,'$.captured'),
  'busy',coalesce(json_extract(r.data,'$.farmlandStartedAt'),'')<>'' AND coalesce(json_extract(r.data,'$.farmlandCompletedAt'),'')=''))
  FROM records r WHERE r.territory_id=t.id AND r.character_id=t.character_id AND r.kind='hex'
  AND coalesce(json_extract(r.data,'$.characterId'),r.character_id)=r.character_id
  AND coalesce(json_extract(r.data,'$.territoryId'),r.territory_id)=r.territory_id
  AND coalesce(json_extract(r.data,'$.hexId'),r.id)=r.id) cards,
 (SELECT json_group_array(json_object('key',b.cell_key,'n',b.residents,'tax',b.taxable,
   'ms',b.opened_ms,'current',json_extract(p.published,'$.cells."'||b.cell_key||'".hexPopulation'),
    'currentTax',json_extract(p.published,'$.cells."'||b.cell_key||'".taxablePopulation')))
 FROM geo_census_openings b LEFT JOIN geo_editor_maps p ON p.hex_id=b.hex_id
 WHERE b.hex_id=l.hex_id) published,
 (SELECT json_group_array(cell_key) FROM geo_holding_success WHERE territory_id=t.id AND character_id=t.character_id) opened,
 (SELECT json_group_array(cell_key) FROM geo_sight_memory m WHERE m.character_id=t.character_id
  AND m.hex_id=l.hex_id AND m.cell_key IS NOT NULL AND json_extract(m.disclosure,'$.level') IN ('Surveyed','Visited')) surveyed,
 (SELECT sum(CASE WHEN json_extract(w.data,'$.mining.engineer') IN ('standard','dwarven')
    THEN coalesce(json_extract(w.data,'$.mining.miners'),0) ELSE 0 END) FROM geo_land_current w
  JOIN geo_holding_control g USING(character_id,territory_id,hex_id,cell_key)
  WHERE w.territory_id=t.id AND w.character_id=t.character_id
  AND json_extract(w.data,'$.kind')='mine' AND json_extract(w.data,'$.status')='done') miners,
 (SELECT coalesce(sum(json_extract(w.data,'$.workers')),0) FROM geo_land_crews w
  WHERE w.territory_id=t.id AND w.character_id=t.character_id AND json_extract(w.data,'$.status')='active'
  AND coalesce(json_extract(w.data,'$.timer.due'),?3+1)>min(?3,coalesce(pause.held_ms,?3))) workers
 FROM territories t JOIN geo_territories l ON t.id=l.territory_id
 LEFT JOIN geo_custody custody ON custody.territory_id=t.id
 LEFT JOIN geo_paused_holdings pause ON pause.territory_id=t.id
 LEFT JOIN geo_census_log log ON log.id=(SELECT max(id) FROM geo_census_log WHERE territory_id=t.id AND hex_id=l.hex_id)
 WHERE t.character_id=?1 AND (?2 IS NULL OR t.id=?2) AND ((t.active=1 AND ${playerOwnedSQL} AND custody.territory_id IS NULL)
 OR (?4=1 AND t.id=?2 AND custody.territory_id IS NOT NULL))
 AND coalesce(json_extract(t.data,'$.characterId'),t.character_id)=t.character_id
 AND EXISTS(SELECT 1 FROM geo_domain_cells h WHERE h.territory_id=t.id)`;

type Count = CellCount & {
  residents: number;
  opening: number;
  opened: string;
  source: string;
  remainder: number;
  ratio?: [number, number];
  confirmedBy?: string;
  accepted: string;
};
type State = { rate: number; cells: Record<string, Count> };
type Source = {
  legacy?: Row;
  map?: Row;
  known: boolean;
  conflict: boolean;
  fingerprint: string;
  incoming?: number;
  incomingTaxable?: number;
};
export type Census = {
  row: Row;
  state: State;
  through: string;
  sources: Map<string, Source>;
  changes: PopulationChange[];
  changed: boolean;
};
const dayOf = (at: number) =>
  formatDate(new Date(at), campaignZone, "yyyy-MM-dd");
const valid = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= 0 && v <= 100000000;
function fail(message: string): never {
  throw new ApiError(400, message);
}
function parse(row: Row): Census {
  const state: State = row.state
    ? JSON.parse(row.state)
    : { rate: startingRate, cells: {} };
  const controlled = new Set<string>(JSON.parse(row.controlled_cells));
  for (const key of Object.keys(state.cells))
    if (!controlled.has(key)) delete state.cells[key];
  const opened = new Set<string>(JSON.parse(row.opened));
  const surveyed = new Set<string>(JSON.parse(row.surveyed));
  const sources = new Map<string, Source>();
  const add = (key: string) => {
    if (!sources.has(key))
      sources.set(key, {
        known: opened.has(key) || surveyed.has(key),
        conflict: false,
        fingerprint: "",
      });
    return sources.get(key)!;
  };
  for (const key of Object.keys(state.cells)) add(key);
  row.farm = 0;
  for (const r of JSON.parse(row.cards)) {
    const key = legacyLocalKey(String(r.key));
    if (!key || !controlled.has(key) || key !== legacyLocalKey(String(r.coord)))
      continue;
    if (r.busy) row.farm += 50;
    const s = add(key);
    if (s.legacy) {
      s.conflict = true;
      continue;
    }
    s.legacy = r;
    if (
      r.revealed === 1 ||
      String(r.revealed).toLowerCase() === "true" ||
      (!r.captured && key === "4.4" && valid(r.n))
    )
      s.known = true;
  }
  for (const m of JSON.parse(row.published))
    if (controlled.has(m.key)) add(m.key).map = m;
  for (const [key, s] of sources) {
    const { legacy: l, map: m } = s;
    const incoming = l?.incoming ?? m?.current ?? m?.n ?? l?.n;
    const tax = m?.currentTax ?? m?.tax;
    s.incoming = incoming ?? undefined;
    s.incomingTaxable =
      (l?.incoming != null ? l.incomingTaxable : m ? tax : l?.tax) ?? undefined;
    // Preserve existing acceptance keys when a workbook has no revised tax.
    const revision = l?.incomingTaxable != null ? [l.incomingTaxable] : [];
    s.fingerprint = JSON.stringify([
      l?.n,
      l?.tax,
      l?.incoming,
      m?.n,
      m?.tax,
      m?.current ?? m?.n,
      tax,
      ...revision,
    ]);
    const saved = state.cells[key];
    if (saved) {
      s.conflict = saved.accepted !== s.fingerprint;
      continue;
    }
    if (valid(l?.n) && valid(m?.n) && l.n !== m.n) s.conflict = true;
    if (valid(l?.tax) && valid(m?.tax) && l.tax !== m.tax) s.conflict = true;
    if (valid(l?.incoming) && l.incoming !== l.n) s.conflict = true;
    if (valid(l?.incomingTaxable) && l.incomingTaxable !== l.tax)
      s.conflict = true;
    const residents = m?.n ?? l?.n;
    if (!valid(residents) || s.conflict) continue;
    const taxable = m?.tax ?? l?.tax ?? (residents === 0 ? 0 : undefined);
    const hasTax = valid(taxable) && taxable <= residents;
    state.cells[key] = {
      residents,
      opening: residents,
      opened: m ? dayOf(m.ms) : dayOf(Date.now()),
      source: m ? "Inhabitants" : "Legacy",
      taxable: hasTax ? taxable : undefined,
      ratio: hasTax && residents ? [taxable, residents] : undefined,
      changes: [],
      accepted: JSON.stringify([
        l?.n,
        l?.tax,
        l?.incoming,
        m?.n,
        m?.tax,
        m?.n,
        m?.tax,
        ...revision,
      ]),
      remainder: 0,
    };
    s.conflict = state.cells[key].accepted !== s.fingerprint;
  }
  return {
    row,
    state,
    through: row.through_month ?? "",
    sources,
    changes: [],
    changed: false,
  };
}
export async function censusFor(
  db: D1Database,
  pc: string,
  territoryId?: string,
  at = Date.now(),
  includeCustody = false,
) {
  const rows = await db
    .prepare(sql)
    .bind(pc, territoryId ?? null, at, Number(includeCustody))
    .all<Row>();
  return new Map(rows.results.map((r) => [r.id as string, parse(r)]));
}
function known(c: Census, key: string) {
  return (
    c.sources.get(key)?.known ||
    c.state.cells[key]?.confirmedBy === c.row.character_id
  );
}
// Give the map only the permitted counts. Omit history and reasons.
export function mapCounts(c: Census, dm = false) {
  const parcelCounts: import("../shared/census").ParcelCounts = {};
  for (const [key, v] of Object.entries(c.state.cells)) {
    if (dm || known(c, key))
      parcelCounts[key] = { residents: v.residents, taxable: v.taxable };
  }
  return Object.keys(parcelCounts).length ? { parcelCounts } : {};
}
export function visibleCount(
  c: Census,
  key: string,
  dm = false,
): CellCount | undefined {
  const v = c.state.cells[key];
  if (!v || (!dm && !known(c, key))) return;
  return {
    residents: v.residents,
    taxable: v.taxable,
    opening: v.opening,
    opened: v.opened,
    changes: v.changes.map(({ cell, date, kind, delta, reason }) => ({
      cell,
      date,
      kind,
      delta,
      ...(dm ? { reason } : {}),
    })),
  };
}
export function reviewCount(c: Census, key: string): CensusReview {
  const s = c.sources.get(key),
    v = c.state.cells[key];
  return {
    visible: !!known(c, key),
    confirmed: v?.confirmedBy === c.row.character_id,
    conflict: s?.conflict ?? false,
    source: v?.source,
    incoming: s?.incoming,
    incomingTaxable: s?.incomingTaxable,
  };
}
// Use only the communities that contribute to this owner's workforce.
// Monthly catch-up also excludes counts first opened after the month closed.
export function censusRoll(c: Census, cells = Object.entries(c.state.cells)) {
  const sites = JSON.parse(c.row.communities ?? "{}");
  return cells.flatMap(([key, v]) => {
    if (!known(c, key) || !v.taxable || !v.residents) return [];
    const detail = sites[key] ?? c.sources.get(key)?.legacy?.groups;
    return [
      rentRow(
        key,
        v.residents,
        v.taxable,
        validGroups(detail) ? detail : undefined,
      ),
    ];
  });
}
export function summary(
  c: Census,
  limit: number | undefined = c.row.controlled ?? undefined,
) {
  let residents: number | undefined,
    taxable: number | undefined,
    pending = false;
  for (const [key, v] of Object.entries(c.state.cells)) {
    if (!known(c, key)) continue;
    residents = (residents ?? 0) + v.residents;
    if (v.taxable === undefined) pending = true;
    else taxable = (taxable ?? 0) + v.taxable;
  }
  for (const [key, s] of c.sources) {
    if (!c.state.cells[key] && s.conflict && known(c, key)) pending = true;
  }
  const controlled = limit ?? residents ?? 0;
  return workforce(
    residents,
    controlled,
    taxable,
    pending,
    c.row.farm,
    c.row.workers,
    c.row.miners ?? 0,
  );
}
function remember(
  c: Census,
  cell: string,
  date: string,
  kind: PopulationChange["kind"],
  delta: number,
  reason?: string,
) {
  const item = { cell, date, kind, delta, reason };
  c.changes.push(item);
  const v = c.state.cells[cell];
  v.changes = [item, ...v.changes].slice(0, 6);
  c.changed = true;
}
function adjust(
  c: Census,
  cell: string,
  delta: number,
  date: string,
  kind: PopulationChange["kind"],
  reason?: string,
  tax?: number,
) {
  const v = c.state.cells[cell];
  if (!v) fail("Resolve the starting census for both locations first.");
  const n = v.residents + delta;
  if (!valid(n) || !Number.isSafeInteger(delta))
    fail("The resulting population is outside the allowed range.");
  if (tax !== undefined) {
    if (!valid(tax) || tax > n)
      fail("Taxable residents cannot exceed residents.");
    v.taxable = tax;
    v.ratio = n ? [tax, n] : undefined;
  } else if (!n) v.taxable = 0;
  else if (v.ratio) v.taxable = Math.round((n * v.ratio[0]) / v.ratio[1]);
  else v.taxable = undefined;
  v.residents = n;
  if (!n) v.remainder = 0;
  remember(c, cell, date, kind, delta, reason);
}
export async function advance(
  db: D1Database,
  batch: D1PreparedStatement[],
  c: Census,
  through: string,
  from?: string,
) {
  if (c.row.held_ms != null) {
    if (c.through < through) c.through = through;
    return;
  }
  if (!c.through) c.through = from && from < through ? from : through;
  if (c.through >= through) return;
  const food = await monthlyFood(db, c);
  while (c.through < through) {
    const [year, m] = c.through.split("-").map(Number);
    const date = new Date(Date.UTC(year, m + 1, 0)).toISOString().slice(0, 10);
    const period = date.slice(0, 7);
    const cells = Object.entries(c.state.cells).filter(
      ([, v]) => v.opened <= date,
    );
    const visible = cells.filter(([key]) => known(c, key));
    const residents = visible.reduce((n, [, v]) => n + v.residents, 0);
    const meal = await food?.assess(
      date,
      residents,
      censusRoll(c, visible),
      batch,
    );
    const limits: [string, number][] = visible.map(([cell, v]) => [
      cell,
      Math.floor(v.residents / 10),
    ]);
    if (meal)
      meal.report.departures = Math.min(
        meal.report.departures,
        limits.reduce((sum, [, n]) => sum + n, 0),
      );
    const losses = distribute(meal?.report.departures ?? 0, limits);
    const candidates: [string, number][] = [];
    for (const [cell, v] of cells) {
      const included = known(c, cell);
      const local = included ? meal : undefined;
      const left = losses.get(cell);
      if (left) adjust(c, cell, -left, date, "Food shortage");
      // Unseen settlements keep their independent growth. No private count
      // can affect the owner's departures, food supply or treasury bill.
      if (included && c.state.rate >= 0 && !local?.room) continue;
      const multiplier = 1 + (local?.report.bonus ?? 0) / 100;
      const raw = v.residents * c.state.rate * multiplier + v.remainder;
      const delta = Math.min(100000000 - v.residents, Math.trunc(raw / 120000));
      v.remainder = raw % 120000;
      if (local && delta > 0) candidates.push([cell, delta]);
      else if (delta) adjust(c, cell, delta, date, "Growth");
    }
    if (food && meal) {
      const total = candidates.reduce((n, [, delta]) => n + delta, 0);
      for (const [cell, n] of distribute(
        Math.min(total, meal.room),
        candidates,
      ))
        if (n) adjust(c, cell, n, date, "Growth");
      const after = visible.reduce((n, [, v]) => n + v.residents, 0);
      meal.report.growth = after - residents + meal.report.departures;
      food.saved.owner!.residents = after;
      if (food.saved.dm)
        food.saved.dm.residents = cells.reduce(
          (n, [, v]) => n + v.residents,
          0,
        );
    }
    c.through = period;
    c.changed = true;
  }
  food?.write(batch);
  return food?.saved;
}
export function revise(c: Census, order: CensusOrder, at: number, dest = c) {
  const date = dayOf(at);
  if (order.op === "growth") {
    if (
      !Number.isSafeInteger(order.basisPoints) ||
      Math.abs(order.basisPoints) > 10000
    )
      fail("Enter an annual rate from −100% to 100%.");
    c.state.rate = order.basisPoints;
    c.changed = true;
    return;
  }
  const { cell, reason } = order;
  if (
    typeof reason !== "string" ||
    !reason.trim() ||
    reason.length > 240 ||
    typeof cell !== "string" ||
    legacyLocalKey(cell) !== cell
  )
    fail("Choose a subhex and give a short reason.");
  if (
    !JSON.parse(c.row.controlled_cells).includes(cell) ||
    (order.op === "move" &&
      !JSON.parse(dest.row.controlled_cells).includes(order.destination))
  )
    fail("Choose a controlled subhex.");
  const old = c.state.cells[cell];
  if (order.op === "count") {
    if (
      !valid(order.residents) ||
      !valid(order.taxable) ||
      order.taxable > order.residents ||
      typeof order.confirmed !== "boolean"
    )
      fail("Check the total and taxable residents.");
    const s = c.sources.get(cell);
    const opening =
      !old || (!old.changes.length && s?.conflict && !c.row.version);
    const v = (c.state.cells[cell] = {
      residents: order.residents,
      taxable: order.taxable,
      source: opening ? "DM" : old.source,
      opening: opening ? order.residents : old.opening,
      opened: opening ? date : old.opened,
      accepted:
        s?.fingerprint ??
        JSON.stringify([null, null, null, null, null, null, null]),
      changes: old?.changes ?? [],
      confirmedBy: order.confirmed ? c.row.character_id : undefined,
      remainder: old?.residents === order.residents ? old.remainder : 0,
      ratio: order.residents ? [order.taxable, order.residents] : undefined,
    });
    remember(
      c,
      cell,
      date,
      old ? "Correction" : "Census",
      v.residents - (old?.residents ?? v.residents),
      reason.trim(),
    );
  } else if (order.op === "change") {
    if (!Number.isSafeInteger(order.delta) || !order.delta)
      fail("Enter a gain or loss.");
    adjust(c, cell, order.delta, date, "Event", reason.trim(), order.taxable);
  } else if (order.op === "move") {
    if (
      !valid(order.people) ||
      !order.people ||
      typeof order.destination !== "string" ||
      legacyLocalKey(order.destination) !== order.destination ||
      (c === dest && cell === order.destination)
    )
      fail(
        "Choose a different destination and a positive number of residents.",
      );
    adjust(c, cell, -order.people, date, "Departure", reason.trim());
    adjust(
      dest,
      order.destination,
      order.people,
      date,
      "Arrival",
      reason.trim(),
    );
  } else fail("Choose a census action.");
}
export function censusWrite(
  db: D1Database,
  c: Census,
  at: number,
  actor?: string,
) {
  return db
    .prepare(
      `INSERT INTO geo_census_log(territory_id,hex_id,character_id,actor_id,previous,through_month,recorded_at,state,changes)
  VALUES(?,?,?,?,?,?,?,?,?)`,
    )
    .bind(
      c.row.id,
      c.row.hex_id,
      c.row.character_id,
      actor ?? null,
      c.row.version ?? 0,
      c.through,
      new Date(at).toISOString(),
      JSON.stringify(c.state),
      JSON.stringify(c.changes),
    );
}
export function populationBoundary(now: Date, zone = campaignZone) {
  const day = formatDate(now, zone, "yyyy-MM-dd");
  const [year, month, date] = day.split("-").map(Number);
  const atBoundary = date === new Date(Date.UTC(year, month, 0)).getUTCDate();
  const through = atBoundary
    ? day.slice(0, 7)
    : new Date(Date.UTC(year, month - 1, 0)).toISOString().slice(0, 7);
  return { through, atBoundary, day };
}
export async function checkpointCensuses(
  db: D1Database,
  pc: string,
  now: Date,
  through: string,
  from?: string,
) {
  const holdings = await censusFor(db, pc, undefined, now.getTime());
  const out: D1PreparedStatement[] = [];
  for (const c of holdings.values()) {
    if (c.row.held_ms != null) continue;
    await advance(db, out, c, through, from);
    if (c.changed || !c.row.version)
      out.push(censusWrite(db, c, now.getTime()));
  }
  return out;
}
