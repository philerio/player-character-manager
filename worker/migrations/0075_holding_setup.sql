-- Map publication alone does not create an economy. These three starting
-- grants wait for the referee even if they are linked after this migration.
CREATE TABLE geo_initial_holds(
  hex_id TEXT PRIMARY KEY,
  held_ms INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec')*1000 AS INTEGER))
) STRICT;
INSERT INTO geo_initial_holds(hex_id) VALUES ('damocles/I2'),('damocles/M4'),('damocles/S13');

-- An explicit activation (held = null) overrides the initial default. Each
-- change is a new land setting. Key by controller, territory and map link.
CREATE VIEW geo_paused_holdings AS
 SELECT t.id AS territory_id,t.character_id,l.hex_id,
   CASE WHEN s.id IS NULL THEN i.held_ms ELSE json_extract(s.data,'$.held') END AS held_ms
 FROM territories t JOIN geo_territories l ON l.territory_id=t.id
 JOIN characters pc ON pc.id=t.character_id AND pc.active=1
 JOIN players p ON p.id=pc.player_id AND p.role='player' AND p.active=1
 LEFT JOIN geo_initial_holds i ON i.hex_id=l.hex_id
 LEFT JOIN geo_land_settings s ON s.id=(
   SELECT max(id) FROM geo_land_settings WHERE character_id=t.character_id
   AND force_id=json_array('setup',t.id,l.hex_id))
 WHERE t.active=1 AND CASE WHEN s.id IS NULL THEN i.held_ms ELSE json_extract(s.data,'$.held') END IS NOT NULL;
