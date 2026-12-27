-- Each operation records the sheet revision used to authorize the spell.
CREATE TABLE magic_events (
 character_id TEXT NOT NULL,
 revision INTEGER NOT NULL CHECK(revision>0),
 sheet_revision INTEGER NOT NULL,
 spell_id TEXT NOT NULL,
 actor_id TEXT NOT NULL REFERENCES players(id),
 actor_role TEXT NOT NULL CHECK(actor_role IN ('player','dm')),
 command_id TEXT NOT NULL,
 operation TEXT NOT NULL CHECK(json_valid(operation)),
 state TEXT NOT NULL CHECK(json_valid(state)),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(character_id,revision),
 FOREIGN KEY(character_id,sheet_revision) REFERENCES character_sheets(character_id,revision),
 UNIQUE(actor_id,command_id),
 CHECK((json_type(state)='null' AND json_extract(operation,'$.kind')='remove') OR
 (json_type(state)='object' AND json_extract(state,'$.id') IS spell_id))
);
CREATE INDEX magic_latest ON magic_events(character_id,spell_id,revision DESC);
CREATE TRIGGER magic_fixed BEFORE UPDATE ON magic_events BEGIN SELECT raise(ABORT,'Append a spell change'); END;
CREATE TRIGGER magic_keep BEFORE DELETE ON magic_events BEGIN SELECT raise(ABORT,'Keep spell history'); END;
