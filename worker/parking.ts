// Unselected mounts stay at the prior visit. Never move an animal that was
// already parked elsewhere when its owner departs again.
export function parkAtDeparture(db: D1Database, id: string) {
  return db
    .prepare(
      `INSERT INTO settings(key,value)
 SELECT 'jobs.park.'||json_array(e.character_id,e.item_id),json_object('hex',m.hex_id,'label',x.code||coalesce(' · '||m.cell_key,''))
 FROM gear_events e JOIN geo_latest m ON m.character_id=e.character_id JOIN geo_hexes x ON x.id=m.hex_id
 WHERE e.character_id=?1 AND m.operation<>'depart'
 AND e.revision IN (SELECT max(revision) FROM gear_events WHERE character_id=?1 GROUP BY item_id)
 AND json_extract(e.state,'$.kind')='Mount' AND e.item_id<>coalesce(
 (SELECT coalesce(json_extract(choice,'$.mount'),json_extract(choice,'$.team[0]')) FROM geo_transport_choices WHERE character_id=?1),'')
 ON CONFLICT(key) DO NOTHING`,
    )
    .bind(id);
}
export const parkKey = (id: string, mount: string) =>
  "jobs.park." + JSON.stringify([id, mount]);
export const distantMount = `SELECT 1 FROM settings s WHERE s.key IN
 (SELECT 'jobs.park.'||json_array(?,value) FROM json_each(?)) AND (json_extract(s.value,'$.hex') IS NOT
 (SELECT hex_id FROM geo_latest WHERE character_id=? AND operation<>'depart') OR json_extract(s.value,'$.boarded')=1)`;
