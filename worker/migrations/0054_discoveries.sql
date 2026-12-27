-- Discovery fields are a small allowlist, separate from the raw workbook.
ALTER TABLE geo_sight_facts ADD COLUMN discovery TEXT
 CHECK(discovery IS NULL OR (cell_key IS NOT NULL AND json_valid(discovery)));
ALTER TABLE geo_sight_memory ADD COLUMN art TEXT
 CHECK(art IS NULL OR (report IS NOT NULL AND cell_key IS NOT NULL AND json_valid(art)));

-- Freeze the immutable version at successful completion, not at the next
-- read or when today's map happens to be published. Never backfill old trips.
CREATE TABLE geo_discovery_scouts (
 mission TEXT PRIMARY KEY,
 character_id TEXT NOT NULL REFERENCES characters(id),
 fact_id INTEGER NOT NULL REFERENCES geo_sight_facts(id),
 zone TEXT NOT NULL,
 saved_ms INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec')*1000 AS INTEGER))
) STRICT;
CREATE INDEX geo_discovery_by_pc ON geo_discovery_scouts(character_id,saved_ms);
CREATE TRIGGER geo_discovery_finish AFTER UPDATE OF data ON records
 WHEN NEW.kind='scouting' AND json_extract(NEW.data,'$.status')='completed'
 AND json_extract(OLD.data,'$.status') IS NOT 'completed'
 BEGIN
 INSERT INTO geo_discovery_scouts(mission,character_id,fact_id,zone)
 SELECT NEW.id,NEW.character_id,f.id,coalesce((SELECT value FROM settings WHERE key='campaignTimeZone'),'UTC')
 FROM geo_legacy_records g
 JOIN territories t ON t.id=g.territory_id AND t.active=1 AND t.character_id=NEW.character_id
 JOIN geo_sight_latest f ON f.hex_id=g.hex_id AND f.cell_key=g.cell_key
 WHERE g.kind='scouting' AND g.record_id=NEW.id AND f.discovery IS NOT NULL
 ON CONFLICT(mission) DO NOTHING;
 END;
CREATE TRIGGER geo_discovery_complete AFTER INSERT ON records
 WHEN NEW.kind='scouting' AND json_extract(NEW.data,'$.status')='completed'
 BEGIN
 INSERT INTO geo_discovery_scouts(mission,character_id,fact_id,zone)
 SELECT NEW.id,NEW.character_id,f.id,coalesce((SELECT value FROM settings WHERE key='campaignTimeZone'),'UTC')
 FROM geo_legacy_records g
 JOIN territories t ON t.id=g.territory_id AND t.active=1 AND t.character_id=NEW.character_id
 JOIN geo_sight_latest f ON f.hex_id=g.hex_id AND f.cell_key=g.cell_key
 WHERE g.kind='scouting' AND g.record_id=NEW.id AND f.discovery IS NOT NULL
 ON CONFLICT(mission) DO NOTHING;
 END;
CREATE TRIGGER geo_discovery_fixed BEFORE UPDATE ON geo_discovery_scouts BEGIN SELECT raise(ABORT,'Keep scouting history'); END;
CREATE TRIGGER geo_discovery_keep BEFORE DELETE ON geo_discovery_scouts BEGIN SELECT raise(ABORT,'Keep scouting history'); END;
