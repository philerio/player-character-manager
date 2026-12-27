-- A cursor across all independently versioned parts of one sheet.
-- Record saves in their own transaction, never drafts, reads or past imports.
CREATE TABLE sheet_activity (
 id INTEGER PRIMARY KEY,
 character_id TEXT NOT NULL REFERENCES characters(id),
 area TEXT NOT NULL CHECK(area IN ('sheet','gear','magic','conditions','progress')),
 revision INTEGER NOT NULL CHECK(revision>0),
 actor_role TEXT NOT NULL CHECK(actor_role IN ('dm','player','scheduler')),
 recorded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(character_id,area,revision)
) STRICT;
CREATE INDEX activity_latest ON sheet_activity(character_id,id);
CREATE INDEX activity_players ON sheet_activity(id) WHERE actor_role='player';
CREATE TRIGGER activity_sheet AFTER INSERT ON character_sheets WHEN NEW.source NOT IN ('legacy','sheet.review') BEGIN
 INSERT INTO sheet_activity(character_id,area,revision,actor_role)
 VALUES(NEW.character_id,'sheet',NEW.revision,NEW.actor_role);
END;
CREATE TRIGGER activity_gear AFTER INSERT ON gear_events BEGIN
 INSERT INTO sheet_activity(character_id,area,revision,actor_role)
 VALUES(NEW.character_id,'gear',NEW.revision,(SELECT role FROM players WHERE id=NEW.actor_id));
END;
CREATE TRIGGER activity_magic AFTER INSERT ON magic_events BEGIN
 INSERT INTO sheet_activity(character_id,area,revision,actor_role)
 VALUES(NEW.character_id,'magic',NEW.revision,NEW.actor_role);
END;
CREATE TRIGGER activity_conditions AFTER INSERT ON condition_events BEGIN
 INSERT INTO sheet_activity(character_id,area,revision,actor_role)
 VALUES(NEW.character_id,'conditions',NEW.revision,NEW.actor_role);
END;
-- XP changes with a new sheet snapshot already have an activity row.
CREATE TRIGGER activity_progress AFTER INSERT ON progress_events WHEN NEW.saved_revision=NEW.sheet_revision BEGIN
 INSERT INTO sheet_activity(character_id,area,revision,actor_role)
 VALUES(NEW.character_id,'progress',NEW.revision,NEW.actor_role);
END;
CREATE TRIGGER activity_fixed BEFORE UPDATE ON sheet_activity BEGIN SELECT raise(ABORT,'Keep sheet activity'); END;
CREATE TRIGGER activity_keep BEFORE DELETE ON sheet_activity BEGIN SELECT raise(ABORT,'Keep sheet activity'); END;

-- DM feedback and secret notes are never mixed into sheet fields or receipts.
CREATE TABLE sheet_review_details (
 character_id TEXT NOT NULL,
 revision INTEGER NOT NULL,
 through_id INTEGER NOT NULL CHECK(through_id>=0),
 feedback TEXT NOT NULL CHECK(length(feedback)<=500),
 private_note TEXT NOT NULL CHECK(length(private_note)<=1000),
 PRIMARY KEY(character_id,revision),
 FOREIGN KEY(character_id,revision) REFERENCES character_sheets(character_id,revision)
) STRICT;
CREATE TRIGGER review_match BEFORE INSERT ON sheet_review_details WHEN
 NEW.through_id<>coalesce((SELECT max(id) FROM sheet_activity WHERE character_id=NEW.character_id),0)
 OR NOT EXISTS(SELECT 1 FROM character_sheets WHERE character_id=NEW.character_id AND revision=NEW.revision AND source='sheet.review' AND actor_role='dm')
 BEGIN SELECT raise(ABORT,'Review changed'); END;
CREATE TRIGGER review_fixed BEFORE UPDATE ON sheet_review_details BEGIN SELECT raise(ABORT,'Keep review history'); END;
CREATE TRIGGER review_keep BEFORE DELETE ON sheet_review_details BEGIN SELECT raise(ABORT,'Keep review history'); END;

-- Bot decisions acknowledge a notification only. They confer no DM authority.
CREATE TABLE sheet_bot_checks (
 activity_id INTEGER PRIMARY KEY REFERENCES sheet_activity(id),
 through_id INTEGER NOT NULL REFERENCES sheet_activity(id),
 sheet_revision INTEGER NOT NULL CHECK(sheet_revision>0),
 result TEXT NOT NULL CHECK(result IN ('clear','flag')),
 reason TEXT NOT NULL CHECK(reason IN ('routine','rule','correction','training','bot')),
 checked_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CHECK((result='clear')=(reason='routine'))
) STRICT;
CREATE TRIGGER bot_fixed BEFORE UPDATE ON sheet_bot_checks BEGIN SELECT raise(ABORT,'Keep bot history'); END;
CREATE TRIGGER bot_keep BEFORE DELETE ON sheet_bot_checks BEGIN SELECT raise(ABORT,'Keep bot history'); END;
