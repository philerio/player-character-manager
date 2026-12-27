-- Each immutable sighting remembers the artwork at that instant. Bits
-- 0..5 and 6..11 are road and river half-edges, bit 12 is cultivated land.
ALTER TABLE geo_sight_facts ADD COLUMN drawing INTEGER NOT NULL DEFAULT 0
 CHECK(drawing BETWEEN 0 AND 8191 AND (cell_key IS NOT NULL OR drawing=0));

-- A single DM workspace per parent. Never join this to player queries.
-- Keep the revision even after discard to reject delayed saves.
CREATE TABLE geo_editor_maps (
 hex_id TEXT PRIMARY KEY REFERENCES geo_hexes(id),
 version INTEGER NOT NULL CHECK(version>0),
 stamp TEXT NOT NULL,
 actor_id TEXT NOT NULL REFERENCES players(id),
 base INTEGER NOT NULL CHECK(base>=0),
 draft TEXT CHECK(draft IS NULL OR (length(CAST(draft AS BLOB))<=800000 AND json_valid(draft))),
 published TEXT CHECK(published IS NULL OR (length(CAST(published AS BLOB))<=800000 AND json_valid(published))),
 updated_ms INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec')*1000 AS INTEGER))
) STRICT;
