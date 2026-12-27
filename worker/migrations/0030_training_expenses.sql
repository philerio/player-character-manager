-- A non-posting reference identifies a fee removed from play. It cannot
-- receive or hold coins. Only a linked, approved course can use it.
CREATE TRIGGER training_no_balance BEFORE INSERT ON account_events
 WHEN NEW.account_id='training:expense' OR NEW.counterparty_id='training:expense'
 BEGIN SELECT RAISE(ABORT,'A training expense cannot hold coins'); END;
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
 THEN RAISE(ABORT,'Payment receipt constraint') END;
END;
