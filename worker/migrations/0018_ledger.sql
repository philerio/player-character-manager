-- Immutable events remain authoritative. Both indexes are rebuilt here
-- in posting order, including newest-first arrays inside a single event.
CREATE TABLE account_totals (
  account_id TEXT PRIMARY KEY REFERENCES finance_accounts(id),
  revision INTEGER NOT NULL DEFAULT 0,
  entries INTEGER NOT NULL DEFAULT 0,
  max_id INTEGER NOT NULL DEFAULT 0,
  pp INTEGER NOT NULL DEFAULT 0,
  gp INTEGER NOT NULL DEFAULT 0,
  sp INTEGER NOT NULL DEFAULT 0,
  cp INTEGER NOT NULL DEFAULT 0,
  schedules TEXT NOT NULL DEFAULT '[]'
) STRICT;

CREATE TABLE ledger_entries (
  account_id TEXT NOT NULL REFERENCES account_totals(account_id),
  seq INTEGER NOT NULL,
  entry TEXT NOT NULL,
  local_id INTEGER,
  external_id TEXT,
  reverses INTEGER,
  pp INTEGER NOT NULL, gp INTEGER NOT NULL, sp INTEGER NOT NULL, cp INTEGER NOT NULL,
  PRIMARY KEY(account_id,seq),
  UNIQUE(account_id,local_id),
  UNIQUE(account_id,external_id),
  UNIQUE(account_id,reverses)
) STRICT;

-- Local identifiers belong to a character. A treasury can receive
-- mirror entries with identical local IDs from different characters.
CREATE TRIGGER ledger_rollup AFTER INSERT ON ledger_entries BEGIN
  UPDATE account_totals SET entries=NEW.seq, max_id=max(max_id,coalesce(NEW.local_id,0)),
    pp=NEW.pp,gp=NEW.gp,sp=NEW.sp,cp=NEW.cp WHERE account_id=NEW.account_id;
END;

INSERT INTO account_totals(account_id,revision,schedules)
SELECT e.account_id,CASE WHEN count(*)=max(e.version)+1 THEN count(*) END,
  coalesce((SELECT json_extract(s.changes,'$.recurringExpenses') FROM account_events s
    WHERE s.account_id=e.account_id AND json_type(s.changes,'$.recurringExpenses')='array'
    ORDER BY version DESC LIMIT 1),'[]')
FROM account_events e GROUP BY e.account_id;

INSERT INTO ledger_entries
SELECT e.account_id,row_number() OVER history,j.value,
  CASE WHEN a.kind='character' THEN json_extract(j.value,'$.id') END,
  CASE WHEN a.kind='character' THEN coalesce(json_extract(j.value,'$.transactionId'),json_extract(j.value,'$.id')) END,
  CASE WHEN a.kind='character' THEN json_extract(j.value,'$.reverses') END,
  sum(json_extract(j.value,'$.coins.pp')) OVER history,
  sum(json_extract(j.value,'$.coins.gp')) OVER history,
  sum(json_extract(j.value,'$.coins.sp')) OVER history,
  sum(json_extract(j.value,'$.coins.cp')) OVER history
FROM account_events e JOIN finance_accounts a ON a.id=e.account_id,
  json_each(e.changes,'$.transactions') j
WINDOW history AS (PARTITION BY e.account_id ORDER BY e.version,j.key DESC)
ORDER BY e.account_id,e.version,j.key DESC;

CREATE TRIGGER account_event_rollup AFTER INSERT ON account_events BEGIN
  INSERT INTO account_totals(account_id) SELECT NEW.account_id WHERE NEW.version=0;
  SELECT CASE WHEN NEW.version IS NOT (SELECT revision FROM account_totals WHERE account_id=NEW.account_id)
    THEN RAISE(ABORT,'Account revision constraint') END;
  UPDATE account_totals SET revision=revision+1,
    schedules=coalesce(json_extract(NEW.changes,'$.recurringExpenses'),schedules)
    WHERE account_id=NEW.account_id;
  INSERT INTO ledger_entries
  SELECT NEW.account_id,t.entries+row_number() OVER history,j.value,
    CASE WHEN a.kind='character' THEN json_extract(j.value,'$.id') END,
    CASE WHEN a.kind='character' THEN coalesce(json_extract(j.value,'$.transactionId'),json_extract(j.value,'$.id')) END,
    CASE WHEN a.kind='character' THEN json_extract(j.value,'$.reverses') END,
    t.pp+sum(json_extract(j.value,'$.coins.pp')) OVER history,
    t.gp+sum(json_extract(j.value,'$.coins.gp')) OVER history,
    t.sp+sum(json_extract(j.value,'$.coins.sp')) OVER history,
    t.cp+sum(json_extract(j.value,'$.coins.cp')) OVER history
  FROM account_totals t JOIN finance_accounts a ON a.id=t.account_id,
    json_each(NEW.changes,'$.transactions') j
  WHERE t.account_id=NEW.account_id
  WINDOW history AS (ORDER BY j.key DESC)
  ORDER BY j.key DESC;
  SELECT CASE WHEN EXISTS(SELECT 1 FROM account_totals WHERE account_id=NEW.account_id AND min(pp,gp,sp,cp)<0)
    THEN RAISE(ABORT,'Account balance constraint') END;
END;
