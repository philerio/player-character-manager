-- A paused trip has no prior ETA. A zero previous_ms identifies the explicit
-- resume action in the audit. Only an open, revision-matched trip can resume.
DROP TRIGGER geo_travel_edit_check;
DROP TRIGGER geo_travel_edit_apply;
CREATE TRIGGER geo_travel_edit_check BEFORE INSERT ON geo_travel_edits WHEN NOT EXISTS(
 SELECT 1 FROM geo_walks w JOIN geo_travel_reservations t USING(character_id,departure)
 JOIN players d ON d.id=NEW.actor_id AND d.active=1 AND d.role='dm'
 JOIN notice_owners o ON o.character_id=w.character_id
 LEFT JOIN travel_watch v USING(character_id,departure)
 WHERE w.character_id=NEW.character_id AND w.departure=NEW.departure
 AND w.revision+1=NEW.revision AND w.state IN ('walking','paused')
 AND w.plan=NEW.previous_plan AND coalesce(w.arrival_ms,0)=NEW.previous_ms
 AND min(coalesce(w.next_ms,NEW.next_ms),coalesce(v.next_ms,NEW.next_ms),NEW.next_ms,coalesce(NEW.watch_ms,NEW.next_ms))>CAST(unixepoch('subsec')*1000 AS INTEGER)
 AND EXISTS(SELECT 1 FROM geo_hexes WHERE id=json_extract(NEW.plan,'$.destination.hexId')))
 BEGIN SELECT raise(ABORT,'Stale travel edit constraint'); END;
CREATE TRIGGER geo_travel_edit_apply AFTER INSERT ON geo_travel_edits BEGIN
 UPDATE geo_walks SET state='walking',plan=NEW.plan,revision=NEW.revision,arrival_ms=NEW.arrival_ms,
 anchor_ms=NEW.anchor_ms,elapsed_ms=NEW.elapsed_ms,next_ms=NEW.next_ms
 WHERE character_id=NEW.character_id AND departure=NEW.departure;
 UPDATE travel_watch SET next_ms=NEW.watch_ms WHERE character_id=NEW.character_id AND departure=NEW.departure;
END;
