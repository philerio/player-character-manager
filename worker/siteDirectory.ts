import {
  directoryPageSize,
  siteProblem,
  type DirectorySite,
  type ServiceNpc,
  type SiteDetails,
} from "../shared/siteDirectory";
import { cellSites, type MapDraft } from "../shared/mapEditor";
import { ApiError } from "./errors";
import type { SessionAccess } from "./permissions";
import type { Row } from "./ruleContext";

const select = `SELECT s.*,p.caption, r.version,r.details,r.saved_ms FROM geo_sites s
 LEFT JOIN geo_printed_labels p ON p.site_id=s.id
 LEFT JOIN geo_directory_revisions r ON r.site_id=s.id AND r.version=(
 SELECT max(version) FROM geo_directory_revisions WHERE site_id=s.id)`;
function entry(row: Row): DirectorySite {
  const metadata = row.details ? JSON.parse(row.details) : {};
  return {
    id: row.id,
    hexId: row.hex_id,
    cellKey: row.cell_key ?? undefined,
    kind: row.kind === "settlement" ? "Settlement" : row.kind,
    name: row.name,
    caption: row.caption ?? undefined,
    version: row.version ?? 0,
    savedMs: row.saved_ms ?? undefined,
    origin: metadata.origin,
    effectiveDate: metadata.effectiveDate,
    notes: metadata.notes,
    panorama: metadata.panorama,
    ...(row.has_panorama ? { hasPanorama: true } : {}),
  };
}
function optionalText(v: unknown) {
  return (
    v === undefined ||
    (typeof v === "string" && v.length <= 160 && !v.includes("\0"))
  );
}
async function search(
  { db, player }: SessionAccess,
  { query = "", hexId, siteId, offset = 0, unplaced = false }: Row,
) {
  if (
    ![query, hexId, siteId].every(optionalText) ||
    typeof unplaced !== "boolean" ||
    !Number.isSafeInteger(offset) ||
    offset < 0
  )
    throw new ApiError(400, "Check the place search.");
  const rows = await db
    .prepare(
      (siteId
        ? select
        : select.replace(
            "r.details,",
            "json_type(r.details,'$.panorama') IS NOT NULL AS has_panorama,json_remove(r.details,'$.panorama') AS details,",
          )) +
        `
 JOIN geo_hexes h ON h.id=s.hex_id
 WHERE s.kind<>'counter' AND (? IS NULL OR s.hex_id=?) AND (? IS NULL OR s.id=?) AND (?=0 OR s.cell_key IS NULL)
 AND (?='' OR instr(lower(s.name),lower(?)) OR instr(lower(coalesce(p.caption,'')),lower(?))
 OR instr(lower(s.kind),lower(?)) OR h.code=upper(?) OR s.cell_key=?)
 ORDER BY s.name COLLATE NOCASE,s.id LIMIT ? OFFSET ?`,
    )
    .bind(
      hexId ?? null,
      hexId ?? null,
      siteId ?? null,
      siteId ?? null,
      Number(unplaced),
      ...Array(6).fill(query.trim()),
      directoryPageSize + 1,
      offset,
    )
    .all<Row>();

  const sites = rows.results.slice(0, directoryPageSize).map(entry);
  if (siteId && sites[0]?.panorama && player.role === "dm") {
    const candidates = await db
      .prepare(
        `SELECT c.service_id,c.npc_id,c.name,c.assignment,
     EXISTS(SELECT 1 FROM npc_service_matches m WHERE m.site_id=c.site_id AND m.service_id=c.service_id AND m.npc_id=c.npc_id) automatic
     FROM npc_service_choices c WHERE c.dm_id=? AND c.site_id=? AND c.version=? ORDER BY c.name COLLATE NOCASE,c.npc_id`,
      )
      .bind(player.id, siteId, sites[0].version)
      .all<Row>();
    if (candidates.results.length)
      sites[0].serviceNpcs = candidates.results.map((r): ServiceNpc => ({
        serviceId: r.service_id,
        npcId: r.npc_id,
        name: r.name,
        automatic: !!r.automatic,
        profile: JSON.parse(r.assignment).profile,
      }));
  }
  return { ok: true, sites, more: rows.results.length > directoryPageSize };
}
const conflict = () =>
  new ApiError(
    409,
    "This place changed. Reopen it in the directory before editing.",
  );
async function save(access: SessionAccess, input: Row) {
  const { siteId, expectedVersion, commandId, details } = input;
  const problem = siteProblem(details);
  if (problem) throw new ApiError(400, problem);
  if (
    !optionalText(siteId) ||
    siteId === "" ||
    siteId?.startsWith("counter/") ||
    !optionalText(commandId) ||
    (!siteId && expectedVersion !== 0)
  )
    throw new ApiError(400, "Check the place ID and revision.");
  const { db, player } = access;
  const s: SiteDetails = {
    name: details.name.trim(),
    kind: details.kind,
    hexId: details.hexId,
    cellKey: details.cellKey,
    origin: details.origin,
    effectiveDate: details.effectiveDate?.trim(),
    notes: details.notes?.trim() || undefined,
    panorama: details.panorama,
  };
  const encoded = JSON.stringify(s);
  async function replay() {
    const prior = await db
      .prepare(
        "SELECT site_id,details,version,saved_ms FROM geo_directory_revisions WHERE actor_id=? AND command_id=?",
      )
      .bind(player.id, commandId)
      .first<Row>();
    if (!prior) return;
    if (
      prior.details !== encoded ||
      prior.version !== expectedVersion + 1 ||
      (siteId && prior.site_id !== siteId)
    )
      throw conflict();
    const current = await db
      .prepare(select + " WHERE s.id=?")
      .bind(prior.site_id)
      .first<Row>();
    if (!current || current.version !== prior.version) throw conflict();
    return { ok: true, site: entry(current) };
  }
  const previous = await replay();
  if (previous) return previous;
  const current = siteId
    ? await db
        .prepare(select + " WHERE s.id=?")
        .bind(siteId)
        .first<Row>()
    : null;
  if (siteId && (!current || (current.version ?? 0) !== expectedVersion))
    throw conflict();
  if (current && current.hex_id !== s.hexId)
    throw new ApiError(400, "Keep this place in its original regional hex.");
  if (
    !(await db
      .prepare("SELECT 1 FROM geo_hexes WHERE id=?")
      .bind(s.hexId)
      .first())
  )
    throw new ApiError(400, "Choose a regional hex from the atlas.");
  const id = siteId ?? "place/" + crypto.randomUUID(),
    version = expectedVersion + 1;
  // A competing change collides with the same (site_id,version) and rolls
  // back the entire batch, including the coordinate and name change.
  const batch: D1PreparedStatement[] = [];
  if (s.cellKey)
    batch.push(
      db
        .prepare("INSERT OR IGNORE INTO geo_local_maps(hex_id) VALUES(?)")
        .bind(s.hexId),
    );
  batch.push(
    current
      ? db
          .prepare(
            "UPDATE geo_sites SET cell_key=?,kind=?,name=? WHERE id=? AND hex_id=?",
          )
          .bind(s.cellKey ?? null, s.kind, s.name, id, s.hexId)
      : db
          .prepare(
            "INSERT INTO geo_sites(id,hex_id,cell_key,kind,name) VALUES(?,?,?,?,?)",
          )
          .bind(id, s.hexId, s.cellKey ?? null, s.kind, s.name),
  );
  batch.push(
    db
      .prepare(
        "INSERT INTO geo_directory_revisions(site_id,version,actor_id,command_id,details) VALUES(?,?,?,?,?) RETURNING saved_ms",
      )
      .bind(id, version, player.id, commandId, encoded),
  );
  try {
    const results = await access.batch(batch);
    return {
      ok: true,
      site: {
        ...s,
        id,
        version,
        caption: current?.caption ?? undefined,
        savedMs: (results.at(-1)!.results[0] as Row).saved_ms,
      },
    };
  } catch (error) {
    const retry = await replay();
    if (retry) return retry;
    if (
      current &&
      (await db
        .prepare(
          "SELECT 1 FROM geo_directory_revisions WHERE site_id=? AND version=?",
        )
        .bind(id, version)
        .first())
    )
      throw conflict();
    throw error;
  }
}
export async function directoryAction(access: SessionAccess, input: Row) {
  if (access.player.role !== "dm")
    throw new ApiError(403, "DM access required.");
  return access.action === "world.sites"
    ? search(access, input)
    : save(access, input);
}

// Drafts may be out of date while the DM works. Publication requires
// the same placement, name and type, checked again in the write batch.
export async function checkLinks(
  access: Pick<SessionAccess, "db" | "requireCurrent">,
  hexId: string,
  draft: MapDraft,
  publish: boolean,
) {
  const linked = Object.entries(draft.cells).flatMap(([key, c]) =>
    cellSites(c).flatMap((s) =>
      s.directoryId
        ? [
            {
              id: s.directoryId,
              key,
              kind: s.landmark,
              name: s.siteName?.trim() ?? "",
            },
          ]
        : [],
    ),
  );
  if (!linked.length) return;
  if (new Set(linked.map((s) => s.id)).size !== linked.length)
    throw new ApiError(400, "A place can have only one symbol on this map.");
  const condition = `NOT EXISTS (SELECT 1 FROM json_each(?) j LEFT JOIN geo_sites s ON s.id=j.value->>'id'
 WHERE s.id IS NULL OR s.hex_id<>? ${publish ? "OR s.cell_key IS NOT (j.value->>'key') OR s.kind<>(j.value->>'kind') OR s.name<>(j.value->>'name')" : ""})`;
  const args = [JSON.stringify(linked), hexId];
  if (
    !(await access.db
      .prepare("SELECT 1 WHERE " + condition)
      .bind(...args)
      .first())
  )
    throw new ApiError(
      409,
      "A linked place differs from the directory. Update its map symbol from Places or unlink it before publishing.",
    );
  access.requireCurrent(condition, ...args);
}
