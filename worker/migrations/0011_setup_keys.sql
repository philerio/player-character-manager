-- Member setup keys are stored only as hashes and are consumed by one registration.
CREATE TABLE member_setup_keys (
  id TEXT PRIMARY KEY,
  key_hash TEXT NOT NULL UNIQUE,
  key_hint TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES players(id),
  used_at TEXT,
  used_by TEXT REFERENCES players(id),
  revoked_at TEXT
);
CREATE INDEX member_setup_keys_active ON member_setup_keys(expires_at, used_at, revoked_at);
