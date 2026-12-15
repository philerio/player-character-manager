-- Reusable guest keys are private credentials, stored as hashes and bound on first use.
CREATE TABLE guest_access_keys (
  id TEXT PRIMARY KEY,
  key_hash TEXT NOT NULL UNIQUE,
  key_hint TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT,
  created_by TEXT NOT NULL REFERENCES players(id),
  revoked_at TEXT,
  first_name TEXT,
  last_name TEXT,
  CHECK ((first_name IS NULL AND last_name IS NULL) OR (first_name IS NOT NULL AND last_name IS NOT NULL))
);
ALTER TABLE club_game_guests ADD COLUMN guest_key_id TEXT REFERENCES guest_access_keys(id);
CREATE UNIQUE INDEX club_game_guest_key_once ON club_game_guests(game_id, guest_key_id) WHERE guest_key_id IS NOT NULL;
-- Bind a guest's name in the same statement that records their first successful sign-up.
CREATE TRIGGER club_game_guest_bind_name AFTER INSERT ON club_game_guests
WHEN NEW.guest_key_id IS NOT NULL
BEGIN
  UPDATE guest_access_keys SET first_name=COALESCE(first_name, NEW.first_name), last_name=COALESCE(last_name, NEW.last_name) WHERE id=NEW.guest_key_id;
END;
