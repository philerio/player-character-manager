-- The departure and its exact endpoint remain in immutable movement history.
-- A paused walker still has the same open travel reservation.
CREATE TABLE geo_walks (
 character_id TEXT NOT NULL,
 departure INTEGER NOT NULL,
 revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0),
 plan TEXT NOT NULL CHECK(json_valid(plan) AND json_type(plan,'$.legs') IS 'array' AND json_array_length(plan,'$.legs')>0),
 state TEXT NOT NULL CHECK(state IN ('walking','paused','arrived','replaced')),
 anchor_ms INTEGER NOT NULL,
 elapsed_ms INTEGER NOT NULL CHECK(elapsed_ms>=0),
 arrival_ms INTEGER,
 next_ms INTEGER,
 PRIMARY KEY(character_id,departure),
 FOREIGN KEY(character_id,departure) REFERENCES geo_movements(character_id,version),
 CHECK((state='walking')=(next_ms IS NOT NULL)),
 CHECK((state IN ('walking','arrived'))=(arrival_ms IS NOT NULL)),
 CHECK(next_ms IS NULL OR next_ms<=arrival_ms)
) STRICT;
CREATE INDEX geo_walk_due ON geo_walks(next_ms,character_id) WHERE next_ms IS NOT NULL;
CREATE UNIQUE INDEX geo_walk_one ON geo_walks(character_id) WHERE state IN ('walking','paused');
CREATE TABLE geo_walk_nights (
 character_id TEXT NOT NULL,
 departure INTEGER NOT NULL,
 night_ms INTEGER NOT NULL,
 location TEXT NOT NULL,
 lodging TEXT NOT NULL CHECK(lodging IN ('inn','camp')),
 roll INTEGER CHECK(roll BETWEEN 1 AND 100),
 PRIMARY KEY(character_id,departure,night_ms),
 FOREIGN KEY(character_id,departure) REFERENCES geo_walks(character_id,departure),
 CHECK(roll IS NULL OR (lodging='inn')=(roll<=80))
) STRICT;
CREATE TRIGGER geo_walk_origin BEFORE INSERT ON geo_walks WHEN
 NOT EXISTS(SELECT 1 FROM geo_travel_reservations WHERE character_id=NEW.character_id AND departure=NEW.departure)
 BEGIN SELECT raise(ABORT,'Missing walk departure'); END;
CREATE TRIGGER geo_walk_override AFTER INSERT ON geo_movements WHEN NEW.operation='place'
 BEGIN UPDATE geo_walks SET state='replaced',revision=revision+1,next_ms=NULL,arrival_ms=NULL
 WHERE character_id=NEW.character_id AND departure=NEW.version-1 AND state IN ('walking','paused'); END;
CREATE TRIGGER geo_walk_arrival BEFORE INSERT ON geo_movements WHEN NEW.operation='arrive'
 AND EXISTS(SELECT 1 FROM geo_walks WHERE character_id=NEW.character_id AND departure=NEW.version-1
 AND (state<>'arrived' OR arrival_ms<>NEW.saved_ms))
 BEGIN SELECT raise(ABORT,'Walk still underway'); END;
CREATE TRIGGER geo_walk_fixed BEFORE UPDATE ON geo_walks WHEN
 NEW.character_id<>OLD.character_id OR NEW.departure<>OLD.departure OR NEW.plan<>OLD.plan
 OR OLD.state IN ('replaced','arrived') OR NEW.revision<>OLD.revision+1 OR NEW.elapsed_ms<OLD.elapsed_ms
 BEGIN SELECT raise(ABORT,'Invalid walk revision'); END;
CREATE TRIGGER geo_walk_keep BEFORE DELETE ON geo_walks BEGIN SELECT raise(ABORT,'Keep walk history'); END;
CREATE TRIGGER geo_walk_nights_fixed BEFORE UPDATE ON geo_walk_nights BEGIN SELECT raise(ABORT,'Keep overnight history'); END;
CREATE TRIGGER geo_walk_nights_keep BEFORE DELETE ON geo_walk_nights BEGIN SELECT raise(ABORT,'Keep overnight history'); END;
