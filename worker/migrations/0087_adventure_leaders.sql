-- The adventure keeps its own leader even after the travel group disbands.
CREATE TABLE adventure_leaders (
 opening INTEGER PRIMARY KEY,
 character_id TEXT NOT NULL,
 FOREIGN KEY(opening,character_id) REFERENCES adventure_cast(opening,character_id)
) STRICT;
-- Earlier rosters did not save a leader. Prefer a participating travel
-- leader, then the PC associated with the opening, then a stable roster ID.
INSERT INTO adventure_leaders(opening,character_id)
 SELECT opening,character_id FROM (
   SELECT c.opening,c.character_id,row_number() OVER (PARTITION BY c.opening ORDER BY
     (g.leader IS c.character_id) DESC,(c.player_id=m.player_id) DESC,c.character_id) AS rank
   FROM adventure_cast c JOIN adventure_lines m ON m.opening=c.opening AND m.revision=1
   LEFT JOIN geo_party_members p ON p.character_id=c.character_id
   LEFT JOIN geo_party_groups g ON g.id=p.party_id
 ) WHERE rank=1;
CREATE TRIGGER adventure_leader_fixed BEFORE UPDATE ON adventure_leaders BEGIN SELECT raise(ABORT,'Keep leader'); END;
CREATE TRIGGER adventure_leader_keep BEFORE DELETE ON adventure_leaders BEGIN SELECT raise(ABORT,'Keep leader'); END;
CREATE TRIGGER adventure_leader_check BEFORE INSERT ON adventure_lines WHEN NEW.revision=1 AND
 NOT EXISTS(SELECT 1 FROM adventure_leaders WHERE opening=NEW.opening)
 BEGIN SELECT raise(ABORT,'Missing adventure leader'); END;
CREATE TRIGGER adventure_leader_turn BEFORE INSERT ON adventure_turns WHEN json_array_length(NEW.targets)>0 AND
 (json_array_length(NEW.targets)<>1 OR NOT EXISTS(
 SELECT 1 FROM adventure_lines m JOIN adventure_leaders l USING(opening)
 WHERE m.thread=NEW.thread AND m.revision=NEW.revision AND l.character_id=json_extract(NEW.targets,'$[0]')))
 BEGIN SELECT raise(ABORT,'Only the adventure leader has a deadline'); END;

DROP VIEW adventure_response_summary;
DROP VIEW adventure_responses;
-- Keep the question and its clock until the referee moves play on. A post
-- is evidence of activity, never a judgment about what the leader meant.
CREATE VIEW adventure_leader_clock AS
 SELECT t.thread,l.character_id,c.player_id,m.saved_ms+86400000 due_ms,
 CASE WHEN t.revision=1 THEN json_extract(s.data,'$.prompt') ELSE m.body END question,
 (SELECT a.saved_ms FROM adventure_lines a WHERE a.thread=t.thread
   AND a.revision>t.revision AND a.speaking_pc=l.character_id
   ORDER BY a.revision DESC LIMIT 1) last_post_ms
 FROM adventure_turns t JOIN adventure_lines m USING(thread,revision)
 JOIN adventure_scenes s ON s.id=m.opening JOIN adventure_leaders l ON l.opening=m.opening
 JOIN adventure_cast c ON c.opening=l.opening AND c.character_id=l.character_id
 WHERE t.revision=(SELECT max(x.revision) FROM adventure_turns x WHERE x.thread=t.thread)
 AND EXISTS(SELECT 1 FROM json_each(t.targets) j WHERE j.value=l.character_id)
 AND NOT EXISTS(SELECT 1 FROM adventure_lines e WHERE e.thread=t.thread AND e.kind='end');
