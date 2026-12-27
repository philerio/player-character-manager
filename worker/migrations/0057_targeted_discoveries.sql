-- Attach only the recipient's approved labels and level to the dated report.
-- Earlier observations and reports retain their original meaning.
ALTER TABLE geo_sight_memory ADD COLUMN disclosure TEXT
 CHECK(disclosure IS NULL OR (
 report IS NOT NULL AND site_id IS NULL AND json_valid(disclosure)
 AND json_type(disclosure,'$.sites') IS 'array'
 AND (json_extract(disclosure,'$.level') IS 'Rumored' AND cell_key IS NULL AND art IS NULL
 OR cell_key IS NOT NULL AND coalesce(json_extract(disclosure,'$.level'),'') IN ('Located','Visited','Surveyed'))));
CREATE INDEX geo_targeted_by_pc ON geo_sight_memory(character_id,id DESC) WHERE disclosure IS NOT NULL;
