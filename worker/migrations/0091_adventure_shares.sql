-- Public discussion after release stays in the original chat with its existing
-- delivery cursors. It cannot restart a scene or issue a second award.
DROP TRIGGER adventure_line_check;
CREATE TRIGGER adventure_line_check BEFORE INSERT ON adventure_lines WHEN
 NOT EXISTS(SELECT 1 FROM adventure_endings WHERE opening=NEW.opening) AND (
 (NEW.kind='say')<>(NEW.speaking_pc IS NOT NULL)
 OR NOT EXISTS(SELECT 1 FROM adventure_scenes s JOIN adventure_cast c ON c.opening=s.id
 JOIN character_commitments k ON k.character_id=c.character_id AND k.kind='adventure' AND k.source_id=NEW.thread AND k.released_at IS NULL
 WHERE s.id=NEW.opening AND NEW.thread='adventure:'||s.subject AND c.player_id=NEW.player_id
 AND (NEW.speaking_pc IS NULL OR c.character_id=NEW.speaking_pc)
 AND (NEW.revision>1 OR s.author=NEW.actor_id))
 OR (NEW.revision>1 AND NOT EXISTS(SELECT 1 FROM adventure_lines p WHERE p.thread=NEW.thread AND p.revision=NEW.revision-1 AND p.opening=NEW.opening AND p.kind<>'end'))
) BEGIN SELECT raise(ABORT,'Adventure changed'); END;
CREATE TRIGGER adventure_discussion_check BEFORE INSERT ON adventure_lines WHEN
 EXISTS(SELECT 1 FROM adventure_endings WHERE opening=NEW.opening) AND (
  NEW.kind='end' OR NEW.dice IS NOT NULL OR NEW.private_pc IS NOT NULL OR NEW.private_note IS NOT NULL
  OR NEW.npc_name IS NOT NULL OR NEW.is_action<>0 OR (NEW.kind='say')<>(NEW.speaking_pc IS NOT NULL)
  OR NOT EXISTS(SELECT 1 FROM adventure_lines p WHERE p.opening=NEW.opening AND p.thread=NEW.thread AND p.revision=NEW.revision-1)
  OR NOT EXISTS(SELECT 1 FROM adventure_cast c JOIN notice_owners o USING(character_id,player_id)
     JOIN players a ON a.id=NEW.actor_id AND a.active=1
     WHERE c.opening=NEW.opening AND c.player_id=NEW.player_id AND
     ((NEW.kind='say' AND c.character_id=NEW.speaking_pc) OR (NEW.kind='reply' AND a.role='dm'))))
 BEGIN SELECT raise(ABORT,'Adventure discussion constraint'); END;
DROP VIEW adventure_latest;
CREATE VIEW adventure_latest AS
 SELECT m.id,m.thread,m.revision,m.opening,m.actor_id,CASE WHEN e.opening IS NULL THEN m.kind ELSE 'end' END kind,m.body,m.private_note,m.saved_ms,m.zone,
 c.player_id,c.character_id,l.subject project,l.id land_revision,json_extract(l.data,'$.title') speaker,
 'Adventure' place,0 held,CASE WHEN m.kind='end' OR e.opening IS NOT NULL THEN 'done' ELSE 'requested' END status,
 row_number() OVER (PARTITION BY m.thread ORDER BY (m.speaking_pc IS c.character_id) DESC,c.character_id) AS thread_rank,
 row_number() OVER (PARTITION BY m.thread,c.player_id ORDER BY c.character_id) AS owner_rank
 FROM adventure_lines m JOIN adventure_scenes l ON l.id=m.opening LEFT JOIN adventure_endings e ON e.opening=m.opening
 JOIN adventure_cast c ON c.opening=m.opening
 JOIN notice_owners n ON n.character_id=c.character_id AND n.player_id=c.player_id
 WHERE NOT EXISTS(SELECT 1 FROM adventure_lines x WHERE x.thread=m.thread AND x.revision>m.revision);
DROP VIEW adventure_player_latest;
CREATE VIEW adventure_player_latest AS
 SELECT m.id,m.thread,d.ordinal revision,m.revision source_revision,m.opening,m.actor_id,CASE WHEN e.opening IS NULL THEN m.kind ELSE 'end' END kind,
 c.player_id,c.character_id,l.id land_revision,json_extract(l.data,'$.title') speaker,
 'Adventure' place,0 held,CASE WHEN m.kind='end' OR e.opening IS NOT NULL THEN 'done' ELSE 'requested' END status,
 row_number() OVER (PARTITION BY m.thread,c.player_id ORDER BY c.character_id) AS owner_rank
 FROM adventure_cast c JOIN notice_owners n USING(character_id,player_id)
 JOIN adventure_scenes l ON l.id=c.opening
 JOIN adventure_delivery d ON d.thread='adventure:'||l.subject AND d.viewer=c.player_id
   AND d.ordinal=(SELECT max(x.ordinal) FROM adventure_delivery x WHERE x.viewer=c.player_id AND x.thread=d.thread)
 JOIN adventure_lines m ON m.thread=d.thread AND m.revision=d.revision LEFT JOIN adventure_endings e ON e.opening=m.opening;

CREATE TABLE adventure_shares(
 opening INTEGER NOT NULL,character_id TEXT NOT NULL,command_id TEXT NOT NULL UNIQUE,
 PRIMARY KEY(opening,character_id),
 FOREIGN KEY(opening,character_id) REFERENCES adventure_returns(opening,character_id)
) STRICT;
CREATE TRIGGER adventure_share_fixed BEFORE UPDATE ON adventure_shares BEGIN SELECT raise(ABORT,'Keep award'); END;
CREATE TRIGGER adventure_share_keep BEFORE DELETE ON adventure_shares BEGIN SELECT raise(ABORT,'Keep award'); END;

-- Only a participant can choose where their own character returned. A visit
-- made this way keeps the same end date until a later movement or correction.
CREATE TABLE adventure_choices(
 opening INTEGER NOT NULL, character_id TEXT NOT NULL, actor_id TEXT NOT NULL REFERENCES players(id),
 command_id TEXT NOT NULL,visit INTEGER,hex_id TEXT REFERENCES geo_hexes(id),site_id TEXT,
 PRIMARY KEY(opening,character_id),UNIQUE(actor_id,command_id),
 FOREIGN KEY(opening,character_id) REFERENCES adventure_returns(opening,character_id),
 FOREIGN KEY(hex_id,site_id) REFERENCES geo_sites(hex_id,id),
 CHECK((visit IS NULL)=(hex_id IS NULL) AND (hex_id IS NOT NULL OR site_id IS NULL))
) STRICT;
CREATE TRIGGER adventure_choice_check BEFORE INSERT ON adventure_choices WHEN
 NOT EXISTS(SELECT 1 FROM adventure_current_returns r JOIN adventure_cast c USING(opening,character_id)
 JOIN notice_owners o USING(character_id,player_id)
 WHERE r.opening=NEW.opening AND r.character_id=NEW.character_id AND c.player_id=NEW.actor_id
 AND (NEW.visit IS NULL OR NEW.visit=r.version+1))
 OR EXISTS(SELECT 1 FROM character_commitments k WHERE k.character_id=NEW.character_id AND k.released_at IS NULL)
 OR EXISTS(SELECT 1 FROM geo_travel_reservations j WHERE j.character_id=NEW.character_id)
 BEGIN SELECT raise(ABORT,'Adventure return constraint'); END;
CREATE TRIGGER adventure_choice_fixed BEFORE UPDATE ON adventure_choices BEGIN SELECT raise(ABORT,'Keep destination'); END;
CREATE TRIGGER adventure_choice_keep BEFORE DELETE ON adventure_choices BEGIN SELECT raise(ABORT,'Keep destination'); END;
DROP VIEW adventure_current_returns;
CREATE VIEW adventure_current_returns AS
  SELECT r.*,m.saved_ms,e.release_ms,json_extract(e.data,'$.date') available,json_extract(e.data,'$.label') release_label
  FROM adventure_returns r JOIN adventure_endings e USING(opening) JOIN adventure_lines m ON m.id=e.line
  LEFT JOIN adventure_choices x ON x.character_id=r.character_id AND x.opening=r.opening
  WHERE coalesce(x.visit,r.version)=coalesce((SELECT max(version) FROM geo_movements g WHERE g.character_id=r.character_id),0)
    AND (CASE WHEN x.visit IS NULL THEN r.session_revision ELSE 0 END)=coalesce((SELECT revision FROM geo_current_tabletop t WHERE t.character_id=r.character_id),0)
    AND NOT EXISTS(SELECT 1 FROM adventure_cast c WHERE c.character_id=r.character_id AND c.opening>r.opening);
DROP TRIGGER geo_move_check;
CREATE TRIGGER geo_move_check BEFORE INSERT ON geo_movements WHEN
 NEW.version<>coalesce((SELECT max(version) FROM geo_movements WHERE character_id=NEW.character_id),0)+1
 OR NOT EXISTS(SELECT 1 FROM players a JOIN characters c ON c.id=NEW.character_id
   JOIN players o ON o.id=c.player_id WHERE a.id=NEW.actor_id AND a.active=1 AND c.active=1
   AND o.active=1 AND o.role='player' AND
   (a.role='dm' OR (c.player_id=a.id AND (NEW.operation<>'place' OR EXISTS(
       SELECT 1 FROM adventure_choices x WHERE x.character_id=NEW.character_id AND x.actor_id=NEW.actor_id
        AND x.command_id=NEW.command_id AND x.visit=NEW.version AND x.hex_id=NEW.hex_id
        AND x.site_id IS NEW.site_id AND NEW.cell_key IS NULL)))))
 OR (NEW.operation='depart' AND NOT EXISTS(
   SELECT 1 FROM geo_presence p WHERE p.character_id=NEW.character_id
    AND (p.hex_id<>NEW.hex_id OR p.cell_key IS NOT NEW.cell_key OR p.site_id IS NOT NEW.site_id)))
 OR (NEW.operation='arrive' AND NOT EXISTS(
   SELECT 1 FROM geo_effective_moves p WHERE p.character_id=NEW.character_id AND p.version=NEW.version-1 AND p.operation='depart'
    AND p.hex_id=NEW.hex_id AND p.cell_key IS NEW.cell_key AND p.site_id IS NEW.site_id))
 BEGIN SELECT raise(ABORT,'Location constraint'); END;
