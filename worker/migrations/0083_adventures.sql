-- Private preparations have no participant or scheduling effect. The final
-- version, cast, commitment, first public line and receipt commit together.
CREATE TABLE adventure_scenes (
 id INTEGER PRIMARY KEY,
 subject TEXT NOT NULL,
 version INTEGER NOT NULL CHECK(version>0),
 author TEXT NOT NULL REFERENCES players(id),
 state TEXT NOT NULL CHECK(state IN ('draft','discard','open')),
 data TEXT NOT NULL CHECK(json_valid(data)),
 saved_ms INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec')*1000 AS INTEGER)),
 UNIQUE(subject,version)
) STRICT;
CREATE VIEW adventure_current AS SELECT s.* FROM adventure_scenes s WHERE NOT EXISTS(
 SELECT 1 FROM adventure_scenes x WHERE x.subject=s.subject AND x.version>s.version);
CREATE TRIGGER adventure_version BEFORE INSERT ON adventure_scenes WHEN
 NOT EXISTS(SELECT 1 FROM players WHERE id=NEW.author AND active=1 AND role='dm')
 OR (NEW.version=1 AND NEW.state='discard')
 OR (NEW.version>1 AND NOT EXISTS(SELECT 1 FROM adventure_scenes s WHERE s.subject=NEW.subject AND s.version=NEW.version-1 AND s.author=NEW.author AND s.state='draft'))
 BEGIN SELECT raise(ABORT,'Scene changed'); END;
CREATE TRIGGER adventure_fixed BEFORE UPDATE ON adventure_scenes BEGIN SELECT raise(ABORT,'Keep scene'); END;
CREATE TRIGGER adventure_keep BEFORE DELETE ON adventure_scenes BEGIN SELECT raise(ABORT,'Keep scene'); END;

CREATE TABLE adventure_cast (
 opening INTEGER NOT NULL REFERENCES adventure_scenes(id),
 character_id TEXT NOT NULL REFERENCES characters(id),
 player_id TEXT NOT NULL REFERENCES players(id),
 PRIMARY KEY(opening,character_id)
) STRICT;
CREATE TRIGGER adventure_participant BEFORE INSERT ON adventure_cast WHEN
 NOT EXISTS(SELECT 1 FROM adventure_scenes WHERE id=NEW.opening AND state='open')
 OR NOT EXISTS(SELECT 1 FROM notice_owners n JOIN players p ON p.id=n.player_id
 WHERE n.character_id=NEW.character_id AND n.player_id=NEW.player_id AND p.role='player')
 BEGIN SELECT raise(ABORT,'Participant changed'); END;
CREATE TRIGGER adventure_commit AFTER INSERT ON adventure_cast BEGIN
 INSERT INTO character_commitments(character_id,kind,source_id,started_at)
 SELECT NEW.character_id,'adventure','adventure:'||subject,strftime('%Y-%m-%dT%H:%M:%fZ','now') FROM adventure_scenes WHERE id=NEW.opening;
END;
CREATE TRIGGER adventure_cast_fixed BEFORE UPDATE ON adventure_cast BEGIN SELECT raise(ABORT,'Keep participant'); END;
CREATE TRIGGER adventure_cast_keep BEFORE DELETE ON adventure_cast BEGIN SELECT raise(ABORT,'Keep participant'); END;

CREATE TABLE adventure_lines (
 id INTEGER PRIMARY KEY,
 thread TEXT NOT NULL,
 revision INTEGER NOT NULL CHECK(revision>0),
 opening INTEGER NOT NULL REFERENCES adventure_scenes(id),
 player_id TEXT NOT NULL REFERENCES players(id),
 actor_id TEXT NOT NULL REFERENCES players(id),
 kind TEXT NOT NULL CHECK(kind IN ('say','reply','end')),
 body TEXT NOT NULL CHECK(length(trim(body)) BETWEEN 1 AND 2000),
 private_note TEXT CHECK(private_note IS NULL OR (length(private_note)<=2000 AND actor_id<>player_id)),
 saved_ms INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec')*1000 AS INTEGER)),
 zone TEXT NOT NULL DEFAULT 'UTC',
 UNIQUE(thread,revision),
 CHECK(revision>1 OR kind='reply'),
 CHECK((kind='say')=(actor_id=player_id))
) STRICT;
CREATE TRIGGER adventure_line_check BEFORE INSERT ON adventure_lines WHEN
 NOT EXISTS(SELECT 1 FROM adventure_scenes s JOIN adventure_cast c ON c.opening=s.id
 JOIN character_commitments k ON k.character_id=c.character_id AND k.kind='adventure' AND k.source_id=NEW.thread AND k.released_at IS NULL
 WHERE s.id=NEW.opening AND NEW.thread='adventure:'||s.subject AND c.player_id=NEW.player_id AND (NEW.revision>1 OR s.author=NEW.actor_id))
 OR (NEW.revision>1 AND NOT EXISTS(SELECT 1 FROM adventure_lines p WHERE p.thread=NEW.thread AND p.revision=NEW.revision-1 AND p.opening=NEW.opening AND p.player_id=NEW.player_id AND p.kind<>'end'))
 BEGIN SELECT raise(ABORT,'Adventure changed'); END;
CREATE TRIGGER adventure_release AFTER INSERT ON adventure_lines WHEN NEW.kind='end' BEGIN
 UPDATE character_commitments SET released_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
 WHERE kind='adventure' AND source_id=NEW.thread AND released_at IS NULL
 AND character_id IN (SELECT character_id FROM adventure_cast WHERE opening=NEW.opening);
END;
CREATE TRIGGER adventure_lines_fixed BEFORE UPDATE ON adventure_lines BEGIN SELECT raise(ABORT,'Keep adventure'); END;
CREATE TRIGGER adventure_lines_keep BEFORE DELETE ON adventure_lines BEGIN SELECT raise(ABORT,'Keep adventure'); END;
CREATE TABLE adventure_seen (
 viewer TEXT NOT NULL REFERENCES players(id),
 thread TEXT NOT NULL,
 revision INTEGER NOT NULL,
 PRIMARY KEY(viewer,thread),
 FOREIGN KEY(thread,revision) REFERENCES adventure_lines(thread,revision)
) STRICT;
CREATE TABLE adventure_index (
 id INTEGER PRIMARY KEY,
 previous INTEGER UNIQUE REFERENCES diplomacy_index(id),
 message INTEGER UNIQUE REFERENCES adventure_lines(id),
 CHECK((previous IS NULL)<>(message IS NULL))
) STRICT;
INSERT INTO adventure_index(id,previous) SELECT id,id FROM diplomacy_index;
CREATE TRIGGER adventure_previous AFTER INSERT ON diplomacy_index BEGIN
 INSERT INTO adventure_index(previous) VALUES(NEW.id);
END;
CREATE TRIGGER adventure_message AFTER INSERT ON adventure_lines BEGIN
 INSERT INTO adventure_index(message) VALUES(NEW.id);
END;

CREATE VIEW adventure_latest AS
 SELECT m.*,c.character_id,l.subject project,l.id land_revision,json_extract(l.data,'$.title') speaker,
 'Adventure' place,0 held,CASE WHEN m.kind='end' THEN 'done' ELSE 'requested' END status
 FROM adventure_lines m JOIN adventure_scenes l ON l.id=m.opening
 JOIN adventure_cast c ON c.opening=l.id AND c.player_id=m.player_id
 JOIN notice_owners n ON n.character_id=c.character_id AND n.player_id=m.player_id
 WHERE NOT EXISTS(SELECT 1 FROM adventure_lines x WHERE x.thread=m.thread AND x.revision>m.revision);
