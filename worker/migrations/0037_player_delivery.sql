-- 05.9. A player can schedule a private letter or reply. Membership, first
-- contact and current role still apply. Only a DM can issue an announcement.
DROP VIEW mail_dispatch_targets;
CREATE VIEW mail_dispatch_targets AS
 SELECT m.id AS message_id,b.player_id
 FROM mail_messages m JOIN mail_threads t ON t.id=m.thread_id
 JOIN mail_active_members a ON a.thread_id=m.thread_id AND a.player_id=m.author_id
 JOIN mail_active_members b ON b.thread_id=m.thread_id AND b.player_id<>a.player_id
 JOIN players p ON p.id=b.player_id
 WHERE (t.kind='letter' OR (t.kind='announcement' AND a.voice='dm' AND p.role='player'))
 AND (m.reply_to IS NOT NULL OR (
   NOT EXISTS(SELECT 1 FROM npc_sources s WHERE s.npc_id IN (a.npc_id,b.npc_id) AND s.missing=1)
   AND (b.npc_id IS NULL OR EXISTS(SELECT 1 FROM npc_contacts c
     WHERE c.npc_id=b.npc_id AND c.character_id=a.character_id AND c.player_id=a.player_id AND c.mode='contact'))
 ))
 UNION ALL
 SELECT m.id,b.player_id FROM mail_messages m JOIN mail_active_members b ON b.thread_id=m.thread_id AND b.player_id=m.notice_for
 WHERE m.author_id IS NULL;
