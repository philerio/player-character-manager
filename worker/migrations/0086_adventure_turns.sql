-- Only explicit referee instructions change the scene. The public transcript
-- supplies the question, the ruling and the authoritative start time.
CREATE TABLE adventure_turns (
 thread TEXT NOT NULL,
 revision INTEGER NOT NULL,
 operation TEXT NOT NULL CHECK(operation IN ('ask','rule')),
 targets TEXT NOT NULL CHECK(json_valid(targets) AND json_type(targets)='array'
   AND (operation='rule' OR json_array_length(targets)>0)),
 PRIMARY KEY(thread,revision),
 FOREIGN KEY(thread,revision) REFERENCES adventure_lines(thread,revision)
) STRICT;
CREATE TRIGGER adventure_turns_check BEFORE INSERT ON adventure_turns WHEN
 NOT EXISTS(SELECT 1 FROM adventure_lines m WHERE m.thread=NEW.thread AND m.revision=NEW.revision
   AND m.kind='reply' AND m.private_pc IS NULL AND (NEW.revision>1 OR NEW.operation='ask')
   AND NOT EXISTS(SELECT 1 FROM adventure_lines later WHERE later.thread=m.thread AND later.revision>m.revision))
 OR json_array_length(NEW.targets)<>(SELECT count(DISTINCT c.character_id)
   FROM json_each(NEW.targets) j JOIN adventure_lines m ON m.thread=NEW.thread AND m.revision=NEW.revision
   JOIN adventure_cast c ON c.opening=m.opening AND c.character_id=j.value
   JOIN notice_owners n ON n.character_id=c.character_id AND n.player_id=c.player_id WHERE j.type='text')
 BEGIN SELECT raise(ABORT,'Invalid adventure turn'); END;
CREATE TRIGGER adventure_turns_keep BEFORE DELETE ON adventure_turns BEGIN SELECT raise(ABORT,'Keep turn'); END;
CREATE TRIGGER adventure_turns_fixed BEFORE UPDATE ON adventure_turns BEGIN SELECT raise(ABORT,'Keep turn'); END;
CREATE INDEX adventure_turns_speaker ON adventure_lines(thread,speaking_pc,revision) WHERE speaking_pc IS NOT NULL;
CREATE INDEX adventure_turns_boundary ON adventure_turns(thread,revision) WHERE operation='rule';

-- One clock per requested PC. Ordinary narration never resets it. Another
-- request replaces just its named PCs. A ruling closes the previous scene.
CREATE VIEW adventure_responses AS
 SELECT p.thread,p.revision request,m.opening,c.character_id,c.player_id,
 m.saved_ms+86400000 due_ms,m.body question,
 (SELECT a.saved_ms FROM adventure_lines a WHERE a.thread=p.thread
    AND a.revision>p.revision AND a.speaking_pc=c.character_id
    ORDER BY a.revision LIMIT 1) answered_ms
 FROM adventure_turns p JOIN adventure_lines m ON m.thread=p.thread AND m.revision=p.revision
 JOIN json_each(p.targets) j JOIN adventure_cast c ON c.opening=m.opening AND c.character_id=j.value
 WHERE p.revision>=coalesce((SELECT max(t.revision) FROM adventure_turns t WHERE t.thread=p.thread AND t.operation='rule'),1)
 AND NOT EXISTS(SELECT 1 FROM adventure_turns t JOIN json_each(t.targets) k
   WHERE t.thread=p.thread AND t.revision>p.revision AND k.value=c.character_id)
 AND NOT EXISTS(SELECT 1 FROM adventure_lines e WHERE e.thread=p.thread AND e.kind='end');
CREATE VIEW adventure_response_summary AS
 SELECT thread,count(*) required,count(answered_ms) answered,
 min(due_ms) FILTER(WHERE answered_ms IS NULL) next_due
 FROM adventure_responses GROUP BY thread;
