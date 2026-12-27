-- Each saved revision is also the history entry. The most recent row is the
-- current sheet. Reads use the primary key, independently of the game clock.
CREATE TABLE character_sheets (
  character_id TEXT NOT NULL REFERENCES characters(id),
  revision INTEGER NOT NULL CHECK(revision >= 1),
  name TEXT NOT NULL,
  fields TEXT NOT NULL CHECK(json_valid(fields) AND json_type(fields)='object'),
  source TEXT NOT NULL CHECK(source IN ('legacy','character.register','character.update','sheet.update','sheet.review')),
  actor_id TEXT REFERENCES players(id),
  actor_role TEXT CHECK(actor_role IN ('player','dm')),
  decision TEXT CHECK(decision IN ('approved','correction')),
  command_id TEXT,
  saved_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  rules_version INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY(character_id,revision),
  CHECK((source='legacy' AND actor_id IS NULL AND revision=1) OR
        (source<>'legacy' AND actor_id IS NOT NULL AND actor_role IS NOT NULL)),
  CHECK((source='sheet.review' AND decision IS NOT NULL AND actor_role='dm') OR
        (source<>'sheet.review' AND decision IS NULL)),
  CHECK((source IN ('sheet.update','sheet.review','character.register')) = (command_id IS NOT NULL))
);
-- A stable slot belongs to one character. Preserve an unresolved legacy
-- label as a single entry until the owner confirms the individual careers.
CREATE TABLE character_classes (
  character_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  slot INTEGER NOT NULL CHECK(slot BETWEEN 1 AND 3),
  label TEXT NOT NULL,
  level INTEGER CHECK(level BETWEEN 1 AND 100),
  kind TEXT NOT NULL CHECK(kind IN ('legacy','single','simultaneous')),
  xp INTEGER CHECK(xp>=0),
  PRIMARY KEY(character_id,revision,slot),
  FOREIGN KEY(character_id,revision) REFERENCES character_sheets(character_id,revision)
);

CREATE TRIGGER sheet_legacy_class AFTER INSERT ON character_sheets WHEN NEW.source='legacy' BEGIN
  INSERT INTO character_classes(character_id,revision,slot,label,level,kind)
  SELECT id,1,1,coalesce(json_extract(data,'$.class'),''),
    CASE WHEN json_type(data,'$.level')='integer' AND json_extract(data,'$.level') BETWEEN 1 AND 100
         THEN json_extract(data,'$.level') END, 'legacy'
  FROM characters WHERE id=NEW.character_id;
END;
-- Imports and new synthetic fixtures have no creation receipt. API
-- registrations supply their own first revision in the creation transaction.
CREATE TRIGGER sheet_import AFTER INSERT ON characters WHEN NEW.creation_mutation_id IS NULL BEGIN
  INSERT INTO character_sheets(character_id,revision,name,fields,source)
  VALUES(NEW.id,1,coalesce(json_extract(NEW.data,'$.name'),''),'{}','legacy');
END;
INSERT INTO character_sheets(character_id,revision,name,fields,source)
SELECT id,1,coalesce(json_extract(data,'$.name'),''),'{}','legacy'
FROM characters c WHERE NOT EXISTS (SELECT 1 FROM character_sheets s WHERE s.character_id=c.id);

CREATE TRIGGER sheet_keep BEFORE DELETE ON character_sheets BEGIN SELECT raise(ABORT,'Keep sheet history'); END;
CREATE TRIGGER sheet_fixed BEFORE UPDATE ON character_sheets BEGIN SELECT raise(ABORT,'Append a sheet revision'); END;
CREATE TRIGGER career_keep BEFORE DELETE ON character_classes BEGIN SELECT raise(ABORT,'Keep class history'); END;
CREATE TRIGGER career_fixed BEFORE UPDATE ON character_classes BEGIN SELECT raise(ABORT,'Append a class revision'); END;
