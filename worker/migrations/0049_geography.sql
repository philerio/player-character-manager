-- One campaign per D1 binding. The persistent namespace survives a campaign
-- rename or backup restore. All other IDs are scoped to that database.
CREATE TABLE geo_campaign (
 singleton INTEGER PRIMARY KEY CHECK(singleton=1),
 id TEXT NOT NULL UNIQUE CHECK(length(id)>0)
) STRICT;
INSERT INTO geo_campaign VALUES(1,lower(hex(randomblob(16))));
CREATE TABLE geo_worlds (
 id TEXT PRIMARY KEY CHECK(length(id)>0),
 campaign_id TEXT NOT NULL REFERENCES geo_campaign(id),
 name TEXT NOT NULL CHECK(length(trim(name))>0)
) STRICT;
CREATE TABLE geo_regions (
 id TEXT PRIMARY KEY CHECK(length(id)>0),
 world_id TEXT NOT NULL REFERENCES geo_worlds(id),
 name TEXT NOT NULL CHECK(length(trim(name))>0)
) STRICT;
-- Printed labels and positions are attributes, never the join between maps.
-- Position is a zero-based column and a northing in half-row increments.
CREATE TABLE geo_hexes (
 id TEXT PRIMARY KEY CHECK(length(id)>0),
 region_id TEXT NOT NULL REFERENCES geo_regions(id),
 code TEXT NOT NULL CHECK(length(code) BETWEEN 2 AND 12 AND
   rtrim(code,'0123456789') GLOB '[A-Z]*' AND
   rtrim(code,'0123456789') NOT GLOB '*[^A-Z]*' AND
   substr(code,length(rtrim(code,'0123456789'))+1,1) BETWEEN '1' AND '9'),
 grid_col INTEGER NOT NULL CHECK(grid_col>=0),
 half_row INTEGER NOT NULL CHECK(half_row>=0),
 UNIQUE(region_id,code), UNIQUE(region_id,grid_col,half_row)
) STRICT;
CREATE TABLE geo_local_maps (
 hex_id TEXT PRIMARY KEY REFERENCES geo_hexes(id),
 miles_per_cell INTEGER NOT NULL DEFAULT 3 CHECK(miles_per_cell=3)
) STRICT;
-- Grid slots count from the left edge of each row. Cell keys use the
-- printed column.row convention. Keep the 61 positions shared across maps.
CREATE VIEW geo_grid AS
 SELECT CAST(r.key AS INTEGER) AS row_no, CAST(s.value AS INTEGER) AS slot,
  (s.value+json_extract('[2,1,1,0,0,0,1,1,2]','$['||r.key||']'))||'.'||r.key AS cell_key
 FROM json_each('[5,6,7,8,9,8,7,6,5]') r
 CROSS JOIN json_each('[0,1,2,3,4,5,6,7,8]') s WHERE s.value<r.value;
CREATE TABLE geo_cells (
 hex_id TEXT NOT NULL REFERENCES geo_local_maps(hex_id),
 cell_key TEXT NOT NULL,
 PRIMARY KEY(hex_id,cell_key)
) STRICT;
CREATE TRIGGER geo_cell_check BEFORE INSERT ON geo_cells
 WHEN NOT EXISTS(SELECT 1 FROM geo_grid WHERE cell_key=NEW.cell_key)
 BEGIN SELECT raise(ABORT,'Invalid local coordinate'); END;
CREATE TRIGGER geo_cell_fixed BEFORE UPDATE ON geo_cells
 BEGIN SELECT raise(ABORT,'Keep local coordinates'); END;
CREATE TRIGGER geo_cell_keep BEFORE DELETE ON geo_cells
 BEGIN SELECT raise(ABORT,'Keep local coordinates'); END;
CREATE TRIGGER geo_init_cells AFTER INSERT ON geo_local_maps
 BEGIN INSERT INTO geo_cells(hex_id,cell_key) SELECT NEW.hex_id,cell_key FROM geo_grid; END;

-- A site can be known to the referee before its exact cell is assigned.
CREATE TABLE geo_sites (
 id TEXT PRIMARY KEY CHECK(length(id)>0),
 hex_id TEXT NOT NULL REFERENCES geo_hexes(id),
 cell_key TEXT,
 kind TEXT NOT NULL CHECK(length(trim(kind))>0),
 name TEXT NOT NULL CHECK(length(trim(name))>0),
 UNIQUE(hex_id,id),
 FOREIGN KEY(hex_id,cell_key) REFERENCES geo_cells(hex_id,cell_key)
) STRICT;
-- Only the shared printed caption is served from this layer.
-- A private edit to a site never changes what a character can see.
CREATE TABLE geo_printed_labels (
 hex_id TEXT PRIMARY KEY REFERENCES geo_hexes(id),
 site_id TEXT NOT NULL UNIQUE,
 caption TEXT NOT NULL CHECK(length(trim(caption))>0),
 FOREIGN KEY(hex_id,site_id) REFERENCES geo_sites(hex_id,id)
) STRICT;
INSERT INTO geo_worlds SELECT 'eordeweard',id,'Eordeweard' FROM geo_campaign;
INSERT INTO geo_regions VALUES('damocles','eordeweard','Kingdom of Damocles');
-- Initial public plate. Preserve water gaps and island labels exactly.
-- Expand one compact range list within D1's compound SELECT limit.
WITH RECURSIVE spans(letter,col,origin,n,stop) AS (
 SELECT value->>0,value->>1,value->>2,value->>3,value->>4 FROM json_each('[
  ["A",0,41,1,3],
  ["B",1,26,1,2],
  ["B",1,26,8,10],
  ["C",2,25,1,3],
  ["C",2,25,9,12],
  ["D",3,24,1,5],
  ["D",3,24,8,14],
  ["E",4,23,1,5],
  ["E",4,23,10,15],
  ["F",5,24,1,5],
  ["F",5,24,9,15],
  ["G",6,23,1,16],
  ["H",7,24,1,15],
  ["I",8,23,1,14],
  ["J",9,24,1,12],
  ["K",10,23,1,14],
  ["K",10,23,16,16],
  ["L",11,22,1,17],
  ["M",12,21,1,17],
  ["N",13,18,1,14],
  ["N",13,18,21,23],
  ["O",14,17,1,15],
  ["O",14,17,22,24],
  ["P",15,18,1,13],
  ["P",15,18,22,23],
  ["Q",16,17,1,14],
  ["Q",16,17,22,24],
  ["R",17,16,1,13],
  ["R",17,16,22,25],
  ["S",18,15,1,14],
  ["S",18,15,23,26],
  ["T",19,16,1,18],
  ["T",19,16,24,25],
  ["U",20,17,1,17],
  ["U",20,17,24,25],
  ["V",21,14,1,18],
  ["V",21,14,24,26],
  ["W",22,15,1,16],
  ["X",23,16,1,15],
  ["Y",24,11,1,18],
  ["Z",25,12,1,17],
  ["AA",26,11,1,20],
  ["AB",27,10,1,20]
 ]')
 UNION ALL SELECT letter,col,origin,n+1,stop FROM spans WHERE n<stop)
INSERT INTO geo_hexes(id,region_id,code,grid_col,half_row)
 SELECT 'damocles/'||letter||n,'damocles',letter||n,col,origin+2*(n-1) FROM spans;
INSERT INTO geo_sites(id,hex_id,kind,name)
 SELECT 'printed/'||key,'damocles/'||key,'settlement',value
 FROM json_each('{
  "A2": "Varum",
  "B1": "Porcity",
  "C3": "Axminster",
  "D8": "Shipton",
  "D12": "Portsmouth",
  "D14": "Landercost",
  "F1": "Seameet",
  "G4": "Calvrey",
  "G9": "Bridport",
  "G13": "Ancaster Field",
  "G16": "Port Swansea",
  "I5": "Damocles",
  "I9": "Ryechester",
  "J2": "Helmfirth",
  "K9": "Kingswatch",
  "K11": "Millford",
  "K16": "Wandermere",
  "L14": "Hillford",
  "M2": "Edinshire",
  "M8": "Applevale",
  "M11": "Runswick",
  "N5": "Stonebridge",
  "N7": "Shepshed",
  "O8": "Saker Keep",
  "P2": "Wrensvale",
  "P6": "Lakeshore",
  "Q14": "Havanstead",
  "R1": "Everwinter",
  "R11": "Poacher’s Crest",
  "S3": "Wolfpine",
  "T18": "Ironhaven",
  "U11": "Winbrook",
  "X11": "Swordbreak Keep",
  "Y4": "Northpass",
  "Y6": "Roselake",
  "Z17": "Stauple",
  "AA6": "Roses",
  "AA10": "Beryll",
  "AA14": "Charm",
  "AB3": "Winterfell"
}');
INSERT INTO geo_printed_labels SELECT hex_id,id,name FROM geo_sites;

-- Territorial control is a separate, removable link. Only unambiguous
-- assignments in the original single-region campaign are eligible for backfill.
CREATE TABLE geo_territories (
 territory_id TEXT PRIMARY KEY REFERENCES territories(id) ON DELETE CASCADE,
 hex_id TEXT NOT NULL REFERENCES geo_local_maps(hex_id)
) STRICT;
CREATE INDEX geo_controllers ON geo_territories(hex_id);
CREATE VIEW geo_candidates AS
 SELECT t.id AS territory_id,min(h.id) AS hex_id
 FROM territories t JOIN geo_hexes h ON h.code=upper(trim(json_extract(t.data,'$.hexNumber')))
 WHERE t.active=1 AND NOT EXISTS(SELECT 1 FROM geo_territories l WHERE l.territory_id=t.id)
 GROUP BY t.id HAVING count(*)=1;
INSERT INTO geo_local_maps(hex_id)
 SELECT hex_id FROM geo_candidates GROUP BY hex_id HAVING count(*)=1;
INSERT INTO geo_territories
 SELECT c.territory_id,c.hex_id FROM geo_candidates c JOIN geo_local_maps m ON m.hex_id=c.hex_id;

-- The legacy normalized key for e.g. 2.0 is 2. Match only legal whole
-- keys or one-digit pairs. An unmapped or ambiguous target stays NULL.
CREATE VIEW geo_legacy_records AS
 SELECT r.kind,r.id AS record_id,r.territory_id,t.hex_id,c.cell_key
 FROM records r LEFT JOIN geo_territories t ON t.territory_id=r.territory_id
 LEFT JOIN geo_cells c ON c.hex_id=t.hex_id AND r.kind IN ('hex','scouting')
  AND (c.cell_key=trim(json_extract(r.data,'$.hexNumber')) OR
       c.cell_key=trim(json_extract(r.data,'$.hexNumber'))||'.0')
  AND (r.kind<>'hex' OR r.hex_key=c.cell_key OR r.hex_key||'.0'=c.cell_key)
 WHERE r.kind IN ('hex','scouting','custom');
