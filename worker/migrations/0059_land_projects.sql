-- Every revision is an audit record. Only the latest revision of a project reserves a crew.
CREATE TABLE geo_land_log (
 id INTEGER PRIMARY KEY,
 project TEXT NOT NULL,
 character_id TEXT NOT NULL REFERENCES characters(id),
 territory_id TEXT NOT NULL REFERENCES territories(id),
 hex_id TEXT NOT NULL,
 cell_key TEXT NOT NULL,
 actor_id TEXT NOT NULL REFERENCES players(id),
 operation TEXT NOT NULL,
 data TEXT NOT NULL CHECK(json_valid(data) AND json_extract(data,'$.id') IS project AND json_extract(data,'$.cell') IS cell_key),
 private_data TEXT NOT NULL CHECK(json_valid(private_data)),
 saved_ms INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec')*1000 AS INTEGER)),
 FOREIGN KEY(hex_id,cell_key) REFERENCES geo_cells(hex_id,cell_key)
) STRICT;
CREATE INDEX geo_land_versions ON geo_land_log(project,id);
CREATE INDEX geo_land_owner ON geo_land_log(character_id,territory_id,id);
CREATE INDEX geo_land_parcel ON geo_land_log(hex_id,cell_key,id);
CREATE VIEW geo_land_current AS SELECT l.* FROM geo_land_log l
 WHERE NOT EXISTS (SELECT 1 FROM geo_land_log n WHERE n.project=l.project AND n.id>l.id);
CREATE TRIGGER geo_land_fixed BEFORE UPDATE ON geo_land_log BEGIN SELECT raise(ABORT,'Keep land history'); END;
CREATE TRIGGER geo_land_keep BEFORE DELETE ON geo_land_log BEGIN SELECT raise(ABORT,'Keep land history'); END;
CREATE TRIGGER geo_land_clock AFTER INSERT ON geo_land_log BEGIN
 INSERT INTO campaign_clocks(character_id,revision) VALUES(NEW.character_id,1)
 ON CONFLICT(character_id) DO UPDATE SET revision=revision+1;
END;

-- Campaign-level odds and per-character force terms are set by the DM.
CREATE TABLE geo_land_settings (
 id INTEGER PRIMARY KEY,
 character_id TEXT REFERENCES characters(id),
 force_id TEXT,
 actor_id TEXT NOT NULL REFERENCES players(id),
 data TEXT NOT NULL CHECK(json_valid(data)),
 saved_ms INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec')*1000 AS INTEGER)),
 CHECK((character_id IS NULL)=(force_id IS NULL))
) STRICT;
CREATE INDEX geo_land_setting_key ON geo_land_settings(character_id,force_id,id);
CREATE VIEW geo_land_crews AS
 SELECT p.character_id,p.territory_id,p.cell_key,p.data
 FROM geo_land_current p JOIN geo_holding_control h
 USING(character_id,territory_id,hex_id,cell_key)
 WHERE json_extract(p.data,'$.status') IN ('active','review');
