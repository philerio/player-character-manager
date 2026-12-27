-- One durable delivery intent in the transaction that commits the source.
-- Keep its private link after delivery. A NULL character is a DM recipient.
CREATE TABLE notice_events (
 id INTEGER PRIMARY KEY,
 thread_id TEXT NOT NULL UNIQUE DEFAULT ('event-'||lower(hex(randomblob(16)))),
 player_id TEXT NOT NULL REFERENCES players(id),
 character_id TEXT REFERENCES characters(id),
 territory_id TEXT,
 topic TEXT NOT NULL,
 source_id TEXT NOT NULL,
 revision INTEGER NOT NULL CHECK(revision>=0),
 ready_ms INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec')*1000 AS INTEGER)),
 payload TEXT CHECK(payload IS NULL OR json_valid(payload)),
 message_id INTEGER UNIQUE REFERENCES mail_messages(id),
 CHECK((message_id IS NULL)=(payload IS NOT NULL)),
 CHECK(territory_id IS NULL OR character_id IS NOT NULL),
 UNIQUE(player_id,topic,source_id,revision)
) STRICT;
CREATE INDEX notice_waiting ON notice_events(player_id,ready_ms,id) WHERE message_id IS NULL;
CREATE INDEX notice_due ON notice_events(ready_ms,id) WHERE message_id IS NULL;

CREATE VIEW notice_owners AS
 SELECT c.id character_id,c.player_id,coalesce(json_extract(c.data,'$.name'),'Character') name
 FROM characters c JOIN players p ON p.id=c.player_id AND p.active=1 WHERE c.active=1;

-- Every recipient remains bound to the original login. Apply the same
-- territory restrictions during delivery and subsequent mail access.
CREATE VIEW notice_allowed AS
 SELECT n.* FROM notice_events n JOIN players p ON p.id=n.player_id AND p.active=1
 WHERE ((n.character_id IS NULL AND p.role='dm') OR EXISTS(
   SELECT 1 FROM characters c WHERE c.id=n.character_id AND c.player_id=p.id AND c.active=1))
 AND (n.territory_id IS NULL OR ((p.role='dm' OR json_extract(p.data,'$.territoriesEnabled')=1)
   AND EXISTS(SELECT 1 FROM territories t WHERE t.id=n.territory_id AND t.active=1 AND t.character_id=n.character_id)));

-- Capture the public portion of the bill only. Never copy wallet notes.
CREATE VIEW notice_bills AS
 SELECT o.id,o.description,o.due_date,e.revision,e.kind,e.status,e.remaining,e.paid,e.scheduled_for,
   d.player_id payer,d.character_id student,d.name debtor,c.player_id holder,c.character_id payee,c.name creditor
 FROM obligation_events e JOIN obligations o ON o.id=e.obligation_id
 JOIN finance_accounts da ON da.id=o.debtor AND da.kind='character'
 JOIN notice_owners d ON d.character_id=da.entity_id
 LEFT JOIN finance_accounts ca ON ca.id=o.creditor AND ca.kind='character'
 LEFT JOIN notice_owners c ON c.character_id=ca.entity_id;

-- Training creates request + approval together and has its own waiver.
-- Only the settlement itself notifies a PC trainer. The expense sink has no owner.
CREATE TRIGGER notice_bill AFTER INSERT ON obligation_events
WHEN NEW.command_id NOT LIKE 'training:%' AND NEW.kind NOT IN ('schedule','unschedule')
BEGIN
 INSERT INTO notice_events(player_id,character_id,topic,source_id,revision,payload)
 SELECT CASE WHEN kind IN ('request','cancel','release') THEN payer ELSE holder END,
        CASE WHEN kind IN ('request','cancel','release') THEN student ELSE payee END,
        'bill.'||kind,id,revision,
        json_object('description',description,'due',due_date,'status',status,
          'coins',json(coalesce(paid,remaining)),'remaining',json(remaining),
          'party',CASE WHEN kind IN ('request','cancel','release') THEN creditor ELSE debtor END)
 FROM notice_bills WHERE id=NEW.obligation_id AND revision=NEW.revision
 AND (kind IN ('request','cancel','release') OR holder IS NOT NULL);
END;

-- One review alert per outstanding group. The DM review queue retains every
-- edit. Training requests and cancellations have dedicated notices.
CREATE VIEW notice_reviews AS
 SELECT a.id,a.character_id FROM sheet_activity a
 LEFT JOIN sheet_bot_checks b ON b.activity_id=a.id
 WHERE a.actor_role='player' AND coalesce(b.result,'')<>'clear'
 AND a.id>coalesce((SELECT r.through_id FROM sheet_review_details r
   WHERE r.character_id=a.character_id ORDER BY r.revision DESC LIMIT 1),0)
 AND NOT (a.area='progress' AND EXISTS(SELECT 1 FROM progress_events e
   WHERE e.character_id=a.character_id AND e.revision=a.revision AND e.kind IN ('request','cancel')));

CREATE TRIGGER notice_review AFTER INSERT ON sheet_activity WHEN NEW.actor_role='player'
BEGIN
 INSERT INTO notice_events(player_id,topic,source_id,revision,payload)
 SELECT p.id,'review.pending',o.character_id,NEW.id,json_object('name',o.name)
 FROM notice_owners o JOIN players p ON p.role='dm' AND p.active=1
 WHERE o.character_id=NEW.character_id AND NEW.id=(
   SELECT min(id) FROM notice_reviews WHERE character_id=NEW.character_id);
END;

CREATE TRIGGER notice_decision AFTER INSERT ON character_sheets WHEN NEW.source='sheet.review'
BEGIN
 INSERT INTO notice_events(player_id,character_id,topic,source_id,revision,payload)
 SELECT player_id,character_id,'review.'||NEW.decision,character_id,NEW.revision,'{}'
 FROM notice_owners WHERE character_id=NEW.character_id;
END;
-- Modern review commands append public feedback in the same batch. Legacy
-- decisions without details still have an outcome but no written feedback.
CREATE TRIGGER notice_feedback AFTER INSERT ON sheet_review_details
BEGIN
 UPDATE notice_events SET payload=json_object('feedback',NEW.feedback)
 WHERE source_id=NEW.character_id AND revision=NEW.revision
 AND topic IN ('review.correction','review.approved') AND message_id IS NULL;
END;

CREATE TRIGGER notice_training AFTER INSERT ON progress_events WHEN NEW.notice=1
BEGIN
 INSERT INTO notice_events(player_id,topic,source_id,revision,payload)
 SELECT p.id,'training.'||NEW.kind,NEW.course_id,NEW.revision,
        json_object('name',o.name,'text',NEW.message)
 FROM notice_owners o JOIN players p ON p.role='dm' AND p.active=1
 WHERE o.character_id=NEW.character_id AND NEW.kind IN ('request','cancel');

 INSERT INTO notice_events(player_id,character_id,topic,source_id,revision,payload)
 SELECT o.player_id,o.character_id,'progress.'||NEW.kind,
   coalesce(NEW.course_id,json_extract(NEW.operation,'$.id'),NEW.event_id),NEW.revision,
   json_object('text',NEW.message,'fee',json_extract(NEW.operation,'$.fee'),
    'trainer',(SELECT c.name FROM obligations b JOIN finance_accounts a ON a.id=b.creditor AND a.kind='character'
                 JOIN notice_owners c ON c.character_id=a.entity_id WHERE b.id=NEW.bill_id))
 FROM notice_owners o WHERE o.character_id=NEW.character_id AND NEW.kind NOT IN ('request','cancel');

 -- A correction that drops XP can withdraw an outstanding request.
 INSERT INTO notice_events(player_id,topic,source_id,revision,payload)
 SELECT p.id,'training.withdraw',json_extract(q.value,'$.id'),NEW.revision,json_object('name',o.name)
 FROM progress_events prev JOIN notice_owners o USING(character_id)
 JOIN players p ON p.role='dm' AND p.active=1 JOIN json_each(prev.state,'$.requests') q
 WHERE prev.character_id=NEW.character_id AND prev.revision=NEW.revision-1
 AND NEW.kind IN ('adjust','remove','start') AND NOT EXISTS(
   SELECT 1 FROM json_each(NEW.state,'$.requests') r WHERE json_extract(r.value,'$.id')=json_extract(q.value,'$.id'));
END;

-- The application clock already enforces condition intervals. Only publish the
-- public name, timing and restriction. An early ending cancels the expiry.
CREATE TRIGGER notice_condition AFTER INSERT ON condition_events WHEN NEW.actor_role='dm'
BEGIN
 DELETE FROM notice_events WHERE NEW.kind='end' AND topic='condition.expired'
   AND source_id=NEW.condition_id AND character_id=NEW.character_id AND message_id IS NULL;
 INSERT INTO notice_events(player_id,character_id,topic,source_id,revision,payload)
 SELECT player_id,character_id,'condition.'||NEW.kind,NEW.condition_id,NEW.revision,
   json_object('name',json_extract(NEW.state,'$.name'),'start',json_extract(NEW.state,'$.start'),
    'until',json_extract(NEW.state,'$.until'),'blocks',json_extract(NEW.state,'$.blocks'))
 FROM notice_owners WHERE character_id=NEW.character_id;
 INSERT INTO notice_events(player_id,character_id,topic,source_id,revision,ready_ms,payload)
 SELECT player_id,character_id,'condition.expired',NEW.condition_id,NEW.revision,
   json_extract(NEW.state,'$.until'),json_object('name',json_extract(NEW.state,'$.name'))
 FROM notice_owners WHERE character_id=NEW.character_id AND NEW.kind='add' AND json_extract(NEW.state,'$.until') IS NOT NULL;
END;

-- Cutover is part of this migration. Seed only outstanding work at the
-- latest revision, never prior payments, approvals, saves or journal text.
INSERT INTO notice_events(player_id,topic,source_id,revision,payload)
SELECT p.id,'review.pending',r.character_id,min(r.id),json_object('name',o.name)
FROM notice_reviews r JOIN notice_owners o USING(character_id)
JOIN players p ON p.role='dm' AND p.active=1 GROUP BY p.id,r.character_id;

INSERT INTO notice_events(player_id,character_id,topic,source_id,revision,payload)
SELECT o.player_id,o.character_id,'review.correction',o.character_id,s.revision,json_object('feedback',r.feedback)
FROM character_sheets s LEFT JOIN sheet_review_details r USING(character_id,revision)
JOIN notice_owners o USING(character_id) WHERE s.decision='correction'
AND s.revision=(SELECT max(revision) FROM character_sheets x WHERE x.character_id=s.character_id AND x.source='sheet.review');

INSERT INTO notice_events(player_id,topic,source_id,revision,payload)
SELECT p.id,'training.request',r.course_id,r.revision,json_object('name',o.name,'text',r.message)
FROM progress_events e JOIN notice_owners o USING(character_id) JOIN json_each(e.state,'$.requests') q
JOIN progress_events r ON r.character_id=e.character_id AND r.kind='request' AND r.course_id=json_extract(q.value,'$.id')
JOIN players p ON p.role='dm' AND p.active=1
WHERE e.revision=(SELECT max(revision) FROM progress_events x WHERE x.character_id=e.character_id)
AND json_extract(q.value,'$.day') IS NULL;

INSERT INTO notice_events(player_id,character_id,topic,source_id,revision,payload)
SELECT payer,student,CASE status WHEN 'pending' THEN 'bill.request' ELSE 'bill.outstanding' END,id,revision,
 json_object('description',description,'due',due_date,'coins',json(remaining),'party',creditor,'scheduled',scheduled_for)
FROM notice_bills b WHERE status IN ('pending','open')
 AND revision=(SELECT max(revision) FROM obligation_events x WHERE x.obligation_id=b.id);

INSERT INTO notice_events(player_id,character_id,topic,source_id,revision,ready_ms,payload)
SELECT o.player_id,o.character_id,'condition.expired',e.condition_id,e.revision,
 json_extract(e.state,'$.until'),json_object('name',json_extract(e.state,'$.name'))
FROM open_conditions e JOIN notice_owners o USING(character_id)
WHERE e.actor_role='dm' AND json_extract(e.state,'$.until')>CAST(unixepoch('subsec')*1000 AS INTEGER);

INSERT INTO notice_events(player_id,character_id,territory_id,topic,source_id,revision,payload)
SELECT o.player_id,o.character_id,r.territory_id,'scouting.ready',r.id,1,'{}'
FROM records r JOIN notice_owners o USING(character_id)
WHERE r.kind='scouting' AND json_extract(r.data,'$.status') IN ('completed','failed')
AND coalesce(json_extract(r.data,'$.resultsViewedAt'),'')='' AND coalesce(json_extract(r.data,'$.dismissedAt'),'')='';
