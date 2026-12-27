-- Dismissing a request never edits the letter or its read/archive flags.
CREATE TABLE mail_reply_dismissals (
 player_id TEXT NOT NULL,
 thread_id TEXT NOT NULL,
 message_id INTEGER NOT NULL,
 dismissed_ms INTEGER NOT NULL CHECK(dismissed_ms>=0),
 PRIMARY KEY(player_id,message_id),
 FOREIGN KEY(message_id,player_id) REFERENCES mail_deliveries(message_id,player_id),
 FOREIGN KEY(thread_id,message_id) REFERENCES mail_messages(thread_id,id)
) STRICT;

CREATE INDEX mail_dm_threads ON mail_members(player_id,thread_id) WHERE voice IN ('dm','npc');
CREATE INDEX mail_latest_arrival ON mail_deliveries(player_id,thread_id,delivered_ms DESC,message_id DESC)
 WHERE delivered_ms IS NOT NULL;
CREATE INDEX mail_reply_target ON mail_messages(thread_id,reply_to,author_id) WHERE reply_to IS NOT NULL;

-- One actionable delivery per conversation. Scheduled letters can arrive out
-- of ID order. Pick the last arrival BEFORE checking whether it was handled,
-- so clearing it never uncovers earlier requests. Choices belong to rulings.
CREATE VIEW mail_reply_queue AS
 SELECT a.player_id,a.thread_id,m.id AS message_id
 FROM mail_active_members a
 JOIN mail_threads t ON t.id=a.thread_id AND t.kind='letter'
 JOIN mail_messages m ON m.id=(
   SELECT d.message_id FROM mail_deliveries d
   WHERE d.player_id=a.player_id AND d.thread_id=a.thread_id AND d.delivered_ms IS NOT NULL
   AND NOT EXISTS(SELECT 1 FROM npc_answers n WHERE n.message_id=d.message_id)
   ORDER BY d.delivered_ms DESC,d.message_id DESC LIMIT 1)
 JOIN mail_active_members b ON b.thread_id=a.thread_id AND b.player_id=m.author_id
 JOIN players p ON p.id=b.player_id AND p.role='player'
 WHERE a.voice IN ('dm','npc') AND b.voice IN ('character','account')
 AND NOT EXISTS(SELECT 1 FROM mail_reply_dismissals x WHERE x.player_id=a.player_id AND x.message_id=m.id)
 AND NOT EXISTS(
   SELECT 1 FROM mail_messages r LEFT JOIN mail_dispatch s ON s.message_id=r.id
   WHERE r.thread_id=a.thread_id AND r.author_id=a.player_id AND r.reply_to=m.id
   AND coalesce(s.state,'released')<>'canceled');

CREATE TRIGGER mail_reply_dismissed AFTER INSERT ON mail_reply_dismissals
BEGIN
 INSERT INTO mail_versions(player_id,version) VALUES(NEW.player_id,1)
 ON CONFLICT(player_id) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER mail_reply_fixed BEFORE UPDATE ON mail_reply_dismissals BEGIN SELECT raise(ABORT,'Keep dismissal'); END;
CREATE TRIGGER mail_reply_keep BEFORE DELETE ON mail_reply_dismissals BEGIN SELECT raise(ABORT,'Keep dismissal'); END;
