-- All delivery prices use silver. Ten gold pieces is 200 sp.
ALTER TABLE mail_rates ADD COLUMN magic INTEGER NOT NULL DEFAULT 200 CHECK(magic BETWEEN 0 AND 99999);

-- Replace the free-only constraint, keeping every historical stamp intact.
-- Reinstall the original guards after copying the immutable receipts.
DROP TRIGGER mail_postage_floor;
ALTER TABLE mail_postage RENAME TO previous_postage;
CREATE TABLE mail_postage (
 message_id INTEGER PRIMARY KEY REFERENCES mail_messages(id),
 method TEXT NOT NULL CHECK(method IN ('foot','mounted','magic')),
 price INTEGER NOT NULL CHECK(price BETWEEN 0 AND 99999),
 arrival INTEGER,
 requested INTEGER,
 transaction_id TEXT UNIQUE,
 CHECK(method<>'magic' OR arrival IS NULL)
) STRICT;
INSERT INTO mail_postage(message_id,method,price,arrival,requested,transaction_id)
 SELECT message_id,method,price,arrival,requested,transaction_id FROM previous_postage;
DROP TABLE previous_postage;
CREATE TRIGGER mail_postage_new BEFORE INSERT ON mail_postage BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM mail_messages m
 JOIN mail_members a ON a.thread_id=m.thread_id AND a.player_id=m.author_id
 WHERE m.id=NEW.message_id AND EXISTS(SELECT 1 FROM mail_members n WHERE n.thread_id=m.thread_id AND n.voice='npc')
 AND (a.voice='character' AND NEW.price>0)=(NEW.transaction_id IS NOT NULL)
 AND m.release_ms IS nullif(max(coalesce(NEW.arrival,0),coalesce(NEW.requested,0)),0))
 THEN RAISE(ABORT,'Invalid postage') END;
END;
CREATE TRIGGER mail_postage_locked BEFORE UPDATE ON mail_postage BEGIN
 SELECT RAISE(ABORT,'Postage is final');
END;
CREATE TRIGGER mail_postage_keep BEFORE DELETE ON mail_postage BEGIN
 SELECT RAISE(ABORT,'Postage is final');
END;
CREATE TRIGGER mail_postage_floor BEFORE UPDATE ON mail_dispatch
 WHEN NEW.state<>'canceled' AND EXISTS(SELECT 1 FROM mail_postage WHERE message_id=NEW.message_id
 AND (arrival>NEW.due_ms OR (NEW.state='released' AND arrival>CAST(unixepoch('subsec')*1000 AS INTEGER))))
 BEGIN SELECT RAISE(ABORT,'Courier still traveling'); END;
