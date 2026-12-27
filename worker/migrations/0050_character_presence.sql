-- Absence of a row means unplaced. Never infer where someone is from
-- ownership, the currently displayed map, a mission or a previous visit.
CREATE TABLE geo_movements (
 character_id TEXT NOT NULL REFERENCES characters(id),
 version INTEGER NOT NULL CHECK(version>0),
 actor_id TEXT NOT NULL REFERENCES players(id),
 command_id TEXT NOT NULL CHECK(length(command_id) BETWEEN 1 AND 120),
 request_hash TEXT NOT NULL CHECK(length(request_hash)=64),
 operation TEXT NOT NULL CHECK(operation IN ('place','depart','arrive')),
 hex_id TEXT NOT NULL REFERENCES geo_hexes(id),
 cell_key TEXT,
 site_id TEXT,
 saved_ms INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec')*1000 AS INTEGER)),
 PRIMARY KEY(character_id,version),
 UNIQUE(actor_id,command_id),
 CHECK(cell_key IS NULL OR site_id IS NULL),
 FOREIGN KEY(hex_id,cell_key) REFERENCES geo_cells(hex_id,cell_key),
 FOREIGN KEY(hex_id,site_id) REFERENCES geo_sites(hex_id,id)
) STRICT;
CREATE VIEW geo_latest AS SELECT m.* FROM geo_movements m
 WHERE NOT EXISTS(SELECT 1 FROM geo_movements n
   WHERE n.character_id=m.character_id AND n.version>m.version);
-- The destination of an unfinished trip is never an access grant.
CREATE VIEW geo_presence AS
 SELECT character_id,version,hex_id,cell_key,site_id FROM geo_latest WHERE operation<>'depart';
CREATE INDEX geo_by_hex ON geo_movements(hex_id,character_id,version);

-- A new placement supersedes any pending trip. Normal arrival can only
-- confirm the exact destination of the immediately preceding departure.
CREATE TRIGGER geo_move_check BEFORE INSERT ON geo_movements WHEN
 NEW.version<>coalesce((SELECT max(version) FROM geo_movements WHERE character_id=NEW.character_id),0)+1
 OR NOT EXISTS(SELECT 1 FROM players a JOIN characters c ON c.id=NEW.character_id
   JOIN players o ON o.id=c.player_id WHERE a.id=NEW.actor_id AND a.active=1 AND c.active=1
   AND o.active=1 AND o.role='player' AND
   (a.role='dm' OR (NEW.operation<>'place' AND c.player_id=a.id)))
 OR (NEW.operation='depart' AND NOT EXISTS(
   SELECT 1 FROM geo_presence p WHERE p.character_id=NEW.character_id
    AND (p.hex_id<>NEW.hex_id OR p.cell_key IS NOT NEW.cell_key OR p.site_id IS NOT NEW.site_id)))
 OR (NEW.operation='arrive' AND NOT EXISTS(
   SELECT 1 FROM geo_latest p WHERE p.character_id=NEW.character_id AND p.operation='depart'
    AND p.hex_id=NEW.hex_id AND p.cell_key IS NEW.cell_key AND p.site_id IS NEW.site_id))
 BEGIN SELECT raise(ABORT,'Location constraint'); END;
CREATE TRIGGER geo_move_fixed BEFORE UPDATE ON geo_movements BEGIN SELECT raise(ABORT,'Keep movement history'); END;
CREATE TRIGGER geo_move_keep BEFORE DELETE ON geo_movements BEGIN SELECT raise(ABORT,'Keep movement history'); END;
