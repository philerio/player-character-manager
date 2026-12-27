-- A brief meeting is independent of the real time spent answering it.
-- Preserve departure history and open conversations, including after arrival.
DROP TRIGGER travel_release;
DROP INDEX travel_watch_hold;
ALTER TABLE travel_watch DROP COLUMN encounter;
CREATE TRIGGER travel_finish AFTER UPDATE OF state ON geo_walks WHEN NEW.state IN ('replaced','arrived') BEGIN
 UPDATE travel_watch SET next_ms=NULL WHERE character_id=NEW.character_id AND departure=NEW.departure;
END;
CREATE TABLE travel_response (
 encounter TEXT PRIMARY KEY REFERENCES travel_encounters(id),
 leader TEXT NOT NULL,
 due_ms INTEGER,
 fled_ms INTEGER,
 CHECK(due_ms IS NULL OR fled_ms IS NULL),
 FOREIGN KEY(encounter,leader) REFERENCES travel_party(encounter,character_id)
) STRICT;
CREATE INDEX travel_response_due ON travel_response(due_ms) WHERE due_ms IS NOT NULL;
CREATE INDEX travel_member_trip ON travel_party(character_id,departure);
INSERT INTO travel_response(encounter,leader,due_ms)
 SELECT e.id,coalesce(min(CASE WHEN p.character_id=g.leader THEN p.character_id END),min(p.character_id)),
 CASE WHEN e.state='contact' AND NOT EXISTS(SELECT 1 FROM travel_lines l WHERE l.encounter=e.id AND l.character_id IS NOT NULL)
 THEN e.decided_ms+172800000 END
 FROM travel_encounters e JOIN travel_party p ON p.encounter=e.id
 LEFT JOIN geo_party_legs g USING(character_id,departure) GROUP BY e.id;
CREATE TRIGGER travel_flight AFTER INSERT ON travel_lines WHEN NEW.actor IS NULL AND NEW.kind='message' BEGIN
 UPDATE travel_response SET fled_ms=due_ms,due_ms=NULL WHERE encounter=NEW.encounter;
 UPDATE travel_encounters SET revision=NEW.revision WHERE id=NEW.encounter;
END;
