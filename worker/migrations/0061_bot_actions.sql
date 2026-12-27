-- Immutable receipts. Keep the original text in its protected conversation,
-- and the map itself in the private editor, never in the activity log.
CREATE TABLE bot_actions (
 id INTEGER PRIMARY KEY,
 dm_id TEXT NOT NULL REFERENCES players(id),
 grant_revision INTEGER NOT NULL REFERENCES bot_delegations(revision),
 command_id TEXT NOT NULL CHECK(length(command_id) BETWEEN 1 AND 120),
 request_hash TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('chat','letter','map')),
 subject TEXT NOT NULL,
 turn INTEGER NOT NULL CHECK(turn>=0),
 result INTEGER NOT NULL CHECK(result>0),
 saved_ms INTEGER NOT NULL DEFAULT(CAST(unixepoch('subsec')*1000 AS INTEGER)),
 UNIQUE(dm_id,command_id),
 UNIQUE(kind,subject,turn),
 UNIQUE(kind,subject,result)
) STRICT;
CREATE INDEX bot_actions_recent ON bot_actions(dm_id,id DESC);
CREATE TRIGGER bot_actions_keep BEFORE DELETE ON bot_actions BEGIN SELECT raise(ABORT,'Keep Campaign Bot activity'); END;
CREATE TRIGGER bot_actions_fixed BEFORE UPDATE ON bot_actions BEGIN SELECT raise(ABORT,'Keep Campaign Bot activity'); END;
