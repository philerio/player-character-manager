-- Site administration is independent of the existing campaign dm/player role.
-- Existing and new accounts receive no site administration privileges by default.
ALTER TABLE players ADD COLUMN site_admin INTEGER NOT NULL DEFAULT 0 CHECK (site_admin IN (0, 1));
