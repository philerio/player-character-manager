-- The roster is small even after thousands of messages. Look up the last
-- line for each opening, and each owner's last visible delivery, directly.
-- Never derive a player's cursor from the referee's transcript position.
CREATE INDEX adventure_history_end ON adventure_lines(thread) WHERE kind='end';
DROP VIEW adventure_latest;
CREATE VIEW adventure_latest AS
 SELECT m.id,m.thread,m.revision,m.opening,m.actor_id,CASE WHEN e.opening IS NULL THEN m.kind ELSE 'end' END kind,m.body,m.private_note,m.saved_ms,m.zone,
 c.player_id,c.character_id,l.subject project,l.id land_revision,json_extract(l.data,'$.title') speaker,
 'Adventure' place,0 held,CASE WHEN m.kind='end' OR e.opening IS NOT NULL THEN 'done' ELSE 'requested' END status,
 row_number() OVER (PARTITION BY m.thread ORDER BY (m.speaking_pc IS c.character_id) DESC,c.character_id) AS thread_rank,
 row_number() OVER (PARTITION BY m.thread,c.player_id ORDER BY c.character_id) AS owner_rank
 FROM adventure_cast c JOIN adventure_scenes l ON l.id=c.opening
 JOIN adventure_lines m ON m.id=(SELECT x.id FROM adventure_lines x WHERE x.opening=c.opening ORDER BY x.revision DESC LIMIT 1)
 LEFT JOIN adventure_endings e ON e.opening=c.opening
 JOIN notice_owners n ON n.character_id=c.character_id AND n.player_id=c.player_id;
DROP VIEW adventure_player_latest;
CREATE VIEW adventure_player_latest AS
 SELECT m.id,m.thread,d.ordinal revision,m.revision source_revision,m.opening,m.actor_id,CASE WHEN e.opening IS NULL THEN m.kind ELSE 'end' END kind,
 c.player_id,c.character_id,l.id land_revision,json_extract(l.data,'$.title') speaker,
 'Adventure' place,0 held,CASE WHEN m.kind='end' OR e.opening IS NOT NULL THEN 'done' ELSE 'requested' END status,
 row_number() OVER (PARTITION BY m.thread,c.player_id ORDER BY c.character_id) AS owner_rank
 FROM adventure_cast c JOIN notice_owners n USING(character_id,player_id)
 JOIN adventure_scenes l ON l.id=c.opening
 JOIN adventure_delivery d ON d.thread='adventure:'||l.subject AND d.viewer=c.player_id
   AND d.ordinal=(SELECT max(x.ordinal) FROM adventure_delivery x WHERE x.viewer=c.player_id AND x.thread='adventure:'||l.subject)
 JOIN adventure_lines m ON m.thread=d.thread AND m.revision=d.revision LEFT JOIN adventure_endings e ON e.opening=m.opening;
