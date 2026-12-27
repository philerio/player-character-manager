-- No row means no delegation. The server key is separate from DM consent.
CREATE TABLE bot_delegations (
 revision INTEGER PRIMARY KEY CHECK(revision>=1),
 actor_id TEXT NOT NULL REFERENCES players(id),
 command_id TEXT NOT NULL,
 enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),
 saved_ms INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec')*1000 AS INTEGER)),
 UNIQUE(actor_id, command_id)
) STRICT;
CREATE TRIGGER bot_grant_next BEFORE INSERT ON bot_delegations WHEN
 NEW.revision<>coalesce((SELECT max(revision) FROM bot_delegations),0)+1 OR
 NEW.enabled=coalesce((SELECT enabled FROM bot_delegations ORDER BY revision DESC LIMIT 1),0) OR
 NOT EXISTS(SELECT 1 FROM players WHERE id=NEW.actor_id AND active=1 AND role='dm')
 BEGIN SELECT raise(ABORT,'Bot delegation changed'); END;
CREATE TRIGGER bot_grant_fixed BEFORE UPDATE ON bot_delegations BEGIN SELECT raise(ABORT,'Keep delegation history'); END;
CREATE TRIGGER bot_grant_keep BEFORE DELETE ON bot_delegations BEGIN SELECT raise(ABORT,'Keep delegation history'); END;

-- Only a later approval supersedes a published version. An in-progress edit
-- must never replace the approved text or move its feed cursor.
CREATE INDEX bot_approved_versions ON campaign_entries(id,revision DESC) WHERE state='approved';
CREATE INDEX bot_approved_sequence ON campaign_entries(seq) WHERE state='approved';
CREATE VIEW bot_approved_events AS
 SELECT e.seq, 'log-'||original.seq event_id,e.revision,e.day,e.world_day,e.title,e.body,
 (SELECT json_group_array(json_object('name',json_extract(p.value,'$.name'),'outcome',json_extract(p.value,'$.outcome')))
 FROM json_each(e.people) p) outcomes
 FROM campaign_entries e JOIN campaign_entries original ON original.id=e.id AND original.revision=1
 WHERE e.state='approved' AND NOT EXISTS(SELECT 1 FROM campaign_entries n
 WHERE n.id=e.id AND n.state='approved' AND n.revision>e.revision);
