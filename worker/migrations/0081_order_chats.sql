-- A holding order has no settlement, visit or NPC. Its first land revision
-- identifies the place and the original proposal for the entire discussion.
CREATE TABLE order_chat_lines (
 id INTEGER PRIMARY KEY,
 thread TEXT NOT NULL,
 revision INTEGER NOT NULL CHECK(revision>0),
 opening INTEGER NOT NULL REFERENCES geo_land_log(id),
 player_id TEXT NOT NULL REFERENCES players(id),
 actor_id TEXT NOT NULL REFERENCES players(id),
 kind TEXT NOT NULL CHECK(kind IN ('request','say','reply','resolve','end','reopen')),
 body TEXT NOT NULL CHECK(length(trim(body)) BETWEEN 1 AND 2000),
 private_note TEXT CHECK(private_note IS NULL OR (length(private_note)<=2000 AND actor_id<>player_id)),
 saved_ms INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec')*1000 AS INTEGER)),
 zone TEXT NOT NULL DEFAULT 'UTC',
 UNIQUE(thread,revision),
 CHECK((revision=1)=(kind='request')),
 CHECK(kind IN ('end','reopen') OR (kind IN ('say','request'))=(actor_id=player_id))
) STRICT;
CREATE TRIGGER order_chat_chain BEFORE INSERT ON order_chat_lines WHEN
 NOT EXISTS(SELECT 1 FROM geo_land_log l WHERE l.id=NEW.opening AND json_extract(l.data,'$.discussion')=NEW.thread AND l.operation='create')
 OR (NEW.revision>1 AND NOT EXISTS(SELECT 1 FROM order_chat_lines p WHERE p.thread=NEW.thread AND p.revision=NEW.revision-1 AND p.opening=NEW.opening AND p.player_id=NEW.player_id AND p.kind<>'resolve' AND (p.kind='end')=(NEW.kind='reopen')))
 BEGIN SELECT raise(ABORT,'Order conversation changed'); END;
CREATE TRIGGER order_chat_fixed BEFORE UPDATE ON order_chat_lines BEGIN SELECT raise(ABORT,'Keep order discussion'); END;
CREATE TRIGGER order_chat_keep BEFORE DELETE ON order_chat_lines BEGIN SELECT raise(ABORT,'Keep order discussion'); END;
CREATE TABLE order_chat_seen (
 viewer TEXT NOT NULL REFERENCES players(id),
 thread TEXT NOT NULL,
 revision INTEGER NOT NULL,
 PRIMARY KEY(viewer,thread),
 FOREIGN KEY(thread,revision) REFERENCES order_chat_lines(thread,revision)
) STRICT;

-- Preserve the existing order of encounters and NPC messages. All three
-- kinds now page on the same cursor, including simultaneous responses.
CREATE TABLE order_chat_index (
 id INTEGER PRIMARY KEY,
 previous INTEGER UNIQUE REFERENCES travel_chat_index(id),
 message INTEGER UNIQUE REFERENCES order_chat_lines(id),
 CHECK((previous IS NULL)<>(message IS NULL))
) STRICT;
INSERT INTO order_chat_index(id,previous) SELECT id,id FROM travel_chat_index;
CREATE TRIGGER order_chat_previous AFTER INSERT ON travel_chat_index BEGIN
 INSERT INTO order_chat_index(previous) VALUES(NEW.id);
END;
CREATE TRIGGER order_chat_message AFTER INSERT ON order_chat_lines BEGIN
 INSERT INTO order_chat_index(message) VALUES(NEW.id);
END;

CREATE VIEW order_chat_latest AS
 SELECT m.*,l.character_id,l.territory_id,l.hex_id,l.cell_key,l.project,l.id land_revision,
 json_extract(a.data,'$.title') speaker,json_extract(a.data,'$.request') proposal,
 json_extract(a.data,'$.orderPlace') place,json_extract(l.data,'$.status') status,
 EXISTS(SELECT 1 FROM geo_paused_holdings h WHERE h.territory_id=l.territory_id) held
 FROM order_chat_lines m JOIN geo_land_log a ON a.id=m.opening
 JOIN geo_land_current l ON l.project=a.project AND l.character_id=a.character_id AND l.territory_id=a.territory_id
 JOIN geo_holding_control c ON c.territory_id=l.territory_id AND c.character_id=l.character_id AND c.hex_id=l.hex_id AND c.cell_key=l.cell_key
 JOIN notice_owners n ON n.character_id=l.character_id AND n.player_id=m.player_id
 WHERE NOT EXISTS(SELECT 1 FROM order_chat_lines x WHERE x.thread=m.thread AND x.revision>m.revision);
