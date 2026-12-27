import type { WorldCalendar } from "../shared/worldClock";
import { worldMoment } from "../shared/worldClock";
import { readWorldCalendar } from "./worldCalendar";
import type { Row } from "./ruleContext";

export function searchDate(calendar: WorldCalendar, searched: number) {
  const { day, month, year } = worldMoment(calendar, searched);
  return (
    calendar.months[month - 1] + " " + day + ", " + calendar.era + " " + year
  );
}

// The published version at the end of the search, including extra sites.
// A DM completing a patrol early can only use an already published map.
export const searchFactId = `(SELECT x.id FROM geo_sight_facts x
 WHERE x.hex_id=r.hex_key AND x.cell_key=json_extract(r.data,'$.cellKey')
 AND x.site_id IS NULL AND x.saved_ms<=coalesce(json_extract(r.data,'$.surveyedAt'),json_extract(r.data,'$.trip.searched'))
 ORDER BY x.id DESC LIMIT 1)`;

export const dungeonHere = `(coalesce(json_extract(f.discovery,'$.landmark'),f.landmark)='Dungeon'
 OR EXISTS (SELECT 1 FROM json_each(f.discovery,'$.sites') s WHERE json_extract(s.value,'$.landmark')='Dungeon'))`;

// A successful linked territory patrol would otherwise unlock the entire
// legacy card on opening its results. Route dungeon exceptions through the
// same DM decision as a World order before queuing any player notice.
export async function dungeonPatrols(db: D1Database, missions: Row[]) {
  const orders = new Map<string, Row>();
  if (!missions.length) return orders;
  const now = Date.now();
  const { results } = await db
    .prepare(
      `
    WITH patrols AS (
      SELECT g.record_id,g.hex_id hex_key,json_object('cellKey',g.cell_key,'surveyedAt',json_extract(j.value,'$[1]')) data
      FROM json_each(?) j JOIN geo_legacy_records g ON g.kind='scouting' AND g.record_id=json_extract(j.value,'$[0]')
      WHERE g.cell_key IS NOT NULL
    )
    SELECT r.* FROM patrols r JOIN geo_sight_facts f ON f.id=${searchFactId} WHERE ${dungeonHere}
  `,
    )
    .bind(
      JSON.stringify(
        missions.map((m) => [
          m.missionId,
          Math.min(now, m.trip?.searched ?? now),
        ]),
      ),
    )
    .all<Row>();
  if (!results.length) return orders;
  const { calendar } = await readWorldCalendar(db);
  for (const r of results) {
    const { cellKey, surveyedAt } = JSON.parse(r.data);
    orders.set(r.record_id, {
      id: crypto.randomUUID(),
      patrolId: r.record_id,
      status: "review",
      hexId: r.hex_key,
      cellKey,
      surveyedAt,
      searchDate: searchDate(calendar, surveyedAt),
      personal: false,
    });
  }
  return orders;
}
