-- Store cartography on the immutable fact so a past observation keeps
-- exactly its original appearance. Text-only facts remain unclassified.
ALTER TABLE geo_sight_facts ADD COLUMN terrain TEXT
 CHECK(terrain IS NULL OR (cell_key IS NOT NULL AND terrain IN ('Plain','Depression','Hills','Pond','Forest','Marsh','Rough','Scrub','Ocean')));
ALTER TABLE geo_sight_facts ADD COLUMN landmark TEXT
 CHECK(landmark IS NULL OR (cell_key IS NOT NULL AND landmark IN ('Dwelling','Thorp','Hamlet','Village','Town','City','Tower','Keep','Castle','Fort','Ruins','Tomb','Cave','Dungeon','Camp','Shrine')));
