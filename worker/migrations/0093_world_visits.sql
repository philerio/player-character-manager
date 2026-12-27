-- A stopped walk keeps its booked path, edits, checks and nights. Only the
-- server's computed stopping point can satisfy the existing arrival guard.
CREATE TABLE geo_walk_ends (
 character_id TEXT NOT NULL, departure INTEGER NOT NULL,
 hex_id TEXT NOT NULL REFERENCES geo_hexes(id), cell_key TEXT, site_id TEXT,
 PRIMARY KEY(character_id,departure),
 FOREIGN KEY(character_id,departure) REFERENCES geo_walks(character_id,departure),
 FOREIGN KEY(hex_id,cell_key) REFERENCES geo_cells(hex_id,cell_key),
 FOREIGN KEY(hex_id,site_id) REFERENCES geo_sites(hex_id,id),
 CHECK(cell_key IS NULL OR site_id IS NULL)
) STRICT;
CREATE TRIGGER geo_walk_end_valid BEFORE INSERT ON geo_walk_ends WHEN NOT EXISTS(
 SELECT 1 FROM geo_walks w JOIN geo_travel_reservations r USING(character_id,departure)
 WHERE w.character_id=NEW.character_id AND w.departure=NEW.departure
 AND w.state IN ('walking','paused') AND json_extract(w.plan,'$.voyage') IS NULL)
 BEGIN SELECT raise(ABORT,'Invalid walk end constraint'); END;
CREATE TRIGGER geo_walk_end_fixed BEFORE UPDATE ON geo_walk_ends BEGIN SELECT raise(ABORT,'Keep walk end'); END;
CREATE TRIGGER geo_walk_end_keep BEFORE DELETE ON geo_walk_ends BEGIN SELECT raise(ABORT,'Keep walk end'); END;

DROP VIEW geo_effective_moves;
CREATE VIEW geo_effective_moves AS
 SELECT m.character_id,m.version,m.operation,m.saved_ms,m.request_hash,
 CASE WHEN s.hex_id IS NOT NULL THEN s.hex_id WHEN e.revision IS NULL THEN m.hex_id ELSE json_extract(e.plan,'$.destination.hexId') END hex_id,
 CASE WHEN s.hex_id IS NOT NULL THEN s.cell_key WHEN e.revision IS NULL THEN m.cell_key ELSE json_extract(e.plan,'$.destination.cellKey') END cell_key,
 CASE WHEN s.hex_id IS NOT NULL THEN s.site_id WHEN e.revision IS NULL THEN m.site_id ELSE json_extract(e.plan,'$.destination.siteId') END site_id
 FROM geo_movements m LEFT JOIN geo_walk_ends s ON s.character_id=m.character_id AND s.departure=m.version
 LEFT JOIN geo_travel_edits e ON e.character_id=m.character_id AND e.departure=m.version
 AND e.revision=(SELECT max(revision) FROM geo_travel_edits t WHERE t.character_id=m.character_id AND t.departure=m.version);

CREATE TABLE geo_exploration_requests (
 hex_id TEXT NOT NULL REFERENCES geo_hexes(id), character_id TEXT NOT NULL, visit INTEGER NOT NULL,
 PRIMARY KEY(hex_id,character_id),
 FOREIGN KEY(character_id,visit) REFERENCES geo_movements(character_id,version)
) STRICT;
CREATE TRIGGER geo_exploration_published AFTER UPDATE OF published ON geo_editor_maps WHEN NEW.published IS NOT NULL
 BEGIN DELETE FROM geo_exploration_requests WHERE hex_id=NEW.hex_id; END;
