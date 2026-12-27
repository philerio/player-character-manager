// Both the scheduler and DM calendar follow the saved deadlines of the
// original territory projects. A map work timer has a different owner.
export const developments = `
 SELECT r.id,r.character_id,r.territory_id,json_extract(r.data,'$.hexNumber') cell,
   'fields' kind,json_extract(r.data,'$.fieldExpansionCompletesAt') deadline
 FROM records r WHERE r.kind='hex' AND json_valid(r.data)
 AND NOT EXISTS(SELECT 1 FROM geo_paused_holdings q WHERE q.territory_id=r.territory_id)
 AND coalesce(json_extract(r.data,'$.fieldExpansionCompletedAt'),'')=''
 AND coalesce(json_extract(r.data,'$.fieldExpansionCompletesAt'),'')<>''
 UNION ALL
 SELECT r.id,r.character_id,r.territory_id,json_extract(r.data,'$.hexNumber'),
   'farmland',json_extract(r.data,'$.farmlandCompletesAt')
 FROM records r WHERE r.kind='hex' AND json_valid(r.data)
 AND NOT EXISTS(SELECT 1 FROM geo_paused_holdings q WHERE q.territory_id=r.territory_id)
 AND coalesce(json_extract(r.data,'$.farmlandCompletedAt'),'')=''
 AND coalesce(json_extract(r.data,'$.farmlandCompletesAt'),'')<>''`;

// A scouting return must save its report and release its own reservation in
// one transaction. Undated adventures stay open until their source ends them.
export async function returnAdventurers(
  db: D1Database,
  runId: string,
  now: number,
) {
  await db
    .prepare(
      `UPDATE character_commitments SET released_at=due_at
    WHERE rowid IN (
      SELECT rowid FROM character_commitments
      WHERE kind='adventure' AND released_at IS NULL AND source_id NOT LIKE 'scout:%'
      AND round(unixepoch(due_at,'subsec')*1000)<=?
      ORDER BY julianday(due_at), character_id LIMIT 100
    ) AND released_at IS NULL AND EXISTS(
      SELECT 1 FROM settings WHERE key='backend.scheduler' AND json_extract(value,'$.runId')=?
    )`,
    )
    .bind(now, runId)
    .run();
}
