-- 05.9. The message and the original requested time remain the send receipt.
-- Only deferred sends get a schedule. Closed schedules never re-enter the queue.
CREATE TABLE mail_dispatch (
 message_id INTEGER PRIMARY KEY REFERENCES mail_messages(id),
 version INTEGER NOT NULL CHECK(version>0),
 due_ms INTEGER NOT NULL CHECK(due_ms>=0),
 changed_ms INTEGER NOT NULL CHECK(changed_ms>=0),
 state TEXT NOT NULL CHECK(state IN ('scheduled','released','canceled')),
 CHECK(state<>'released' OR due_ms<=changed_ms)
) STRICT;
CREATE INDEX mail_dispatch_due ON mail_dispatch(due_ms,message_id) WHERE state='scheduled';
CREATE TABLE mail_dispatch_log (
 message_id INTEGER NOT NULL REFERENCES mail_dispatch(message_id),
 version INTEGER NOT NULL CHECK(version>0),
 due_ms INTEGER NOT NULL,
 changed_ms INTEGER NOT NULL,
 state TEXT NOT NULL,
 PRIMARY KEY(message_id,version)
) STRICT;
-- Preserve any already-held messages from the storage layer.
INSERT INTO mail_dispatch
 SELECT m.id,1+(max(d.delivered_ms) IS NOT NULL),m.release_ms,coalesce(max(d.delivered_ms),m.sent_ms),
 CASE WHEN max(d.delivered_ms) IS NULL THEN 'scheduled' ELSE 'released' END
 FROM mail_messages m JOIN mail_deliveries d ON d.message_id=m.id
 WHERE m.release_ms IS NOT NULL GROUP BY m.id;
INSERT INTO mail_dispatch_log SELECT id,1,release_ms,sent_ms,'scheduled' FROM mail_messages WHERE release_ms IS NOT NULL;
INSERT INTO mail_dispatch_log SELECT * FROM mail_dispatch WHERE version=2;

CREATE TRIGGER mail_dispatch_start AFTER INSERT ON mail_messages
WHEN NEW.release_ms IS NOT NULL
BEGIN
 INSERT INTO mail_dispatch VALUES(NEW.id,1,NEW.release_ms,NEW.sent_ms,'scheduled');
 INSERT INTO mail_dispatch_log VALUES(NEW.id,1,NEW.release_ms,NEW.sent_ms,'scheduled');
END;
CREATE TRIGGER mail_dispatch_guard BEFORE UPDATE ON mail_dispatch
WHEN OLD.state<>'scheduled' OR NEW.message_id<>OLD.message_id OR NEW.version<>OLD.version+1
 OR NEW.changed_ms<OLD.changed_ms OR NEW.changed_ms>CAST(unixepoch('subsec')*1000 AS INTEGER)
 OR (NEW.state='canceled' AND NEW.due_ms<>OLD.due_ms)
 OR (NEW.state='scheduled' AND NEW.due_ms<=NEW.changed_ms)
 OR (NEW.state='released' AND NEW.due_ms<>OLD.due_ms AND NEW.due_ms<>NEW.changed_ms)
BEGIN SELECT raise(ABORT,'Invalid mail schedule change'); END;
CREATE TRIGGER mail_dispatch_keep BEFORE DELETE ON mail_dispatch BEGIN SELECT raise(ABORT,'Keep mail schedule'); END;
CREATE TRIGGER mail_dispatch_log_keep BEFORE DELETE ON mail_dispatch_log BEGIN SELECT raise(ABORT,'Keep mail schedule history'); END;
CREATE TRIGGER mail_dispatch_log_fixed BEFORE UPDATE ON mail_dispatch_log BEGIN SELECT raise(ABORT,'Keep mail schedule history'); END;

-- The original login and character must still match. Do not redirect a letter
-- to a new owner or add people who joined after an announcement was written.
CREATE VIEW mail_dispatch_targets AS
 SELECT m.id AS message_id,b.player_id
 FROM mail_messages m JOIN mail_threads t ON t.id=m.thread_id
 JOIN mail_active_members a ON a.thread_id=m.thread_id AND a.player_id=m.author_id
 JOIN mail_active_members b ON b.thread_id=m.thread_id AND b.player_id<>a.player_id
 JOIN players p ON p.id=b.player_id
 JOIN players sender ON sender.id=a.player_id
 WHERE sender.role='dm' AND (t.kind<>'announcement' OR p.role='player')
 AND (m.reply_to IS NOT NULL OR (
   NOT EXISTS(SELECT 1 FROM npc_sources s WHERE s.npc_id IN (a.npc_id,b.npc_id) AND s.missing=1)
   AND (b.npc_id IS NULL OR EXISTS(SELECT 1 FROM npc_contacts c
     WHERE c.npc_id=b.npc_id AND c.character_id=a.character_id AND c.player_id=a.player_id AND c.mode='contact'))
 ))
 UNION ALL
 SELECT m.id,b.player_id FROM mail_messages m JOIN mail_active_members b ON b.thread_id=m.thread_id AND b.player_id=m.notice_for
 WHERE m.author_id IS NULL;

-- Keep the original read/archive checks. The effective time now comes from
-- the revision that actually won the race with cancellation or rescheduling.
DROP TRIGGER mail_delivery_change;
CREATE TRIGGER mail_delivery_change BEFORE UPDATE ON mail_deliveries
WHEN NEW.message_id<>OLD.message_id OR NEW.thread_id<>OLD.thread_id OR NEW.player_id<>OLD.player_id
 OR NEW.version<>OLD.version+1 OR NOT EXISTS(
   SELECT 1 FROM mail_active_members WHERE thread_id=OLD.thread_id AND player_id=OLD.player_id
 )
 OR (OLD.delivered_ms IS NULL AND (
    NEW.delivered_ms IS NULL OR NOT EXISTS(
      SELECT 1 FROM mail_dispatch s WHERE s.message_id=OLD.message_id AND s.state='released'
       AND s.changed_ms=NEW.delivered_ms AND s.due_ms<=NEW.delivered_ms
       AND NEW.delivered_ms<=CAST(unixepoch('subsec')*1000 AS INTEGER)
    )
 ))
 OR (OLD.delivered_ms IS NOT NULL AND (
    NEW.delivered_ms IS NOT OLD.delivered_ms
    OR (NEW.read_ms IS OLD.read_ms AND NEW.archived_ms IS OLD.archived_ms)
 ))
BEGIN SELECT raise(ABORT,'Invalid delivery change'); END;

CREATE TRIGGER mail_dispatch_apply AFTER UPDATE ON mail_dispatch
BEGIN
 INSERT INTO mail_dispatch_log VALUES(NEW.message_id,NEW.version,NEW.due_ms,NEW.changed_ms,NEW.state);
 UPDATE mail_deliveries SET delivered_ms=NEW.changed_ms,version=1
 WHERE NEW.state='released' AND message_id=NEW.message_id AND delivered_ms IS NULL
 AND player_id IN (SELECT player_id FROM mail_dispatch_targets WHERE message_id=NEW.message_id);
END;
CREATE TRIGGER mail_dispatch_decision BEFORE INSERT ON npc_answers
WHEN EXISTS(SELECT 1 FROM npc_decisions q JOIN mail_dispatch s ON s.message_id=q.message_id
 WHERE q.thread_id=NEW.thread_id AND NOT EXISTS(
 SELECT 1 FROM mail_deliveries d WHERE d.message_id=q.message_id AND d.delivered_ms IS NOT NULL))
BEGIN SELECT raise(ABORT,'Decision is not delivered'); END;
