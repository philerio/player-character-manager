-- The current world and each PC's information have independent histories.
-- A fact applies at a specific cell or site. It conveys no other site,
-- terrain, route, service or operational data from that address.
CREATE TABLE geo_sight_facts (
 id INTEGER PRIMARY KEY,
 hex_id TEXT NOT NULL REFERENCES geo_hexes(id),
 cell_key TEXT,
 site_id TEXT,
 actor_id TEXT NOT NULL REFERENCES players(id),
 description TEXT NOT NULL CHECK(length(trim(description)) BETWEEN 1 AND 500),
 activity TEXT NOT NULL CHECK(length(activity)<=240),
 observable INTEGER NOT NULL CHECK(observable IN (0,1)),
 saved_ms INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec')*1000 AS INTEGER)),
 CHECK((cell_key IS NULL)<>(site_id IS NULL)),
 FOREIGN KEY(hex_id,cell_key) REFERENCES geo_cells(hex_id,cell_key),
 FOREIGN KEY(hex_id,site_id) REFERENCES geo_sites(hex_id,id)
) STRICT;
CREATE INDEX geo_sight_places ON geo_sight_facts(hex_id,cell_key,site_id,id);
CREATE VIEW geo_sight_latest AS SELECT f.* FROM geo_sight_facts f
 WHERE NOT EXISTS(SELECT 1 FROM geo_sight_facts n WHERE n.hex_id=f.hex_id
 AND n.cell_key IS f.cell_key AND n.site_id IS f.site_id AND n.id>f.id);
-- A DM may identify an observable detail for a PC whose position was
-- given only to regional precision. Authority ends with that visit.
CREATE TABLE geo_sight_grants (
 id INTEGER PRIMARY KEY,
 character_id TEXT NOT NULL,
 visit INTEGER NOT NULL,
 fact_id INTEGER NOT NULL REFERENCES geo_sight_facts(id),
 actor_id TEXT NOT NULL REFERENCES players(id),
 enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),
 saved_ms INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec')*1000 AS INTEGER)),
 FOREIGN KEY(character_id,visit) REFERENCES geo_movements(character_id,version)
) STRICT;
CREATE INDEX geo_sight_for_visit ON geo_sight_grants(character_id,visit,id);
CREATE VIEW geo_sight_choices AS
 SELECT g.*,f.hex_id,f.cell_key,f.site_id FROM geo_sight_grants g JOIN geo_sight_facts f ON f.id=g.fact_id
 WHERE NOT EXISTS(SELECT 1 FROM geo_sight_grants n JOIN geo_sight_facts d ON d.id=n.fact_id
 WHERE n.character_id=g.character_id AND n.visit=g.visit AND n.id>g.id
 AND d.hex_id=f.hex_id AND d.cell_key IS f.cell_key AND d.site_id IS f.site_id);
CREATE VIEW geo_sight_observers AS
 SELECT p.character_id,p.version AS visit,f.id AS fact_id,f.hex_id,f.cell_key,f.site_id,f.description,f.activity
 FROM geo_presence p JOIN characters c ON c.id=p.character_id AND c.active=1
 JOIN players o ON o.id=c.player_id AND o.active=1 AND o.role='player'
 JOIN geo_sight_latest f ON f.hex_id=p.hex_id AND f.observable=1
 AND (f.cell_key=p.cell_key OR f.site_id=p.site_id OR
 (p.cell_key IS NULL AND p.site_id IS NULL AND EXISTS(
 SELECT 1 FROM geo_sight_choices g WHERE g.character_id=p.character_id AND g.visit=p.version
 AND g.hex_id=f.hex_id AND g.cell_key IS f.cell_key AND g.site_id IS f.site_id AND g.enabled=1)));

-- Observations point to one immutable version. Reports contain only the
-- DM's player-facing account. No activity is stored in a character report.
CREATE TABLE geo_sight_memory (
 id INTEGER PRIMARY KEY,
 character_id TEXT NOT NULL REFERENCES characters(id),
 hex_id TEXT NOT NULL REFERENCES geo_hexes(id),
 cell_key TEXT,
 site_id TEXT,
 fact_id INTEGER REFERENCES geo_sight_facts(id),
 visit INTEGER,
 actor_id TEXT REFERENCES players(id),
 command_id TEXT CHECK(length(command_id) BETWEEN 1 AND 120),
 request_hash TEXT CHECK(length(request_hash)=64),
 report TEXT CHECK(length(trim(report)) BETWEEN 1 AND 500),
 source TEXT CHECK(length(trim(source)) BETWEEN 1 AND 80),
 campaign_date TEXT CHECK(length(trim(campaign_date)) BETWEEN 1 AND 60),
 saved_ms INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec')*1000 AS INTEGER)),
 zone TEXT NOT NULL,
 CHECK(cell_key IS NULL OR site_id IS NULL),
 CHECK((fact_id IS NOT NULL AND visit IS NOT NULL AND report IS NULL AND source IS NULL AND campaign_date IS NULL
   AND actor_id IS NULL AND command_id IS NULL AND request_hash IS NULL)
 OR (fact_id IS NULL AND visit IS NULL AND report IS NOT NULL AND source IS NOT NULL AND campaign_date IS NOT NULL
   AND actor_id IS NOT NULL AND command_id IS NOT NULL AND request_hash IS NOT NULL)),
 UNIQUE(actor_id,command_id),
 FOREIGN KEY(character_id,visit) REFERENCES geo_movements(character_id,version),
 FOREIGN KEY(hex_id,cell_key) REFERENCES geo_cells(hex_id,cell_key),
 FOREIGN KEY(hex_id,site_id) REFERENCES geo_sites(hex_id,id)
) STRICT;
CREATE INDEX geo_sight_by_pc ON geo_sight_memory(character_id,hex_id,cell_key,site_id,id);
CREATE VIEW geo_sight_remembered AS
 SELECT m.id,m.character_id,m.hex_id,m.cell_key,m.site_id,m.saved_ms,m.zone,m.campaign_date,
 m.source,coalesce(m.report,f.description) AS description
 FROM geo_sight_memory m LEFT JOIN geo_sight_facts f ON f.id=m.fact_id
 WHERE NOT EXISTS(SELECT 1 FROM geo_sight_memory n WHERE n.character_id=m.character_id
 AND n.hex_id=m.hex_id AND n.cell_key IS m.cell_key AND n.site_id IS m.site_id
 AND (n.fact_id IS NULL)=(m.fact_id IS NULL) AND n.id>m.id);

-- Take sightings on arrival and on an observable change, including when
-- the browser is closed. Reading, panning and polling never generate history.
CREATE TRIGGER geo_sight_arrival AFTER INSERT ON geo_movements WHEN NEW.operation<>'depart'
 BEGIN
   INSERT INTO geo_sight_memory(character_id,hex_id,cell_key,site_id,fact_id,visit,zone)
   SELECT character_id,hex_id,cell_key,site_id,fact_id,visit,
    coalesce((SELECT value FROM settings WHERE key='campaignTimeZone'),'UTC')
   FROM geo_sight_observers WHERE character_id=NEW.character_id AND visit=NEW.version;
 END;
CREATE TRIGGER geo_sight_change AFTER INSERT ON geo_sight_facts WHEN NEW.observable=1
 BEGIN
   INSERT INTO geo_sight_memory(character_id,hex_id,cell_key,site_id,fact_id,visit,zone)
   SELECT character_id,hex_id,cell_key,site_id,fact_id,visit,
    coalesce((SELECT value FROM settings WHERE key='campaignTimeZone'),'UTC')
   FROM geo_sight_observers WHERE fact_id=NEW.id;
 END;
CREATE TRIGGER geo_sight_choose AFTER INSERT ON geo_sight_grants WHEN NEW.enabled=1
 BEGIN
   INSERT INTO geo_sight_memory(character_id,hex_id,cell_key,site_id,fact_id,visit,zone)
   SELECT character_id,hex_id,cell_key,site_id,fact_id,visit,
    coalesce((SELECT value FROM settings WHERE key='campaignTimeZone'),'UTC')
   FROM geo_sight_observers WHERE character_id=NEW.character_id AND visit=NEW.visit AND fact_id=NEW.fact_id;
 END;
CREATE TRIGGER geo_sight_grants_fixed BEFORE UPDATE ON geo_sight_grants BEGIN SELECT raise(ABORT,'Keep observation history'); END;
CREATE TRIGGER geo_sight_grants_keep BEFORE DELETE ON geo_sight_grants BEGIN SELECT raise(ABORT,'Keep observation history'); END;
CREATE TRIGGER geo_sight_facts_fixed BEFORE UPDATE ON geo_sight_facts BEGIN SELECT raise(ABORT,'Keep world history'); END;
CREATE TRIGGER geo_sight_facts_keep BEFORE DELETE ON geo_sight_facts BEGIN SELECT raise(ABORT,'Keep world history'); END;
CREATE TRIGGER geo_sight_memory_fixed BEFORE UPDATE ON geo_sight_memory BEGIN SELECT raise(ABORT,'Keep knowledge history'); END;
CREATE TRIGGER geo_sight_memory_keep BEFORE DELETE ON geo_sight_memory BEGIN SELECT raise(ABORT,'Keep knowledge history'); END;
