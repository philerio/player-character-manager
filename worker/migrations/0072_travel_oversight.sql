-- Preserve the booked journey, each subsequent direction and all completed checks.
CREATE TABLE geo_travel_edits (
 character_id TEXT NOT NULL, departure INTEGER NOT NULL, revision INTEGER NOT NULL,
 actor_id TEXT NOT NULL REFERENCES players(id), command_id TEXT NOT NULL,
 previous_plan TEXT NOT NULL CHECK(json_valid(previous_plan)),
 previous_ms INTEGER NOT NULL,
 plan TEXT NOT NULL CHECK(json_valid(plan)), arrival_ms INTEGER NOT NULL,
 anchor_ms INTEGER NOT NULL, elapsed_ms INTEGER NOT NULL CHECK(elapsed_ms>=0),
 next_ms INTEGER NOT NULL, watch_ms INTEGER,
 saved_ms INTEGER NOT NULL,
 PRIMARY KEY(character_id,departure,revision),
 FOREIGN KEY(character_id,departure) REFERENCES geo_walks(character_id,departure),
 FOREIGN KEY(actor_id,command_id) REFERENCES command_receipts(actor_id,mutation_id),
 CHECK(saved_ms<=anchor_ms AND anchor_ms<arrival_ms AND next_ms>saved_ms AND next_ms<=arrival_ms)
) STRICT;
CREATE TRIGGER geo_travel_edit_check BEFORE INSERT ON geo_travel_edits WHEN NOT EXISTS(
 SELECT 1 FROM geo_walks w JOIN geo_travel_reservations t USING(character_id,departure)
 JOIN players d ON d.id=NEW.actor_id AND d.active=1 AND d.role='dm'
 JOIN notice_owners o ON o.character_id=w.character_id
 LEFT JOIN travel_watch v USING(character_id,departure)
 WHERE w.character_id=NEW.character_id AND w.departure=NEW.departure
 AND w.revision+1=NEW.revision AND w.state='walking'
 AND w.plan=NEW.previous_plan AND w.arrival_ms=NEW.previous_ms
 AND min(w.next_ms,coalesce(v.next_ms,w.next_ms),NEW.next_ms,coalesce(NEW.watch_ms,NEW.next_ms))>CAST(unixepoch('subsec')*1000 AS INTEGER)
 AND EXISTS(SELECT 1 FROM geo_hexes WHERE id=json_extract(NEW.plan,'$.destination.hexId')))
 BEGIN SELECT raise(ABORT,'Stale travel edit constraint'); END;
CREATE TRIGGER geo_travel_edit_apply AFTER INSERT ON geo_travel_edits BEGIN
 UPDATE geo_walks SET plan=NEW.plan,revision=NEW.revision,arrival_ms=NEW.arrival_ms,
 anchor_ms=NEW.anchor_ms,elapsed_ms=NEW.elapsed_ms,next_ms=NEW.next_ms
 WHERE character_id=NEW.character_id AND departure=NEW.departure;
 UPDATE travel_watch SET next_ms=NEW.watch_ms WHERE character_id=NEW.character_id AND departure=NEW.departure;
END;
CREATE TRIGGER geo_travel_edit_keep BEFORE DELETE ON geo_travel_edits BEGIN SELECT raise(ABORT,'Keep travel revisions'); END;
CREATE TRIGGER geo_travel_edit_fixed BEFORE UPDATE ON geo_travel_edits BEGIN SELECT raise(ABORT,'Keep travel revisions'); END;
DROP TRIGGER geo_walk_fixed;
CREATE TRIGGER geo_walk_fixed BEFORE UPDATE ON geo_walks WHEN
 NEW.character_id<>OLD.character_id OR NEW.departure<>OLD.departure
 OR OLD.state IN ('replaced','arrived') OR NEW.revision<>OLD.revision+1
 OR ((NEW.plan<>OLD.plan OR NEW.elapsed_ms<OLD.elapsed_ms) AND NOT EXISTS(
   SELECT 1 FROM geo_travel_edits e WHERE e.character_id=NEW.character_id AND e.departure=NEW.departure
   AND e.revision=NEW.revision AND e.plan=NEW.plan AND e.arrival_ms=NEW.arrival_ms AND NEW.state='walking'))
 BEGIN SELECT raise(ABORT,'Invalid walk revision'); END;

-- Only substitute the endpoint of a departure. A departure never grants presence.
CREATE VIEW geo_effective_moves AS
 SELECT m.character_id,m.version,m.operation,m.saved_ms,m.request_hash,
 CASE WHEN e.revision IS NULL THEN m.hex_id ELSE json_extract(e.plan,'$.destination.hexId') END hex_id,
 CASE WHEN e.revision IS NULL THEN m.cell_key ELSE json_extract(e.plan,'$.destination.cellKey') END cell_key,
 CASE WHEN e.revision IS NULL THEN m.site_id ELSE json_extract(e.plan,'$.destination.siteId') END site_id
 FROM geo_movements m LEFT JOIN geo_travel_edits e ON e.character_id=m.character_id AND e.departure=m.version
 AND e.revision=(SELECT max(revision) FROM geo_travel_edits t WHERE t.character_id=m.character_id AND t.departure=m.version);
DROP TRIGGER geo_move_check;
CREATE TRIGGER geo_move_check BEFORE INSERT ON geo_movements WHEN
 NEW.version<>coalesce((SELECT max(version) FROM geo_movements WHERE character_id=NEW.character_id),0)+1
 OR NOT EXISTS(SELECT 1 FROM players a JOIN characters c ON c.id=NEW.character_id
   JOIN players o ON o.id=c.player_id WHERE a.id=NEW.actor_id AND a.active=1 AND c.active=1
   AND o.active=1 AND o.role='player' AND
   (a.role='dm' OR (NEW.operation<>'place' AND c.player_id=a.id)))
 OR (NEW.operation='depart' AND NOT EXISTS(
   SELECT 1 FROM geo_presence p WHERE p.character_id=NEW.character_id
    AND (p.hex_id<>NEW.hex_id OR p.cell_key IS NOT NEW.cell_key OR p.site_id IS NOT NEW.site_id)))
 OR (NEW.operation='arrive' AND NOT EXISTS(
   SELECT 1 FROM geo_effective_moves p WHERE p.character_id=NEW.character_id AND p.version=NEW.version-1 AND p.operation='depart'
    AND p.hex_id=NEW.hex_id AND p.cell_key IS NEW.cell_key AND p.site_id IS NEW.site_id))
 BEGIN SELECT raise(ABORT,'Location constraint'); END;
DROP VIEW geo_journeys;
CREATE VIEW geo_journeys AS
 SELECT d.character_id, d.version AS departure, d.saved_ms AS started_ms,
        o.hex_id AS origin_hex, o.cell_key AS origin_cell, o.site_id AS origin_site,
        d.hex_id AS destination_hex, d.cell_key AS destination_cell, d.site_id AS destination_site,
        n.version AS closed_by, n.saved_ms AS ended_ms,
        CASE WHEN n.operation='arrive' THEN 'arrived'
             WHEN n.operation='place' THEN 'superseded' ELSE 'travelling' END AS status
 FROM geo_effective_moves d
 JOIN geo_movements o ON o.character_id=d.character_id AND o.version=d.version-1
 LEFT JOIN geo_movements n ON n.character_id=d.character_id AND n.version=d.version+1
 WHERE d.operation='depart';

-- A changed template appends a private ruling revision. Retain the series
-- identity, its original repeat anchor and its next occurrence number.
DROP TRIGGER event_template_fixed;
CREATE TRIGGER event_template_fixed BEFORE INSERT ON ruling_events WHEN EXISTS(
 SELECT 1 FROM event_schedules s WHERE s.id=NEW.id AND
 (NEW.published<>0 OR NEW.revision<>s.revision+1 OR s.state<>'scheduled'
 OR s.due_ms<=CAST(unixepoch('subsec')*1000 AS INTEGER)))
 BEGIN SELECT raise(ABORT,'Scheduled template constraint'); END;
DROP TRIGGER event_schedule_update;
CREATE TRIGGER event_schedule_update BEFORE UPDATE ON event_schedules WHEN
 NEW.version<>OLD.version+1 OR NEW.id<>OLD.id
 OR OLD.state IN ('complete','canceled') OR (OLD.state='blocked' AND NEW.state<>'canceled')
 OR (NEW.revision=OLD.revision AND (NEW.choices IS NOT OLD.choices OR NEW.payee_owner IS NOT OLD.payee_owner))
 OR (NEW.revision<>OLD.revision AND (NEW.revision<>OLD.revision+1 OR NEW.state<>'scheduled'
    OR OLD.state<>'scheduled' OR NEW.due_ms<>OLD.due_ms OR NEW.timing<>OLD.timing OR NEW.position<>OLD.position
    OR NEW.due_ms<=CAST(unixepoch('subsec')*1000 AS INTEGER)
    OR (NEW.choices IS NULL)<>(OLD.choices IS NULL)
    OR NOT EXISTS(SELECT 1 FROM ruling_current r WHERE r.id=NEW.id AND r.revision=NEW.revision AND r.published=0
       AND (NEW.choices IS NULL OR r.fee IS NULL))))
 BEGIN SELECT raise(ABORT,'Invalid event update constraint'); END;
DROP TRIGGER log_schedule_changed;
CREATE TRIGGER log_schedule_changed AFTER UPDATE ON event_schedules
 WHEN NOT EXISTS(SELECT 1 FROM event_releases WHERE id=OLD.id AND version=OLD.version) BEGIN
 INSERT INTO dm_actions(actor_id,area,action,target,detail,reference)
 SELECT dm_id,'events',CASE WHEN NEW.revision<>OLD.revision THEN 'Scheduled content edited'
 WHEN NEW.state='blocked' THEN 'Delivery blocked automatically'
 WHEN NEW.state='canceled' THEN 'Schedule canceled' ELSE 'Event rescheduled' END,title,
 CASE WHEN NEW.revision<>OLD.revision THEN 'Revision '||NEW.revision||' · next delivery '||datetime(NEW.due_ms/1000,'unixepoch')||' UTC'
 ELSE datetime(OLD.due_ms/1000,'unixepoch')||' UTC → '||CASE NEW.state WHEN 'scheduled' THEN datetime(NEW.due_ms/1000,'unixepoch')||' UTC' ELSE NEW.state END END,NEW.id
 FROM ruling_events WHERE id=NEW.id AND revision=NEW.revision;
END;
