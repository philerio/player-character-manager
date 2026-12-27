-- Identity follows the entity, independently of the player or officer controlling it.
-- The slot distinguishes multiple funds for the same entity.
CREATE TABLE finance_accounts (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  kind TEXT NOT NULL CHECK(kind IN ('character','territory','settlement','faction','enterprise','military','npc','escrow')),
  entity_id TEXT NOT NULL CHECK(length(trim(entity_id))>0),
  slot TEXT NOT NULL DEFAULT 'primary' CHECK(length(trim(slot))>0),
  label TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(kind,entity_id,slot)
) STRICT;

INSERT INTO finance_accounts(kind,entity_id) SELECT 'character',id FROM characters;
INSERT INTO finance_accounts(kind,entity_id) SELECT 'territory',id FROM territories;
CREATE TRIGGER finance_new_character AFTER INSERT ON characters BEGIN
  INSERT INTO finance_accounts(kind,entity_id) VALUES('character',NEW.id);
END;
CREATE TRIGGER finance_new_territory AFTER INSERT ON territories BEGIN
  INSERT INTO finance_accounts(kind,entity_id) VALUES('territory',NEW.id);
END;
CREATE TRIGGER finance_fixed_identity BEFORE UPDATE OF id,kind,entity_id,slot ON finance_accounts BEGIN
  SELECT RAISE(ABORT,'Account identity is permanent');
END;
CREATE TRIGGER finance_keep_account BEFORE DELETE ON finance_accounts BEGIN
  SELECT RAISE(ABORT,'Account identity is permanent');
END;

CREATE TABLE account_events (
  account_id TEXT NOT NULL REFERENCES finance_accounts(id),
  version INTEGER NOT NULL CHECK(version>=0),
  operation_id TEXT NOT NULL,
  counterparty_id TEXT REFERENCES finance_accounts(id),
  actor_id TEXT NOT NULL REFERENCES players(id),
  command_id TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  changes TEXT NOT NULL CHECK(json_valid(changes)),
  PRIMARY KEY(account_id,version),
  UNIQUE(account_id,actor_id,command_id),
  UNIQUE(operation_id,account_id),
  CHECK(account_id IS NOT counterparty_id)
) STRICT;

-- 0015 wrote one transfer per event. Preserve command IDs, versions, timestamps,
-- original JSON, reversals and schedules. Abort on an unresolved legacy transfer.
INSERT INTO account_events
SELECT a.id, e.version, lower(hex(randomblob(16))),
  CASE WHEN json_extract(e.changes,'$.transactions[0].treasuryId') IS NOT NULL
    THEN coalesce(t.id,'unresolved') END,
  e.actor_id,e.command_id,e.request_hash,e.created_at,e.changes
FROM finance_events e
JOIN finance_accounts a ON a.kind='character' AND a.entity_id=e.character_id AND a.slot='primary'
LEFT JOIN finance_accounts t ON t.kind='territory' AND t.slot='primary'
  AND t.entity_id=json_extract(e.changes,'$.transactions[0].treasuryId');

-- Opposite side of each old transfer. The same operation ID links both histories.
INSERT INTO account_events
SELECT counterparty_id,
  row_number() OVER(PARTITION BY counterparty_id ORDER BY created_at,account_id,version)-1,
  operation_id,account_id,actor_id,'mirror:'||operation_id,request_hash,created_at,
  json_object('transactions',json_array(json_set(tx,
    '$.kind',CASE json_extract(tx,'$.kind') WHEN 'income' THEN 'expense' ELSE 'income' END,
    '$.coins.pp',-json_extract(tx,'$.coins.pp'),'$.coins.gp',-json_extract(tx,'$.coins.gp'),
    '$.coins.sp',-json_extract(tx,'$.coins.sp'),'$.coins.cp',-json_extract(tx,'$.coins.cp'))))
FROM (SELECT *, json_extract(changes,'$.transactions[0]') AS tx FROM account_events
      WHERE counterparty_id IS NOT NULL);

CREATE TRIGGER finance_legacy_closed BEFORE INSERT ON finance_events BEGIN
  SELECT RAISE(ABORT,'Legacy ledger is read-only');
END;
CREATE TRIGGER account_events_no_update BEFORE UPDATE ON account_events BEGIN
  SELECT RAISE(ABORT,'Account entries are permanent');
END;
CREATE TRIGGER account_events_no_delete BEFORE DELETE ON account_events BEGIN
  SELECT RAISE(ABORT,'Account entries are permanent');
END;
