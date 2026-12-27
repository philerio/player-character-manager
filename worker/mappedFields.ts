import type { Mix } from "../shared/capacity";
import type { Footprint } from "../shared/land";
import { fields } from "../shared/mapEditor";

// A published field symbol is the DM's record of an established farm. Read
// the current map once per holding. Drafts and historic uploads add no area.
export const mappedFieldsSql = `SELECT j.cell, j.card, s.data AS plan
 FROM territories t JOIN geo_territories l ON l.territory_id=t.id
 JOIN (SELECT cell,max(card) AS card FROM (
 SELECT j.key AS cell, 0 AS card FROM geo_territories l
 JOIN geo_editor_maps m ON m.hex_id=l.hex_id
 JOIN json_each(m.published,'$.cells') j
 WHERE l.territory_id=?1 AND (json_extract(j.value,'$.drawing') & ${fields})<>0
 AND json_extract(j.value,'$.terrain') NOT IN ('Pond','Ocean')
 UNION ALL
 SELECT g.cell_key, 1 FROM geo_legacy_records g
 JOIN records r ON r.id=g.record_id AND r.kind='hex'
 JOIN territories t ON t.id=g.territory_id AND t.character_id=r.character_id
 WHERE g.territory_id=?1 AND g.kind='hex' AND g.cell_key IS NOT NULL
 AND json_extract(r.data,'$.establishedFields')=1
 AND lower(trim(json_extract(r.data,'$.terrain'))) NOT IN ('ocean','pond','lake')
 AND coalesce(json_extract(r.data,'$.characterId'),r.character_id)=r.character_id
 AND coalesce(json_extract(r.data,'$.territoryId'),r.territory_id)=r.territory_id
 AND coalesce(json_extract(r.data,'$.hexId'),r.id)=r.id
 ) GROUP BY cell) j
 LEFT JOIN geo_land_settings s ON s.id=(
   SELECT max(id) FROM geo_land_settings
   WHERE character_id=t.character_id AND force_id=json_array('fields',t.id,l.hex_id,j.cell))
 WHERE t.id=?1 AND EXISTS(SELECT 1 FROM geo_domain_cells g WHERE g.territory_id=t.id AND g.cell_key=j.cell)
 AND NOT EXISTS(SELECT 1 FROM geo_razed_fields d WHERE d.hex_id=l.hex_id AND d.cell_key=j.cell)`;

export type FieldPlan = { mix?: Mix; match?: string };
export type MappedField = { cell: string; card: number; plan: string | null };

export function knownFields(
  memories: { cellKey?: string; drawing?: number; level?: string }[],
) {
  return new Set(
    memories
      .filter((m) => m.level !== "Rumored" && (m.drawing ?? 0) & fields)
      .map((m) => m.cellKey),
  );
}

// Projects also draw a field symbol, even for partial areas and dedicated
// pasture or orchards. Their actual acreage and completion rules take priority.
export function hasFieldWork(work: Pick<Footprint, "kind" | "status">[]) {
  return work.some(
    (w) =>
      w.status !== "cancelled" &&
      w.status !== "denied" &&
      (["field", "pasture", "orchard", "timber"].includes(w.kind) ||
        (w.status !== "done" && ["clear", "scrub"].includes(w.kind))),
  );
}

// Keep a crop plan across reimports. The player's change must preserve any
// private match made by the DM without sending the reference to the player.
export function saveFieldPlan(
  db: D1Database,
  characterId: string,
  actorId: string,
  territoryId: string,
  hexId: string,
  cell: string,
  change: { mix: Mix } | { match: string | null },
) {
  return db
    .prepare(
      `INSERT INTO geo_land_settings(character_id,force_id,actor_id,data)
    SELECT ?1,?2,?3,json_patch(coalesce((SELECT data FROM geo_land_settings
      WHERE character_id=?1 AND force_id=?2 ORDER BY id DESC LIMIT 1),'{}'),?4)`,
    )
    .bind(
      characterId,
      JSON.stringify(["fields", territoryId, hexId, cell]),
      actorId,
      JSON.stringify(change),
    );
}
