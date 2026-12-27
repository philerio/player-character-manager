import { validPlace, type Place } from "../shared/presence";
import type {
  AccountOfPlace,
  CurrentDetail,
  LocalKnowledge,
  RegionalKnowledge,
} from "../shared/knowledge";
import {
  mapRecord,
  stronghold,
  siteFields,
  type MapDraft,
} from "../shared/mapEditor";
import {
  chartedSite,
  discoverySites,
  siteLabel,
  terrains,
  landmarks,
  type MapSymbols,
  type Discovery,
} from "../shared/knowledge";
import { ApiError } from "./errors";
import { scoutInhabitants, scoutSite } from "../shared/scoutSigns";
import {
  publicDrawing,
  wayFacts,
  routeArt,
  bearings,
  crossingKinds,
} from "../shared/routes";
import { playerSighting, readFact, storedFact } from "./mapFacts";
import { finishScout, freeScouts, ordersAt, scout } from "./localScouting";
import { commandHash } from "./game";
import { deliverDiscovery, searchDiscoveries } from "./disclosures";
import { requirePresence } from "./presence";
import type { MapWork, WorkTimer } from "../shared/land";
import { workAtTime } from "./landTime";
import { censusFor, mapCounts } from "./census";
import { visitorDoors } from "./settlement";
import type { SessionAccess } from "./permissions";
import { campaignZone } from "../shared/worldClock";
import { formatDate, type Row } from "./ruleContext";

function changed() {
  return new ApiError(
    409,
    "The location or details changed. Refresh the map and check again.",
  );
}
function address(hexId: string, row: Row): Place {
  return {
    hexId,
    ...(row.cell_key ? { cellKey: row.cell_key } : {}),
    ...(row.site_id ? { siteId: row.site_id } : {}),
  };
}
function symbols(row: Row): MapSymbols {
  return {
    ...(row.stops?.length ? { stops: row.stops } : {}),
    ...(row.routeReport ? { routeReport: true } : {}),
    ...(row.crossing ? { crossing: row.crossing } : {}),
    ...(row.arrows?.length ? { arrows: row.arrows } : {}),
    ...(row.drawing ? { drawing: row.drawing } : {}),
    ...(row.terrain ? { terrain: row.terrain } : {}),
    ...(row.landmark ? { landmark: row.landmark } : {}),
  };
}
function detail(hexId: string, row: Row): CurrentDetail {
  return {
    ...(row.siteCount ? { siteCount: row.siteCount } : {}),
    place: address(hexId, row),
    ...symbols(row),
    description: row.description,
    activity: row.activity,
  };
}
function dated(row: Row): AccountOfPlace {
  return {
    ...(row.level ? { level: row.level } : {}),
    kind:
      row.scout || row.source === "Scouting"
        ? "scouting"
        : row.source
          ? "report"
          : "observation",
    description: row.description,
    source: row.source ?? "Firsthand observation",
    date:
      row.campaign_date ??
      formatDate(new Date(row.saved_ms), row.zone, "yyyy-MM-dd"),
  };
}

// Internal revisions never cross the player API. Check them at the same
// final session barrier as ownership and the current visit. In particular,
// hiding a detail or revoking sight cannot race the release of live data.
async function pin(
  access: SessionAccess,
  sql: string,
  ...args: (string | number)[]
) {
  const row = await access.db
    .prepare(sql)
    .bind(...args)
    .first<{ n: number }>();
  if (!row) throw changed();
  access.requireCurrent("(" + sql + ")=?", ...args, row.n);
}
export async function memory(
  access: SessionAccess,
  hexId: string,
  withSymbols = false,
) {
  const pc = access.target.id;
  // The land command writes a new memory in the same transaction and returns only its project ID.
  if (access.action !== "world.order")
    await pin(
      access,
      "SELECT coalesce(max(id),0) n FROM geo_sight_memory WHERE character_id=? AND hex_id=?",
      pc,
      hexId,
    );
  return knownMapRecords(access.db, pc, hexId, withSymbols);
}

// The scheduler needs the same fog-filtered symbols as the owner's map.
export async function knownMapRecords(
  db: D1Database,
  pc: string,
  hexId: string,
  withSymbols: boolean,
) {
  const records = (
    await db
      .prepare(
        `WITH memories AS (
        SELECT m.*,row_number() OVER(PARTITION BY cell_key,site_id,(fact_id IS NULL),disclosure IS NULL,coalesce(json_extract(art,'$.routeReport'),0) ORDER BY id DESC) ranking
        FROM geo_sight_memory m WHERE character_id=? AND hex_id=?)
        SELECT m.id,m.cell_key,m.site_id,m.saved_ms,m.zone,m.campaign_date,m.source,coalesce(m.report,f.description) description,f.discovery,json_extract(m.disclosure,'$.level') level
        ${withSymbols ? `,json_extract(m.disclosure,'$.sites') site_labels,coalesce(f.terrain,json_extract(m.art,'$.terrain')) terrain,coalesce(f.landmark,json_extract(m.art,'$.landmark')) landmark,coalesce(f.drawing,json_extract(m.art,'$.drawing')) drawing,m.art` : ""}
        FROM memories m LEFT JOIN geo_sight_facts f ON f.id=m.fact_id
        WHERE m.ranking=1 OR m.disclosure IS NOT NULL OR json_extract(m.art,'$.routeReport')=1 ORDER BY m.id DESC`,
      )
      .bind(pc, hexId)
      .all<Row>()
  ).results.map((row) => {
    const art = row.art ? JSON.parse(row.art) : undefined;
    return playerSighting({
      ...row,
      arrows: art?.arrows,
      stops: art?.stops,
      crossing: art?.crossing,
      routeReport: art?.routeReport,
    });
  });
  if (withSymbols) {
    // A placement or completed local walk reveals only ground. Use the
    // confirmed arrival time for intermediate cells, with no later updates.
    // A first publication while still at the destination can fill an empty map.
    const visits = await db
      .prepare(
        `
      WITH stops AS (
        SELECT m.cell_key, m.saved_ms, n.saved_ms AS gone, m.version
        FROM geo_movements m LEFT JOIN geo_movements n
          ON n.character_id=m.character_id AND n.version=m.version+1
        WHERE m.character_id=?1 AND m.hex_id=?2 AND m.operation IN ('place','arrive') AND m.cell_key IS NOT NULL
        UNION ALL
        SELECT step.value, m.saved_ms, m.saved_ms, m.version
        FROM geo_movements m JOIN geo_walks w ON w.character_id=m.character_id AND w.departure=m.version-1
        JOIN json_each(w.plan,'$.path') step
        WHERE m.character_id=?1 AND m.hex_id=?2 AND m.operation='arrive' AND m.cell_key IS NOT NULL
          AND w.state='arrived' AND json_type(w.plan,'$.voyage') IS NULL
          AND json_extract(w.plan,'$.path[#-1]')=m.cell_key
          AND step.key>0 AND step.key<json_array_length(w.plan,'$.path')-1
      ), visits AS (
        SELECT *,row_number() OVER(PARTITION BY cell_key ORDER BY version DESC) AS rn FROM stops
      )
      SELECT v.cell_key, max(v.saved_ms,f.saved_ms) saved_ms, f.terrain,
        json_extract(f.discovery,'$.forestType') forest, json_extract(f.discovery,'$.landform') landform
      FROM visits v JOIN geo_sight_facts f ON f.id=coalesce(
        (SELECT max(p.id) FROM geo_sight_facts p WHERE p.hex_id=?2 AND p.cell_key=v.cell_key AND p.saved_ms<=v.saved_ms),
        (SELECT min(p.id) FROM geo_sight_facts p WHERE p.hex_id=?2 AND p.cell_key=v.cell_key AND (v.gone IS NULL OR p.saved_ms<v.gone)))
      WHERE v.rn=1 AND f.terrain IS NOT NULL`,
      )
      .bind(pc, hexId)
      .all<Row>();
    for (const visit of visits.results) {
      const terrain =
        visit.landform ??
        (visit.forest === "pine" ? "Pine forest" : visit.terrain);
      const earlier = records.find(
        (r) => r.cell_key === visit.cell_key && r.terrain,
      );
      if (
        earlier &&
        (earlier.saved_ms >= visit.saved_ms || earlier.terrain === terrain)
      )
        continue;
      records.push({
        cell_key: visit.cell_key,
        saved_ms: visit.saved_ms,
        zone: campaignZone,
        terrain,
        description: terrain,
        source: "Visit",
      });
    }
  }
  // Only the original scout's opened, successful report. The join is to
  // the frozen fact, never a current replacement or a newly linked map.
  const scouts = await db
    .prepare(
      `SELECT s.saved_ms,s.zone,f.cell_key,f.terrain,f.drawing,f.discovery
  FROM geo_discovery_scouts s
  JOIN geo_sight_facts f ON f.id=s.fact_id
  JOIN records r ON r.kind='scouting' AND r.id=s.mission AND r.character_id=s.character_id
  WHERE s.character_id=? AND f.hex_id=? AND json_extract(r.data,'$.status')='completed'
    AND json_type(r.data,'$.resultsViewedAt')='text' AND length(trim(json_extract(r.data,'$.resultsViewedAt')))>0
  ORDER BY s.saved_ms DESC,s.rowid DESC`,
    )
    .bind(pc, hexId)
    .all<Row>();
  const seen = new Set<string>();
  for (const row of scouts.results.map(readFact)) {
    if (seen.has(row.cell_key)) continue;
    seen.add(row.cell_key);
    const d: Discovery = row.discovery;
    const discovered = discoverySites(d)
      .filter(
        (s) =>
          s.mode !== "private" &&
          (s.mode !== "visit" || s.landmark === "Ruins"),
      )
      .map(scoutSite);
    const site = discovered[0]?.landmark;
    const ways = (
      d.ways ??
      wayFacts(
        { cells: { [row.cell_key]: { drawing: row.drawing } } },
        row.cell_key,
      )
    ).filter((w) => !w.secret);
    const description = [
      row.terrain,
      ...discovered.map(siteLabel),
      ...ways.map((w) => w.label),
      scoutInhabitants(d.inhabitants),
    ]
      .filter(Boolean)
      .join(" · ");
    if (description)
      records.push({
        cell_key: row.cell_key,
        saved_ms: row.saved_ms,
        zone: row.zone,
        scout: true,
        site_labels: JSON.stringify(discovered.map(siteLabel)),
        source: "Scouting",
        description,
        landmark: site,
        terrain: row.terrain,
        ...routeArt(ways),
        drawing: publicDrawing(row.drawing, d.ways),
      });
  }
  const history = await db
    .prepare(
      `
   SELECT cell_key, campaign_date, source, report AS description, terrain, landmark,
    coalesce(unixepoch(opened)*1000,0) AS saved_ms FROM geo_holding_reports
   WHERE character_id=? AND hex_id=? ORDER BY saved_ms DESC,mission`,
    )
    .bind(pc, hexId)
    .all<Row>();
  for (const row of history.results) records.push({ ...row, scout: true });
  // Remove only marks the character already had when their land was
  // damaged. New reports after a rebuild and other PCs' memories stand.
  if (withSymbols && records.length) {
    const losses = await db
      .prepare(
        `SELECT recorded_ms,
      json_extract(data,'$.burned') burned,json_extract(data,'$.removed') removed
      FROM geo_control_history WHERE hex_id=? AND json_extract(data,'$.from')=?
      AND (json_array_length(data,'$.burned')>0 OR json_array_length(data,'$.removed')>0)`,
      )
      .bind(hexId, pc)
      .all<Row>();
    for (const loss of losses.results) {
      const burned = new Set<string>(JSON.parse(loss.burned));
      const removed: Row[] = JSON.parse(loss.removed);
      for (const row of records) {
        if (row.saved_ms > loss.recorded_ms) continue;
        if (burned.has(row.cell_key) && row.drawing) row.drawing &= ~4096;
        if (
          removed.some(
            (x) => x.cell === row.cell_key && x.mark === row.landmark,
          )
        )
          delete row.landmark;
      }
    }
  }
  return records.sort((a, b) => b.saved_ms - a.saved_ms);
}
async function regional(
  access: SessionAccess,
  hexId: string,
): Promise<RegionalKnowledge> {
  // Remote knowledge is from the PC's snapshots alone. Never read the
  // current local layer, even to label an old report or count unseen facts.
  const records = await memory(access, hexId);
  return { hexId, characterId: access.target.id, accounts: records.map(dated) };
}
// Read the same work that the active character controls. A DM may inspect
// any holding. Recheck this exact set of immutable log rows at response time.
async function workAt(access: SessionAccess, hexId: string) {
  const player = access.player.role === "player";
  const args = player ? [hexId, access.target.id] : [hexId];
  const sql = `FROM geo_land_current l JOIN geo_holding_control h
      USING(character_id,territory_id,hex_id,cell_key)
    WHERE l.hex_id=? ${player ? "AND l.character_id=?" : ""}
      AND json_extract(l.data,'$.discussion') IS NULL
      AND (json_extract(l.data,'$.status') IN ('active','paused','requested','review')
        OR (json_extract(l.data,'$.status')='done' AND json_extract(l.data,'$.kind') IN ('clear','scrub')))
    ORDER BY l.id DESC`;
  const { results } = await access.db
    .prepare(
      `SELECT l.id, l.cell_key AS cell,json_extract(l.data,'$.timer') timer,
    (SELECT held_ms FROM geo_paused_holdings q WHERE q.territory_id=l.territory_id) held,
    json_extract(l.data,'$.kind') AS kind, json_extract(l.data,'$.status') AS status,
    json_extract(l.data,'$.progress') AS progress, json_extract(l.data,'$.area') AS area ${sql}`,
    )
    .bind(...args)
    .all<MapWork & { id: number; timer: string | null; held: number | null }>();
  if (!results.length) return {};
  access.requireCurrent(
    `(SELECT json_group_array(id) FROM (SELECT l.id ${sql}))=?`,
    ...args,
    JSON.stringify(results.map((r) => r.id)),
  );
  const now = Date.now();
  return {
    work: results.map(({ id, timer, held, ...item }) => {
      const projection = {
        ...item,
        timer: timer ? (JSON.parse(timer) as WorkTimer) : undefined,
      };
      workAtTime(projection, Math.min(now, held ?? now));
      return {
        ...item,
        progress: projection.progress,
        status: projection.status,
      };
    }),
  };
}

// A visitor can see a settlement without having access to its census.
async function localCounts(access: SessionAccess, hexId: string) {
  const dm = access.player.role === "dm";
  const guard =
    "SELECT DISTINCT character_id,territory_id FROM geo_holding_control WHERE hex_id=?" +
    (dm ? "" : " AND character_id=?");
  const args = dm ? [hexId] : [hexId, access.target.id];
  const grants = await access.db
    .prepare(guard)
    .bind(...args)
    .all<Row>();
  const counts: Pick<
    Extract<LocalKnowledge, { role: "dm" }>,
    "parcelCounts" | "estates"
  > = {};
  for (const { character_id: pc, territory_id: id } of grants.results) {
    const book = (await censusFor(access.db, pc, id)).get(id);
    if (!book || book.row.hex_id !== hexId) continue;
    access.requireCurrent(
      "EXISTS(" +
        guard +
        " AND territory_id=? AND character_id=?) AND coalesce((SELECT revision FROM campaign_clocks WHERE character_id=?),0)=?",
      ...args,
      id,
      pc,
      pc,
      book.row.revision,
    );
    if (dm)
      (counts.estates ??= []).push({
        territoryId: id,
        cells: JSON.parse(book.row.controlled_cells),
      });
    const { parcelCounts } = mapCounts(book, dm);
    if (parcelCounts) Object.assign((counts.parcelCounts ??= {}), parcelCounts);
  }
  return counts;
}

// An unpublished editor draft is indistinguishable from a blank hex.
const mapped =
  "EXISTS(SELECT 1 FROM geo_editor_maps WHERE hex_id=? AND published IS NOT NULL)";
async function explore(access: SessionAccess, input: Row) {
  const {
    db,
    player,
    target: { id },
  } = access;
  const { hexId, visit, commandId } = input;
  if (player.role !== "player")
    throw new ApiError(403, "Choose your own character.");
  const result = { ok: true, characterId: id };
  const hash = await commandHash(input);
  const old = await db
    .prepare(
      "SELECT action,payload_hash FROM command_receipts WHERE actor_id=? AND mutation_id=?",
    )
    .bind(player.id, commandId)
    .first<Row>();
  if (old) {
    if (old.action !== access.action || old.payload_hash !== hash)
      throw changed();
    return result;
  }
  if (
    (await requirePresence(access, hexId)) !== visit ||
    (await db
      .prepare("SELECT 1 WHERE " + mapped)
      .bind(hexId)
      .first())
  )
    throw changed();
  access.requireCurrent("NOT " + mapped, hexId);
  await access.batch([
    db
      .prepare(
        "INSERT INTO command_receipts(actor_id,mutation_id,action,character_id,payload_hash,response,created_at) VALUES(?,?,?,?,?,?,?)",
      )
      .bind(
        player.id,
        commandId,
        access.action,
        id,
        hash,
        JSON.stringify(result),
        new Date().toISOString(),
      ),
    db
      .prepare(
        "INSERT INTO geo_exploration_requests(hex_id,character_id,visit) VALUES(?,?,?) ON CONFLICT(hex_id,character_id) DO NOTHING",
      )
      .bind(hexId, id, visit),
  ]);
  return result;
}
async function local(
  access: SessionAccess,
  { hexId, visit, previewDraft }: Row,
): Promise<LocalKnowledge> {
  const { db, character } = access;
  const pc = character?.id;
  if (access.player.role === "player") {
    const actual = await requirePresence(access, hexId);
    if (actual !== visit) throw changed();
  } else if (pc) {
    // Only a DM viewing a specific, regionally placed PC gets visit controls.
    const check =
      "SELECT 1 FROM geo_presence WHERE character_id=? AND hex_id=? AND version=? AND cell_key IS NULL AND site_id IS NULL";
    if (
      !Number.isSafeInteger(visit) ||
      !(await db.prepare(check).bind(pc, hexId, visit).first())
    )
      throw changed();
    access.requireCurrent("EXISTS(" + check + ")", pc, hexId, visit);
  }
  await pin(
    access,
    "SELECT coalesce(max(id),0) n FROM geo_sight_facts WHERE hex_id=?",
    hexId,
  );
  if (pc)
    await pin(
      access,
      "SELECT coalesce(max(id),0) n FROM geo_sight_grants WHERE character_id=? AND visit=?",
      pc,
      visit,
    );
  const orders = await ordersAt(
    db,
    hexId,
    access.player.role === "dm" ? undefined : access.target.id,
  );
  const [projects, counts] = await Promise.all([
    workAt(access, hexId),
    localCounts(access, hexId),
  ]);
  if (access.player.role === "dm") {
    const { results } = await db
      .prepare(
        `SELECT f.*,g.id AS choice,g.enabled FROM geo_sight_latest f
     LEFT JOIN geo_sight_choices g ON g.character_id=? AND g.visit=? AND g.hex_id=f.hex_id
     AND g.cell_key IS f.cell_key AND g.site_id IS f.site_id
     WHERE f.hex_id=? ORDER BY f.cell_key,f.site_id`,
      )
      .bind(pc ?? null, pc ? visit : null, hexId)
      .all<Row>();
    // Allow the DM to browse a new map before the first publication. Keep
    // these symbols separate from sight, reports and editable live facts.
    let draftCells: CurrentDetail[] | undefined;
    if (previewDraft === true && !results.some((f) => f.cell_key)) {
      const draft = await db
        .prepare(
          "SELECT json_remove(draft,'$.reference') AS content FROM geo_editor_maps WHERE hex_id=? AND draft IS NOT NULL AND published IS NULL",
        )
        .bind(hexId)
        .first<{ content: string }>();
      if (draft) {
        const map: MapDraft = JSON.parse(draft.content);
        const cells = { ...map.cells };
        for (const exit of map.network?.exits ?? []) cells[exit.at] ??= {};
        draftCells = Object.entries(cells).map(([cellKey, c]) => ({
          ...routeArt(wayFacts(map, cellKey)),
          place: { hexId, cellKey },
          terrain: c.terrain,
          landmark: c.landmark,
          ...(c.sites?.length ? { siteCount: c.sites.length + 1 } : {}),
          drawing: c.drawing,
          description: [c.siteName, ...(c.sites ?? []).map(siteLabel)]
            .filter(Boolean)
            .join(" / "),
          activity: "",
        }));
      }
    }
    return {
      role: "dm",
      ...projects,
      ...counts,
      ...(draftCells ? { draftCells } : {}),
      ...(orders.length ? { orders } : {}),
      hexId,
      characterId: pc,
      facts: results.map(readFact).map((f) => ({
        ...routeArt(f.discovery?.ways ?? []),
        ...detail(hexId, f),
        ...(f.discovery
          ? {
              discovery: f.discovery,
              ...(f.discovery.sites?.length
                ? { siteCount: f.discovery.sites.length + 1 }
                : {}),
              landmark: f.discovery.landmark ?? f.landmark ?? undefined,
            }
          : {}),
        version: f.id,
        observable: !!f.observable,
        ...(pc
          ? { choice: { version: f.choice ?? 0, enabled: !!f.enabled } }
          : {}),
      })),
    };
  }
  const { results, records } = await readWalkSight(access, hexId, visit);
  // A viewed legacy report proves only the location of past scouting. No
  // legacy image, current card, other PC's missions or unseen outcome.
  const { scouted, scoutedDates } = await scoutingHistory(access, hexId);
  const listed = await db
    .prepare(
      `SELECT cell_key,discovery FROM geo_sight_latest WHERE hex_id=? AND (json_extract(discovery,'$.mode')='mapped' OR json_array_length(discovery,'$.sites')>0)`,
    )
    .bind(hexId)
    .all<Row>();
  const charted = listed.results.flatMap(
    (r) => chartedSite(address(hexId, r), JSON.parse(r.discovery)) ?? [],
  );
  const observed: CurrentDetail[] = [];
  for (const row of results.map(playerSighting)) {
    const item = detail(hexId, row);
    if (!row.passage) observed.push(item);
    if (row.passage || row.passageLabel) {
      const label = row.passageLabel ?? item;
      const i = charted.findIndex((c) => c.place.cellKey === row.cell_key);
      if (i < 0) charted.push(label);
      else charted[i] = label;
    }
  }
  const forces = await freeScouts(db, access.target.id);
  const [doors, circle, status] = await Promise.all([
    visitorDoors(access, hexId, visit),
    db
      .prepare(
        "SELECT l.caption FROM geo_presence p JOIN geo_printed_labels l USING(hex_id,site_id) WHERE p.character_id=? AND p.hex_id=? AND p.version=?",
      )
      .bind(access.target.id, hexId, visit)
      .first<{ caption: string }>(),
    db
      .prepare(
        "SELECT " +
          mapped +
          " mapped,EXISTS(SELECT 1 FROM geo_exploration_requests WHERE hex_id=? AND character_id=?) requested",
      )
      .bind(hexId, hexId, access.target.id)
      .first<Row>(),
  ]);
  return {
    role: "player",
    mapped: !!status?.mapped,
    ...(status?.requested && !status.mapped ? { requested: true } : {}),
    ...(circle ? { circle: circle.caption } : {}),
    ...counts,
    ...(doors.length ? { settlements: doors.map(({ door }) => door) } : {}),
    ...projects,
    ...(orders.length ? { orders } : {}),
    ...(forces.length ? { forces } : {}),
    ...(charted.length ? { charted } : {}),
    ...(scouted.length ? { scouted } : {}),
    ...(Object.keys(scoutedDates).length ? { scoutedDates } : {}),
    hexId,
    characterId: access.target.id,
    visit,
    observed,
    remembered: rememberedCells(
      hexId,
      records.filter(
        (m) =>
          m.source ||
          m.scout ||
          !results.some(
            (r) => r.cell_key === m.cell_key && r.site_id === m.site_id,
          ),
      ),
    ),
  };
}

export function rememberedCells(
  hexId: string,
  rows: Row[],
  includeSiteLabels = false,
) {
  return rows.map((m) => ({
    ...dated(m),
    ...symbols(m),
    // Only frozen labels already delivered to this PC. Never look up a live site or private population group.
    ...(includeSiteLabels &&
    m.landmark &&
    m.level !== "Rumored" &&
    m.site_labels
      ? { siteLabels: JSON.parse(m.site_labels) as string[] }
      : {}),
    place: address(hexId, m),
  }));
}
export async function scoutingMarks(access: SessionAccess, hexId: string) {
  return (await scoutingHistory(access, hexId)).scouted;
}
export async function scoutingHistory(access: SessionAccess, hexId: string) {
  const scouts = await access.db
    .prepare(
      `SELECT cell_key,max(date(opened)) AS opened FROM geo_holding_success
       WHERE character_id=? AND hex_id=? GROUP BY cell_key ORDER BY cell_key`,
    )
    .bind(access.target.id, hexId)
    .all<{ cell_key: string; opened: string | null }>();
  const scoutedDates: Record<string, string> = {};
  for (const r of scouts.results)
    if (r.opened && /^\d{4}-\d{2}-\d{2}$/.test(r.opened))
      scoutedDates[r.cell_key] = r.opened;
  return { scouted: scouts.results.map((r) => r.cell_key), scoutedDates };
}

async function checkPlace(access: SessionAccess, p: Place, commandId?: string) {
  if (!validPlace(p)) throw new ApiError(400, "Choose a valid position.");
  const check =
    "SELECT 1 FROM geo_hexes h LEFT JOIN geo_printed_labels l ON h.id=l.hex_id WHERE h.id=? AND h.region_id='damocles' AND (? IS NULL OR l.site_id=?)";
  const args = [p.hexId, p.siteId ?? null, p.siteId ?? null];
  if (
    !(await access.db
      .prepare(check)
      .bind(...args)
      .first())
  )
    throw new ApiError(400, "Choose a shared hex or printed settlement.");
  access.requireCurrent("EXISTS(" + check + ")", ...args);
  return p.cellKey
    ? [
        access.db
          .prepare(
            "INSERT INTO geo_local_maps(hex_id) SELECT ? WHERE NOT EXISTS(SELECT 1 FROM geo_sight_memory WHERE actor_id=? AND command_id=?) ON CONFLICT(hex_id) DO NOTHING",
          )
          .bind(p.hexId, access.player.id, commandId ?? null),
      ]
    : [];
}

async function writeFact(
  access: SessionAccess,
  {
    place,
    description,
    activity,
    observable,
    expectedVersion,
    terrain,
    landmark,
  }: Row,
) {
  const batch = await checkPlace(access, place);
  const { hexId, cellKey, siteId } = place;
  if (
    (terrain !== undefined && (!cellKey || !terrains.includes(terrain))) ||
    (landmark !== undefined && (!cellKey || !landmarks.includes(landmark)))
  )
    throw new ApiError(
      400,
      "Choose a listed terrain or landmark for a subhex.",
    );
  if (!(cellKey || siteId) || activity.length > 240)
    throw new ApiError(
      400,
      "Choose an exact position and use at most 240 characters for activity.",
    );
  const key = [hexId, cellKey ?? null, siteId ?? null];
  if (
    batch.length &&
    expectedVersion !== 0 &&
    !(await access.db
      .prepare(
        "SELECT 1 FROM geo_sight_latest WHERE id=? AND hex_id=? AND cell_key=?",
      )
      .bind(expectedVersion, hexId, cellKey)
      .first())
  )
    throw changed();
  const prior = expectedVersion
    ? await access.db
        .prepare("SELECT discovery FROM geo_sight_facts WHERE id=?")
        .bind(expectedVersion)
        .first<Row>()
    : null;
  const d: Discovery | undefined = prior?.discovery
    ? JSON.parse(prior.discovery)
    : undefined;
  const same = landmark === d?.landmark;
  const after = storedFact(
    mapRecord({
      observable,
      description,
      landmark,
      terrain,
      siteName: same ? d?.siteName : undefined,
      access: same ? d?.access : undefined,
      inhabitants: d?.inhabitants,
      ruled: stronghold(landmark)
        ? same && d?.mode === "mapped"
          ? true
          : same && d?.mode === "hidden"
            ? false
            : undefined
        : undefined,
      ...(landmark ? { sites: d?.sites } : siteFields(d?.sites ?? [])),
    }),
  );
  // A stale form must never replace a newer description or unhide it.
  if (d?.ways) after.discovery.ways = d.ways;
  batch.push(
    access.db
      .prepare(
        `INSERT INTO geo_sight_facts(hex_id,cell_key,site_id,actor_id,description,activity,observable,terrain,landmark,discovery,drawing)
 SELECT ?,?,?,?,?,?,?,?,?,?,coalesce((SELECT drawing FROM geo_sight_facts WHERE id=?),0) WHERE (SELECT coalesce(max(id),0) FROM geo_sight_facts WHERE hex_id=? AND cell_key IS ? AND site_id IS ?)=? RETURNING id`,
      )
      .bind(
        ...key,
        access.player.id,
        description.trim(),
        activity.trim(),
        Number(after.observable),
        after.terrain ?? null,
        after.landmark ?? null,
        cellKey ? JSON.stringify(after.discovery) : null,
        expectedVersion,
        ...key,
        expectedVersion,
      ),
  );
  const result = await access.batch(batch);
  if (!result[result.length - 1].results.length) throw changed();
  return { hexId };
}

async function visibility(
  access: SessionAccess,
  { hexId, visit, factId, enabled, expectedVersion }: Row,
) {
  const pc = access.target.id;
  const result = await access.first(
    access.db
      .prepare(
        `INSERT INTO geo_sight_grants(character_id,visit,fact_id,actor_id,enabled)
 SELECT p.character_id,p.version,f.id,?,? FROM geo_presence p JOIN geo_sight_latest f ON f.hex_id=p.hex_id
 LEFT JOIN geo_sight_choices g ON g.character_id=p.character_id AND g.visit=p.version AND g.hex_id=p.hex_id
 AND g.cell_key IS f.cell_key AND g.site_id IS f.site_id
 WHERE p.character_id=? AND p.version=? AND p.hex_id=? AND p.cell_key IS NULL AND p.site_id IS NULL
 AND f.id=? AND (f.observable=1 OR ?=0) AND coalesce(g.id,0)=? AND coalesce(g.enabled,0)<>? RETURNING id`,
      )
      .bind(
        access.player.id,
        Number(enabled),
        pc,
        visit,
        hexId,
        factId,
        Number(enabled),
        expectedVersion,
        Number(enabled),
      ),
  );
  if (!result) throw changed();
  return { characterId: pc };
}

async function report(access: SessionAccess, input: Row) {
  const { place, commandId, source, date, description, art } = input;
  if (
    art !== undefined &&
    (!place?.cellKey ||
      !art ||
      typeof art !== "object" ||
      Array.isArray(art) ||
      Object.keys(art).some(
        (k) =>
          ![
            "terrain",
            "landmark",
            "drawing",
            "routeReport",
            "crossing",
            "arrows",
          ].includes(k),
      ) ||
      (art.routeReport !== undefined && art.routeReport !== true) ||
      (art.crossing !== undefined && !crossingKinds.includes(art.crossing)) ||
      (art.arrows !== undefined &&
        (!Array.isArray(art.arrows) ||
          art.arrows.length > 4 ||
          art.arrows.some(
            (a: Row) =>
              !a ||
              Object.keys(a).some((k) => k !== "direction" && k !== "kind") ||
              !bearings.includes(a.direction) ||
              !["Road", "River"].includes(a.kind),
          ))) ||
      (art.terrain !== undefined && !terrains.includes(art.terrain)) ||
      (art.landmark !== undefined && !landmarks.includes(art.landmark)) ||
      (art.drawing !== undefined &&
        (!Number.isInteger(art.drawing) ||
          art.drawing < 0 ||
          art.drawing > 8191)))
  )
    throw new ApiError(400, "Invalid discovery symbols.");
  if (commandId.length > 120 || source.length > 80 || date.length > 60)
    throw new ApiError(400, "Use a short source and campaign date.");
  const batch = await checkPlace(access, place, commandId);
  if (input.reveal !== undefined) return deliverDiscovery(access, input, batch);
  if (input.routeVersion !== undefined) {
    const guard =
      "EXISTS(SELECT 1 FROM geo_sight_latest WHERE hex_id=? AND cell_key=? AND id=?)";
    if (!place.cellKey || !Number.isSafeInteger(input.routeVersion))
      throw new ApiError(400, "Check the route report.");
    access.requireCurrent(
      guard,
      place.hexId,
      place.cellKey,
      input.routeVersion,
    );
  }
  const pc = access.target.id,
    actor = access.player.id,
    hash = await commandHash(input);
  if (input.orderId !== undefined) {
    const saved = await access.db
      .prepare(
        "SELECT character_id,request_hash FROM geo_sight_memory WHERE actor_id=? AND command_id=?",
      )
      .bind(actor, commandId)
      .first<Row>();
    if (saved) {
      if (saved.character_id !== pc || saved.request_hash !== hash)
        throw changed();
      return { characterId: pc };
    }
    batch.push(
      ...(await finishScout(access, input.orderId, place, "reported")),
    );
  }
  batch.push(
    access.db
      .prepare(
        `INSERT INTO geo_sight_memory(character_id,hex_id,cell_key,site_id,actor_id,command_id,request_hash,report,source,campaign_date,art,zone)
 VALUES(?,?,?,?,?,?,?,?,?,?,?,coalesce((SELECT value FROM settings WHERE key='campaignTimeZone'),'UTC'))
 ${input.orderId === undefined ? "ON CONFLICT(actor_id,command_id) DO NOTHING" : ""}`,
      )
      .bind(
        pc,
        place.hexId,
        place.cellKey ?? null,
        place.siteId ?? null,
        actor,
        commandId,
        hash,
        description.trim(),
        input.orderId === undefined ? source.trim() : "Scouting",
        date.trim(),
        art ? JSON.stringify(art) : null,
      ),
  );
  batch.push(
    access.db
      .prepare(
        "SELECT 1 FROM geo_sight_memory WHERE actor_id=? AND command_id=? AND character_id=? AND request_hash=?",
      )
      .bind(actor, commandId, pc, hash),
  );
  const result = await access.batch(batch);
  if (!result[result.length - 1].results.length) throw changed();
  return { characterId: pc };
}

export async function knowledgeAction(access: SessionAccess, input: Row) {
  if (access.character)
    access.requireCurrent(
      "EXISTS(SELECT 1 FROM players WHERE id=? AND active=1 AND role='player')",
      access.target.player_id,
    );
  if (
    (input.hexId?.length ?? 0) > 120 ||
    (input.description?.length ?? 0) > 500
  )
    throw new ApiError(400, "Keep the description within 500 characters.");
  switch (access.action) {
    case "world.discoveries":
      return {
        ok: true,
        characterId: access.target.id,
        sites: await searchDiscoveries(access, input.query),
      };
    case "world.knowledge":
      return { ok: true, ...(await regional(access, input.hexId)) };
    case "world.explore":
      return explore(access, input);
    case "world.local":
      return { ok: true, ...(await local(access, input)) };
    case "world.fact":
      return { ok: true, ...(await writeFact(access, input)) };
    case "world.visibility":
      return { ok: true, ...(await visibility(access, input)) };
    case "world.report":
      return { ok: true, ...(await report(access, input)) };
    case "world.scout":
      return scout(access, input);
    default:
      throw new ApiError(400, "Unknown map action.");
  }
}

// Preview with this PC's own sightings, including when the DM is inspecting
// the PC. A draft, the DM's wider knowledge and another PC's map stay out.
async function readWalkSight(
  access: SessionAccess,
  hexId: string,
  visit: number,
) {
  const { db } = access;
  const { results } = await db
    .prepare(
      `SELECT o.hex_id,o.cell_key,o.site_id,o.description,o.activity,f.terrain,f.landmark,f.drawing,f.discovery FROM geo_sight_observers o
  JOIN geo_sight_facts f ON f.id=o.fact_id
  WHERE o.character_id=? AND o.visit=? AND o.hex_id=? ORDER BY o.cell_key,o.site_id`,
    )
    .bind(access.target.id, visit, hexId)
    .all<Row>();
  const records = await memory(access, hexId, true);

  return { results, records };
}

export async function routeSight(
  access: SessionAccess,
  hexId: string,
  visit: number,
): Promise<LocalKnowledge> {
  const characterId = access.target.id;
  await pin(
    access,
    "SELECT coalesce(max(id),0) n FROM geo_sight_facts WHERE hex_id=?",
    hexId,
  );
  await pin(
    access,
    "SELECT coalesce(max(id),0) n FROM geo_sight_grants WHERE character_id=? AND visit=?",
    characterId,
    visit,
  );
  const { results, records } = await readWalkSight(access, hexId, visit);
  const observed = results
    .map(playerSighting)
    .filter((r) => !r.passage)
    .map((r) => detail(hexId, r));
  const remembered = rememberedCells(
    hexId,
    records.filter(
      (m) =>
        m.source ||
        m.scout ||
        !results.some(
          (r) => r.cell_key === m.cell_key && r.site_id === m.site_id,
        ),
    ),
  );
  return { role: "player", characterId, visit, hexId, observed, remembered };
}
