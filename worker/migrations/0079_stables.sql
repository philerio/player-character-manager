-- One booking follows one specific gear item. Original terms survive changes
-- to prices, ownership of an establishment or its public listing.
CREATE TABLE stable_boardings (
 id INTEGER PRIMARY KEY,
 character_id TEXT NOT NULL REFERENCES characters(id),
 mount TEXT NOT NULL,
 site_id TEXT NOT NULL,
 directory_version INTEGER NOT NULL,
 service_id TEXT NOT NULL,
 visit INTEGER NOT NULL,
 label TEXT NOT NULL,
 start_day TEXT NOT NULL,
 through_day TEXT NOT NULL CHECK(through_day>=start_day),
 daily_cp INTEGER NOT NULL CHECK(daily_cp>=0),
 prepaid_cp INTEGER NOT NULL CHECK(prepaid_cp>=0),
 payment TEXT UNIQUE,
 picked_day TEXT,
 extra_cp INTEGER CHECK(extra_cp>=0),
 settlement TEXT UNIQUE,
 CHECK((prepaid_cp=0)=(payment IS NULL)),
 CHECK((picked_day IS NULL)=(extra_cp IS NULL)),
 CHECK((coalesce(extra_cp,0)=0)=(settlement IS NULL)),
 FOREIGN KEY(site_id,directory_version) REFERENCES geo_directory_revisions(site_id,version),
 FOREIGN KEY(character_id,visit) REFERENCES geo_movements(character_id,version)
) STRICT;
CREATE UNIQUE INDEX stable_open ON stable_boardings(character_id,mount) WHERE picked_day IS NULL;
CREATE TRIGGER stable_keep BEFORE DELETE ON stable_boardings BEGIN SELECT raise(ABORT,'Keep stable stays'); END;
CREATE TRIGGER stable_final BEFORE UPDATE ON stable_boardings WHEN OLD.picked_day IS NOT NULL BEGIN SELECT raise(ABORT,'Stay already settled'); END;

-- Each traveler selects at most one animal including the single-horse wagon.
CREATE TABLE stable_nights (
 id INTEGER PRIMARY KEY CHECK(id>0),
 character_id TEXT NOT NULL,
 departure INTEGER NOT NULL,
 night_ms INTEGER NOT NULL,
 mount TEXT NOT NULL,
 animal TEXT NOT NULL,
 source TEXT NOT NULL CHECK(source IN ('inn','gear','pack','wagon','missed')),
 paid_cp INTEGER NOT NULL CHECK(paid_cp>=0 AND (paid_cp=0 OR source='inn')),
 transaction_id TEXT UNIQUE,
 wagon_command TEXT UNIQUE,
 party TEXT NOT NULL CHECK(json_type(party)='array'),
 price INTEGER CHECK(price>0),
 marched INTEGER NOT NULL CHECK(marched IN (0,1)),
 tenths INTEGER CHECK(tenths BETWEEN 1 AND 10),
 deadline INTEGER NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('fed','open','asked','helped','rest')),
 helper TEXT REFERENCES characters(id),
 quantity INTEGER,
 gift TEXT,
 CHECK((paid_cp=0)=(transaction_id IS NULL)),
 CHECK((source='wagon')=(wagon_command IS NOT NULL)),
 CHECK((source='missed')=(state<>'fed')),
 UNIQUE(character_id,departure,night_ms),
 FOREIGN KEY(character_id,departure,night_ms) REFERENCES hospitality_nights(character_id,departure,night_ms)
) STRICT;
CREATE INDEX stable_deadlines ON stable_nights(deadline) WHERE state IN ('open','asked');
CREATE INDEX stable_previous ON stable_nights(character_id,mount,night_ms DESC);
-- Keep existing request IDs valid. Negative IDs address animal requests.
CREATE VIEW stable_requests AS
 SELECT id,character_id,departure,night_ms,party,price,marched,tenths,deadline,state,NULL animal,NULL mount FROM hospitality_needs
 UNION ALL
 SELECT -id,character_id,departure,night_ms,party,price,marched,tenths,deadline,state,animal,mount FROM stable_nights WHERE source='missed';
