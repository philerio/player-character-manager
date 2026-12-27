-- Each DM keeps private, revisioned drafts. One published result per matter.
CREATE TABLE ruling_events (
 id TEXT NOT NULL,
 revision INTEGER NOT NULL CHECK(revision>0),
 dm_id TEXT NOT NULL REFERENCES players(id),
 character_id TEXT NOT NULL REFERENCES characters(id),
 player_id TEXT NOT NULL REFERENCES players(id),
 answer_id INTEGER REFERENCES mail_messages(id),
 title TEXT NOT NULL, situation TEXT NOT NULL, location TEXT NOT NULL,
 notes TEXT NOT NULL, outcome TEXT NOT NULL,
 fee TEXT CHECK(fee IS NULL OR json_valid(fee)),
 bill_id TEXT UNIQUE REFERENCES obligations(id),
 published INTEGER NOT NULL CHECK(published IN(0,1)),
 command_id TEXT NOT NULL, request_hash TEXT NOT NULL, saved_ms INTEGER NOT NULL,
 CHECK((bill_id IS NOT NULL)=(published=1 AND fee IS NOT NULL)),
 PRIMARY KEY(id,revision), UNIQUE(dm_id,command_id)
) STRICT;
CREATE INDEX ruling_owner ON ruling_events(dm_id,saved_ms,id);
CREATE TRIGGER ruling_next BEFORE INSERT ON ruling_events WHEN
 NEW.revision<>coalesce((SELECT max(revision)+1 FROM ruling_events WHERE id=NEW.id),1)
 OR EXISTS(SELECT 1 FROM ruling_events WHERE id=NEW.id AND (published=1 OR dm_id<>NEW.dm_id OR player_id<>NEW.player_id OR character_id<>NEW.character_id))
 BEGIN SELECT raise(ABORT,'Ruling revision constraint'); END;
CREATE TRIGGER ruling_fixed BEFORE UPDATE ON ruling_events BEGIN SELECT raise(ABORT,'Keep rulings'); END;
CREATE TRIGGER ruling_keep BEFORE DELETE ON ruling_events BEGIN SELECT raise(ABORT,'Keep rulings'); END;

-- Only a delivered question from this DM and its formal decision. Neither
-- reading nor archiving the correspondence changes the ruling queue.
CREATE VIEW ruling_questions AS
 SELECT 'decision-'||q.message_id id,m.author_id dm_id,i.player_id,i.character_id,m.sent_ms,
  i.subject title,m.body situation,a.message_id answer_id,
  json_extract(q.choices,'$['||a.choice||']') response
 FROM npc_decisions q JOIN mail_messages m ON m.id=q.message_id
 JOIN mail_active_members d ON d.thread_id=q.thread_id AND d.player_id=m.author_id AND d.voice IN ('dm','npc')
 JOIN mail_inbox i ON i.message_id=q.message_id AND i.character_id IS NOT NULL
 LEFT JOIN npc_answers a ON a.thread_id=q.thread_id
 WHERE a.message_id IS NULL OR a.choice IS NOT NULL;

CREATE VIEW ruling_current AS SELECT r.* FROM ruling_events r
 WHERE r.revision=(SELECT max(revision) FROM ruling_events WHERE id=r.id);
CREATE VIEW ruling_queue AS
 SELECT q.id,q.dm_id,q.character_id,q.player_id,q.title,q.situation,q.answer_id,q.response,
  coalesce(r.revision,0) revision,coalesce(r.location,'') location,coalesce(r.notes,'') notes,
  coalesce(r.outcome,'') outcome,r.fee,r.bill_id,q.sent_ms,
  CASE WHEN r.published THEN 'resolved' WHEN q.answer_id IS NULL THEN 'waiting' ELSE 'needs' END state
 FROM ruling_questions q LEFT JOIN ruling_current r ON r.id=q.id AND r.dm_id=q.dm_id
 UNION ALL
 SELECT id,dm_id,character_id,player_id,title,situation,NULL,NULL,revision,location,notes,outcome,fee,bill_id,
  (SELECT saved_ms FROM ruling_events WHERE id=r.id AND revision=1),
  CASE WHEN published THEN 'resolved' ELSE 'needs' END
 FROM ruling_current r WHERE r.id LIKE 'event-%';

-- A ruling creates one actionable outcome. Ordinary settlement notices remain.
DROP TRIGGER notice_bill;
CREATE TRIGGER notice_bill AFTER INSERT ON obligation_events
WHEN NEW.command_id NOT LIKE 'training:%' AND NEW.command_id NOT LIKE 'ruling:%' AND NEW.kind NOT IN ('schedule','unschedule')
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

-- Retain the original training and transfer proof. A ruling can also pay
-- the non-posting expense reference, with an exact debit in any coin.
DROP TRIGGER obligation_event_check;
CREATE TRIGGER obligation_event_check BEFORE INSERT ON obligation_events BEGIN
 SELECT CASE WHEN NEW.revision<>coalesce((SELECT max(revision)+1 FROM obligation_events WHERE obligation_id=NEW.obligation_id),0)
 THEN RAISE(ABORT,'Obligation revision constraint') END;
 SELECT CASE WHEN NEW.transfer_id IS NOT NULL AND NOT EXISTS (
 SELECT 1 FROM obligations o JOIN account_events receipt ON receipt.account_id=o.creditor
 JOIN account_events debit ON debit.operation_id=receipt.operation_id AND debit.account_id=receipt.counterparty_id
 WHERE o.id=NEW.obligation_id AND receipt.operation_id=NEW.transfer_id AND debit.counterparty_id=o.creditor
 AND debit.actor_id=NEW.actor_id AND json_extract(receipt.changes,'$.transactions[0].coins')=NEW.paid)
 AND NOT EXISTS (
 SELECT 1 FROM obligations o JOIN progress_events p ON p.bill_id=o.id AND p.kind='approve'
 JOIN account_events d ON d.operation_id=NEW.transfer_id
 JOIN finance_accounts f ON f.id=d.account_id
 WHERE o.id=NEW.obligation_id AND o.creditor='training:expense' AND d.counterparty_id IS NULL
 AND (d.account_id=o.debtor OR (f.kind='territory' AND NEW.kind='pay'))
 AND d.actor_id=NEW.actor_id AND d.request_hash=NEW.request_hash AND d.command_id='expense:training:'||NEW.command_id
 AND json_array_length(d.changes,'$.transactions')=1
 AND json_extract(d.changes,'$.transactions[0].gameAction')=1
 AND json_extract(d.changes,'$.transactions[0].category')='payment'
 AND json_extract(NEW.paid,'$.gp')>0
 AND json_extract(d.changes,'$.transactions[0].coins.gp')=-json_extract(NEW.paid,'$.gp')
 AND json_extract(d.changes,'$.transactions[0].coins.pp')=0 AND json_extract(NEW.paid,'$.pp')=0
 AND json_extract(d.changes,'$.transactions[0].coins.sp')=0 AND json_extract(NEW.paid,'$.sp')=0
 AND json_extract(d.changes,'$.transactions[0].coins.cp')=0 AND json_extract(NEW.paid,'$.cp')=0)
 AND NOT EXISTS (
 SELECT 1 FROM ruling_events r JOIN obligations o ON o.id=r.bill_id
 JOIN account_events d ON d.operation_id=NEW.transfer_id
 WHERE o.id=NEW.obligation_id AND r.published=1 AND o.creditor='training:expense' AND d.counterparty_id IS NULL
 AND d.actor_id=NEW.actor_id AND d.request_hash=NEW.request_hash AND d.command_id='expense:ruling:'||NEW.command_id
 AND json_array_length(d.changes,'$.transactions')=1
 AND json_extract(d.changes,'$.transactions[0].gameAction')=1
 AND json_extract(d.changes,'$.transactions[0].category')='payment'
 AND json_extract(d.changes,'$.transactions[0].coins.pp')=-json_extract(NEW.paid,'$.pp')
 AND json_extract(d.changes,'$.transactions[0].coins.gp')=-json_extract(NEW.paid,'$.gp')
 AND json_extract(d.changes,'$.transactions[0].coins.sp')=-json_extract(NEW.paid,'$.sp')
 AND json_extract(d.changes,'$.transactions[0].coins.cp')=-json_extract(NEW.paid,'$.cp'))
 THEN RAISE(ABORT,'Payment receipt constraint') END;
END;
-- Even when paying a receiving PC, allow only the original player's own
-- affected purse or that character's own treasury. A delegated grant is not ownership.
CREATE TRIGGER ruling_payment BEFORE INSERT ON obligation_events
 WHEN NEW.revision>1 AND EXISTS(SELECT 1 FROM ruling_events WHERE bill_id=NEW.obligation_id)
 AND NOT EXISTS (
  SELECT 1 FROM ruling_events r JOIN obligations o ON o.id=r.bill_id
  JOIN payment_purses p ON p.account_id=o.debtor AND p.character_id=r.character_id AND p.player_id=r.player_id
  JOIN account_events d ON d.operation_id=NEW.transfer_id AND d.actor_id=r.player_id
  WHERE r.bill_id=NEW.obligation_id AND NEW.kind='pay' AND NEW.status='settled'
  AND NEW.actor_id=r.player_id AND NEW.paid=o.requested
  AND (d.account_id=o.debtor OR EXISTS(SELECT 1 FROM treasury_access t WHERE t.account_id=d.account_id
    AND t.character_id=r.character_id AND t.permission='owner')))
 BEGIN SELECT raise(ABORT,'Invalid ruling payment constraint'); END;
