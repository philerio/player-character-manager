import { partiesSql } from "./tradeBook";
import { mapPositions } from "./mapPositions";
import { preserveMarket } from "./market";
import {
  addresses,
  issues,
  recordAt,
  validDraft,
  type MapDraft,
  type Workspace,
  type SightPreview,
} from "../shared/mapEditor";
import { ApiError } from "./errors";
import { readFact, storedFact } from "./mapFacts";
import { checkLinks } from "./siteDirectory";
import { approaches, checkExits } from "./routes";
import type { Site } from "../shared/knowledge";
import { memory, rememberedCells, scoutingMarks } from "./knowledge";
import type { SessionAccess, CampaignReader } from "./permissions";
import type { Row } from "./ruleContext";

const changed = () =>
  new ApiError(
    409,
    "Someone changed the map. Reload the editor to review the latest version.",
  );
const baseSql =
  "SELECT coalesce(max(id),0) FROM geo_sight_facts WHERE hex_id=? AND cell_key IS NOT NULL";
const revision =
  "SELECT coalesce((SELECT version FROM geo_editor_maps WHERE hex_id=?),0)";
export async function readWorkspace(
  access: CampaignReader,
  hexId: string,
  guard = true,
): Promise<Workspace> {
  const { db } = access;
  const state = await db
    .prepare(
      `SELECT e.*,(${baseSql}) as latest, EXISTS(SELECT 1 FROM bot_actions b WHERE b.kind='map' AND b.subject=h.id AND b.result=e.version) bot FROM geo_hexes h LEFT JOIN geo_editor_maps e ON h.id=e.hex_id WHERE h.id=?`,
    )
    .bind(hexId, hexId)
    .first<Row>();
  if (!state) throw new ApiError(404, "Unknown regional hex.");
  const base = state.latest,
    version = state.version ?? 0;
  if (guard)
    access.requireCurrent(
      `(${baseSql})=? AND (${revision})=?`,
      hexId,
      base,
      hexId,
      version,
    );
  const published: MapDraft = state.published
    ? JSON.parse(state.published)
    : { cells: {} };
  const rows = await db
    .prepare(
      "SELECT * FROM geo_sight_latest WHERE hex_id=? AND cell_key IS NOT NULL",
    )
    .bind(hexId)
    .all<Row>();
  for (const row of rows.results) {
    const f = readFact(row);
    const c = published.cells[f.cell_key] ?? {};
    const generated = recordAt(
      {
        ...published,
        cells: { ...published.cells, [f.cell_key]: { ...c, description: "" } },
      },
      f.cell_key,
    ).description;
    const d = f.discovery;
    const sameMarker =
      c.landmark === (d?.landmark ?? f.landmark) &&
      (c.siteName?.trim() || undefined) === d?.siteName;
    const empty =
      !f.observable &&
      !f.terrain &&
      !f.landmark &&
      !f.activity &&
      (!f.drawing || !generated) &&
      f.description === "Unmapped";
    published.cells[f.cell_key] = {
      notes: c.notes,
      hexPopulation: c.hexPopulation,
      taxablePopulation: c.taxablePopulation,
      populationGroups: c.populationGroups,
      imported: c.imported,
      suggestion: c.suggestion,
      proposed: c.proposed,
      terrain: f.terrain ?? undefined,
      landmark: d?.landmark ?? f.landmark ?? undefined,
      siteName: d?.siteName,
      directoryId: sameMarker ? c.directoryId : undefined,
      siteNotes: sameMarker ? c.siteNotes : undefined,
      sites: d?.sites?.map((s: Site, i: number) => {
        const old = c.sites?.[i];
        return old &&
          s.landmark === old.landmark &&
          s.siteName === (old.siteName?.trim() || undefined)
          ? { ...s, directoryId: old.directoryId, siteNotes: old.siteNotes }
          : s;
      }),
      access: d?.access,
      ruled: d?.access
        ? c.ruled
        : d?.mode === "hidden"
          ? false
          : d?.mode === "mapped" && c.ruled
            ? true
            : undefined,
      inhabitants: d?.inhabitants,
      drawing: f.drawing || undefined,
      description:
        empty || (!c.description && generated === f.description)
          ? undefined
          : f.description,
      activity: f.activity || undefined,
      observable: !!f.observable,
    };
  }
  return {
    hexId,
    version,
    base,
    published,
    draft: state.draft ? JSON.parse(state.draft) : undefined,
    stale: !!state.draft && state.base !== base,
    ...(state.bot && state.draft ? { botDraft: true as const } : {}),
  };
}

async function change(access: SessionAccess, input: Row) {
  const w = await readWorkspace(access, input.hexId, false);
  const { batch, version, writeIndex } = await prepareChange(access, w, input);
  const results = await access.batch(batch);
  if (!results[writeIndex].results.length) throw changed();
  return { ok: true, hexId: input.hexId, version };
}
export function prepareDraftSave(
  access: CampaignReader,
  w: Workspace,
  draft: MapDraft,
) {
  if (w.stale) throw changed();
  return prepareChange(access, w, {
    hexId: w.hexId,
    base: w.base,
    expectedVersion: w.version,
    operation: "save",
    draft,
  });
}
async function prepareChange(access: CampaignReader, w: Workspace, input: Row) {
  const { operation, hexId, base, expectedVersion } = input;
  if (w.version !== expectedVersion || w.base !== base) throw changed();
  const publish = operation === "publish";
  if (operation !== "save" && !publish && operation !== "discard")
    throw new ApiError(400, "Unknown map operation.");
  if (operation === "save" && !validDraft(input.draft))
    throw new ApiError(
      400,
      "Check the draft coordinates, text, symbols and reference size.",
    );
  if (operation !== "save" && !w.draft) throw changed();
  if (publish && w.stale) throw changed();
  if (publish && (!validDraft(w.draft) || issues(w.draft).length))
    throw new ApiError(400, "Resolve flagged cells before publishing.");
  if (publish || operation === "save") {
    await checkLinks(access, hexId, publish ? w.draft! : input.draft, publish);
    await checkExits(access, hexId, publish ? w.draft! : input.draft);
  }
  const db = access.db,
    stamp = crypto.randomUUID(),
    version = expectedVersion + 1;
  // Conditional version advance and subsequent writes share a transaction.
  // The server-generated stamp cannot match a previous or concurrent attempt.
  const batch: D1PreparedStatement[] = [];
  // The census trigger runs during publication and references the local grid.
  // Initialize it only for the current draft, inside the same transaction.
  if (publish)
    batch.push(
      preserveMarket(db, hexId, expectedVersion, base, Date.now()),
      db
        .prepare(
          `INSERT OR IGNORE INTO geo_local_maps(hex_id)
 SELECT hex_id FROM geo_editor_maps WHERE hex_id=? AND version=? AND (${baseSql})=?`,
        )
        .bind(hexId, expectedVersion, hexId, base),
    );
  const writeIndex = batch.length;
  batch.push(
    db
      .prepare(
        `INSERT INTO geo_editor_maps(hex_id,version,stamp,actor_id,base,draft,published)
 SELECT ?,?,?,?,?,?,? WHERE (${revision})=? AND (${baseSql})=?
 ON CONFLICT(hex_id) DO UPDATE SET version=excluded.version, stamp=excluded.stamp,actor_id=excluded.actor_id,
 base=excluded.base,draft=excluded.draft,published=CASE WHEN ?=1 THEN geo_editor_maps.draft ELSE geo_editor_maps.published END,updated_ms=excluded.updated_ms
 RETURNING version`,
      )
      .bind(
        hexId,
        version,
        stamp,
        access.player.id,
        base,
        operation === "save" ? JSON.stringify(input.draft) : null,
        null,
        hexId,
        expectedVersion,
        hexId,
        base,
        Number(publish),
      ),
  );
  if (publish) {
    const updates = addresses.flatMap((key) => {
      const after = recordAt(w.draft!, key),
        before = recordAt(w.published, key);
      return JSON.stringify(after) === JSON.stringify(before)
        ? []
        : [{ ...after, key }];
    });
    if (updates.length) {
      batch.push(
        db
          .prepare(
            `INSERT INTO geo_sight_facts(hex_id,cell_key,actor_id,description,activity,observable,terrain,landmark,drawing,discovery)
    SELECT e.hex_id,json_extract(j.value,'$.key'),e.actor_id,coalesce(nullif(json_extract(j.value,'$.description'),''),'Unmapped'),
    json_extract(j.value,'$.activity'),json_extract(j.value,'$.observable'),json_extract(j.value,'$.terrain'),json_extract(j.value,'$.landmark'),json_extract(j.value,'$.drawing'),json_extract(j.value,'$.discovery')
    FROM geo_editor_maps e,json_each(?) j WHERE e.hex_id=? AND e.stamp=?`,
          )
          .bind(JSON.stringify(updates.map(storedFact)), hexId, stamp),
      );
    }
  }
  return { batch, version, writeIndex };
}

// Preview only. Use the actual visit, its manual grants and the same historic
// snapshots as world.local. Never simulate movement or insert observations.
async function preview(
  access: SessionAccess,
  hexId: string,
): Promise<SightPreview> {
  const characterId = access.target.id,
    db = access.db;
  access.requireCurrent(
    "EXISTS(SELECT 1 FROM players WHERE id=? AND active=1 AND role='player')",
    access.target.player_id,
  );
  const p = await db
    .prepare("SELECT * FROM geo_presence WHERE character_id=? AND hex_id=?")
    .bind(characterId, hexId)
    .first<Row>();
  if (!p)
    return {
      characterId,
      hexId,
      present: false,
      allowed: [],
      memories: [],
      scouted: [],
    };
  access.requireCurrent(
    "EXISTS(SELECT 1 FROM geo_presence WHERE character_id=? AND hex_id=? AND version=?)",
    characterId,
    hexId,
    p.version,
  );
  const allowed: string[] = p.cell_key ? [p.cell_key] : [];
  if (!p.cell_key && !p.site_id) {
    const grants = await db
      .prepare(
        "SELECT cell_key FROM geo_sight_choices WHERE character_id=? AND visit=? AND hex_id=? AND enabled=1 AND cell_key IS NOT NULL",
      )
      .bind(characterId, p.version, hexId)
      .all<{ cell_key: string }>();
    allowed.push(...grants.results.map((r) => r.cell_key));
  }
  return {
    characterId,
    hexId,
    present: true,
    here: p.cell_key ?? undefined,
    allowed,
    memories: rememberedCells(hexId, await memory(access, hexId, true)).filter(
      (m) => m.place.cellKey,
    ),
    scouted: await scoutingMarks(access, hexId),
  };
}

export async function editorAction(access: SessionAccess, input: Row) {
  if (access.player.role !== "dm")
    throw new ApiError(403, "DM access required.");
  if (access.action === "world.maps") {
    // Include pending scouting even where the DM has not yet drawn a map.
    const { results } = await access.db
      .prepare(
        `
     WITH scouting AS (SELECT hex_key,count(*) scouts FROM records WHERE kind='map-scout' AND json_extract(data,'$.status') IN ('active','review') GROUP BY hex_key)
     , requests AS (SELECT r.hex_id,json_group_array(o.name) names FROM geo_exploration_requests r JOIN notice_owners o USING(character_id) GROUP BY r.hex_id)
     SELECT h.id hexId, e.draft IS NOT NULL draft, s.scouts, q.names,
       (e.published IS NOT NULL OR EXISTS(SELECT 1 FROM geo_sight_facts f WHERE f.hex_id=h.id AND f.cell_key IS NOT NULL)) published
     FROM geo_hexes h LEFT JOIN geo_editor_maps e ON e.hex_id=h.id
     LEFT JOIN scouting s ON s.hex_key=h.id
     LEFT JOIN requests q ON q.hex_id=h.id AND e.published IS NULL
     WHERE q.names IS NOT NULL OR s.scouts IS NOT NULL OR e.draft IS NOT NULL OR e.published IS NOT NULL OR EXISTS(SELECT 1 FROM geo_sight_facts f WHERE f.hex_id=h.id AND f.cell_key IS NOT NULL)
     ORDER BY q.names IS NOT NULL DESC,s.scouts DESC,e.updated_ms DESC,h.id`,
      )
      .all<Row>();
    return {
      ok: true,
      positions: await mapPositions(access.db),
      holdings: (
        await access.db
          .prepare(
            "SELECT t.id territoryId,t.name,t.hex hexId,o.name owner,t.held FROM (" +
              partiesSql +
              ") t JOIN notice_owners o ON o.character_id=t.pc ORDER BY t.name",
          )
          .all<Row>()
      ).results.map((r) => ({ ...r, held: r.held != null })),
      maps: results.map((r) => ({
        hexId: r.hexId,
        draft: !!r.draft,
        ...(r.names ? { requests: JSON.parse(r.names) } : {}),
        ...(r.scouts ? { scouts: r.scouts } : {}),
        published: !!r.published,
      })),
    };
  }
  const { hexId } = input;
  if (hexId.length > 120) throw new ApiError(400, "Invalid hex.");
  if (access.action === "world.editor.change") return change(access, input);
  if (access.action === "world.editor.preview")
    return { ok: true, ...(await preview(access, hexId)) };
  const incoming = await approaches(access, hexId);
  return {
    ok: true,
    ...(await readWorkspace(access, hexId)),
    ...(incoming.length ? { incoming } : {}),
  };
}
