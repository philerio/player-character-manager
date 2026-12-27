-- Reimporting the same entity must retain its stable primary account.
DROP TRIGGER finance_new_character;
DROP TRIGGER finance_new_territory;
CREATE TRIGGER finance_new_character AFTER INSERT ON characters BEGIN
  INSERT INTO finance_accounts(kind,entity_id) VALUES('character',NEW.id)
    ON CONFLICT(kind,entity_id,slot) DO NOTHING;
END;
CREATE TRIGGER finance_new_territory AFTER INSERT ON territories BEGIN
  INSERT INTO finance_accounts(kind,entity_id) VALUES('territory',NEW.id)
    ON CONFLICT(kind,entity_id,slot) DO NOTHING;
END;
