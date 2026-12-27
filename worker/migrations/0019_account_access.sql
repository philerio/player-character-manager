-- Permissions are scoped to an account and a character, never an entire login.
-- The independent sequence lets a revocation leave ledger versions untouched.
CREATE TABLE account_access_events (
  seq INTEGER PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES finance_accounts(id),
  owner_id TEXT NOT NULL,
  character_id TEXT NOT NULL,
  permission TEXT NOT NULL CHECK(permission IN ('view','deposit','withdraw','both','none')),
  reason TEXT NOT NULL,
  actor_id TEXT REFERENCES players(id),
  command_id TEXT,
  request_hash TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK(owner_id<>character_id),
  CHECK((actor_id IS NOT NULL AND command_id IS NOT NULL AND request_hash IS NOT NULL)
    OR (permission='none' AND actor_id IS NULL AND command_id IS NULL AND request_hash IS NULL)),
  UNIQUE(actor_id,command_id)
) STRICT;
CREATE INDEX access_account_revision ON account_access_events(account_id,seq);
CREATE INDEX access_latest ON account_access_events(account_id,character_id,seq);
CREATE INDEX access_character ON account_access_events(character_id,account_id);
CREATE TRIGGER access_no_update BEFORE UPDATE ON account_access_events BEGIN
  SELECT RAISE(ABORT,'Access history is permanent');
END;
CREATE TRIGGER access_no_delete BEFORE DELETE ON account_access_events BEGIN
  SELECT RAISE(ABORT,'Access history is permanent');
END;

CREATE VIEW current_account_grants AS
SELECT e.* FROM account_access_events e
WHERE e.permission<>'none' AND e.seq=(
  SELECT max(g.seq) FROM account_access_events g
  WHERE g.account_id=e.account_id AND g.character_id=e.character_id
);

-- Only primary, active territory accounts participate. The same view gates
-- balances and the transaction-time check, including reversal directions.
CREATE VIEW treasury_access AS
SELECT a.id account_id,t.id territory_id,t.character_id,'owner' permission,t.data
FROM territories t JOIN finance_accounts a ON a.entity_id=t.id AND a.kind='territory' AND a.slot='primary'
WHERE t.active=1
UNION ALL
SELECT a.id,t.id,g.character_id,g.permission,t.data
FROM current_account_grants g JOIN finance_accounts a ON a.id=g.account_id
JOIN territories t ON t.id=a.entity_id AND t.character_id=g.owner_id
JOIN characters c ON c.id=t.character_id AND c.active=1
WHERE a.kind='territory' AND a.slot='primary' AND t.active=1;

-- Retire grants even when an entity is subsequently restored or handed back.
CREATE TRIGGER access_territories_update AFTER UPDATE ON territories
WHEN OLD.character_id<>NEW.character_id OR OLD.active<>NEW.active
BEGIN
  INSERT INTO account_access_events(account_id,owner_id,character_id,permission,reason)
  SELECT account_id,owner_id,character_id,'none','territories update'
  FROM current_account_grants
  WHERE account_id IN (SELECT id FROM finance_accounts WHERE kind='territory' AND entity_id=OLD.id);
END;
CREATE TRIGGER access_territories_delete AFTER DELETE ON territories

BEGIN
  INSERT INTO account_access_events(account_id,owner_id,character_id,permission,reason)
  SELECT account_id,owner_id,character_id,'none','territories delete'
  FROM current_account_grants
  WHERE account_id IN (SELECT id FROM finance_accounts WHERE kind='territory' AND entity_id=OLD.id);
END;
CREATE TRIGGER access_characters_update AFTER UPDATE ON characters
WHEN OLD.player_id<>NEW.player_id OR OLD.active<>NEW.active
BEGIN
  INSERT INTO account_access_events(account_id,owner_id,character_id,permission,reason)
  SELECT account_id,owner_id,character_id,'none','characters update'
  FROM current_account_grants
  WHERE character_id=OLD.id OR owner_id=OLD.id;
END;
CREATE TRIGGER access_characters_delete AFTER DELETE ON characters

BEGIN
  INSERT INTO account_access_events(account_id,owner_id,character_id,permission,reason)
  SELECT account_id,owner_id,character_id,'none','characters delete'
  FROM current_account_grants
  WHERE character_id=OLD.id OR owner_id=OLD.id;
END;
