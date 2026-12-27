-- A direct grant has a regional hex and no fictitious site, meeting or map label.
-- Preserve ownership, rate history and close identifiers when relaxing the chat FK.
CREATE TABLE saved_business_deeds AS SELECT * FROM enterprise_deeds;
CREATE TABLE saved_business_rates AS SELECT * FROM enterprise_rates;
CREATE TABLE saved_business_closes AS SELECT * FROM enterprise_closes;
DROP VIEW enterprise_current;
DROP TABLE enterprise_rates;
DROP TABLE enterprise_closes;
DROP TABLE enterprise_deeds;
CREATE TABLE enterprise_deeds (
 id INTEGER PRIMARY KEY,
 site_id TEXT REFERENCES geo_sites(id),
 service_id TEXT NOT NULL,
 account_id TEXT NOT NULL REFERENCES finance_accounts(id),
 character_id TEXT NOT NULL REFERENCES characters(id),
 actor_id TEXT NOT NULL REFERENCES players(id),
 thread TEXT,
 turn INTEGER,
 terms TEXT NOT NULL CHECK(length(trim(terms)) BETWEEN 1 AND 500),
 label TEXT NOT NULL,
 place TEXT NOT NULL,
 trade TEXT NOT NULL,
 settlement TEXT NOT NULL,
 start_month INTEGER NOT NULL,
 saved_ms INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec')*1000 AS INTEGER)),
 hex_id TEXT REFERENCES geo_hexes(id),
 CHECK((site_id IS NOT NULL AND thread IS NOT NULL AND turn IS NOT NULL AND hex_id IS NULL)
    OR (site_id IS NULL AND thread IS NULL AND turn IS NULL AND hex_id IS NOT NULL)),
 UNIQUE(thread,turn),
 FOREIGN KEY(thread,turn) REFERENCES geo_dialogue_lines(thread,revision)
) STRICT;
CREATE INDEX enterprise_address ON enterprise_deeds(site_id,service_id,id);
CREATE INDEX enterprise_owner ON enterprise_deeds(character_id,id);
CREATE INDEX enterprise_accounts ON enterprise_deeds(account_id,id);
-- Closing a period and posting its income share a single D1 transaction.
CREATE TABLE enterprise_closes (
 deed_id INTEGER NOT NULL REFERENCES enterprise_deeds(id),
 through_month INTEGER NOT NULL,
 income_cp INTEGER NOT NULL CHECK(income_cp>=0),
 PRIMARY KEY(deed_id,through_month)
) STRICT;
CREATE TABLE enterprise_rates (
 id INTEGER PRIMARY KEY,
 deed_id INTEGER NOT NULL REFERENCES enterprise_deeds(id),
 actor_id TEXT NOT NULL REFERENCES players(id),
 monthly_cp INTEGER NOT NULL CHECK(monthly_cp>=0),
 terms_json TEXT NOT NULL CHECK(json_valid(terms_json)),
 effective_month INTEGER NOT NULL,
 saved_ms INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec')*1000 AS INTEGER))
) STRICT;
CREATE INDEX enterprise_rate_history ON enterprise_rates(deed_id,id);
INSERT INTO enterprise_deeds SELECT *,NULL FROM saved_business_deeds;
INSERT INTO enterprise_rates SELECT * FROM saved_business_rates;
INSERT INTO enterprise_closes SELECT * FROM saved_business_closes;
DROP TABLE saved_business_deeds;
DROP TABLE saved_business_rates;
DROP TABLE saved_business_closes;
CREATE VIEW enterprise_current AS SELECT d.*,r.id rate_id,r.monthly_cp,r.terms_json,
 coalesce((SELECT max(through_month) FROM enterprise_closes c WHERE c.deed_id=d.id),d.start_month-1) AS last_month
 FROM enterprise_deeds d JOIN enterprise_rates r ON r.id=(SELECT max(id) FROM enterprise_rates WHERE deed_id=d.id)
 WHERE NOT EXISTS (
 SELECT 1 FROM enterprise_deeds n WHERE n.site_id=d.site_id AND n.service_id=d.service_id AND n.id>d.id);
CREATE TRIGGER enterprise_deed_keep BEFORE DELETE ON enterprise_deeds BEGIN SELECT raise(ABORT,'Keep business deeds'); END;
CREATE TRIGGER enterprise_deed_fixed BEFORE UPDATE ON enterprise_deeds BEGIN SELECT raise(ABORT,'Keep business deeds'); END;
CREATE TRIGGER enterprise_rates_keep BEFORE DELETE ON enterprise_rates BEGIN SELECT raise(ABORT,'Keep rate history'); END;
CREATE TRIGGER enterprise_rates_fixed BEFORE UPDATE ON enterprise_rates BEGIN SELECT raise(ABORT,'Keep rate history'); END;
CREATE TRIGGER enterprise_closes_keep BEFORE DELETE ON enterprise_closes BEGIN SELECT raise(ABORT,'Keep monthly closings'); END;
CREATE TRIGGER enterprise_closes_fixed BEFORE UPDATE ON enterprise_closes BEGIN SELECT raise(ABORT,'Keep monthly closings'); END;
