-- A single immutable event records both sides of every transfer.
-- Version zero captures the existing D1 ledger once. Later rows contain only changes.
CREATE TABLE finance_events (
  character_id TEXT NOT NULL REFERENCES characters(id),
  version INTEGER NOT NULL CHECK(version>=0),
  actor_id TEXT NOT NULL REFERENCES players(id),
  command_id TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  changes TEXT NOT NULL CHECK(json_valid(changes)),
  PRIMARY KEY(character_id,version),
  UNIQUE(character_id,actor_id,command_id)
) STRICT;
CREATE TRIGGER finance_no_update BEFORE UPDATE ON finance_events BEGIN
  SELECT RAISE(ABORT,'Financial entries are permanent');
END;
CREATE TRIGGER finance_no_delete BEFORE DELETE ON finance_events BEGIN
  SELECT RAISE(ABORT,'Financial entries are permanent');
END;
