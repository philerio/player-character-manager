-- One public account of the ending. Older "end" lines remain readable.
CREATE TABLE adventure_endings (
  opening INTEGER PRIMARY KEY REFERENCES adventure_scenes(id),
  line INTEGER NOT NULL UNIQUE REFERENCES adventure_lines(id),
  data TEXT NOT NULL CHECK(json_valid(data) AND json_type(data)='object'
    AND json_type(data,'$.date') IS 'text' AND date(json_extract(data,'$.date'),'+0 days') IS json_extract(data,'$.date')
    AND json_type(data,'$.xp') IS 'integer' AND json_extract(data,'$.xp')>=0
    AND json_type(data,'$.days') IS 'integer' AND json_extract(data,'$.days')>=0
    AND json_type(data,'$.coins') IS 'object' AND json_type(data,'$.treasure') IS 'text'),
  release_ms INTEGER NOT NULL
) STRICT;
CREATE TRIGGER adventure_ending_check BEFORE INSERT ON adventure_endings WHEN
  NOT EXISTS(SELECT 1 FROM adventure_lines m WHERE m.id=NEW.line AND m.opening=NEW.opening AND m.kind='end')
  OR EXISTS(SELECT 1 FROM adventure_cast c LEFT JOIN notice_owners o USING(character_id,player_id)
    WHERE c.opening=NEW.opening AND o.character_id IS NULL)
  BEGIN SELECT raise(ABORT,'Adventure ending constraint'); END;
CREATE TRIGGER adventure_ending_fixed BEFORE UPDATE ON adventure_endings BEGIN SELECT raise(ABORT,'Keep adventure ending'); END;
CREATE TRIGGER adventure_ending_keep BEFORE DELETE ON adventure_endings BEGIN SELECT raise(ABORT,'Keep adventure ending'); END;

-- Remember the last visit at the moment of release. A later placement or a new
-- adventure supersedes the return, even if the character ends up back here.
CREATE TABLE adventure_returns (
  opening INTEGER NOT NULL,
  character_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK(version>=0),
  session_revision INTEGER NOT NULL CHECK(session_revision>=0),
  PRIMARY KEY(opening,character_id),
  FOREIGN KEY(opening,character_id) REFERENCES adventure_cast(opening,character_id),
  FOREIGN KEY(opening) REFERENCES adventure_endings(opening)
) STRICT;
CREATE INDEX adventure_return_pc ON adventure_returns(character_id,opening);
CREATE TRIGGER adventure_return_record AFTER INSERT ON adventure_endings BEGIN
  INSERT INTO adventure_returns(opening,character_id,version,session_revision)
  SELECT NEW.opening,c.character_id,coalesce(m.version,0),coalesce(t.revision,0)
   FROM adventure_cast c LEFT JOIN geo_latest m USING(character_id)
   LEFT JOIN geo_current_tabletop t USING(character_id) WHERE c.opening=NEW.opening;
END;
CREATE TRIGGER adventure_return_fixed BEFORE UPDATE ON adventure_returns BEGIN SELECT raise(ABORT,'Keep adventure return'); END;
CREATE TRIGGER adventure_return_keep BEFORE DELETE ON adventure_returns BEGIN SELECT raise(ABORT,'Keep adventure return'); END;
CREATE VIEW adventure_current_returns AS
  SELECT r.*,m.saved_ms,e.release_ms,json_extract(e.data,'$.date') available,json_extract(e.data,'$.label') release_label
  FROM adventure_returns r JOIN adventure_endings e USING(opening) JOIN adventure_lines m ON m.id=e.line
  WHERE r.version=coalesce((SELECT max(version) FROM geo_movements g WHERE g.character_id=r.character_id),0)
    AND r.session_revision=coalesce((SELECT revision FROM geo_current_tabletop t WHERE t.character_id=r.character_id),0)
    AND NOT EXISTS(SELECT 1 FROM adventure_cast c WHERE c.character_id=r.character_id AND c.opening>r.opening);
CREATE VIEW adventure_availability AS
  SELECT character_id,release_ms,available,release_label,saved_ms FROM geo_current_tabletop
  UNION ALL SELECT character_id,release_ms,available,release_label,saved_ms FROM adventure_current_returns;
