-- DM-only revisions. The permanent name and coordinate remain in geo_sites.
-- Neither this record nor an edit creates a printed label or sighting.
CREATE TABLE geo_directory_revisions (
 site_id TEXT NOT NULL REFERENCES geo_sites(id),
 version INTEGER NOT NULL CHECK(version>0),
 actor_id TEXT NOT NULL REFERENCES players(id),
 command_id TEXT NOT NULL,
 saved_ms INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec')*1000 AS INTEGER)),
 details TEXT NOT NULL CHECK(json_valid(details) AND json_type(details)='object'),
 PRIMARY KEY(site_id,version),
 UNIQUE(actor_id,command_id)
) STRICT;
CREATE TRIGGER geo_directory_fixed BEFORE UPDATE ON geo_directory_revisions
 BEGIN SELECT raise(ABORT,'Keep site history'); END;
CREATE TRIGGER geo_directory_keep BEFORE DELETE ON geo_directory_revisions
 BEGIN SELECT raise(ABORT,'Keep site history'); END;
CREATE INDEX geo_directory_hex ON geo_sites(hex_id,cell_key,name);
