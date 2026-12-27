-- The label belongs to the original message. The actor and audience stay intact.
ALTER TABLE adventure_lines ADD COLUMN npc_name TEXT CHECK(npc_name IS NULL OR
 (kind='reply' AND revision>1 AND dice IS NULL AND actor_id<>player_id
 AND length(trim(npc_name)) BETWEEN 1 AND 80 AND instr(npc_name,char(10))=0 AND instr(npc_name,char(13))=0));

-- A referee's working notes have their own version. They never advance a chat
-- cursor, set an unread badge or race a participant's reply.
CREATE TABLE adventure_notes (
 opening INTEGER NOT NULL REFERENCES adventure_scenes(id),
 author TEXT NOT NULL REFERENCES players(id),
 version INTEGER NOT NULL CHECK(version>0),
 notes TEXT NOT NULL CHECK(length(notes)<=4000),
 PRIMARY KEY(opening,author,version)
) STRICT;
CREATE TRIGGER adventure_notes_check BEFORE INSERT ON adventure_notes WHEN
 NOT EXISTS(SELECT 1 FROM players WHERE id=NEW.author AND active=1 AND role='dm')
 OR NOT EXISTS(SELECT 1 FROM adventure_scenes WHERE id=NEW.opening AND state='open')
 OR NEW.version<>1+coalesce((SELECT max(version) FROM adventure_notes WHERE opening=NEW.opening AND author=NEW.author),0)
 BEGIN SELECT raise(ABORT,'Adventure notes changed'); END;
CREATE TRIGGER adventure_notes_fixed BEFORE UPDATE ON adventure_notes BEGIN SELECT raise(ABORT,'Keep referee notes'); END;
CREATE TRIGGER adventure_notes_keep BEFORE DELETE ON adventure_notes BEGIN SELECT raise(ABORT,'Keep referee notes'); END;
