-- A departure reserves its character until the next movement. The
-- existing movement trigger only admits an exact arrival or DM placement.
-- A historical trip and its closure are derived from immutable records.
CREATE VIEW geo_journeys AS
 SELECT d.character_id, d.version AS departure, d.saved_ms AS started_ms,
        o.hex_id AS origin_hex, o.cell_key AS origin_cell, o.site_id AS origin_site,
        d.hex_id AS destination_hex, d.cell_key AS destination_cell, d.site_id AS destination_site,
        n.version AS closed_by, n.saved_ms AS ended_ms,
        CASE WHEN n.operation='arrive' THEN 'arrived'
             WHEN n.operation='place' THEN 'superseded' ELSE 'travelling' END AS status
 FROM geo_movements d
 JOIN geo_movements o ON o.character_id=d.character_id AND o.version=d.version-1
 LEFT JOIN geo_movements n ON n.character_id=d.character_id AND n.version=d.version+1
 WHERE d.operation='depart';
CREATE VIEW geo_travel_reservations AS
 SELECT character_id, version AS departure FROM geo_latest WHERE operation='depart';

-- Corrections at the same position revise dates without creating a second
-- visit, resetting discoveries or closing a conversation.
CREATE TABLE geo_tabletop (
 character_id TEXT NOT NULL,
 visit INTEGER NOT NULL,
 revision INTEGER NOT NULL CHECK(revision>0),
 actor_id TEXT NOT NULL REFERENCES players(id),
 command_id TEXT NOT NULL,
 arrived TEXT NOT NULL CHECK(date(arrived,'+0 days') IS arrived),
 available TEXT NOT NULL CHECK(date(available,'+0 days') IS available AND available>=arrived),
 release_ms INTEGER NOT NULL,
 release_label TEXT NOT NULL CHECK(length(release_label)>0),
 note TEXT NOT NULL CHECK(length(note)<=1000),
 saved_ms INTEGER NOT NULL,
 PRIMARY KEY(character_id,visit,revision),
 UNIQUE(actor_id,command_id,character_id),
 FOREIGN KEY(character_id,visit) REFERENCES geo_movements(character_id,version),
 FOREIGN KEY(actor_id,command_id) REFERENCES command_receipts(actor_id,mutation_id)
) STRICT;
CREATE VIEW geo_current_tabletop AS
 SELECT t.* FROM geo_tabletop t
 JOIN geo_presence p ON p.character_id=t.character_id AND p.version=t.visit
 WHERE t.revision=(SELECT max(revision) FROM geo_tabletop r
   WHERE r.character_id=t.character_id AND r.visit=t.visit);
CREATE TRIGGER geo_tabletop_check BEFORE INSERT ON geo_tabletop WHEN
 NEW.revision<>coalesce((SELECT max(revision) FROM geo_tabletop
  WHERE character_id=NEW.character_id AND visit=NEW.visit),0)+1
 OR NOT EXISTS(SELECT 1 FROM geo_presence p JOIN characters c ON c.id=p.character_id AND c.active=1
  JOIN players o ON o.id=c.player_id AND o.active=1 AND o.role='player'
  JOIN players a ON a.id=NEW.actor_id AND a.active=1 AND a.role='dm'
  JOIN command_receipts r ON r.actor_id=a.id AND r.mutation_id=NEW.command_id AND r.action='world.tabletop'
  WHERE p.character_id=NEW.character_id AND p.version=NEW.visit)
 BEGIN SELECT raise(ABORT,'Stale tabletop placement'); END;
CREATE TRIGGER geo_tabletop_fixed BEFORE UPDATE ON geo_tabletop BEGIN SELECT raise(ABORT,'Keep tabletop history'); END;
CREATE TRIGGER geo_tabletop_keep BEFORE DELETE ON geo_tabletop BEGIN SELECT raise(ABORT,'Keep tabletop history'); END;
