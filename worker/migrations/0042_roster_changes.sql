-- Inactive legacy rows stay retired. Only an explicit archive can be restored.
CREATE TABLE roster_changes (
 seq INTEGER PRIMARY KEY,
 actor_id TEXT NOT NULL REFERENCES players(id),
 command_id TEXT NOT NULL,
 request_hash TEXT NOT NULL,
 player_id TEXT NOT NULL REFERENCES players(id),
 operation TEXT NOT NULL CHECK(operation IN ('archive','delete','restore','characters')),
 reason TEXT NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 300),
 before_state TEXT NOT NULL CHECK(json_valid(before_state)),
 changes TEXT NOT NULL CHECK(json_valid(changes)),
 saved_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(actor_id,command_id)
) STRICT;
CREATE TRIGGER roster_change_fixed BEFORE UPDATE ON roster_changes BEGIN SELECT raise(ABORT,'Preserve roster history'); END;
CREATE TRIGGER roster_change_keep BEFORE DELETE ON roster_changes BEGIN SELECT raise(ABORT,'Preserve roster history'); END;
CREATE TABLE roster_archives (
 kind TEXT NOT NULL CHECK(kind IN ('player','character')),
 target_id TEXT NOT NULL,
 change_seq INTEGER NOT NULL REFERENCES roster_changes(seq),
 PRIMARY KEY(kind,target_id)
) STRICT;
