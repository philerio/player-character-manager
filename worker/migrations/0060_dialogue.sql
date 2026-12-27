-- A conversation is scoped to a visitor, owner, visit and establishment.
-- The immutable directory revision identifies the speaker, even after edits.
CREATE TABLE geo_dialogue_lines (
 id INTEGER PRIMARY KEY,
 thread TEXT NOT NULL,
 encounter TEXT NOT NULL,
 revision INTEGER NOT NULL CHECK(revision>0),
 character_id TEXT NOT NULL REFERENCES characters(id),
 player_id TEXT NOT NULL REFERENCES players(id),
 visit INTEGER NOT NULL,
 site_id TEXT NOT NULL,
 directory_version INTEGER NOT NULL,
 service_id TEXT NOT NULL,
 place TEXT NOT NULL,
 speaker TEXT NOT NULL,
 actor_id TEXT NOT NULL REFERENCES players(id),
 kind TEXT NOT NULL CHECK(kind IN ('say','request','reply','clarify','defer','resolve','end')),
 body TEXT NOT NULL CHECK(length(trim(body)) BETWEEN 1 AND 2000),
 private_note TEXT CHECK(length(private_note)<=2000),
 saved_ms INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec')*1000 AS INTEGER)),
 zone TEXT NOT NULL DEFAULT 'UTC',
 UNIQUE(thread,revision),
 FOREIGN KEY(site_id,directory_version) REFERENCES geo_directory_revisions(site_id,version),
 CHECK(kind='end' OR (kind IN ('say','request'))=(actor_id=player_id)),
 CHECK(private_note IS NULL OR actor_id<>player_id)
) STRICT;
CREATE INDEX geo_dialogue_queue ON geo_dialogue_lines(kind,thread,revision);
CREATE INDEX geo_dialogue_visits ON geo_dialogue_lines(encounter,id);
CREATE INDEX geo_dialogue_owner ON geo_dialogue_lines(player_id,id);
CREATE TABLE geo_dialogue_seen (
 viewer TEXT NOT NULL REFERENCES players(id),
 thread TEXT NOT NULL,
 revision INTEGER NOT NULL,
 PRIMARY KEY(viewer,thread),
 FOREIGN KEY(thread,revision) REFERENCES geo_dialogue_lines(thread,revision)
) STRICT;
CREATE VIEW geo_dialogue_latest AS SELECT d.* FROM geo_dialogue_lines d
 WHERE NOT EXISTS (SELECT 1 FROM geo_dialogue_lines n WHERE n.thread=d.thread AND n.revision>d.revision);
CREATE TRIGGER geo_dialogue_fixed BEFORE UPDATE ON geo_dialogue_lines BEGIN SELECT raise(ABORT,'Keep dialogue history'); END;
CREATE TRIGGER geo_dialogue_keep BEFORE DELETE ON geo_dialogue_lines BEGIN SELECT raise(ABORT,'Keep dialogue history'); END;
