-- Existing map orders have no trip and remain manual. Only due returns are
-- visited by the clock. A returned review has no personnel commitments.
CREATE INDEX map_scout_due ON records(json_extract(data,'$.trip.due'),id)
 WHERE kind='map-scout' AND json_extract(data,'$.status')='active';
CREATE INDEX map_scout_review ON records(character_id,id)
 WHERE kind='map-scout' AND json_extract(data,'$.status')='review';

-- Keep historical snapshots intact. An early DM completion uses what has
-- already been published. A late job uses what was there when searching ended.
DROP TRIGGER geo_discovery_finish;
CREATE TRIGGER geo_discovery_finish AFTER UPDATE OF data ON records
 WHEN NEW.kind='scouting' AND json_extract(NEW.data,'$.status')='completed'
 AND json_extract(OLD.data,'$.status') IS NOT 'completed'
 BEGIN
 INSERT INTO geo_discovery_scouts(mission,character_id,fact_id,zone,saved_ms)
 SELECT NEW.id,NEW.character_id,f.id,
 CASE WHEN json_extract(NEW.data,'$.trip.searched') IS NOT NULL THEN 'America/New_York'
 ELSE coalesce((SELECT value FROM settings WHERE key='campaignTimeZone'),'UTC') END,
 min(coalesce(json_extract(NEW.data,'$.trip.searched'),9007199254740991),CAST(unixepoch('subsec')*1000 AS INTEGER))
 FROM geo_legacy_records g
 JOIN territories t ON t.id=g.territory_id AND t.active=1 AND t.character_id=NEW.character_id
 JOIN geo_sight_facts f ON f.id=(SELECT x.id FROM geo_sight_facts x
  WHERE x.hex_id=g.hex_id AND x.cell_key=g.cell_key AND x.site_id IS NULL
  AND x.saved_ms<=coalesce(json_extract(NEW.data,'$.trip.searched'),9007199254740991)
  ORDER BY x.id DESC LIMIT 1)
 WHERE g.kind='scouting' AND g.record_id=NEW.id AND f.discovery IS NOT NULL
 ON CONFLICT(mission) DO NOTHING;
 END;
