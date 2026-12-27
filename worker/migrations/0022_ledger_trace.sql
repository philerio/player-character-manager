-- Reconnect each indexed row to the immutable posting that produced it.
-- Events can have no transactions or a batch stored newest first.
CREATE TABLE ledger_links (
 account_id TEXT NOT NULL,
 seq INTEGER NOT NULL,
 version INTEGER NOT NULL,
 actor_role TEXT,
 actor_name TEXT,
 PRIMARY KEY(account_id,seq),
 FOREIGN KEY(account_id,seq) REFERENCES ledger_entries(account_id,seq),
 FOREIGN KEY(account_id,version) REFERENCES account_events(account_id,version)
) STRICT;
INSERT INTO ledger_links(account_id,seq,version)
SELECT e.account_id,row_number() OVER(PARTITION BY e.account_id ORDER BY e.version,j.key DESC),e.version
FROM account_events e,json_each(e.changes,'$.transactions') j;

-- The rollup inserts entries during the event INSERT, before the next
-- account event can run. Neither role nor display name is guessed on backfill.
CREATE TRIGGER ledger_link_insert AFTER INSERT ON ledger_entries BEGIN
 INSERT INTO ledger_links
 SELECT NEW.account_id,NEW.seq,e.version,p.role,json_extract(p.data,'$.displayName')
 FROM account_events e JOIN players p ON p.id=e.actor_id
 WHERE e.account_id=NEW.account_id ORDER BY e.version DESC LIMIT 1;
END;
CREATE TRIGGER ledger_link_fixed BEFORE UPDATE ON ledger_links BEGIN
 SELECT RAISE(ABORT,'Ledger links are permanent');
END;
CREATE TRIGGER ledger_link_keep BEFORE DELETE ON ledger_links BEGIN
 SELECT RAISE(ABORT,'Ledger links are permanent');
END;

-- Use the actual source posting and receipts, never label heuristics.
CREATE VIEW ledger_provenance AS
 SELECT l.*,m.version,m.actor_role,m.actor_name,e.actor_id,e.operation_id,e.created_at,
   b.obligation_id,r.action,
   CASE WHEN r.action IS NOT NULL THEN coalesce(
     json_extract(r.response,'$.mission.missionId'),json_extract(r.response,'$.retainer.retainerId'),
     json_extract(r.response,'$.hex.hexId'),json_extract(r.response,'$.settlementHex.hexId'),
     json_extract(r.response,'$.plainsHex.hexId'),json_extract(r.response,'$.territory.territoryId')) END game_record,
   CASE
     WHEN e.command_id='opening' THEN 'opening'
     WHEN json_extract(e.changes,'$.origin')='import' THEN 'import'
     WHEN b.kind='scheduled' THEN 'scheduled'
     WHEN b.kind='pay' THEN 'obligation'
     WHEN e.command_id GLOB 'game:*' THEN 'game'
     WHEN e.command_id GLOB 'due:*' THEN 'recurring'
     WHEN json_extract(l.entry,'$.reverses') IS NOT NULL THEN 'reversal'
     WHEN e.counterparty_id IS NOT NULL THEN 'transfer'
     WHEN json_extract(e.changes,'$.origin')='manual' THEN 'manual'
     ELSE 'legacy' END origin
 FROM ledger_entries l JOIN ledger_links m ON m.account_id=l.account_id AND m.seq=l.seq
 JOIN account_events e ON e.account_id=m.account_id AND e.version=m.version
 LEFT JOIN obligation_events b ON b.transfer_id=e.operation_id
 LEFT JOIN command_receipts r ON e.command_id GLOB 'game:*' AND r.actor_id=e.actor_id
  AND r.mutation_id=substr(e.command_id,6) AND r.payload_hash=e.request_hash;

CREATE VIEW traced_ledger AS
 SELECT p.*,
 CASE
 WHEN origin IN ('obligation','scheduled') THEN 'payment'
 WHEN origin='game' THEN CASE
   WHEN action IN ('territory.fields.expand','territory.farmland.start') THEN 'development'
   WHEN action IN ('territory.recruitment.complete','scouting.promote-serjeants') THEN 'personnel'
   ELSE 'game' END
 WHEN origin='reversal' THEN 'correction'
 WHEN origin='opening' THEN 'opening'
 WHEN origin='legacy' THEN 'unclassified'
 WHEN origin='transfer' THEN coalesce(json_extract(entry,'$.category'),'transfer')
 WHEN origin='recurring' THEN coalesce(json_extract(entry,'$.category'),'expense')
 ELSE coalesce(json_extract(entry,'$.category'),'unclassified') END category,
 CASE WHEN origin IN ('recurring','scheduled') THEN 'system'
      WHEN origin='opening' THEN 'unknown'
      ELSE coalesce(actor_role,'unknown') END initiator
 FROM ledger_provenance p;
