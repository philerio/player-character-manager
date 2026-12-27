-- Created and released by the specific gameplay transaction, never by a
-- generic sheet patch. A due time alone is not proof of completion.
CREATE TABLE character_commitments (
  character_id TEXT NOT NULL REFERENCES characters(id),
  kind TEXT NOT NULL CHECK(kind IN ('training','adventure')),
  source_id TEXT NOT NULL CHECK(length(trim(source_id)) BETWEEN 1 AND 120),
  started_at TEXT NOT NULL CHECK(julianday(started_at) IS NOT NULL),
  due_at TEXT CHECK(due_at IS NULL OR (julianday(due_at) IS NOT NULL AND julianday(due_at)>=julianday(started_at))),
  released_at TEXT CHECK(released_at IS NULL OR (julianday(released_at) IS NOT NULL AND julianday(released_at)>=julianday(started_at))),
  PRIMARY KEY(character_id,kind,source_id)
);
CREATE UNIQUE INDEX one_active_commitment ON character_commitments(character_id) WHERE released_at IS NULL;
CREATE TRIGGER commitment_active BEFORE INSERT ON character_commitments
WHEN NEW.released_at IS NULL AND NOT EXISTS (SELECT 1 FROM characters WHERE id=NEW.character_id AND active=1)
BEGIN SELECT raise(ABORT,'Inactive character'); END;
CREATE TRIGGER commitment_release BEFORE UPDATE ON character_commitments
WHEN OLD.released_at IS NOT NULL OR NEW.released_at IS NULL OR OLD.character_id<>NEW.character_id
 OR OLD.kind<>NEW.kind OR OLD.source_id<>NEW.source_id OR OLD.started_at<>NEW.started_at OR OLD.due_at IS NOT NEW.due_at
BEGIN SELECT raise(ABORT,'Only release an active commitment'); END;
CREATE TRIGGER commitment_keep BEFORE DELETE ON character_commitments
BEGIN SELECT raise(ABORT,'Preserve character commitments'); END;
CREATE TRIGGER character_committed BEFORE UPDATE OF active ON characters
WHEN NEW.active=0 AND EXISTS (SELECT 1 FROM character_commitments WHERE character_id=NEW.id AND released_at IS NULL)
BEGIN SELECT raise(ABORT,'Character has an active commitment'); END;
