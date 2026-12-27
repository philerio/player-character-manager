-- 05.11. Serve a page in display order and aggregate the badge per conversation.
CREATE INDEX mail_history_sent ON mail_messages(author_id,sent_ms DESC,id DESC)
 WHERE author_id IS NOT NULL;
CREATE INDEX mail_history_archived ON mail_deliveries(player_id,delivered_ms DESC,message_id DESC)
 WHERE delivered_ms IS NOT NULL AND archived_ms IS NOT NULL;

-- The ordinary inbox already has mail_by_recipient. Only unseen, unarchived
-- rows are needed here. Keep one unread index, including the access-check key.
DROP INDEX mail_unread;
CREATE INDEX mail_unread ON mail_deliveries(player_id,thread_id)
 WHERE delivered_ms IS NOT NULL AND read_ms IS NULL AND archived_ms IS NULL;
