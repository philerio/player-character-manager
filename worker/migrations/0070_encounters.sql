-- Only departures booked with a watch get checks. An existing trip keeps its ETA.
CREATE TABLE travel_encounters (
 id TEXT PRIMARY KEY,
 occurred_ms INTEGER NOT NULL,
 queued_ms INTEGER NOT NULL,
 deadline_ms INTEGER NOT NULL CHECK(deadline_ms=queued_ms+86400000),
 place TEXT NOT NULL,
 terrain TEXT NOT NULL,
 odds INTEGER NOT NULL CHECK(odds IN (10,12,20)),
 travelers INTEGER NOT NULL CHECK(travelers>0),
 state TEXT NOT NULL DEFAULT 'waiting' CHECK(state IN ('waiting','passed','expired','contact','closed','replaced')),
 description TEXT, quantity INTEGER CHECK(quantity>0),
 disposition TEXT CHECK(disposition IN ('friendly','neutral','hostile')),
 decided_by TEXT REFERENCES players(id), assistant INTEGER CHECK(assistant IN (0,1)),
 decided_ms INTEGER,
 revision INTEGER NOT NULL DEFAULT 0 CHECK(revision>=0),
 CHECK((state IN ('contact','closed'))=(revision>0))
) STRICT;
CREATE INDEX travel_pending ON travel_encounters(state,deadline_ms);
CREATE TABLE travel_watch (
 character_id TEXT NOT NULL, departure INTEGER NOT NULL,
 next_ms INTEGER, encounter TEXT REFERENCES travel_encounters(id),
 PRIMARY KEY(character_id,departure),
 FOREIGN KEY(character_id,departure) REFERENCES geo_walks(character_id,departure)
) STRICT;
CREATE INDEX travel_watch_due ON travel_watch(next_ms) WHERE next_ms IS NOT NULL;
CREATE INDEX travel_watch_hold ON travel_watch(encounter);
CREATE TRIGGER travel_split AFTER DELETE ON geo_party_members BEGIN
 UPDATE geo_walks SET revision=revision+1 WHERE character_id=OLD.character_id AND state='walking';
END;
CREATE TABLE travel_party (
 encounter TEXT NOT NULL REFERENCES travel_encounters(id),
 character_id TEXT NOT NULL, departure INTEGER NOT NULL, player_id TEXT NOT NULL REFERENCES players(id),
 PRIMARY KEY(encounter,character_id),
 FOREIGN KEY(character_id,departure) REFERENCES travel_watch(character_id,departure)
) STRICT;
CREATE INDEX travel_party_player ON travel_party(player_id,encounter);
CREATE TABLE travel_lines (
 id INTEGER PRIMARY KEY, encounter TEXT NOT NULL REFERENCES travel_encounters(id),
 revision INTEGER, actor TEXT REFERENCES players(id), character_id TEXT REFERENCES characters(id),
 speaker TEXT NOT NULL, assistant INTEGER NOT NULL CHECK(assistant IN (0,1)),
 kind TEXT NOT NULL CHECK(kind IN ('contact','message','roll','end')),
 body TEXT NOT NULL, sent_ms INTEGER NOT NULL,
 UNIQUE(encounter,revision),
 CHECK(revision>0 OR (revision IS NULL AND kind='roll' AND character_id IS NULL))
) STRICT;
CREATE INDEX travel_line_history ON travel_lines(encounter,id);
CREATE TABLE travel_seen (
 encounter TEXT NOT NULL REFERENCES travel_encounters(id), viewer TEXT NOT NULL REFERENCES players(id),
 revision INTEGER NOT NULL, PRIMARY KEY(encounter,viewer),
 FOREIGN KEY(encounter,revision) REFERENCES travel_lines(encounter,revision)
) STRICT;

-- One stable page cursor for public conversation updates across both types.
-- Private referee dice never advance it.
CREATE TABLE travel_chat_index (
 id INTEGER PRIMARY KEY, dialogue INTEGER UNIQUE REFERENCES geo_dialogue_lines(id),
 line INTEGER UNIQUE REFERENCES travel_lines(id),
 CHECK((dialogue IS NULL)<>(line IS NULL))
) STRICT;
INSERT INTO travel_chat_index(id,dialogue) SELECT id,id FROM geo_dialogue_lines;
CREATE TRIGGER travel_index_dialogue AFTER INSERT ON geo_dialogue_lines BEGIN
 INSERT INTO travel_chat_index(dialogue) VALUES(NEW.id);
END;
CREATE TRIGGER travel_index_encounter AFTER INSERT ON travel_lines WHEN NEW.revision IS NOT NULL BEGIN
 INSERT INTO travel_chat_index(line) VALUES(NEW.id);
END;
CREATE TRIGGER travel_keep_line BEFORE UPDATE ON travel_lines BEGIN SELECT raise(ABORT,'Keep encounter history'); END;
CREATE TRIGGER travel_keep_log BEFORE DELETE ON travel_lines BEGIN SELECT raise(ABORT,'Keep encounter history'); END;

-- A tabletop correction removes just that traveler. Close the thread if all leave.
CREATE TRIGGER travel_release AFTER UPDATE OF state ON geo_walks WHEN NEW.state IN ('replaced','arrived') BEGIN
 UPDATE travel_watch SET encounter=NULL,next_ms=NULL WHERE character_id=NEW.character_id AND departure=NEW.departure;
 INSERT INTO travel_lines(encounter,revision,speaker,assistant,kind,body,sent_ms)
 SELECT e.id,e.revision+1,'Campaign Manager',0,'end','The journey was replaced at the table.',m.saved_ms
 FROM travel_encounters e JOIN geo_movements m ON m.character_id=NEW.character_id AND m.version=NEW.departure+1
 WHERE e.state='contact' AND e.id IN (SELECT encounter FROM travel_party WHERE character_id=NEW.character_id AND departure=NEW.departure)
 AND NOT EXISTS(SELECT 1 FROM travel_watch t WHERE t.encounter=e.id);
 UPDATE travel_encounters SET state=CASE WHEN state='contact' THEN 'closed' ELSE 'replaced' END, revision=revision+(state='contact')
 WHERE state IN ('contact','waiting') AND id IN (SELECT encounter FROM travel_party WHERE character_id=NEW.character_id AND departure=NEW.departure)
 AND NOT EXISTS(SELECT 1 FROM travel_watch t WHERE t.encounter=travel_encounters.id);
END;
