-- Price revisions, receipts, and personal outcomes for shared overnight stops.
CREATE TABLE hospitality_rates (
 version INTEGER PRIMARY KEY CHECK(version>0),
 prices TEXT NOT NULL CHECK(json_type(prices)='object'),
 actor_id TEXT NOT NULL REFERENCES players(id),
 recorded TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
) STRICT;
CREATE TABLE hospitality_orders (
 id INTEGER PRIMARY KEY,
 character_id TEXT NOT NULL REFERENCES characters(id),
 actor_id TEXT NOT NULL REFERENCES players(id),
 command_id TEXT NOT NULL,
 site_id TEXT NOT NULL,
 directory_version INTEGER NOT NULL,
 service_id TEXT NOT NULL,
 visit INTEGER NOT NULL,
 choice TEXT NOT NULL CHECK(choice IN ('room','privateRoom','cityPoor','cityAverage','cityRich','board','slop','poor','meal','feast','ale','beer','mead','wine','watered')),
 quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND 30),
 cost_cp INTEGER NOT NULL CHECK(cost_cp>=0),
 from_day TEXT NOT NULL,
 through_day TEXT NOT NULL CHECK(through_day>=from_day),
 transaction_id TEXT UNIQUE,
 CHECK((cost_cp=0)=(transaction_id IS NULL)),
 UNIQUE(actor_id,command_id),
 FOREIGN KEY(site_id,directory_version) REFERENCES geo_directory_revisions(site_id,version),
 FOREIGN KEY(character_id,visit) REFERENCES geo_movements(character_id,version)
) STRICT;
CREATE INDEX hospitality_guest ON hospitality_orders(character_id,site_id,service_id,id DESC);
CREATE TABLE hospitality_rests (
 id INTEGER PRIMARY KEY,
 character_id TEXT NOT NULL REFERENCES characters(id),
 order_id INTEGER NOT NULL UNIQUE REFERENCES hospitality_orders(id),
 started_ms INTEGER NOT NULL,
 days INTEGER NOT NULL CHECK(days BETWEEN 1 AND 30),
 completed INTEGER NOT NULL DEFAULT 0 CHECK(completed BETWEEN 0 AND days),
 next_ms INTEGER,
 ended_ms INTEGER
) STRICT;
CREATE UNIQUE INDEX hospitality_resting ON hospitality_rests(character_id) WHERE ended_ms IS NULL;
CREATE INDEX hospitality_rest_due ON hospitality_rests(next_ms) WHERE ended_ms IS NULL;
CREATE TRIGGER hospitality_leave AFTER INSERT ON geo_movements BEGIN
 UPDATE hospitality_rests SET ended_ms=NEW.saved_ms,next_ms=NULL WHERE character_id=NEW.character_id AND ended_ms IS NULL;
END;
CREATE TABLE hospitality_nights (
 character_id TEXT NOT NULL,
 departure INTEGER NOT NULL,
 night_ms INTEGER NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('inn','standard','iron','missed')),
 paid_cp INTEGER NOT NULL CHECK(paid_cp>=0 AND (paid_cp=0 OR kind='inn')),
 transaction_id TEXT,
 CHECK((paid_cp=0)=(transaction_id IS NULL)),
 PRIMARY KEY(character_id,departure,night_ms),
 FOREIGN KEY(character_id,departure,night_ms) REFERENCES geo_walk_nights(character_id,departure,night_ms)
) STRICT;
CREATE TRIGGER hospitality_rates_fixed BEFORE UPDATE ON hospitality_rates BEGIN SELECT raise(ABORT,'Keep hospitality records'); END;
CREATE TRIGGER hospitality_rates_keep BEFORE DELETE ON hospitality_rates BEGIN SELECT raise(ABORT,'Keep hospitality records'); END;
CREATE TRIGGER hospitality_orders_fixed BEFORE UPDATE ON hospitality_orders BEGIN SELECT raise(ABORT,'Keep hospitality records'); END;
CREATE TRIGGER hospitality_orders_keep BEFORE DELETE ON hospitality_orders BEGIN SELECT raise(ABORT,'Keep hospitality records'); END;
CREATE TRIGGER hospitality_nights_fixed BEFORE UPDATE ON hospitality_nights BEGIN SELECT raise(ABORT,'Keep hospitality records'); END;
CREATE TRIGGER hospitality_nights_keep BEFORE DELETE ON hospitality_nights BEGIN SELECT raise(ABORT,'Keep hospitality records'); END;
CREATE TABLE hospitality_meals (
 character_id TEXT PRIMARY KEY REFERENCES characters(id),
 good INTEGER NOT NULL CHECK(good IN (0,1))
) STRICT;
CREATE TABLE hospitality_needs (
 id INTEGER PRIMARY KEY,
 character_id TEXT NOT NULL,
 departure INTEGER NOT NULL,
 night_ms INTEGER NOT NULL,
 party TEXT NOT NULL CHECK(json_type(party)='array'),
 price INTEGER CHECK(price>0),
 marched INTEGER NOT NULL CHECK(marched IN (0,1)),
 tenths INTEGER CHECK(tenths BETWEEN 1 AND 10),
 deadline INTEGER NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('open','asked','helped','rest')),
 helper TEXT REFERENCES characters(id),
 quantity INTEGER,
 gift TEXT,
 UNIQUE(character_id,departure,night_ms),
 FOREIGN KEY(character_id,departure,night_ms) REFERENCES hospitality_nights(character_id,departure,night_ms)
) STRICT;
CREATE INDEX hospitality_deadlines ON hospitality_needs(deadline) WHERE state IN ('open','asked');
CREATE TABLE hospitality_fatigue (
 character_id TEXT PRIMARY KEY REFERENCES characters(id),
 due INTEGER NOT NULL,
 base_ms INTEGER NOT NULL,
 until_ms INTEGER NOT NULL
) STRICT;
