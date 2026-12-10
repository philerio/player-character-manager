-- Membership and referee assignments are independent of campaign and site admin access.
ALTER TABLE players ADD COLUMN club_role TEXT NOT NULL DEFAULT 'player' CHECK (club_role IN ('recruit', 'player', 'officer'));
ALTER TABLE players ADD COLUMN is_referee INTEGER NOT NULL DEFAULT 0 CHECK (is_referee IN (0, 1));
-- Preserve existing campaign DMs' schedule access during the transition.
UPDATE players SET is_referee = 1 WHERE role = 'dm';
