-- Explicit regional connections only. A printed bridge is not berth or
-- headroom information. A sailing keeps its original plan in geo_walks.
CREATE TABLE geo_water_routes (
 id TEXT PRIMARY KEY,
 revision INTEGER NOT NULL CHECK(revision>0),
 origin TEXT NOT NULL REFERENCES geo_printed_labels(hex_id),
 destination TEXT NOT NULL REFERENCES geo_printed_labels(hex_id),
 details TEXT NOT NULL CHECK(json_valid(details) AND json_extract(details,'$.from') IS origin AND json_extract(details,'$.to') IS destination),
 CHECK(origin<>destination)
) STRICT;
CREATE TABLE geo_water_boats (
 id TEXT PRIMARY KEY,
 revision INTEGER NOT NULL CHECK(revision>0),
 owner TEXT NOT NULL REFERENCES characters(id),
 port TEXT NOT NULL REFERENCES geo_printed_labels(hex_id),
 departure INTEGER,
 details TEXT NOT NULL CHECK(json_valid(details)),
 FOREIGN KEY(owner,departure) REFERENCES geo_walks(character_id,departure)
) STRICT;
CREATE INDEX geo_water_owner ON geo_water_boats(owner);
-- One booking per party. Different groups taking the same service share
-- weather and passenger capacity. Splitting a party cannot free seats.
CREATE TABLE geo_water_bookings (
 leader TEXT NOT NULL,
 departure INTEGER NOT NULL,
 route TEXT NOT NULL REFERENCES geo_water_routes(id),
 revision INTEGER NOT NULL,
 origin TEXT NOT NULL REFERENCES geo_printed_labels(hex_id),
 slot INTEGER NOT NULL,
 boat TEXT REFERENCES geo_water_boats(id),
 passengers INTEGER NOT NULL CHECK(passengers>0),
 capacity INTEGER NOT NULL CHECK(capacity>=passengers),
 roll INTEGER NOT NULL CHECK(roll BETWEEN 1 AND 100),
 PRIMARY KEY(leader,departure),
 FOREIGN KEY(leader,departure) REFERENCES geo_walks(character_id,departure)
) STRICT;
CREATE INDEX geo_water_slot ON geo_water_bookings(route,origin,slot) WHERE boat IS NULL;
CREATE TRIGGER geo_water_limit BEFORE INSERT ON geo_water_bookings WHEN NEW.boat IS NULL BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM geo_water_bookings
  WHERE route=NEW.route AND origin=NEW.origin AND slot=NEW.slot AND boat IS NULL
  AND (revision<>NEW.revision OR roll<>NEW.roll OR capacity<>NEW.capacity))
 OR coalesce((SELECT sum(passengers) FROM geo_water_bookings
  WHERE route=NEW.route AND origin=NEW.origin AND slot=NEW.slot AND boat IS NULL),0)+NEW.passengers>NEW.capacity
 THEN raise(ABORT,'Sailing changed') END;
END;
CREATE TRIGGER geo_water_dock AFTER UPDATE OF state ON geo_walks
 WHEN NEW.state IN ('arrived','replaced') BEGIN
 UPDATE geo_water_boats SET departure=NULL,revision=revision+1,
  port=CASE WHEN NEW.state='arrived' THEN json_extract(NEW.plan,'$.destination.hexId') ELSE port END
 WHERE owner=NEW.character_id AND departure=NEW.departure;
END;
CREATE TRIGGER geo_water_fixed BEFORE UPDATE ON geo_water_bookings BEGIN SELECT raise(ABORT,'Keep sailing history'); END;
CREATE TRIGGER geo_water_keep BEFORE DELETE ON geo_water_bookings BEGIN SELECT raise(ABORT,'Keep sailing history'); END;
