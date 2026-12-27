-- Existing speech and narration stay public. A whisper records the PC on
-- the player side of the exchange, including when the referee answers.
ALTER TABLE adventure_lines ADD COLUMN is_action INTEGER NOT NULL DEFAULT 0 CHECK(is_action IN (0,1) AND (is_action=0 OR kind='say'));
ALTER TABLE adventure_lines ADD COLUMN private_pc TEXT REFERENCES characters(id);
CREATE TRIGGER adventure_conversation_check BEFORE INSERT ON adventure_lines WHEN
 NEW.private_pc IS NOT NULL AND (NEW.revision=1 OR NEW.kind='end' OR NEW.is_action=1
 OR (NEW.kind='say' AND NEW.speaking_pc IS NOT NEW.private_pc)
 OR NOT EXISTS(SELECT 1 FROM adventure_cast c JOIN notice_owners n USING(character_id,player_id)
    WHERE c.opening=NEW.opening AND c.character_id=NEW.private_pc AND c.player_id=NEW.player_id))
 BEGIN SELECT raise(ABORT,'Invalid private audience'); END;

-- Give each player a contiguous transcript. A whisper between two public
-- turns must not change someone else's badge, cursor or expected revision.
CREATE TABLE adventure_delivery (
 viewer TEXT NOT NULL REFERENCES players(id),
 thread TEXT NOT NULL,
 ordinal INTEGER NOT NULL CHECK(ordinal>0),
 revision INTEGER NOT NULL,
 PRIMARY KEY(viewer,thread,ordinal),
 UNIQUE(viewer,thread,revision),
 FOREIGN KEY(thread,revision) REFERENCES adventure_lines(thread,revision)
) STRICT;
INSERT INTO adventure_delivery(viewer,thread,ordinal,revision)
 SELECT DISTINCT c.player_id,m.thread,m.revision,m.revision
 FROM adventure_lines m JOIN adventure_cast c ON c.opening=m.opening;
CREATE TRIGGER adventure_delivery_add AFTER INSERT ON adventure_lines BEGIN
 INSERT INTO adventure_delivery(viewer,thread,ordinal,revision)
 SELECT c.player_id,NEW.thread,1+coalesce((SELECT max(d.ordinal) FROM adventure_delivery d
   WHERE d.viewer=c.player_id AND d.thread=NEW.thread),0),NEW.revision
 FROM adventure_cast c WHERE c.opening=NEW.opening AND (NEW.private_pc IS NULL OR c.player_id=NEW.player_id)
 GROUP BY c.player_id;
END;
CREATE TRIGGER adventure_delivery_fixed BEFORE UPDATE ON adventure_delivery BEGIN SELECT raise(ABORT,'Keep delivery'); END;
CREATE TRIGGER adventure_delivery_keep BEFORE DELETE ON adventure_delivery BEGIN SELECT raise(ABORT,'Keep delivery'); END;

CREATE VIEW adventure_player_latest AS
 SELECT m.id,m.thread,d.ordinal revision,m.revision source_revision,m.opening,m.actor_id,m.kind,
 c.player_id,c.character_id,l.id land_revision,json_extract(l.data,'$.title') speaker,
 'Adventure' place,0 held,CASE WHEN m.kind='end' THEN 'done' ELSE 'requested' END status,
 row_number() OVER (PARTITION BY m.thread,c.player_id ORDER BY c.character_id) AS owner_rank
 FROM adventure_cast c JOIN notice_owners n USING(character_id,player_id)
 JOIN adventure_scenes l ON l.id=c.opening
 JOIN adventure_delivery d ON d.thread='adventure:'||l.subject AND d.viewer=c.player_id
   AND d.ordinal=(SELECT max(x.ordinal) FROM adventure_delivery x WHERE x.viewer=c.player_id AND x.thread=d.thread)
 JOIN adventure_lines m ON m.thread=d.thread AND m.revision=d.revision;
