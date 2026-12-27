-- Remember the first published figure even if a second workbook arrives before
-- the end of the month. No unpublished content belongs in the census.
CREATE VIEW geo_published_counts AS
 SELECT m.hex_id,j.key AS cell_key,json_extract(j.value,'$.hexPopulation') AS residents,
 json_extract(j.value,'$.taxablePopulation') AS taxable,m.updated_ms
 FROM geo_editor_maps m,json_each(m.published,'$.cells') j
 WHERE json_type(j.value,'$.hexPopulation')='integer';
CREATE TABLE geo_census_openings (
 hex_id TEXT NOT NULL,cell_key TEXT NOT NULL,residents INTEGER NOT NULL CHECK(residents>=0),
 taxable INTEGER CHECK(taxable BETWEEN 0 AND residents),opened_ms INTEGER NOT NULL,
 PRIMARY KEY(hex_id,cell_key), FOREIGN KEY(hex_id,cell_key) REFERENCES geo_cells(hex_id,cell_key)
) STRICT;
INSERT INTO geo_census_openings SELECT * FROM geo_published_counts;
CREATE TRIGGER geo_census_first AFTER INSERT ON geo_editor_maps WHEN NEW.published IS NOT NULL BEGIN
 INSERT OR IGNORE INTO geo_census_openings SELECT * FROM geo_published_counts WHERE hex_id=NEW.hex_id;
END;
CREATE TRIGGER geo_census_publish AFTER UPDATE OF published ON geo_editor_maps WHEN NEW.published IS NOT OLD.published BEGIN
 INSERT INTO geo_census_openings SELECT * FROM geo_published_counts WHERE hex_id=NEW.hex_id
 ON CONFLICT(hex_id,cell_key) DO NOTHING;
 INSERT INTO campaign_clocks(character_id,revision) SELECT t.character_id,1
 FROM geo_territories l JOIN territories t ON t.id=l.territory_id WHERE l.hex_id=NEW.hex_id AND t.active=1
 ON CONFLICT(character_id) DO UPDATE SET revision=revision+1;
END;

-- One checkpoint per holding and command or catch-up, with dated changes inside.
CREATE TABLE geo_census_log (
 id INTEGER PRIMARY KEY,
 territory_id TEXT NOT NULL REFERENCES territories(id),
 hex_id TEXT NOT NULL REFERENCES geo_hexes(id),
 character_id TEXT NOT NULL REFERENCES characters(id),
 actor_id TEXT REFERENCES players(id),
 previous INTEGER NOT NULL,
 through_month TEXT NOT NULL,
 recorded_at TEXT NOT NULL,
 state TEXT NOT NULL CHECK(json_type(state)='object'),
 changes TEXT NOT NULL CHECK(json_type(changes)='array'),
 UNIQUE(territory_id,hex_id,previous)
) STRICT;
CREATE INDEX geo_census_latest ON geo_census_log(territory_id,hex_id,id);
CREATE TRIGGER census_chain BEFORE INSERT ON geo_census_log WHEN
 NEW.previous<>coalesce((SELECT max(id) FROM geo_census_log WHERE territory_id=NEW.territory_id AND hex_id=NEW.hex_id),0)
 OR NOT EXISTS (SELECT 1 FROM geo_holding_control WHERE territory_id=NEW.territory_id
 AND hex_id=NEW.hex_id AND character_id=NEW.character_id AND cell_key='4.4')
 BEGIN SELECT raise(ABORT,'Census revision changed'); END;
CREATE TRIGGER census_clock AFTER INSERT ON geo_census_log BEGIN
 INSERT INTO campaign_clocks(character_id,revision) VALUES(NEW.character_id,1)
 ON CONFLICT(character_id) DO UPDATE SET revision=revision+1;
 INSERT INTO revisions(character_id,tab,revision,updated_at) VALUES(NEW.character_id,'territories',1,NEW.recorded_at)
 ON CONFLICT(character_id,tab) DO UPDATE SET revision=revision+1,updated_at=excluded.updated_at;
END;
CREATE TRIGGER census_fixed BEFORE UPDATE ON geo_census_log BEGIN SELECT raise(ABORT,'Preserve census history'); END;
CREATE TRIGGER census_keep BEFORE DELETE ON geo_census_log BEGIN SELECT raise(ABORT,'Preserve census history'); END;
