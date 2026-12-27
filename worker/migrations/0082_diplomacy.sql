-- Political records are narrative only. No triggers against wallets or land.
CREATE TABLE diplomacy_log (
 id INTEGER PRIMARY KEY,
 subject TEXT NOT NULL,
 version INTEGER NOT NULL CHECK(version>0),
 kind TEXT NOT NULL CHECK(kind IN ('faction','terms','mission')),
 actor TEXT NOT NULL REFERENCES players(id),
 character_id TEXT REFERENCES characters(id),
 player_id TEXT REFERENCES players(id),
 data TEXT NOT NULL CHECK(json_valid(data)),
 saved_ms INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec')*1000 AS INTEGER)),
 CHECK((kind='mission')=(character_id IS NOT NULL AND player_id IS NOT NULL)),
 UNIQUE(subject,version)
) STRICT;
CREATE VIEW diplomacy_current AS SELECT l.* FROM diplomacy_log l
 WHERE NOT EXISTS(SELECT 1 FROM diplomacy_log n WHERE n.subject=l.subject AND n.version>l.version);
CREATE TRIGGER diplomacy_chain BEFORE INSERT ON diplomacy_log WHEN
 (NEW.version>1 AND NOT EXISTS(SELECT 1 FROM diplomacy_log p WHERE p.subject=NEW.subject AND p.version=NEW.version-1 AND p.kind=NEW.kind AND p.character_id IS NEW.character_id AND p.player_id IS NEW.player_id))
 OR (NOT EXISTS(SELECT 1 FROM players WHERE id=NEW.actor AND role='dm' AND active=1)
 AND NOT (NEW.kind='mission' AND NEW.version=1 AND NEW.player_id=NEW.actor))
 BEGIN SELECT raise(ABORT,'Diplomacy changed'); END;
CREATE TRIGGER diplomacy_fixed BEFORE UPDATE ON diplomacy_log BEGIN SELECT raise(ABORT,'Keep diplomatic history'); END;
CREATE TRIGGER diplomacy_keep BEFORE DELETE ON diplomacy_log BEGIN SELECT raise(ABORT,'Keep diplomatic history'); END;

-- Reserve an individual until explicitly released or their computed return.
CREATE VIEW diplomacy_away AS SELECT subject,character_id,json_extract(data,'$.retainer') retainer
 FROM diplomacy_current WHERE kind='mission' AND json_extract(data,'$.retainer') IS NOT NULL
 AND coalesce(json_extract(data,'$.back'),253402300799999)>unixepoch('subsec')*1000;
CREATE TRIGGER diplomacy_reserve BEFORE INSERT ON diplomacy_log WHEN NEW.version=1 AND NEW.kind='mission'
 AND json_extract(NEW.data,'$.retainer') IS NOT NULL AND (
 EXISTS(SELECT 1 FROM diplomacy_away WHERE character_id=NEW.character_id AND retainer=json_extract(NEW.data,'$.retainer'))
 OR NOT EXISTS(SELECT 1 FROM records r WHERE r.kind='retainer' AND r.id=json_extract(NEW.data,'$.retainer') AND r.character_id=NEW.character_id
 AND json_extract(r.data,'$.type')='individual' AND coalesce(json_extract(r.data,'$.active'),1)=1)
 OR EXISTS(SELECT 1 FROM records r WHERE r.character_id=NEW.character_id AND r.kind='custom' AND json_extract(r.data,'$.status') IN ('active','scheduled') AND json_extract(r.data,'$.officerRetainerId')=json_extract(NEW.data,'$.retainer')))
 BEGIN SELECT raise(ABORT,'Envoy already assigned'); END;
CREATE TRIGGER diplomacy_roster BEFORE UPDATE ON records WHEN
 ((OLD.kind='retainer' AND (coalesce(json_extract(NEW.data,'$.active'),1)=0 OR NEW.character_id<>OLD.character_id) AND EXISTS(SELECT 1 FROM diplomacy_away WHERE character_id=OLD.character_id AND retainer=OLD.id))
 OR (NEW.kind='custom' AND json_extract(NEW.data,'$.status') IN ('active','scheduled') AND EXISTS(SELECT 1 FROM diplomacy_away WHERE character_id=NEW.character_id AND retainer=json_extract(NEW.data,'$.officerRetainerId'))))
 BEGIN SELECT raise(ABORT,'Envoy on mission'); END;
CREATE TRIGGER diplomacy_officer BEFORE INSERT ON records WHEN NEW.kind='custom' AND json_extract(NEW.data,'$.status') IN ('active','scheduled')
 AND EXISTS(SELECT 1 FROM diplomacy_away WHERE character_id=NEW.character_id AND retainer=json_extract(NEW.data,'$.officerRetainerId'))
 BEGIN SELECT raise(ABORT,'Envoy on mission'); END;
CREATE TRIGGER diplomacy_roster_keep BEFORE DELETE ON records WHEN OLD.kind='retainer' AND EXISTS(SELECT 1 FROM diplomacy_away WHERE character_id=OLD.character_id AND retainer=OLD.id)
 BEGIN SELECT raise(ABORT,'Envoy on mission'); END;

CREATE TABLE diplomacy_lines (
 id INTEGER PRIMARY KEY,
 thread TEXT NOT NULL,
 revision INTEGER NOT NULL CHECK(revision>0),
 opening INTEGER NOT NULL REFERENCES diplomacy_log(id),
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
CREATE TRIGGER diplomacy_line_check BEFORE INSERT ON diplomacy_lines WHEN
 NOT EXISTS(SELECT 1 FROM diplomacy_log l WHERE l.id=NEW.opening AND l.kind='mission' AND l.version=1 AND NEW.thread='audience:'||l.subject AND l.player_id=NEW.player_id)
 OR (NEW.revision>1 AND NOT EXISTS(SELECT 1 FROM diplomacy_lines p WHERE p.thread=NEW.thread AND p.revision=NEW.revision-1 AND p.opening=NEW.opening AND p.player_id=NEW.player_id AND p.kind<>'resolve' AND (p.kind='end')=(NEW.kind='reopen')))
 BEGIN SELECT raise(ABORT,'Audience changed'); END;
CREATE TRIGGER diplomacy_lines_fixed BEFORE UPDATE ON diplomacy_lines BEGIN SELECT raise(ABORT,'Keep audience'); END;
CREATE TRIGGER diplomacy_lines_keep BEFORE DELETE ON diplomacy_lines BEGIN SELECT raise(ABORT,'Keep audience'); END;
CREATE TABLE diplomacy_seen (
 viewer TEXT NOT NULL REFERENCES players(id),
 thread TEXT NOT NULL,
 revision INTEGER NOT NULL,
 PRIMARY KEY(viewer,thread),
 FOREIGN KEY(thread,revision) REFERENCES diplomacy_lines(thread,revision)
) STRICT;
CREATE TABLE diplomacy_index (
 id INTEGER PRIMARY KEY,
 previous INTEGER UNIQUE REFERENCES order_chat_index(id),
 message INTEGER UNIQUE REFERENCES diplomacy_lines(id),
 CHECK((previous IS NULL)<>(message IS NULL))
) STRICT;
INSERT INTO diplomacy_index(id,previous) SELECT id,id FROM order_chat_index;
CREATE TRIGGER diplomacy_previous AFTER INSERT ON order_chat_index BEGIN
 INSERT INTO diplomacy_index(previous) VALUES(NEW.id);
END;
CREATE TRIGGER diplomacy_message AFTER INSERT ON diplomacy_lines BEGIN
 INSERT INTO diplomacy_index(message) VALUES(NEW.id);
END;
CREATE VIEW diplomacy_latest AS
 SELECT m.*,l.character_id,l.subject project,l.id land_revision,json_extract(l.data,'$.recipient') speaker,
 json_extract(l.data,'$.body') proposal,json_extract(l.data,'$.place') place,0 held,
 CASE WHEN m.kind='resolve' THEN 'done' ELSE 'requested' END status
 FROM diplomacy_lines m JOIN diplomacy_log l ON l.id=m.opening
 JOIN notice_owners n ON n.character_id=l.character_id AND n.player_id=m.player_id
 WHERE NOT EXISTS(SELECT 1 FROM diplomacy_lines x WHERE x.thread=m.thread AND x.revision>m.revision);
