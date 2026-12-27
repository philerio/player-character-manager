-- A parked wagon references a precise, immutable owner visit. While travelling
-- the visit points to the departure, never to the intended destination.
CREATE TABLE geo_transport_wagons (
 id TEXT PRIMARY KEY REFERENCES finance_accounts(id),
 owner TEXT NOT NULL,
 visit INTEGER NOT NULL,
 name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 64),
 revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0),
 items TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(items) AND json_type(items)='array'),
 FOREIGN KEY(owner,visit) REFERENCES geo_movements(character_id,version)
) STRICT;
CREATE INDEX geo_transport_owned ON geo_transport_wagons(owner,visit);
CREATE TABLE geo_transport_grants (
 wagon TEXT NOT NULL REFERENCES geo_transport_wagons(id),
 character_id TEXT NOT NULL REFERENCES characters(id),
 token TEXT NOT NULL UNIQUE,
 PRIMARY KEY(wagon,character_id)
) STRICT;
CREATE INDEX geo_transport_shared ON geo_transport_grants(character_id);
CREATE TABLE geo_transport_choices (
 character_id TEXT PRIMARY KEY REFERENCES characters(id),
 token TEXT NOT NULL UNIQUE,
 choice TEXT NOT NULL CHECK(json_valid(choice)),
 wagon TEXT UNIQUE REFERENCES geo_transport_wagons(id)
) STRICT;
-- A companion's permission applies to the leader's exact preview, once.
CREATE TABLE geo_transport_requests (
 character_id TEXT PRIMARY KEY REFERENCES characters(id),
 leader TEXT NOT NULL REFERENCES characters(id),
 party_id TEXT NOT NULL REFERENCES geo_party_groups(id) ON DELETE CASCADE,
 signature TEXT NOT NULL,
 route TEXT NOT NULL CHECK(json_valid(route)),
 approved INTEGER NOT NULL DEFAULT 0 CHECK(approved IN (0,1))
) STRICT;
CREATE TABLE geo_transport_history (
 seq INTEGER PRIMARY KEY,
 wagon TEXT NOT NULL REFERENCES geo_transport_wagons(id),
 actor TEXT NOT NULL REFERENCES players(id),
 character_id TEXT NOT NULL REFERENCES characters(id),
 operation TEXT NOT NULL,
 command_id TEXT NOT NULL,
 details TEXT NOT NULL CHECK(json_valid(details)),
 saved_ms INTEGER NOT NULL,
 UNIQUE(actor,command_id,wagon)
) STRICT;
CREATE INDEX geo_transport_log ON geo_transport_history(wagon,seq);
CREATE TRIGGER geo_transport_fixed BEFORE UPDATE ON geo_transport_history BEGIN SELECT raise(ABORT,'Keep transport history'); END;
CREATE TRIGGER geo_transport_keep BEFORE DELETE ON geo_transport_history BEGIN SELECT raise(ABORT,'Keep transport history'); END;
CREATE TRIGGER geo_transport_keep_wagon BEFORE DELETE ON geo_transport_wagons BEGIN SELECT raise(ABORT,'Keep the wagon and its cargo'); END;
CREATE TRIGGER geo_transport_change AFTER UPDATE OF revision ON geo_party_groups BEGIN
 DELETE FROM geo_transport_requests WHERE party_id=NEW.id;
END;
CREATE TRIGGER geo_transport_revoke AFTER DELETE ON geo_transport_grants BEGIN
 UPDATE geo_transport_wagons SET revision=revision+1 WHERE id=OLD.wagon;
END;
CREATE TRIGGER geo_transport_grant AFTER INSERT ON geo_transport_grants BEGIN
 UPDATE geo_transport_wagons SET revision=revision+1 WHERE id=NEW.wagon;
END;
CREATE TRIGGER geo_transport_owner AFTER UPDATE OF active,player_id ON characters
 WHEN NEW.active<>1 OR NEW.player_id<>OLD.player_id BEGIN
 DELETE FROM geo_transport_grants WHERE character_id=NEW.id OR wagon IN (SELECT id FROM geo_transport_wagons WHERE owner=NEW.id);
 DELETE FROM geo_transport_requests WHERE character_id=NEW.id OR leader=NEW.id;
 DELETE FROM geo_transport_choices WHERE character_id=NEW.id AND NOT EXISTS(SELECT 1 FROM geo_travel_reservations WHERE character_id=NEW.id);
END;
CREATE TRIGGER geo_transport_login AFTER UPDATE OF active,role ON players
 WHEN NEW.active<>1 OR NEW.role<>'player' BEGIN
 DELETE FROM geo_transport_grants WHERE character_id IN (SELECT id FROM characters WHERE player_id=NEW.id)
 OR wagon IN (SELECT w.id FROM geo_transport_wagons w JOIN characters c ON c.id=w.owner WHERE c.player_id=NEW.id);
 DELETE FROM geo_transport_choices WHERE character_id IN (SELECT id FROM characters WHERE player_id=NEW.id)
 AND NOT EXISTS(SELECT 1 FROM geo_travel_reservations r WHERE r.character_id=geo_transport_choices.character_id);
END;
-- A corrected journey brings the dispatched wagon along. A stationary
-- correction never teleports a wagon left at a prior visit.
CREATE TRIGGER geo_transport_arrive AFTER INSERT ON geo_movements WHEN NEW.operation<>'depart' BEGIN
 UPDATE geo_transport_wagons SET visit=NEW.version,revision=revision+1
 WHERE owner=NEW.character_id AND visit=NEW.version-1 AND EXISTS(
 SELECT 1 FROM geo_movements m WHERE m.character_id=NEW.character_id AND m.version=NEW.version-1 AND m.operation='depart');
 DELETE FROM geo_transport_requests WHERE character_id=NEW.character_id OR leader=NEW.character_id;
 DELETE FROM geo_transport_choices WHERE character_id=NEW.character_id AND NEW.operation='place';
END;
CREATE VIEW geo_transport_access AS
 SELECT w.id wagon,w.owner character_id FROM geo_transport_wagons w
 UNION ALL SELECT wagon,character_id FROM geo_transport_grants;
CREATE VIEW geo_transport_here AS
 SELECT a.wagon,a.character_id FROM geo_transport_access a
 JOIN geo_transport_wagons w ON w.id=a.wagon
 JOIN geo_movements place ON place.character_id=w.owner AND place.version=w.visit
 JOIN geo_latest pc ON pc.character_id=a.character_id
 WHERE (place.operation<>'depart' AND pc.operation<>'depart' AND pc.hex_id=place.hex_id
 AND pc.site_id IS place.site_id AND pc.cell_key IS place.cell_key)
 OR (place.operation='depart' AND pc.operation='depart' AND
 (a.character_id=w.owner OR EXISTS(
 SELECT 1 FROM geo_party_legs driver JOIN geo_party_legs guest ON guest.leg_id=driver.leg_id
 JOIN geo_party_members d ON d.character_id=driver.character_id AND d.party_id=driver.party_id
 JOIN geo_party_members g ON g.character_id=guest.character_id AND g.party_id=d.party_id
 WHERE driver.character_id=w.owner AND driver.departure=w.visit AND guest.character_id=pc.character_id AND guest.departure=pc.version)));
