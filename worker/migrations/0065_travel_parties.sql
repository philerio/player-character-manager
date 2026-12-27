-- Membership authorizes a leader to start a walk. Invitations alone never do.
CREATE TABLE geo_party_groups (
 id TEXT PRIMARY KEY,
 leader TEXT NOT NULL REFERENCES characters(id),
 revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>0)
) STRICT;
CREATE TABLE geo_party_members (
 character_id TEXT PRIMARY KEY REFERENCES characters(id),
 party_id TEXT NOT NULL REFERENCES geo_party_groups(id) ON DELETE CASCADE,
 token TEXT NOT NULL UNIQUE,
 joined_ms INTEGER NOT NULL
) STRICT;
CREATE INDEX geo_party_roster ON geo_party_members(party_id,joined_ms,character_id);
CREATE TABLE geo_party_invites (
 id TEXT PRIMARY KEY,
 party_id TEXT NOT NULL REFERENCES geo_party_groups(id) ON DELETE CASCADE,
 character_id TEXT NOT NULL REFERENCES characters(id),
 UNIQUE(party_id,character_id)
) STRICT;
CREATE INDEX geo_party_address ON geo_party_invites(character_id);
CREATE TRIGGER geo_party_join AFTER INSERT ON geo_party_members BEGIN
 UPDATE geo_party_groups SET revision=revision+1 WHERE id=NEW.party_id;
 DELETE FROM geo_party_invites WHERE character_id=NEW.character_id;
END;
-- A departing leader hands command to the longest-standing companion.
CREATE TRIGGER geo_party_leave AFTER DELETE ON geo_party_members BEGIN
 DELETE FROM geo_party_groups WHERE id=OLD.party_id AND NOT EXISTS(
  SELECT 1 FROM geo_party_members WHERE party_id=OLD.party_id);
 DELETE FROM geo_party_invites WHERE party_id=OLD.party_id AND EXISTS(
  SELECT 1 FROM geo_party_groups WHERE id=OLD.party_id AND leader=OLD.character_id);
 UPDATE geo_party_groups SET revision=revision+1,leader=CASE WHEN leader=OLD.character_id
  THEN (SELECT character_id FROM geo_party_members WHERE party_id=OLD.party_id ORDER BY joined_ms,character_id LIMIT 1)
  ELSE leader END WHERE id=OLD.party_id;
END;
CREATE TRIGGER geo_party_owner AFTER UPDATE OF active,player_id ON characters
 WHEN NEW.active<>1 OR NEW.player_id<>OLD.player_id BEGIN
 DELETE FROM geo_party_invites WHERE character_id=NEW.id;
 DELETE FROM geo_party_members WHERE character_id=NEW.id;
END;
CREATE TRIGGER geo_party_login AFTER UPDATE OF active,role ON players
 WHEN NEW.active<>1 OR NEW.role<>'player' BEGIN
 DELETE FROM geo_party_invites WHERE character_id IN (SELECT id FROM characters WHERE player_id=NEW.id);
 DELETE FROM geo_party_members WHERE character_id IN (SELECT id FROM characters WHERE player_id=NEW.id);
END;
CREATE TRIGGER geo_party_correction AFTER INSERT ON geo_movements
 WHEN NEW.operation='place' AND EXISTS(SELECT 1 FROM geo_movements WHERE character_id=NEW.character_id AND version=NEW.version-1 AND operation='depart') BEGIN
 DELETE FROM geo_party_members WHERE character_id=NEW.character_id;
END;

-- Squads are reserved by their own PC, independently of any party or stop.
CREATE TABLE geo_party_squads (
 character_id TEXT PRIMARY KEY REFERENCES characters(id),
 token TEXT NOT NULL UNIQUE,
 data TEXT NOT NULL CHECK(json_valid(data) AND json_type(data,'$.allocations') IS 'array' AND json_array_length(data,'$.allocations')>0)
) STRICT;
CREATE TRIGGER geo_party_deploy AFTER INSERT ON geo_party_squads BEGIN
 INSERT INTO campaign_clocks(character_id,revision) VALUES(NEW.character_id,1)
 ON CONFLICT(character_id) DO UPDATE SET revision=revision+1;
END;
CREATE TRIGGER geo_party_release AFTER DELETE ON geo_party_squads BEGIN
 UPDATE campaign_clocks SET revision=revision+1 WHERE character_id=OLD.character_id;
END;
CREATE TRIGGER geo_party_fixed BEFORE UPDATE ON geo_party_squads BEGIN SELECT raise(ABORT,'Replace the squad assignment'); END;
-- This record survives a split and identifies who ordered the original march.
CREATE TABLE geo_party_legs (
 character_id TEXT NOT NULL,
 departure INTEGER NOT NULL,
 leg_id TEXT NOT NULL,
 party_id TEXT,
 leader TEXT NOT NULL REFERENCES characters(id),
 actor_id TEXT NOT NULL REFERENCES players(id),
 data TEXT NOT NULL CHECK(json_valid(data) AND json_type(data,'$.allocations') IS 'array'),
 PRIMARY KEY(character_id,departure),
 FOREIGN KEY(character_id,departure) REFERENCES geo_walks(character_id,departure)
) STRICT;
CREATE INDEX geo_party_leg ON geo_party_legs(leg_id);
CREATE TRIGGER geo_party_history BEFORE UPDATE ON geo_party_legs BEGIN SELECT raise(ABORT,'Keep travel history'); END;
CREATE TRIGGER geo_party_keep BEFORE DELETE ON geo_party_legs BEGIN SELECT raise(ABORT,'Keep travel history'); END;
