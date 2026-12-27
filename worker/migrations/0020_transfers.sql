-- A retry may never be routed to a different source under the same command.
CREATE UNIQUE INDEX transfer_command ON account_events(actor_id,command_id)
  WHERE substr(command_id,1,9)='transfer:';

-- Only initialized purses can accept a payment. Receiving funds must never
-- bypass the opening event, legacy import or the recipient's own schedules.
CREATE VIEW payment_purses AS
SELECT a.id account_id,c.id character_id,p.id player_id,json_extract(c.data,'$.name') name
FROM finance_accounts a
JOIN characters c ON c.id=a.entity_id AND c.active=1
JOIN players p ON p.id=c.player_id AND p.active=1
JOIN account_totals b ON b.account_id=a.id AND b.revision>0
WHERE a.kind='character' AND a.slot='primary';
