-- A territorial grant covers every cell, without creating a sighting.
-- A disputed active claim confers no map authority until reconciled.
CREATE VIEW geo_holding_control AS
 SELECT l.territory_id,l.hex_id,t.character_id,c.cell_key
 FROM geo_territories l JOIN territories t ON t.id=l.territory_id AND t.active=1
 JOIN geo_cells c ON c.hex_id=l.hex_id
 WHERE NOT EXISTS(SELECT 1 FROM geo_territories other
   JOIN territories rival ON rival.id=other.territory_id AND rival.active=1
   WHERE other.hex_id=l.hex_id AND other.territory_id<>l.territory_id);

-- A stable identity and an opened success are required. Do not count the
-- automatic center, manual reveals, partial failures or another PC's scout.
CREATE VIEW geo_holding_success AS
 SELECT r.id AS mission,r.character_id,r.territory_id,g.hex_id,g.cell_key,
 trim(json_extract(r.data,'$.resultsViewedAt')) AS opened,
 s.fact_id
 FROM records r JOIN geo_legacy_records g ON g.kind=r.kind AND g.record_id=r.id
 JOIN territories t ON t.id=r.territory_id AND t.character_id=r.character_id AND t.active=1
 LEFT JOIN geo_discovery_scouts s ON s.mission=r.id
 WHERE r.kind='scouting' AND g.cell_key IS NOT NULL
 AND coalesce(json_extract(r.data,'$.characterId'),r.character_id)=r.character_id
 AND coalesce(json_extract(r.data,'$.territoryId'),r.territory_id)=r.territory_id
 AND coalesce(json_extract(r.data,'$.missionId'),r.id)=r.id
 AND json_extract(r.data,'$.status')='completed'
 AND json_type(r.data,'$.resultsViewedAt')='text'
 AND length(trim(json_extract(r.data,'$.resultsViewedAt')))>0;

-- Only an explicitly reviewed player summary belongs here. Source records
-- remain untouched. Separate from subscriptions, payments and live sightings.
CREATE TABLE geo_holding_reports (
 mission TEXT PRIMARY KEY,
 territory_id TEXT NOT NULL REFERENCES territories(id),
 character_id TEXT NOT NULL REFERENCES characters(id),
 hex_id TEXT NOT NULL,
 cell_key TEXT NOT NULL,
 opened TEXT NOT NULL,
 campaign_date TEXT NOT NULL CHECK(length(trim(campaign_date)) BETWEEN 1 AND 60),
 source TEXT NOT NULL CHECK(length(trim(source)) BETWEEN 1 AND 80),
 report TEXT NOT NULL CHECK(length(trim(report)) BETWEEN 1 AND 500),
 terrain TEXT,
 landmark TEXT CHECK(landmark IS NULL OR landmark <> 'Dungeon'),
 actor_id TEXT NOT NULL REFERENCES players(id),
 saved_ms INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec')*1000 AS INTEGER)),
 FOREIGN KEY(hex_id,cell_key) REFERENCES geo_cells(hex_id,cell_key)
) STRICT;
CREATE INDEX geo_holding_reports_pc ON geo_holding_reports(character_id,hex_id,cell_key);
CREATE TRIGGER geo_holding_reports_fixed BEFORE UPDATE ON geo_holding_reports
 BEGIN SELECT raise(ABORT,'Keep reviewed scouting reports'); END;
CREATE TRIGGER geo_holding_reports_keep BEFORE DELETE ON geo_holding_reports
 BEGIN SELECT raise(ABORT,'Keep reviewed scouting reports'); END;
