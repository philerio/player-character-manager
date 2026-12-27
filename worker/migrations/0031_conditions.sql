-- Store the actual interval and the author. Expiry never requires a write.
CREATE TABLE condition_events (
 character_id TEXT NOT NULL,
 revision INTEGER NOT NULL CHECK(revision>0),
 sheet_revision INTEGER NOT NULL,
 condition_id TEXT NOT NULL,
 actor_id TEXT NOT NULL REFERENCES players(id),
 actor_role TEXT NOT NULL CHECK(actor_role IN ('dm','player')),
 command_id TEXT NOT NULL,
 operation TEXT NOT NULL CHECK(json_valid(operation)),
 state TEXT NOT NULL CHECK(json_valid(state) AND json_extract(state,'$.id') IS condition_id),
 recorded_at INTEGER NOT NULL CHECK(recorded_at>0),
 kind TEXT NOT NULL CHECK(kind IN ('add','end') AND json_extract(operation,'$.kind') IS kind),
 PRIMARY KEY(character_id,revision),
 FOREIGN KEY(character_id,sheet_revision) REFERENCES character_sheets(character_id,revision),
 UNIQUE(character_id,condition_id,kind),
 UNIQUE(actor_id,command_id)
) STRICT;
CREATE INDEX condition_restrictions ON condition_events(character_id) WHERE kind='add' AND json_extract(state,'$.blocks')=1;
CREATE VIEW open_conditions AS SELECT e.* FROM condition_events e WHERE e.kind='add'
 AND NOT EXISTS (SELECT 1 FROM condition_events x WHERE x.character_id=e.character_id AND x.condition_id=e.condition_id AND x.kind='end');
CREATE TRIGGER condition_fixed BEFORE UPDATE ON condition_events BEGIN SELECT raise(ABORT,'Append a condition change'); END;
CREATE TRIGGER condition_keep BEFORE DELETE ON condition_events BEGIN SELECT raise(ABORT,'Keep condition history'); END;
-- Track exactly which effects were in use when evaluating a spell.
ALTER TABLE magic_events ADD COLUMN condition_revision INTEGER NOT NULL DEFAULT 0 CHECK(condition_revision>=0);
ALTER TABLE magic_events ADD COLUMN evaluated_at INTEGER;
