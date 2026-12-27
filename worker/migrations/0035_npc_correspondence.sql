-- One source per DM. Sheet keys are never public addresses.
CREATE TABLE npc_sync (
 dm_id TEXT PRIMARY KEY REFERENCES players(id),
 source TEXT NOT NULL,
 revision INTEGER NOT NULL CHECK(revision>0),
 attempted_ms INTEGER NOT NULL,
 synced_ms INTEGER,
 issue TEXT
) STRICT;
CREATE TABLE npc_sources (
 npc_id TEXT PRIMARY KEY REFERENCES mail_npcs(id),
 dm_id TEXT NOT NULL REFERENCES npc_sync(dm_id),
 source_key TEXT NOT NULL,
 category TEXT NOT NULL,
 location TEXT NOT NULL,
 missing INTEGER NOT NULL DEFAULT 0 CHECK(missing IN (0,1)),
 UNIQUE(dm_id,source_key)
) STRICT;
CREATE TRIGGER npc_source_owner BEFORE INSERT ON npc_sources
WHEN NOT EXISTS(SELECT 1 FROM mail_npcs WHERE id=NEW.npc_id AND dm_id=NEW.dm_id)
BEGIN SELECT raise(ABORT,'Invalid NPC source'); END;

-- A grant belongs to this character AND this login. Revocation keeps the
-- version so a stale device cannot silently reinstate it.
CREATE TABLE npc_contacts (
 npc_id TEXT NOT NULL REFERENCES mail_npcs(id),
 character_id TEXT NOT NULL REFERENCES characters(id),
 player_id TEXT NOT NULL REFERENCES players(id),
 mode TEXT NOT NULL CHECK(mode IN ('hidden','known','contact')),
 version INTEGER NOT NULL CHECK(version>0),
 PRIMARY KEY(npc_id,character_id,player_id)
) STRICT;
CREATE INDEX npc_by_character ON npc_contacts(player_id,character_id);
CREATE TRIGGER npc_first_letter BEFORE INSERT ON mail_messages
WHEN NEW.author_id IS NOT NULL AND NEW.reply_to IS NULL
 AND NOT EXISTS(SELECT 1 FROM mail_messages WHERE thread_id=NEW.thread_id)
 AND EXISTS(SELECT 1 FROM mail_members WHERE thread_id=NEW.thread_id AND voice='npc' AND player_id<>NEW.author_id)
 AND NOT EXISTS(
 SELECT 1 FROM mail_active_members a JOIN mail_active_members b USING(thread_id)
 JOIN npc_contacts c ON c.npc_id=b.npc_id AND c.player_id=a.player_id AND c.character_id=a.character_id
 WHERE a.thread_id=NEW.thread_id AND a.player_id=NEW.author_id AND c.mode='contact'
 AND NOT EXISTS(SELECT 1 FROM npc_sources WHERE npc_id=b.npc_id AND missing=1))
BEGIN SELECT raise(ABORT,'No NPC introduction'); END;

-- A request and its final outcome are immutable, delivered letters.
CREATE TABLE npc_decisions (
 thread_id TEXT PRIMARY KEY REFERENCES mail_threads(id),
 message_id INTEGER NOT NULL UNIQUE REFERENCES mail_messages(id),
 choices TEXT NOT NULL CHECK(json_valid(choices) AND json_type(choices)='array' AND json_array_length(choices) BETWEEN 2 AND 6)
) STRICT;
CREATE TRIGGER npc_request BEFORE INSERT ON npc_decisions
WHEN NOT EXISTS(
 SELECT 1 FROM mail_messages m JOIN mail_threads t ON t.id=m.thread_id
 JOIN mail_active_members a ON a.thread_id=t.id AND a.player_id=m.author_id
 JOIN mail_active_members b ON b.thread_id=t.id AND b.voice='character'
 WHERE t.kind='letter' AND t.id=NEW.thread_id AND m.id=NEW.message_id AND a.voice IN ('dm','npc')
 AND m.id=(SELECT MIN(id) FROM mail_messages WHERE thread_id=t.id)
 AND 2=(SELECT count(*) FROM mail_members WHERE thread_id=t.id))
 OR EXISTS(SELECT 1 FROM json_each(NEW.choices) WHERE type<>'text' OR length(trim(value)) NOT BETWEEN 1 AND 120)
 OR (SELECT count(DISTINCT lower(value)) FROM json_each(NEW.choices))<>json_array_length(NEW.choices)
BEGIN SELECT raise(ABORT,'Invalid decision request'); END;

CREATE TABLE npc_answers (
 thread_id TEXT PRIMARY KEY REFERENCES npc_decisions(thread_id),
 message_id INTEGER NOT NULL UNIQUE REFERENCES mail_messages(id),
 choice INTEGER CHECK(choice IS NULL OR choice BETWEEN 0 AND 5)
) STRICT;
CREATE TRIGGER npc_answer BEFORE INSERT ON npc_answers
WHEN NOT EXISTS(
 SELECT 1 FROM npc_decisions q JOIN mail_messages m ON m.thread_id=q.thread_id
 JOIN mail_active_members a ON a.thread_id=m.thread_id AND a.player_id=m.author_id
 WHERE m.id=NEW.message_id AND q.thread_id=NEW.thread_id AND m.id>q.message_id
 AND ((NEW.choice IS NULL AND a.voice IN ('dm','npc') AND m.reply_to IS NULL AND m.body='Decision withdrawn.')
 OR (NEW.choice IS NOT NULL AND a.voice='character' AND m.reply_to=q.message_id
 AND m.body='Decision: '||json_extract(q.choices,'$['||NEW.choice||']'))))
BEGIN SELECT raise(ABORT,'Invalid decision answer'); END;
CREATE TRIGGER npc_keep_request BEFORE UPDATE ON npc_decisions BEGIN SELECT raise(ABORT,'Keep decision'); END;
CREATE TRIGGER npc_keep_answer BEFORE UPDATE ON npc_answers BEGIN SELECT raise(ABORT,'Keep decision'); END;
CREATE TRIGGER npc_preserve_request BEFORE DELETE ON npc_decisions BEGIN SELECT raise(ABORT,'Keep decision'); END;
CREATE TRIGGER npc_preserve_answer BEFORE DELETE ON npc_answers BEGIN SELECT raise(ABORT,'Keep decision'); END;
