-- The correspondence address stays public only to its existing contacts.
-- This optional sheet data is read solely for DM service assignments and chats.
ALTER TABLE npc_sources ADD COLUMN assignment TEXT
 CHECK(assignment IS NULL OR (json_valid(assignment) AND json_type(assignment)='object'));
CREATE INDEX npc_service_hex ON npc_sources(json_extract(assignment,'$.hexId'),dm_id)
 WHERE missing=0 AND assignment IS NOT NULL;

-- Use saved services across the entire hex, including unmarked settlements.
-- Keep suggestions separate from the editable directory and visitor views.
CREATE VIEW npc_service_choices AS
SELECT a.dm_id,a.npc_id,n.name,a.assignment,s.id site_id,s.name place,s.hex_id,
 r.version,e.value->>'id' service_id,e.value->>'type' service,
 e.value->>'npcId' manual,json_type(e.value,'$.profile') IS NOT NULL customized
FROM npc_sources a JOIN mail_npcs n ON n.id=a.npc_id AND n.active=1
JOIN geo_sites s ON s.hex_id=json_extract(a.assignment,'$.hexId')
JOIN geo_directory_revisions r ON r.site_id=s.id AND r.version=(
 SELECT max(v.version) FROM geo_directory_revisions v WHERE v.site_id=s.id)
JOIN json_each(r.details,'$.panorama.entries') e
WHERE a.missing=0 AND a.assignment IS NOT NULL AND s.kind<>'counter'
 AND e.value->>'type' NOT IN ('Rumor','Person','Landmark')
 AND (coalesce(a.assignment->>'place','')='' OR
      s.name=(a.assignment->>'place') COLLATE NOCASE OR s.cell_key=a.assignment->>'place')
 AND (e.value->>'type'=a.assignment->>'service' OR
      trim(e.value->>'name')=(a.assignment->>'service') COLLATE NOCASE);

-- Both directions must be unambiguous. A saved link or handwritten profile wins.
CREATE VIEW npc_service_matches AS
SELECT c.* FROM npc_service_choices c
WHERE c.manual IS NULL AND c.customized=0
AND NOT EXISTS (SELECT 1 FROM npc_service_choices x
 WHERE x.hex_id=c.hex_id AND x.dm_id=c.dm_id AND x.npc_id=c.npc_id
 AND (x.site_id<>c.site_id OR x.service_id<>c.service_id))
AND NOT EXISTS (SELECT 1 FROM npc_service_choices x
 WHERE x.hex_id=c.hex_id AND x.dm_id=c.dm_id AND x.site_id=c.site_id
 AND x.service_id=c.service_id AND x.npc_id<>c.npc_id);

-- Pin the speaker on first contact. Later edits can update that person's bio
-- but cannot silently swap a different proprietor into an existing discussion.
CREATE TABLE npc_chat_links(
 first_line INTEGER NOT NULL REFERENCES geo_dialogue_lines(id),
 dm_id TEXT NOT NULL REFERENCES players(id),
 npc_id TEXT NOT NULL REFERENCES npc_sources(npc_id),
 PRIMARY KEY(first_line,dm_id)
) STRICT;
CREATE TRIGGER npc_chat_link AFTER INSERT ON geo_dialogue_lines
WHEN NEW.revision=1 AND EXISTS(SELECT 1 FROM npc_sources WHERE assignment IS NOT NULL AND missing=0)
BEGIN
 INSERT INTO npc_chat_links(first_line,dm_id,npc_id)
 SELECT NEW.id,m.dm_id,m.npc_id FROM npc_service_matches m
 WHERE m.site_id=NEW.site_id AND m.version=NEW.directory_version AND m.service_id=NEW.service_id;
END;
