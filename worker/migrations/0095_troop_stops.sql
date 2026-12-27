-- Record where each Hirelings group stayed when its owner moved on.
-- A station is the default until the group has travelled and been released.
CREATE TABLE geo_troop_stops (
 character_id TEXT NOT NULL REFERENCES characters(id),
 force_id TEXT NOT NULL, unit TEXT NOT NULL,
 hex_id TEXT NOT NULL REFERENCES geo_hexes(id),
 PRIMARY KEY(character_id,force_id,unit)
) STRICT;
CREATE VIEW geo_troop_stations AS
 SELECT t.character_id, json_extract(e.value,'$.retainerId') force_id, l.hex_id
 FROM territories t JOIN geo_territories l ON l.territory_id=t.id
 JOIN geo_land_settings s ON s.id=(SELECT max(id) FROM geo_land_settings
  WHERE character_id=t.character_id AND force_id=json_array('upkeep',t.id,l.hex_id))
 JOIN json_each(s.data,'$.expenses') e
 WHERE t.active=1 AND json_extract(e.value,'$.retainerId') IS NOT NULL
 AND EXISTS(SELECT 1 FROM geo_holding_control h WHERE h.territory_id=t.id);

-- Pin previously unplaced groups to the old hex before a journey,
-- teleport or DM relocation. An attached group follows its PC instead.
CREATE TRIGGER geo_troops_stay BEFORE INSERT ON geo_movements
WHEN NEW.operation IN ('depart','place') BEGIN
 INSERT INTO geo_troop_stops(character_id,force_id,unit,hex_id)
 SELECT r.character_id,r.id,coalesce(nullif(json_extract(g.value,'$.rosterGroupId'),''),json_extract(g.value,'$.soldierType')),p.hex_id
 FROM geo_presence p JOIN records r ON r.character_id=p.character_id AND r.kind='retainer'
 JOIN json_each(r.data,'$.roster') g
 WHERE p.character_id=NEW.character_id AND p.hex_id<>NEW.hex_id
 AND json_extract(r.data,'$.type')='force' AND json_extract(g.value,'$.soldierType') IS NOT NULL
 AND NOT EXISTS(SELECT 1 FROM geo_troop_stations s WHERE s.character_id=r.character_id AND s.force_id=r.id)
 ON CONFLICT DO NOTHING;
END;

CREATE TRIGGER geo_troops_released AFTER DELETE ON geo_party_squads BEGIN
 INSERT INTO geo_troop_stops(character_id,force_id,unit,hex_id)
 SELECT OLD.character_id,json_extract(g.value,'$.retainerId'),
 coalesce(json_extract(g.value,'$.rosterGroupId'),json_extract(g.value,'$.soldierType')),p.hex_id
 FROM geo_presence p JOIN json_each(OLD.data,'$.allocations') g WHERE p.character_id=OLD.character_id
 ON CONFLICT(character_id,force_id,unit) DO UPDATE SET hex_id=excluded.hex_id;
END;
