-- A confirmed template stays private. Each delivery produces a distinct
-- published outcome or decision thread, never a pre-issued obligation.
CREATE TABLE event_schedules (
 id TEXT PRIMARY KEY,
 revision INTEGER NOT NULL,
 choices TEXT CHECK(choices IS NULL OR (json_valid(choices) AND json_array_length(choices) BETWEEN 2 AND 6)),
 payee_owner TEXT,
 timing TEXT NOT NULL CHECK(json_valid(timing)),
 position INTEGER NOT NULL CHECK(position>=0),
 due_ms INTEGER NOT NULL CHECK(due_ms>0),
 version INTEGER NOT NULL CHECK(version>0),
 state TEXT NOT NULL CHECK(state IN ('scheduled','canceled','complete','blocked')),
 FOREIGN KEY(id,revision) REFERENCES ruling_events(id,revision)
) STRICT;
CREATE INDEX event_schedule_due ON event_schedules(due_ms,id) WHERE state='scheduled';
CREATE TRIGGER event_schedule_start BEFORE INSERT ON event_schedules
 WHEN NEW.version<>1 OR NEW.state<>'scheduled' OR NEW.position<>0
 OR NEW.due_ms<=CAST(unixepoch('subsec')*1000 AS INTEGER)
 OR NOT EXISTS(SELECT 1 FROM ruling_current r WHERE r.id=NEW.id AND r.revision=NEW.revision
   AND r.published=0 AND r.id LIKE 'event-%' AND (NEW.choices IS NULL OR r.fee IS NULL))
 BEGIN SELECT raise(ABORT,'Invalid event schedule constraint'); END;
CREATE TRIGGER event_schedule_update BEFORE UPDATE ON event_schedules
 WHEN NEW.version<>OLD.version+1 OR NEW.id<>OLD.id OR NEW.revision<>OLD.revision
 OR NEW.choices IS NOT OLD.choices OR NEW.payee_owner IS NOT OLD.payee_owner
 OR OLD.state IN ('complete','canceled') OR (OLD.state='blocked' AND NEW.state<>'canceled')
 BEGIN SELECT raise(ABORT,'Invalid event update constraint'); END;
CREATE TRIGGER event_schedule_keep BEFORE DELETE ON event_schedules BEGIN SELECT raise(ABORT,'Keep event schedules'); END;
CREATE TRIGGER event_template_fixed BEFORE INSERT ON ruling_events WHEN EXISTS(SELECT 1 FROM event_schedules WHERE id=NEW.id)
 BEGIN SELECT raise(ABORT,'Scheduled template constraint'); END;

CREATE VIEW event_calendar AS
 SELECT s.id,s.revision,s.choices,s.payee_owner,s.timing,s.position,s.due_ms,s.version,s.state,
   r.dm_id,r.character_id,r.player_id,r.title,r.situation,r.location,r.notes,r.outcome,r.fee,
   (EXISTS(SELECT 1 FROM players d WHERE d.id=r.dm_id AND d.role='dm' AND d.active=1)
    AND EXISTS(SELECT 1 FROM notice_owners o WHERE o.character_id=r.character_id AND o.player_id=r.player_id)
    AND (r.fee IS NULL OR (
      EXISTS(SELECT 1 FROM payment_purses p WHERE p.character_id=r.character_id AND p.player_id=r.player_id)
      AND (json_extract(r.fee,'$.destination') IS NULL OR EXISTS(
        SELECT 1 FROM payment_purses p WHERE p.account_id=json_extract(r.fee,'$.destination')
          AND p.player_id=s.payee_owner AND p.name=json_extract(r.fee,'$.payee') AND p.character_id<>r.character_id))))) eligible
 FROM event_schedules s JOIN ruling_events r USING(id,revision);
CREATE TABLE event_releases (
 id TEXT NOT NULL REFERENCES event_schedules(id),
 version INTEGER NOT NULL,
 due_ms INTEGER NOT NULL,
 sent_ms INTEGER NOT NULL,
 reference TEXT NOT NULL UNIQUE,
 manual INTEGER NOT NULL CHECK(manual IN (0,1)),
 PRIMARY KEY(id,version)
) STRICT;
CREATE TRIGGER event_release_guard BEFORE INSERT ON event_releases
 WHEN NOT EXISTS(SELECT 1 FROM event_calendar e WHERE e.id=NEW.id AND e.version=NEW.version
  AND e.state='scheduled' AND e.eligible=1 AND e.due_ms=NEW.due_ms
  AND (NEW.manual=1 OR e.due_ms<=CAST(unixepoch('subsec')*1000 AS INTEGER)))
 BEGIN SELECT raise(ABORT,'Event already sent or unavailable constraint'); END;
CREATE TRIGGER event_release_keep BEFORE DELETE ON event_releases BEGIN SELECT raise(ABORT,'Keep event deliveries'); END;
CREATE TRIGGER event_release_fixed BEFORE UPDATE ON event_releases BEGIN SELECT raise(ABORT,'Keep event deliveries'); END;
