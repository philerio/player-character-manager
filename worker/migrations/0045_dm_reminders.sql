-- Private, versioned follow-ups. No mail deliveries, commitments or job requests.
CREATE TABLE dm_reminders (
 dm_id TEXT NOT NULL REFERENCES players(id),
 id TEXT NOT NULL CHECK(length(id) BETWEEN 1 AND 120),
 version INTEGER NOT NULL CHECK(version>=1),
 command_id TEXT NOT NULL CHECK(length(command_id) BETWEEN 1 AND 120),
 due_ms INTEGER NOT NULL CHECK(due_ms BETWEEN 1 AND 253402300799999),
 title TEXT NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 160),
 note TEXT NOT NULL CHECK(length(note)<=2000),
 done INTEGER NOT NULL CHECK(done IN (0,1)),
 saved_ms INTEGER NOT NULL,
 PRIMARY KEY(dm_id,id,version),
 UNIQUE(dm_id,command_id)
) STRICT;
CREATE TRIGGER dm_reminder_version BEFORE INSERT ON dm_reminders
 WHEN (NEW.version=1 AND NEW.done=1) OR
 (NEW.version>1 AND NOT EXISTS (
    SELECT 1 FROM dm_reminders r WHERE r.dm_id=NEW.dm_id AND r.id=NEW.id
    AND r.version=NEW.version-1 AND r.done=0 AND
    (NEW.done=0 OR (r.title=NEW.title AND r.note=NEW.note AND r.due_ms=NEW.due_ms))
 ))
 BEGIN SELECT raise(ABORT,'Reminder version constraint'); END;
CREATE TRIGGER dm_reminder_fixed BEFORE UPDATE ON dm_reminders BEGIN SELECT raise(ABORT,'Keep reminder history'); END;
CREATE TRIGGER dm_reminder_keep BEFORE DELETE ON dm_reminders BEGIN SELECT raise(ABORT,'Keep reminder history'); END;
CREATE INDEX dm_reminder_date ON dm_reminders(dm_id,due_ms,id) WHERE done=0;
CREATE VIEW open_dm_reminders AS SELECT r.* FROM dm_reminders r WHERE r.done=0
 AND NOT EXISTS(SELECT 1 FROM dm_reminders n WHERE n.dm_id=r.dm_id AND n.id=r.id AND n.version=r.version+1);
