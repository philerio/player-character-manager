-- Project maps that have been published, including drawings predating 08.9.
-- Count each complete internal segment once. Water and roads are distinct.
CREATE VIEW geo_route_segments AS
 WITH grid AS (
 SELECT cell_key,row_no,slot*2+abs(4-row_no) x FROM geo_grid
 ), adjacent AS (
 SELECT a.cell_key a,b.cell_key b,
 CASE WHEN b.row_no=a.row_no THEN 0 WHEN b.x>a.x THEN 1 ELSE 2 END dir
 FROM grid a JOIN grid b ON
 (a.row_no=b.row_no AND b.x=a.x+2) OR
 (b.row_no=a.row_no+1 AND abs(b.x-a.x)=1)
 ), kinds(kind,shift) AS (VALUES ('Road',0),('River',6))
 SELECT m.hex_id,adjacent.a AS start_key,adjacent.b AS end_key,kinds.kind,
 (SELECT value->>'id' FROM json_each(m.published,'$.network.routes') r
 WHERE r.value->>'kind'=kinds.kind AND EXISTS(
 SELECT 1 FROM json_each(r.value,'$.links') l WHERE l.value=min(a,b)||'/'||max(a,b))) AS route_id
 FROM geo_editor_maps m,adjacent,kinds
 WHERE m.published IS NOT NULL
 AND (json_extract(m.published,'$.cells."'||a||'".drawing') & (1 << (dir+shift)))<>0
 AND (json_extract(m.published,'$.cells."'||b||'".drawing') & (1 << (dir+shift+3)))<>0;

CREATE VIEW geo_route_crossings AS
 SELECT m.hex_id,c.value->>'at' cell_key,c.value->>'kind' kind,
 coalesce(c.value->>'secret',0) secret
 FROM geo_editor_maps m,json_each(m.published,'$.network.crossings') c;

CREATE VIEW geo_route_exits AS
 SELECT m.hex_id,x.value->>'at' cell_key,x.value->>'kind' kind,
 x.value->>'direction' direction,x.value->>'toHexId' target_hex,x.value->>'toKey' target_key,
 coalesce(x.value->>'secret',0) secret
 FROM geo_editor_maps m,json_each(m.published,'$.network.exits') x;

-- A one-sided or imprecise exit is a lead. Require an exact return
-- on the other published map before offering a connection in either direction.
CREATE VIEW geo_route_connections AS
 SELECT a.* FROM geo_route_exits a JOIN geo_route_exits b
 ON a.kind=b.kind AND a.target_hex=b.hex_id AND a.target_key=b.cell_key
 AND b.target_hex=a.hex_id AND b.target_key=a.cell_key
 AND b.direction=CASE a.direction WHEN 'N' THEN 'S' WHEN 'S' THEN 'N'
 WHEN 'NE' THEN 'SW' WHEN 'SW' THEN 'NE' WHEN 'NW' THEN 'SE' WHEN 'SE' THEN 'NW' END;
