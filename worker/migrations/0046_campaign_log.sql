-- Log entries are shared DM records. Revisions never change past rulings,
-- messages, private notes or the time an administrative action occurred.
CREATE TABLE campaign_entries (
 seq INTEGER PRIMARY KEY,
 id TEXT NOT NULL,
 revision INTEGER NOT NULL CHECK(revision>=1),
 source_id TEXT,
 actor_id TEXT NOT NULL REFERENCES players(id),
 saved_ms INTEGER NOT NULL,
 command_id TEXT,
 request_hash TEXT,
 state TEXT NOT NULL CHECK(state IN ('draft','approved','dismissed')),
 day TEXT NOT NULL CHECK(length(day)=10 AND date(day) IS day),
 world_day TEXT NOT NULL CHECK(length(world_day)<=120),
 title TEXT NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 240),
 body TEXT NOT NULL CHECK(length(body)<=12000),
 people TEXT NOT NULL CHECK(json_valid(people) AND json_type(people)='array'),
 UNIQUE(id,revision), UNIQUE(actor_id,command_id),
 CHECK((command_id IS NULL)=(request_hash IS NULL)),
 CHECK(command_id IS NOT NULL OR (source_id IS NOT NULL AND revision=1 AND state='draft')),
 CHECK((source_id IS NULL AND id GLOB 'entry-*' AND people='[]') OR (source_id IS NOT NULL AND id='ruling-'||source_id))
) STRICT;
CREATE INDEX campaign_days ON campaign_entries(state,day DESC,seq DESC);
CREATE TRIGGER campaign_entry_check BEFORE INSERT ON campaign_entries WHEN
 (NEW.revision>1 AND NOT EXISTS(SELECT 1 FROM campaign_entries p WHERE p.id=NEW.id
 AND p.revision=NEW.revision-1 AND p.source_id IS NEW.source_id))
 OR (NEW.source_id IS NOT NULL AND NEW.revision=1 AND (NEW.command_id IS NOT NULL OR NOT EXISTS(
 SELECT 1 FROM ruling_events e WHERE e.id=NEW.source_id AND e.dm_id=NEW.actor_id AND e.published=1
 AND e.id NOT GLOB 'participant-*' AND length(trim(e.outcome))>0)))
 BEGIN SELECT raise(ABORT,'Campaign revision constraint'); END;
CREATE TRIGGER campaign_entry_fixed BEFORE UPDATE ON campaign_entries BEGIN SELECT raise(ABORT,'Preserve campaign entries'); END;
CREATE TRIGGER campaign_entry_keep BEFORE DELETE ON campaign_entries BEGIN SELECT raise(ABORT,'Preserve campaign entries'); END;
CREATE VIEW current_campaign_entries AS SELECT e.* FROM campaign_entries e
 WHERE NOT EXISTS(SELECT 1 FROM campaign_entries n WHERE n.id=e.id AND n.revision=e.revision+1);

-- Read after all participants have been linked. The only narrative imported
-- is the individual outcome sent by the DM. Never copy replies or DM context.
CREATE VIEW campaign_sources AS
 SELECT r.id source_id,r.dm_id,r.saved_ms,r.title,
 (SELECT json_group_array(json_object('id',p.character_id,'name',coalesce(nullif(json_extract(c.data,'$.name'),''),'Character'),'outcome',p.outcome))
 FROM (
   SELECT r.character_id,r.outcome,0 position
   UNION ALL SELECT a.character_id,a.outcome,a.position FROM additional_outcomes a
   WHERE a.parent_id=r.id AND a.parent_revision=r.revision ORDER BY position
 ) p JOIN characters c ON c.id=p.character_id) people
 FROM ruling_events r WHERE r.published=1 AND r.id NOT GLOB 'participant-*' AND length(trim(r.outcome))>0;
INSERT INTO campaign_entries(id,revision,source_id,actor_id,saved_ms,state,day,world_day,title,body,people)
 SELECT 'ruling-'||source_id,1,source_id,dm_id,saved_ms,'draft',date(saved_ms/1000,'unixepoch'),'',title,'',people
 FROM campaign_sources ORDER BY saved_ms,source_id;

-- An author's private notebook has no link to inboxes, reminders or a feed.
CREATE TABLE dm_notes (
 seq INTEGER PRIMARY KEY,
 actor_id TEXT NOT NULL REFERENCES players(id),
 id TEXT NOT NULL CHECK(id GLOB 'note-*'),
 revision INTEGER NOT NULL CHECK(revision>=1),
 command_id TEXT NOT NULL, request_hash TEXT NOT NULL, saved_ms INTEGER NOT NULL,
 title TEXT NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 240),
 body TEXT NOT NULL CHECK(length(trim(body)) BETWEEN 1 AND 12000),
 target_kind TEXT CHECK(target_kind IN ('character','territory','npc','event')),
 target_id TEXT, target_name TEXT,
 archived INTEGER NOT NULL CHECK(archived IN (0,1)),
 CHECK((target_kind IS NULL)=(target_id IS NULL) AND (target_kind IS NULL)=(target_name IS NULL)),
 UNIQUE(actor_id,id,revision), UNIQUE(actor_id,command_id)
) STRICT;
CREATE INDEX dm_note_author ON dm_notes(actor_id,archived,saved_ms DESC,seq DESC);
CREATE INDEX dm_note_subject ON dm_notes(actor_id,target_kind,target_id);
CREATE TRIGGER dm_note_revision BEFORE INSERT ON dm_notes WHEN
 (NEW.revision=1 AND NEW.archived=1) OR (NEW.revision>1 AND NOT EXISTS(
 SELECT 1 FROM dm_notes p WHERE p.actor_id=NEW.actor_id AND p.id=NEW.id AND p.revision=NEW.revision-1))
 BEGIN SELECT raise(ABORT,'Note revision constraint'); END;
CREATE TRIGGER dm_note_fixed BEFORE UPDATE ON dm_notes BEGIN SELECT raise(ABORT,'Preserve notes'); END;
CREATE TRIGGER dm_note_keep BEFORE DELETE ON dm_notes BEGIN SELECT raise(ABORT,'Preserve notes'); END;
CREATE VIEW current_dm_notes AS SELECT e.* FROM dm_notes e
 WHERE NOT EXISTS(SELECT 1 FROM dm_notes n WHERE n.actor_id=e.actor_id AND n.id=e.id AND n.revision=e.revision+1);

-- Settings and delivery plans previously kept only the latest value.
-- Keep short descriptions. Never store connection strings, tokens or mail.
CREATE TABLE dm_actions (
 seq INTEGER PRIMARY KEY,
 actor_id TEXT NOT NULL REFERENCES players(id),
 saved_ms INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec')*1000 AS INTEGER)),
 area TEXT NOT NULL CHECK(area IN ('campaign','events','roster')),
 action TEXT NOT NULL, target TEXT NOT NULL, detail TEXT NOT NULL, reference TEXT NOT NULL
) STRICT;
CREATE INDEX dm_action_time ON dm_actions(saved_ms DESC,seq DESC);
CREATE TRIGGER dm_action_fixed BEFORE UPDATE ON dm_actions BEGIN SELECT raise(ABORT,'Keep administrative history'); END;
CREATE TRIGGER dm_action_keep BEFORE DELETE ON dm_actions BEGIN SELECT raise(ABORT,'Keep administrative history'); END;
CREATE TRIGGER log_schedule_created AFTER INSERT ON event_schedules BEGIN
 INSERT INTO dm_actions(actor_id,area,action,target,detail,reference)
 SELECT dm_id,'events','Event scheduled',title,datetime(NEW.due_ms/1000,'unixepoch')||' UTC',NEW.id FROM ruling_events
 WHERE id=NEW.id AND revision=NEW.revision;
END;
CREATE TRIGGER log_schedule_changed AFTER UPDATE ON event_schedules
 WHEN NOT EXISTS(SELECT 1 FROM event_releases WHERE id=OLD.id AND version=OLD.version) BEGIN
 INSERT INTO dm_actions(actor_id,area,action,target,detail,reference)
 SELECT dm_id,'events',CASE NEW.state WHEN 'blocked' THEN 'Delivery blocked automatically'
 WHEN 'canceled' THEN 'Schedule canceled' ELSE 'Event rescheduled' END,title,
 datetime(OLD.due_ms/1000,'unixepoch')||' UTC → '||CASE NEW.state WHEN 'scheduled' THEN datetime(NEW.due_ms/1000,'unixepoch')||' UTC' ELSE NEW.state END,NEW.id
 FROM ruling_events WHERE id=NEW.id AND revision=NEW.revision;
END;
