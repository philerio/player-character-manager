-- Extract the source once per batch. Parsing a large import for every
-- individual search result or page row would make history reads quadratic.
CREATE TABLE posting_origins (
 account_id TEXT NOT NULL,
 version INTEGER NOT NULL,
 origin TEXT NOT NULL CHECK(origin IN ('import','manual')),
 PRIMARY KEY(account_id,version),
 FOREIGN KEY(account_id,version) REFERENCES account_events(account_id,version)
) STRICT;
INSERT INTO posting_origins
 SELECT account_id,version,json_extract(changes,'$.origin') FROM account_events
 WHERE json_extract(changes,'$.origin') IN ('import','manual');
CREATE TRIGGER posting_origin_insert AFTER INSERT ON account_events
 WHEN json_extract(NEW.changes,'$.origin') IN ('import','manual') BEGIN
 INSERT INTO posting_origins VALUES(NEW.account_id,NEW.version,json_extract(NEW.changes,'$.origin'));
END;
DROP VIEW ledger_provenance;
CREATE VIEW ledger_provenance AS
 SELECT l.*,m.version,m.actor_role,m.actor_name,e.actor_id,e.operation_id,e.created_at,
   b.obligation_id,r.action,
   CASE WHEN r.action IS NOT NULL THEN coalesce(
     json_extract(r.response,'$.mission.missionId'),json_extract(r.response,'$.retainer.retainerId'),
     json_extract(r.response,'$.hex.hexId'),json_extract(r.response,'$.settlementHex.hexId'),
     json_extract(r.response,'$.plainsHex.hexId'),json_extract(r.response,'$.territory.territoryId')) END game_record,
   CASE
     WHEN e.command_id='opening' THEN 'opening'
     WHEN k.origin='import' THEN 'import'
     WHEN b.kind='scheduled' THEN 'scheduled'
     WHEN b.kind='pay' THEN 'obligation'
     WHEN e.command_id GLOB 'game:*' THEN 'game'
     WHEN e.command_id GLOB 'due:*' THEN 'recurring'
     WHEN json_extract(l.entry,'$.reverses') IS NOT NULL THEN 'reversal'
     WHEN e.counterparty_id IS NOT NULL THEN 'transfer'
     WHEN k.origin='manual' THEN 'manual'
     ELSE 'legacy' END origin
 FROM ledger_entries l JOIN ledger_links m ON m.account_id=l.account_id AND m.seq=l.seq
 JOIN account_events e ON e.account_id=m.account_id AND e.version=m.version
 LEFT JOIN posting_origins k ON k.account_id=m.account_id AND k.version=m.version
 LEFT JOIN obligation_events b ON b.transfer_id=e.operation_id
 LEFT JOIN command_receipts r ON e.command_id GLOB 'game:*' AND r.actor_id=e.actor_id
  AND r.mutation_id=substr(e.command_id,6) AND r.payload_hash=e.request_hash;
