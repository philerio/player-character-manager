import type { CharacterReader } from "./permissions";
import type { Row } from "./ruleContext";

// Never return the legacy JSON blob, nested assets, links or webhook settings.
export function selectFields(row: Row, fields: readonly string[]) {
  return Object.fromEntries(
    fields
      .filter(
        (key) =>
          Object.hasOwn(row, key) &&
          ["number", "boolean", "string"].includes(typeof row[key]),
      )
      .map((key) => [key, row[key]]),
  );
}
const kinds = {
  journal: "journal",
  hirelings: "retainer",
  orders: "custom",
  scouting: "scouting",
  hexes: "hex",
};
const fields = {
  territories: ["name", "hexNumber", "population", "payChurchTithe"],
  journal: ["title", "category", "notes", "createdAt", "updatedAt"],
  hirelings: [
    "name",
    "type",
    "role",
    "level",
    "wageGp",
    "costCoin",
    "wageFrequency",
    "hiringDate",
    "men",
    "status",
  ],
  orders: [
    "objective",
    "missionLocation",
    "startDate",
    "durationDays",
    "completesAt",
    "men",
    "officerName",
    "officerRole",
    "additionalNotes",
    "status",
  ],
  scouting: [
    "hexNumber",
    "mapX",
    "mapY",
    "men",
    "status",
    "startedAt",
    "completesAt",
    "completedAt",
    "missionOutcome",
    "scoutsKilled",
    "survivors",
    "encounteredInhabitants",
    "populationAdded",
    "strandedMen",
    "officerName",
    "officerRole",
  ],
  hexes: [
    "hexNumber",
    "mapX",
    "mapY",
    "title",
    "contents",
    "terrain",
    "inhabitants",
    "dungeon",
    "settlement",
    "settlementName",
    "details",
    "hexPopulationValue",
    "cerealFields",
    "cottonFields",
    "pastureFields",
    "isDiscovered",
    "dmRevealed",
    "dmOnlyInformation",
    "reaction",
  ],
};
const live = {
  territories: "r.active=1",
  journal: "NOT coalesce(json_extract(r.data,'$.deleted'),0)",
  hirelings: "coalesce(json_extract(r.data,'$.active'),1)",
  orders:
    "coalesce(json_extract(r.data,'$.status'),'scheduled') IN ('scheduled','active')",
  scouting:
    "coalesce(json_extract(r.data,'$.status'),'active') NOT IN ('cancelled','canceled')",
  hexes: "1",
};
export function checkLand(access: CharacterReader, ids: string[]) {
  if (ids.length)
    access.requireCurrent(
      `NOT EXISTS(SELECT 1 FROM json_each(?) i WHERE NOT EXISTS(
    SELECT 1 FROM territories t WHERE t.active=1 AND t.id=i.value AND t.character_id=?))`,
      JSON.stringify([...new Set(ids)]),
      access.target.id,
    );
}

export async function lookupRecords(
  access: CharacterReader,
  topic: keyof typeof fields,
  search: string,
  page: number,
  pageSize: number,
) {
  const lands = topic === "territories";
  const located =
    topic === "hexes" || topic === "orders" || topic === "scouting";
  const columns = fields[topic];
  // Search only values that could appear in a result. SQL fragments are
  // constants. Character, record kind, search and paging are bound data.
  const match = search
    ? `AND EXISTS(SELECT 1 FROM json_each(r.data) j WHERE j.type IN ('text','integer','real')
    AND j.key IN (SELECT value FROM json_each(?)) AND instr(lower(j.value),lower(?))>0)`
    : "";
  const { results } = await access.db
    .prepare(
      `SELECT r.id,r.data,${located ? "r.territory_id" : "NULL"} territoryId
    FROM ${lands ? "territories" : "records"} r ${located ? "JOIN territories t ON t.id=r.territory_id AND t.character_id=r.character_id AND t.active=1" : ""}
    WHERE r.character_id=? ${lands ? "" : "AND r.kind=?"} AND ${live[topic]} ${match}
    ORDER BY ${lands ? "" : "r.updated_at DESC,"}r.id LIMIT ? OFFSET ?`,
    )
    .bind(
      access.target.id,
      ...(lands ? [] : [kinds[topic]]),
      ...(search ? [JSON.stringify(columns), search] : []),
      pageSize + 1,
      page * pageSize,
    )
    .all<{ id: string; territoryId: string | null; data: string }>();
  const rows = results.slice(0, pageSize);
  if (located || lands)
    checkLand(
      access,
      rows.map((r) => r.territoryId ?? r.id),
    );
  return {
    items: rows.map(({ id, data, territoryId }) => ({
      id,
      ...(territoryId ? { territoryId } : {}),
      ...selectFields(JSON.parse(data), columns),
    })),
    ...(results.length > pageSize ? { nextPage: page + 1 } : {}),
  };
}
