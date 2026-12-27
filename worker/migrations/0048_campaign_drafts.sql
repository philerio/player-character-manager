-- Personal proposals have no connection to delivery until an explicit DM approval.
-- The terminal revision is written inside the existing mail or ruling batch.
CREATE TABLE bot_drafts (
 seq INTEGER PRIMARY KEY,
 id TEXT NOT NULL,
 revision INTEGER NOT NULL CHECK(revision>=1),
 dm_id TEXT NOT NULL REFERENCES players(id),
 grant_revision INTEGER NOT NULL REFERENCES bot_delegations(revision),
 origin TEXT NOT NULL CHECK(origin IN ('bot','dm')),
 command_id TEXT NOT NULL CHECK(length(command_id) BETWEEN 1 AND 120),
 request_hash TEXT NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('pending','approved','discarded')),
 draft TEXT NOT NULL CHECK(json_valid(draft) AND json_type(draft)='object'),
 audience TEXT NOT NULL CHECK(json_valid(audience) AND json_type(audience)='object'),
 delivery_id TEXT,
 saved_ms INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec')*1000 AS INTEGER)),
 UNIQUE(id,revision), UNIQUE(dm_id,origin,command_id),
 CHECK((state='approved')=(delivery_id IS NOT NULL))
) STRICT;
CREATE INDEX bot_drafts_queue ON bot_drafts(dm_id,state,seq DESC);
CREATE VIEW open_bot_drafts AS SELECT * FROM bot_drafts d WHERE state='pending'
 AND NOT EXISTS(SELECT 1 FROM bot_drafts n WHERE n.id=d.id AND n.revision>d.revision);
CREATE TRIGGER bot_draft_next BEFORE INSERT ON bot_drafts WHEN
 NOT EXISTS(SELECT 1 FROM players WHERE id=NEW.dm_id AND active=1 AND role='dm')
 OR (NEW.origin='bot' AND (NEW.revision<>1 OR NEW.state<>'pending' OR
  NOT EXISTS(SELECT 1 FROM bot_delegations g WHERE g.revision=NEW.grant_revision AND g.actor_id=NEW.dm_id
   AND g.enabled=1 AND g.revision=(SELECT max(revision) FROM bot_delegations))))
 OR (NEW.origin='dm' AND NOT EXISTS(SELECT 1 FROM open_bot_drafts d
  WHERE d.id=NEW.id AND d.revision=NEW.revision-1 AND d.dm_id=NEW.dm_id
   AND d.grant_revision=NEW.grant_revision AND d.audience=NEW.audience
   AND (NEW.state='pending' OR NEW.draft=d.draft)))
 BEGIN SELECT raise(ABORT,'Campaign draft changed'); END;
CREATE TRIGGER bot_draft_fixed BEFORE UPDATE ON bot_drafts BEGIN SELECT raise(ABORT,'Keep draft history'); END;
CREATE TRIGGER bot_draft_keep BEFORE DELETE ON bot_drafts BEGIN SELECT raise(ABORT,'Keep draft history'); END;
