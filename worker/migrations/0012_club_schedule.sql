-- Club games are independent from campaign scheduling in Player Character Manager.
CREATE TABLE club_games (
  id TEXT PRIMARY KEY,
  session_date TEXT NOT NULL,
  starting_time TEXT NOT NULL,
  rule_system TEXT NOT NULL,
  referee TEXT NOT NULL,
  venue TEXT NOT NULL DEFAULT '',
  max_players INTEGER NOT NULL CHECK (max_players > 0),
  created_by TEXT NOT NULL REFERENCES players(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE club_game_signups (
  game_id TEXT NOT NULL REFERENCES club_games(id) ON DELETE CASCADE,
  player_id TEXT NOT NULL REFERENCES players(id),
  signed_up_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  attended INTEGER NOT NULL DEFAULT 1 CHECK (attended IN (0, 1)),
  PRIMARY KEY (game_id, player_id)
);
CREATE INDEX club_games_date ON club_games(session_date, starting_time);
