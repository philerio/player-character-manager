-- One revision per character command. The prior sheet identifies the exact
-- rules used even when this event makes no change to the class snapshot.
CREATE TABLE progress_events (
 character_id TEXT NOT NULL REFERENCES characters(id),
 revision INTEGER NOT NULL CHECK(revision>0),
 sheet_revision INTEGER NOT NULL,
 saved_revision INTEGER NOT NULL CHECK(saved_revision BETWEEN sheet_revision AND sheet_revision+1),
 event_id TEXT NOT NULL UNIQUE,
 actor_id TEXT NOT NULL REFERENCES players(id),
 actor_role TEXT NOT NULL CHECK(actor_role IN ('player','dm','scheduler')),
 command_id TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('start','award','remove','adjust','permit','request','approve','decline','complete','cancel','waive')),
 operation TEXT NOT NULL CHECK(json_valid(operation) AND json_extract(operation,'$.kind') IS kind),
 state TEXT NOT NULL CHECK(json_valid(state) AND json_type(state,'$.requests') IS 'array'),
 course_id TEXT,
 bill_id TEXT UNIQUE REFERENCES obligations(id),
 message TEXT NOT NULL,
 notice INTEGER NOT NULL CHECK(notice IN (0,1)),
 created_at TEXT NOT NULL,
 PRIMARY KEY(character_id,revision),
 FOREIGN KEY(character_id,sheet_revision) REFERENCES character_sheets(character_id,revision),
 FOREIGN KEY(character_id,saved_revision) REFERENCES character_sheets(character_id,revision),
 UNIQUE(actor_id,command_id),
 CHECK((kind='complete')=(actor_role='scheduler')),
 CHECK(kind NOT IN ('approve','decline','permit','waive') OR actor_role='dm'),
 CHECK(bill_id IS NULL OR kind='approve')
) STRICT;
CREATE UNIQUE INDEX progress_approval ON progress_events(course_id) WHERE kind='approve';
CREATE INDEX progress_notices ON progress_events(character_id,revision DESC) WHERE notice=1;
CREATE INDEX training_due ON character_commitments(due_at,character_id) WHERE kind='training' AND released_at IS NULL;
CREATE TRIGGER progress_fixed BEFORE UPDATE ON progress_events BEGIN SELECT raise(ABORT,'Append an advancement event'); END;
CREATE TRIGGER progress_keep BEFORE DELETE ON progress_events BEGIN SELECT raise(ABORT,'Keep advancement history'); END;
