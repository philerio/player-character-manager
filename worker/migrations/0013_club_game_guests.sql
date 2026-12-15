-- Guest attendees are recorded per game without creating member accounts.
CREATE TABLE club_game_guests (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES club_games(id) ON DELETE CASCADE,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  attended INTEGER NOT NULL DEFAULT 1 CHECK (attended IN (0, 1)),
  added_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX club_game_guests_game ON club_game_guests(game_id);
