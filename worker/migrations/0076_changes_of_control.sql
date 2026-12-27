-- Explicitly divided maps keep one controller per parcel. Unadjudicated
-- competing grants continue to block each other, including after a split.
CREATE TABLE geo_parcel_grants (
 hex_id TEXT NOT NULL, cell_key TEXT NOT NULL, territory_id TEXT NOT NULL REFERENCES geo_territories(territory_id),
 PRIMARY KEY(hex_id,cell_key), FOREIGN KEY(hex_id,cell_key) REFERENCES geo_cells(hex_id,cell_key)
) STRICT;
CREATE INDEX geo_grant_owner ON geo_parcel_grants(territory_id,cell_key);
-- An inactive holding in custody retains its account and historical owner
-- reference. It confers no player authority and runs no economy.
CREATE TABLE geo_custody (
 territory_id TEXT PRIMARY KEY REFERENCES geo_territories(territory_id),
 since_ms INTEGER NOT NULL
) STRICT;
CREATE VIEW geo_domain_cells AS
 SELECT l.territory_id,l.hex_id,t.character_id,c.cell_key,k.since_ms
 FROM geo_territories l JOIN territories t ON t.id=l.territory_id
 LEFT JOIN geo_custody k ON k.territory_id=t.id
 JOIN geo_cells c ON c.hex_id=l.hex_id
 WHERE (t.active=1 OR k.territory_id IS NOT NULL)
 AND (NOT EXISTS(SELECT 1 FROM geo_parcel_grants g WHERE g.hex_id=l.hex_id)
      OR EXISTS(SELECT 1 FROM geo_parcel_grants g WHERE g.hex_id=l.hex_id AND g.cell_key=c.cell_key AND g.territory_id=t.id))
 AND NOT EXISTS(SELECT 1 FROM geo_territories other JOIN territories rival ON rival.id=other.territory_id
 LEFT JOIN geo_custody rk ON rk.territory_id=rival.id
 WHERE other.hex_id=l.hex_id AND other.territory_id<>l.territory_id AND (rival.active=1 OR rk.territory_id IS NOT NULL)
 AND NOT EXISTS(SELECT 1 FROM geo_parcel_grants g WHERE g.hex_id=l.hex_id AND g.territory_id=other.territory_id));
DROP VIEW geo_holding_control;
CREATE VIEW geo_holding_control AS SELECT territory_id,hex_id,character_id,cell_key
 FROM geo_domain_cells WHERE since_ms IS NULL;

DROP TRIGGER census_chain;
CREATE TRIGGER census_chain BEFORE INSERT ON geo_census_log WHEN
 NEW.previous<>coalesce((SELECT max(id) FROM geo_census_log WHERE territory_id=NEW.territory_id AND hex_id=NEW.hex_id),0)
 OR NOT EXISTS (SELECT 1 FROM geo_domain_cells WHERE territory_id=NEW.territory_id
 AND hex_id=NEW.hex_id AND character_id=NEW.character_id)
 BEGIN SELECT raise(ABORT,'Census revision changed'); END;

CREATE TABLE geo_control_history (
 id INTEGER PRIMARY KEY, actor_id TEXT NOT NULL REFERENCES players(id),
 command_id TEXT NOT NULL, territory_id TEXT NOT NULL REFERENCES territories(id),
 destination TEXT REFERENCES territories(id), hex_id TEXT NOT NULL,
 recorded_ms INTEGER NOT NULL, data TEXT NOT NULL CHECK(json_valid(data)),
 UNIQUE(actor_id,command_id)
) STRICT;
CREATE INDEX geo_control_events ON geo_control_history(hex_id,id);
CREATE TRIGGER geo_control_fixed BEFORE UPDATE ON geo_control_history BEGIN SELECT raise(ABORT,'Keep control history'); END;
CREATE TRIGGER geo_control_keep BEFORE DELETE ON geo_control_history BEGIN SELECT raise(ABORT,'Keep control history'); END;

-- Keep the original mission evidence with its author. The historical
-- territory identifier stays in the JSON and in the control history.
-- The composite records FK must hold at the end of the owner UPDATE.
CREATE TRIGGER geo_change_owner AFTER UPDATE OF character_id ON territories
 WHEN NEW.character_id<>OLD.character_id AND EXISTS(
 SELECT 1 FROM geo_control_history WHERE territory_id=NEW.id AND destination=NEW.id)
 BEGIN
 UPDATE records SET territory_id=NULL WHERE territory_id=NEW.id AND kind<>'hex';
 UPDATE records SET character_id=NEW.character_id,
   data=json_set(data,'$.characterId',NEW.character_id,'$.dmRevealed',json('false'),'$.captured',1)
   WHERE territory_id=NEW.id AND kind='hex';
 END;

-- A burned map farm cannot return on reimport of the same workbook.
CREATE TABLE geo_razed_fields (
 hex_id TEXT NOT NULL, cell_key TEXT NOT NULL, PRIMARY KEY(hex_id,cell_key),
 FOREIGN KEY(hex_id,cell_key) REFERENCES geo_cells(hex_id,cell_key)
) STRICT;
