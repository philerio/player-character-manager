-- Retain the original solo records. Old player lines have exactly one
-- possible speaker. New lines identify the PC even for a shared login.
ALTER TABLE adventure_cast ADD COLUMN character_name TEXT;
ALTER TABLE adventure_lines ADD COLUMN speaking_pc TEXT REFERENCES characters(id);
CREATE TRIGGER adventure_roster_sealed BEFORE INSERT ON adventure_cast WHEN
 NEW.character_name IS NULL OR EXISTS(SELECT 1 FROM adventure_lines WHERE opening=NEW.opening)
 BEGIN SELECT raise(ABORT,'Adventure roster closed'); END;
CREATE INDEX adventure_opening_lines ON adventure_lines(opening,revision);
DROP TRIGGER adventure_line_check;
CREATE TRIGGER adventure_line_check BEFORE INSERT ON adventure_lines WHEN
 (NEW.kind='say')<>(NEW.speaking_pc IS NOT NULL)
 OR NOT EXISTS(SELECT 1 FROM adventure_scenes s JOIN adventure_cast c ON c.opening=s.id
 JOIN character_commitments k ON k.character_id=c.character_id AND k.kind='adventure' AND k.source_id=NEW.thread AND k.released_at IS NULL
 WHERE s.id=NEW.opening AND NEW.thread='adventure:'||s.subject AND c.player_id=NEW.player_id
 AND (NEW.speaking_pc IS NULL OR c.character_id=NEW.speaking_pc)
 AND (NEW.revision>1 OR s.author=NEW.actor_id))
 OR (NEW.revision>1 AND NOT EXISTS(SELECT 1 FROM adventure_lines p WHERE p.thread=NEW.thread AND p.revision=NEW.revision-1 AND p.opening=NEW.opening AND p.kind<>'end'))
 BEGIN SELECT raise(ABORT,'Adventure changed'); END;

-- Each current owner can read as their participating PC. Select one row
-- per login for chat lists and one per thread for the DM and assistant.
DROP VIEW adventure_latest;
CREATE VIEW adventure_latest AS
 SELECT m.id,m.thread,m.revision,m.opening,m.actor_id,m.kind,m.body,m.private_note,m.saved_ms,m.zone,
 c.player_id,c.character_id,l.subject project,l.id land_revision,json_extract(l.data,'$.title') speaker,
 'Adventure' place,0 held,CASE WHEN m.kind='end' THEN 'done' ELSE 'requested' END status,
 row_number() OVER (PARTITION BY m.thread ORDER BY (m.speaking_pc IS c.character_id) DESC,c.character_id) AS thread_rank,
 row_number() OVER (PARTITION BY m.thread,c.player_id ORDER BY c.character_id) AS owner_rank
 FROM adventure_lines m JOIN adventure_scenes l ON l.id=m.opening
 JOIN adventure_cast c ON c.opening=m.opening
 JOIN notice_owners n ON n.character_id=c.character_id AND n.player_id=c.player_id
 WHERE NOT EXISTS(SELECT 1 FROM adventure_lines x WHERE x.thread=m.thread AND x.revision>m.revision);
