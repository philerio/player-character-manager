-- 05.2. No backfill from character activity, journal text or webhook queues.
-- Times are UTC milliseconds. An identity belongs to a particular login.
CREATE TABLE mail_npcs (
 id TEXT PRIMARY KEY CHECK(length(trim(id)) BETWEEN 1 AND 120),
 dm_id TEXT NOT NULL REFERENCES players(id),
 name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 120),
 title TEXT NOT NULL DEFAULT '' CHECK(length(title)<=160),
 portrait_ref TEXT CHECK(length(portrait_ref) BETWEEN 1 AND 160 AND portrait_ref NOT GLOB '*[^a-zA-Z0-9_-]*'),
 active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1))
) STRICT;
CREATE TRIGGER mail_npc_create BEFORE INSERT ON mail_npcs
WHEN NOT EXISTS(SELECT 1 FROM players WHERE id=NEW.dm_id AND active=1 AND role='dm')
BEGIN SELECT raise(ABORT,'NPC requires an active DM'); END;
CREATE TRIGGER mail_npc_identity BEFORE UPDATE ON mail_npcs
WHEN NEW.id<>OLD.id OR NEW.dm_id<>OLD.dm_id
BEGIN SELECT raise(ABORT,'Keep NPC identity'); END;

CREATE TABLE mail_threads (
 id TEXT PRIMARY KEY CHECK(length(trim(id)) BETWEEN 1 AND 120),
 kind TEXT NOT NULL CHECK(kind IN ('letter','announcement','notice')),
 subject TEXT NOT NULL CHECK(length(trim(subject)) BETWEEN 1 AND 240)
) STRICT;

-- One voice per account in a thread. Use a new thread for a different cast.
CREATE TABLE mail_members (
 thread_id TEXT NOT NULL REFERENCES mail_threads(id),
 player_id TEXT NOT NULL REFERENCES players(id),
 voice TEXT NOT NULL CHECK(voice IN ('account','character','dm','npc')),
 character_id TEXT REFERENCES characters(id),
 npc_id TEXT REFERENCES mail_npcs(id),
 PRIMARY KEY(thread_id,player_id),
 CHECK((voice='character')=(character_id IS NOT NULL)),
 CHECK((voice='npc')=(npc_id IS NOT NULL))
) STRICT;
CREATE INDEX mail_member_threads ON mail_members(player_id,thread_id);

-- Private correspondence never inherits the DM's general character access.
CREATE VIEW mail_active_members AS
 SELECT m.*, CASE m.voice
   WHEN 'npc' THEN n.name WHEN 'dm' THEN 'DM'
   WHEN 'character' THEN json_extract(c.data,'$.name')
   ELSE coalesce(nullif(trim(json_extract(p.data,'$.displayName')),''),'Player')
 END AS display_name, n.title, n.portrait_ref
 FROM mail_members m JOIN players p ON p.id=m.player_id AND p.active=1
 LEFT JOIN characters c ON c.id=m.character_id AND c.player_id=m.player_id AND c.active=1
 LEFT JOIN mail_npcs n ON n.id=m.npc_id AND n.dm_id=m.player_id AND n.active=1
 WHERE (m.voice NOT IN ('dm','npc') OR p.role='dm')
 AND (m.character_id IS NULL OR c.id IS NOT NULL)
 AND (m.npc_id IS NULL OR n.id IS NOT NULL);

-- The message is also its send receipt. The private actor, retry information
-- and source keys never appear in the reader's projection.
CREATE TABLE mail_messages (
 id INTEGER PRIMARY KEY CHECK(id>0),
 thread_id TEXT NOT NULL REFERENCES mail_threads(id),
 author_id TEXT,
 notice_for TEXT,
 sender_name TEXT NOT NULL CHECK(length(trim(sender_name)) BETWEEN 1 AND 160),
 sender_title TEXT,
 sender_portrait TEXT,
 body TEXT NOT NULL CHECK(length(trim(body))>0 AND length(body)<=16000),
 sent_ms INTEGER NOT NULL CHECK(sent_ms>=0),
 release_ms INTEGER CHECK(release_ms>=sent_ms),
 reply_to INTEGER,
 command_id TEXT NOT NULL CHECK(length(trim(command_id)) BETWEEN 1 AND 200),
 request_hash TEXT NOT NULL CHECK(length(request_hash) BETWEEN 1 AND 128),
 source_kind TEXT CHECK(length(trim(source_kind)) BETWEEN 1 AND 64),
 source_id TEXT CHECK(length(trim(source_id)) BETWEEN 1 AND 200),
 source_revision INTEGER CHECK(source_revision>=0),
 UNIQUE(thread_id,id),
 UNIQUE(author_id,command_id),
 UNIQUE(notice_for,source_kind,source_id,source_revision),
 FOREIGN KEY(thread_id,author_id) REFERENCES mail_members(thread_id,player_id),
 FOREIGN KEY(thread_id,notice_for) REFERENCES mail_members(thread_id,player_id),
 FOREIGN KEY(thread_id,reply_to) REFERENCES mail_messages(thread_id,id),
 CHECK(reply_to IS NULL OR reply_to<id),
 CHECK((author_id IS NULL)=(notice_for IS NOT NULL)),
 CHECK((author_id IS NULL)=(source_kind IS NOT NULL)),
 CHECK((author_id IS NULL)=(source_id IS NOT NULL)),
 CHECK((author_id IS NULL)=(source_revision IS NOT NULL)),
 CHECK(author_id IS NOT NULL OR (sender_name='Campaign' AND sender_title IS NULL AND sender_portrait IS NULL AND reply_to IS NULL))
) STRICT;
CREATE INDEX mail_schedule ON mail_messages(release_ms,id) WHERE release_ms IS NOT NULL;

-- Each recipient gets an independent copy of the state, never the body.
-- A deferred delivery starts at version 0 and is absent from the inbox
-- until released. Version 1 is the initial visible state.
CREATE TABLE mail_deliveries (
 message_id INTEGER NOT NULL,
 thread_id TEXT NOT NULL,
 player_id TEXT NOT NULL,
 delivered_ms INTEGER CHECK(delivered_ms>=0),
 read_ms INTEGER CHECK(read_ms>=delivered_ms),
 archived_ms INTEGER CHECK(archived_ms>=delivered_ms),
 version INTEGER NOT NULL CHECK(version>=0),
 PRIMARY KEY(message_id,player_id),
 FOREIGN KEY(thread_id,message_id) REFERENCES mail_messages(thread_id,id),
 FOREIGN KEY(thread_id,player_id) REFERENCES mail_members(thread_id,player_id),
 CHECK((delivered_ms IS NULL)=(version=0)),
 CHECK(version>1 OR (read_ms IS NULL AND archived_ms IS NULL))
) STRICT;
CREATE INDEX mail_by_recipient ON mail_deliveries(player_id,delivered_ms DESC,message_id DESC) WHERE delivered_ms IS NOT NULL;
CREATE INDEX mail_unread ON mail_deliveries(player_id,delivered_ms DESC,message_id DESC)
 WHERE delivered_ms IS NOT NULL AND read_ms IS NULL AND archived_ms IS NULL;
CREATE INDEX mail_by_thread ON mail_deliveries(player_id,thread_id,message_id DESC) WHERE delivered_ms IS NOT NULL;

-- An account-level cursor for refreshing across characters and devices.
CREATE TABLE mail_versions (
 player_id TEXT PRIMARY KEY REFERENCES players(id),
 version INTEGER NOT NULL CHECK(version>0)
) STRICT;

CREATE VIEW mail_inbox AS
 SELECT d.player_id,d.message_id,d.thread_id,d.delivered_ms,d.read_ms,d.archived_ms,d.version,
        a.character_id,a.npc_id,t.kind,t.subject,m.sender_name,m.sender_title,m.sender_portrait,
        m.body,m.sent_ms,m.reply_to
 FROM mail_deliveries d
 JOIN mail_active_members a ON a.thread_id=d.thread_id AND a.player_id=d.player_id
 JOIN mail_threads t ON t.id=d.thread_id
 JOIN mail_messages m ON m.id=d.message_id
 WHERE d.delivered_ms IS NOT NULL;

-- Freeze membership on the first send. Recheck it at every later send.
CREATE TRIGGER mail_member_add AFTER INSERT ON mail_members
WHEN EXISTS(SELECT 1 FROM mail_messages WHERE thread_id=NEW.thread_id)
 OR NOT EXISTS(SELECT 1 FROM mail_active_members WHERE thread_id=NEW.thread_id AND player_id=NEW.player_id)
BEGIN SELECT raise(ABORT,'Invalid or closed audience'); END;

CREATE TRIGGER mail_validate BEFORE INSERT ON mail_messages
BEGIN
 SELECT CASE WHEN NOT EXISTS(
   SELECT 1 FROM mail_threads t WHERE t.id=NEW.thread_id
   AND ((t.kind='notice' AND NEW.author_id IS NULL
         AND (SELECT count(*) FROM mail_members WHERE thread_id=t.id)=1)
     OR (t.kind IN ('letter','announcement') AND NEW.author_id IS NOT NULL
         AND EXISTS(SELECT 1 FROM mail_members WHERE thread_id=t.id AND player_id<>NEW.author_id)
         AND EXISTS(SELECT 1 FROM mail_active_members a
           WHERE a.thread_id=t.id AND a.player_id=NEW.author_id
           AND (t.kind='letter' OR (a.voice='dm' AND NOT EXISTS(SELECT 1 FROM mail_messages WHERE thread_id=t.id)))
           AND NEW.sender_name=a.display_name AND NEW.sender_title IS a.title
           AND NEW.sender_portrait IS a.portrait_ref)))
   AND (NEW.author_id IS NULL OR EXISTS(
     SELECT 1 FROM mail_messages WHERE thread_id=t.id AND author_id=NEW.author_id
   ) OR NOT EXISTS(SELECT 1 FROM mail_messages WHERE thread_id=t.id)
   OR EXISTS(SELECT 1 FROM mail_deliveries WHERE thread_id=t.id AND player_id=NEW.author_id AND delivered_ms<=NEW.sent_ms))
   AND (SELECT count(*) FROM mail_members WHERE thread_id=t.id)
       =(SELECT count(*) FROM mail_active_members WHERE thread_id=t.id)
 ) THEN raise(ABORT,'Invalid message sender or recipients') END;
 SELECT CASE WHEN NEW.reply_to IS NOT NULL AND NOT EXISTS(
   SELECT 1 FROM mail_deliveries WHERE thread_id=NEW.thread_id AND message_id=NEW.reply_to
    AND player_id=NEW.author_id AND delivered_ms<=NEW.sent_ms
 ) THEN raise(ABORT,'Reply requires a delivered message') END;
END;

CREATE TRIGGER mail_send AFTER INSERT ON mail_messages
BEGIN
 INSERT INTO mail_deliveries(message_id,thread_id,player_id,delivered_ms,version)
 SELECT NEW.id,NEW.thread_id,player_id,
        CASE WHEN NEW.release_ms IS NULL THEN NEW.sent_ms END,NEW.release_ms IS NULL
 FROM mail_members WHERE thread_id=NEW.thread_id AND player_id IS NOT NEW.author_id;
END;

CREATE TRIGGER mail_delivery_start BEFORE INSERT ON mail_deliveries
WHEN NOT EXISTS(
 SELECT 1 FROM mail_messages WHERE id=NEW.message_id AND thread_id=NEW.thread_id
 AND author_id IS NOT NEW.player_id AND NEW.delivered_ms IS CASE WHEN release_ms IS NULL THEN sent_ms END
 AND NEW.version=(release_ms IS NULL)
)
BEGIN SELECT raise(ABORT,'Invalid initial delivery'); END;

CREATE TRIGGER mail_delivery_change BEFORE UPDATE ON mail_deliveries
WHEN NEW.message_id<>OLD.message_id OR NEW.thread_id<>OLD.thread_id OR NEW.player_id<>OLD.player_id
 OR NEW.version<>OLD.version+1 OR NOT EXISTS(
   SELECT 1 FROM mail_active_members WHERE thread_id=OLD.thread_id AND player_id=OLD.player_id
 )
 OR (OLD.delivered_ms IS NULL AND (
    NEW.delivered_ms IS NULL OR NOT EXISTS(
      SELECT 1 FROM mail_messages WHERE id=OLD.message_id AND release_ms<=NEW.delivered_ms
       AND NEW.delivered_ms<=CAST(unixepoch('subsec')*1000 AS INTEGER)
    )
 ))
 OR (OLD.delivered_ms IS NOT NULL AND (
    NEW.delivered_ms IS NOT OLD.delivered_ms
    OR (NEW.read_ms IS OLD.read_ms AND NEW.archived_ms IS OLD.archived_ms)
 ))
BEGIN SELECT raise(ABORT,'Invalid delivery change'); END;

CREATE TRIGGER mail_first_visible AFTER INSERT ON mail_deliveries WHEN NEW.version=1
BEGIN
 INSERT INTO mail_versions(player_id,version) VALUES(NEW.player_id,1)
 ON CONFLICT(player_id) DO UPDATE SET version=version+1;
END;
CREATE TRIGGER mail_changed AFTER UPDATE ON mail_deliveries
BEGIN
 INSERT INTO mail_versions(player_id,version) VALUES(NEW.player_id,1)
 ON CONFLICT(player_id) DO UPDATE SET version=version+1;
END;

CREATE TRIGGER mail_thread_fixed BEFORE UPDATE ON mail_threads BEGIN SELECT raise(ABORT,'Keep thread'); END;
CREATE TRIGGER mail_thread_keep BEFORE DELETE ON mail_threads BEGIN SELECT raise(ABORT,'Keep thread'); END;
CREATE TRIGGER mail_member_fixed BEFORE UPDATE ON mail_members BEGIN SELECT raise(ABORT,'Keep participants'); END;
CREATE TRIGGER mail_member_keep BEFORE DELETE ON mail_members BEGIN SELECT raise(ABORT,'Keep participants'); END;
CREATE TRIGGER mail_message_fixed BEFORE UPDATE ON mail_messages BEGIN SELECT raise(ABORT,'Keep messages'); END;
CREATE TRIGGER mail_message_keep BEFORE DELETE ON mail_messages BEGIN SELECT raise(ABORT,'Keep messages'); END;
CREATE TRIGGER mail_delivery_keep BEFORE DELETE ON mail_deliveries BEGIN SELECT raise(ABORT,'Keep delivery history'); END;
