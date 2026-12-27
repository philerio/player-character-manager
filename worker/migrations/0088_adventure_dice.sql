-- Store the server's dice alongside the immutable transcript line. The
-- request ID is opaque, never the referee's private transcript position.
ALTER TABLE adventure_lines ADD COLUMN dice TEXT CHECK(dice IS NULL OR
 (json_valid(dice) AND revision>1 AND private_pc IS NULL AND is_action=0 AND kind<>'end'
 AND json_extract(dice,'$.kind') IN ('request','roll')
 AND (kind='reply' OR (json_extract(dice,'$.kind')='roll'
   AND json_extract(dice,'$.private')=0 AND json_extract(dice,'$.characterId')=speaking_pc))));
CREATE UNIQUE INDEX adventure_dice_once ON adventure_lines(thread,json_extract(dice,'$.requestId'),json_extract(dice,'$.kind'))
 WHERE dice IS NOT NULL AND json_extract(dice,'$.requestId') IS NOT NULL;
CREATE INDEX adventure_dice_history ON adventure_lines(thread,revision) WHERE dice IS NOT NULL;

-- A shared result stays on the referee's desk until the next public
-- narration or conclusion. Rolling privately cannot clear the reminder.
CREATE VIEW adventure_dice_review AS
 SELECT r.thread,max(r.revision) revision FROM adventure_lines r
 WHERE r.dice IS NOT NULL AND json_extract(r.dice,'$.kind')='roll'
 AND json_extract(r.dice,'$.private')=0
 AND NOT EXISTS(SELECT 1 FROM adventure_lines m WHERE m.thread=r.thread AND m.revision>r.revision
   AND m.kind IN ('reply','end') AND m.dice IS NULL AND m.private_pc IS NULL)
 GROUP BY r.thread;

CREATE VIEW adventure_dice_pending AS
 SELECT m.thread,m.revision,m.dice,json_extract(m.dice,'$.requestId') request_id
 FROM adventure_lines m WHERE m.dice IS NOT NULL AND json_extract(m.dice,'$.kind')='request'
 AND NOT EXISTS(SELECT 1 FROM adventure_lines e WHERE e.thread=m.thread AND e.kind='end')
 AND NOT EXISTS(SELECT 1 FROM adventure_turns t WHERE t.thread=m.thread AND t.operation='rule' AND t.revision>m.revision)
 AND NOT EXISTS(SELECT 1 FROM adventure_lines r WHERE r.thread=m.thread AND r.dice IS NOT NULL
     AND json_extract(r.dice,'$.requestId')=json_extract(m.dice,'$.requestId') AND json_extract(r.dice,'$.kind')='roll');
CREATE TRIGGER adventure_dice_check BEFORE INSERT ON adventure_lines WHEN NEW.dice IS NOT NULL AND (
  (json_extract(NEW.dice,'$.characterId') IS NOT NULL AND NOT EXISTS(
    SELECT 1 FROM adventure_cast c JOIN notice_owners o USING(character_id,player_id)
    WHERE c.opening=NEW.opening AND c.character_id=json_extract(NEW.dice,'$.characterId')))
  OR (json_extract(NEW.dice,'$.kind')='request' AND (json_extract(NEW.dice,'$.private')<>0
    OR json_extract(NEW.dice,'$.characterId') IS NULL OR json_extract(NEW.dice,'$.requestId') IS NULL))
  OR (json_extract(NEW.dice,'$.kind')='roll' AND json_extract(NEW.dice,'$.requestId') IS NOT NULL
    AND NOT EXISTS(SELECT 1 FROM adventure_dice_pending p WHERE p.thread=NEW.thread
     AND p.request_id=json_extract(NEW.dice,'$.requestId') AND json_extract(NEW.dice,'$.private')=0
     AND json_extract(p.dice,'$.characterId')=json_extract(NEW.dice,'$.characterId')
     AND json_extract(p.dice,'$.expression')=json_extract(NEW.dice,'$.expression')
     AND json_extract(p.dice,'$.purpose')=json_extract(NEW.dice,'$.purpose'))))
 BEGIN SELECT raise(ABORT,'Adventure dice changed'); END;

-- No player delivery, badge or visible revision for a private referee roll.
DROP TRIGGER adventure_delivery_add;
CREATE TRIGGER adventure_delivery_add AFTER INSERT ON adventure_lines
 WHEN NEW.dice IS NULL OR json_extract(NEW.dice,'$.private')=0 BEGIN
 INSERT INTO adventure_delivery(viewer,thread,ordinal,revision)
 SELECT c.player_id,NEW.thread,1+coalesce((SELECT max(d.ordinal) FROM adventure_delivery d
   WHERE d.viewer=c.player_id AND d.thread=NEW.thread),0),NEW.revision
 FROM adventure_cast c WHERE c.opening=NEW.opening AND (NEW.private_pc IS NULL OR c.player_id=NEW.player_id)
 GROUP BY c.player_id;
END;

-- Rolling dice is distinct from the leader speaking.
DROP VIEW adventure_leader_clock;
CREATE VIEW adventure_leader_clock AS
 SELECT t.thread,l.character_id,c.player_id,m.saved_ms+86400000 due_ms,
 CASE WHEN t.revision=1 THEN json_extract(s.data,'$.prompt') ELSE m.body END question,
 (SELECT a.saved_ms FROM adventure_lines a WHERE a.thread=t.thread AND a.dice IS NULL
   AND a.revision>t.revision AND a.speaking_pc=l.character_id
   ORDER BY a.revision DESC LIMIT 1) last_post_ms
 FROM adventure_turns t JOIN adventure_lines m USING(thread,revision)
 JOIN adventure_scenes s ON s.id=m.opening JOIN adventure_leaders l ON l.opening=m.opening
 JOIN adventure_cast c ON c.opening=l.opening AND c.character_id=l.character_id
 WHERE t.revision=(SELECT max(x.revision) FROM adventure_turns x WHERE x.thread=t.thread)
 AND EXISTS(SELECT 1 FROM json_each(t.targets) j WHERE j.value=l.character_id)
 AND NOT EXISTS(SELECT 1 FROM adventure_lines e WHERE e.thread=t.thread AND e.kind='end');
