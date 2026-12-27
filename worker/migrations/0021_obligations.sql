-- Terms are fixed. Each decision or installment advances a separate revision.
CREATE TABLE obligations (
 id TEXT PRIMARY KEY,
 creditor TEXT NOT NULL REFERENCES finance_accounts(id),
 debtor TEXT NOT NULL REFERENCES finance_accounts(id),
 description TEXT NOT NULL,
 due_date TEXT,
 requested TEXT NOT NULL CHECK(json_valid(requested)),
 created_at TEXT NOT NULL,
 CHECK(creditor<>debtor)
) STRICT;
CREATE INDEX obligations_creditor ON obligations(creditor,created_at);
CREATE INDEX obligations_debtor ON obligations(debtor,created_at);

CREATE TABLE obligation_events (
 obligation_id TEXT NOT NULL REFERENCES obligations(id),
 revision INTEGER NOT NULL CHECK(revision>=0),
 actor_id TEXT NOT NULL REFERENCES players(id),
 command_id TEXT NOT NULL,
 request_hash TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('request','approve','reject','cancel','release','schedule','unschedule','pay','scheduled')),
 status TEXT NOT NULL CHECK(status IN ('pending','open','rejected','cancelled','released','settled')),
 remaining TEXT NOT NULL CHECK(json_valid(remaining)),
 scheduled_for TEXT,
 paid TEXT CHECK(paid IS NULL OR json_valid(paid)),
 transfer_id TEXT UNIQUE,
 created_at TEXT NOT NULL,
 PRIMARY KEY(obligation_id,revision),
 UNIQUE(actor_id,command_id),
 CHECK((kind IN ('pay','scheduled'))=(transfer_id IS NOT NULL)),
 CHECK((paid IS NULL)=(transfer_id IS NULL)),
 CHECK((kind='schedule')=(scheduled_for IS NOT NULL))
) STRICT;
CREATE VIEW current_obligations AS
 SELECT o.*,e.revision,e.status,e.remaining,e.scheduled_for,e.actor_id
 FROM obligations o JOIN obligation_events e ON e.obligation_id=o.id
 WHERE e.revision=(SELECT max(v.revision) FROM obligation_events v WHERE v.obligation_id=o.id);
CREATE TRIGGER obligation_fixed BEFORE UPDATE ON obligations BEGIN
 SELECT RAISE(ABORT,'Fixed request terms');
END;
CREATE TRIGGER obligation_keep BEFORE DELETE ON obligations BEGIN
 SELECT RAISE(ABORT,'Permanent requests');
END;
CREATE TRIGGER obligation_events_fixed BEFORE UPDATE ON obligation_events BEGIN
 SELECT RAISE(ABORT,'Permanent obligation history');
END;
CREATE TRIGGER obligation_events_keep BEFORE DELETE ON obligation_events BEGIN
 SELECT RAISE(ABORT,'Permanent obligation history');
END;
CREATE TRIGGER obligation_event_check BEFORE INSERT ON obligation_events BEGIN
 SELECT CASE WHEN NEW.revision<>coalesce((SELECT max(revision)+1 FROM obligation_events WHERE obligation_id=NEW.obligation_id),0)
 THEN RAISE(ABORT,'Obligation revision constraint') END;
 SELECT CASE WHEN NEW.transfer_id IS NOT NULL AND NOT EXISTS (
 SELECT 1 FROM obligations o JOIN account_events receipt ON receipt.account_id=o.creditor
 JOIN account_events debit ON debit.operation_id=receipt.operation_id AND debit.account_id=receipt.counterparty_id
 WHERE o.id=NEW.obligation_id AND receipt.operation_id=NEW.transfer_id AND debit.counterparty_id=o.creditor
 AND debit.actor_id=NEW.actor_id AND json_extract(receipt.changes,'$.transactions[0].coins')=NEW.paid)
 THEN RAISE(ABORT,'Payment receipt constraint') END;
END;
