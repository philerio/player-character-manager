-- Append-only snapshots carry only the DM exceptions still applicable to
-- this revision. Existing sheet approvals grant no rule exceptions.
ALTER TABLE character_sheets ADD COLUMN rule_exceptions TEXT NOT NULL DEFAULT '[]'
  CHECK(json_valid(rule_exceptions) AND json_type(rule_exceptions)='array');
