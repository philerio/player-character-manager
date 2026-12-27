-- One queue item and revision. The other outcomes use the existing immutable
-- ruling/bill history, with private IDs that never appear as queue items.
CREATE TABLE ruling_participants (
 parent_id TEXT NOT NULL,
 parent_revision INTEGER NOT NULL,
 position INTEGER NOT NULL CHECK(position>=1),
 child_id TEXT NOT NULL UNIQUE CHECK(child_id GLOB 'participant-*'),
 child_revision INTEGER NOT NULL DEFAULT 1 CHECK(child_revision=1),
 payee_owner TEXT REFERENCES players(id),
 PRIMARY KEY(parent_id,parent_revision,position),
 FOREIGN KEY(parent_id,parent_revision) REFERENCES ruling_events(id,revision),
 FOREIGN KEY(child_id,child_revision) REFERENCES ruling_events(id,revision)
) STRICT;
CREATE TRIGGER ruling_participant_check BEFORE INSERT ON ruling_participants
 WHEN NOT EXISTS (
 SELECT 1 FROM ruling_events p JOIN ruling_events c ON c.id=NEW.child_id AND c.revision=1
 WHERE p.id=NEW.parent_id AND p.revision=NEW.parent_revision AND p.dm_id=c.dm_id
 AND p.published=c.published AND p.title=c.title AND p.character_id<>c.character_id
 AND p.id NOT GLOB 'participant-*' AND NOT EXISTS (
 SELECT 1 FROM ruling_participants a JOIN ruling_events b ON b.id=a.child_id
 WHERE a.parent_id=p.id AND a.parent_revision=p.revision AND b.character_id=c.character_id))
 BEGIN SELECT raise(ABORT,'Ruling participant constraint'); END;
CREATE TRIGGER ruling_participant_fixed BEFORE UPDATE ON ruling_participants BEGIN SELECT raise(ABORT,'Keep participants'); END;
CREATE TRIGGER ruling_participant_keep BEFORE DELETE ON ruling_participants BEGIN SELECT raise(ABORT,'Keep participants'); END;

CREATE TABLE ruling_effects (
 id TEXT NOT NULL, revision INTEGER NOT NULL,
 effect TEXT NOT NULL CHECK(json_valid(effect)),
 preview TEXT CHECK(preview IS NULL OR json_valid(preview)),
 xp_command TEXT UNIQUE, hp_command TEXT UNIQUE,
 PRIMARY KEY(id,revision),
 FOREIGN KEY(id,revision) REFERENCES ruling_events(id,revision),
 CHECK((preview IS NULL)=(xp_command IS NULL AND hp_command IS NULL))
) STRICT;
CREATE TRIGGER ruling_effect_fixed BEFORE UPDATE ON ruling_effects BEGIN SELECT raise(ABORT,'Keep event effects'); END;
CREATE TRIGGER ruling_effect_keep BEFORE DELETE ON ruling_effects BEGIN SELECT raise(ABORT,'Keep event effects'); END;

-- The scouting completion intent survives delivery, reading and dismissing a
-- report. Use that original owner and stable ID, never the browser's timer.
CREATE INDEX notice_scouting ON notice_events(character_id,source_id) WHERE topic='scouting.ready';
CREATE VIEW scouting_followups AS
 SELECT 'scout-'||n.id id,n.character_id,n.player_id,n.ready_ms,
 'Scouting report · Hex '||coalesce(json_extract(m.data,'$.hexNumber'),'?') title,
 coalesce(json_extract(t.data,'$.name'),'Territory') location,
 coalesce(json_extract(m.data,'$.missionOutcome'),json_extract(m.data,'$.status')) ||
 ' · Scouts lost '||coalesce(json_extract(m.data,'$.scoutsKilled'),0) ||
 ' · Returned '||coalesce(json_extract(m.data,'$.survivors'),0) ||
 coalesce(' · Encountered '||nullif(json_extract(m.data,'$.encounteredInhabitants'),''),'') situation
 FROM notice_events n JOIN records m ON m.kind='scouting' AND m.id=n.source_id
 AND m.character_id=n.character_id AND m.territory_id=n.territory_id
 JOIN territories t ON t.id=n.territory_id AND t.character_id=n.character_id AND t.active=1
 JOIN notice_owners o ON o.character_id=n.character_id AND o.player_id=n.player_id
 WHERE n.topic='scouting.ready' AND json_extract(m.data,'$.status') IN ('completed','failed');

CREATE VIEW dm_ruling_queue AS
 SELECT * FROM ruling_queue
 UNION ALL
 SELECT s.id,d.id,s.character_id,s.player_id,coalesce(r.title,s.title),coalesce(r.situation,s.situation),
 NULL,NULL,coalesce(r.revision,0),coalesce(r.location,s.location),coalesce(r.notes,''),coalesce(r.outcome,''),
 r.fee,r.bill_id,s.ready_ms,CASE WHEN r.published THEN 'resolved' ELSE 'needs' END
 FROM scouting_followups s JOIN players d ON d.role='dm' AND d.active=1
 LEFT JOIN ruling_current r ON r.id=s.id
 WHERE r.id IS NULL OR r.dm_id=d.id;

CREATE VIEW additional_outcomes AS
 SELECT a.parent_id,a.parent_revision,a.position,a.payee_owner,c.character_id,c.player_id,
 c.outcome,c.fee,c.bill_id,e.effect,e.preview
 FROM ruling_participants a JOIN ruling_events c ON c.id=a.child_id AND c.revision=a.child_revision
 LEFT JOIN ruling_effects e ON e.id=c.id AND e.revision=c.revision;

CREATE VIEW group_calendar AS
 SELECT e.*,(e.eligible AND NOT EXISTS (
 SELECT 1 FROM additional_outcomes a WHERE a.parent_id=e.id AND a.parent_revision=e.revision AND (
  NOT EXISTS(SELECT 1 FROM notice_owners o WHERE o.player_id=a.player_id AND o.character_id=a.character_id)
  OR a.effect IS NOT NULL OR (a.fee IS NOT NULL AND (
    NOT EXISTS(SELECT 1 FROM payment_purses p WHERE p.character_id=a.character_id AND p.player_id=a.player_id)
    OR (json_extract(a.fee,'$.destination') IS NOT NULL AND NOT EXISTS(
      SELECT 1 FROM payment_purses p WHERE p.account_id=json_extract(a.fee,'$.destination')
      AND p.name=json_extract(a.fee,'$.payee') AND p.player_id=a.payee_owner AND p.character_id<>a.character_id)))))
 )) AS available FROM event_calendar e;
CREATE TRIGGER group_release_guard BEFORE INSERT ON event_releases
 WHEN NOT EXISTS(SELECT 1 FROM group_calendar WHERE id=NEW.id AND available=1)
 BEGIN SELECT raise(ABORT,'Event already sent or unavailable constraint'); END;
