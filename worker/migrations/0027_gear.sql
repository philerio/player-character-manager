-- One append per inventory operation. A sale of equipment by the catalog
-- records its ledger ID in the same transaction as the first item version.
CREATE TABLE gear_events (
 character_id TEXT NOT NULL REFERENCES characters(id),
 revision INTEGER NOT NULL CHECK(revision>0),
 item_id TEXT NOT NULL,
 actor_id TEXT NOT NULL REFERENCES players(id),
 command_id TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('add','edit','use','remove','purchase','coins')),
 state TEXT NOT NULL CHECK(json_valid(state)),
 entry_id INTEGER,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(character_id,revision),
 UNIQUE(character_id,entry_id),
 CHECK((kind='purchase')=(entry_id IS NOT NULL)),
 CHECK((kind='coins')=(item_id='coins')),
 CHECK(kind='coins' OR json_type(state)='null' OR (json_type(state)='object' AND json_extract(state,'$.id') IS item_id))
);
CREATE INDEX gear_latest ON gear_events(character_id,item_id,revision DESC);
CREATE TRIGGER gear_fixed BEFORE UPDATE ON gear_events BEGIN SELECT raise(ABORT,'Append a gear event'); END;
CREATE TRIGGER gear_keep BEFORE DELETE ON gear_events BEGIN SELECT raise(ABORT,'Keep gear events'); END;
