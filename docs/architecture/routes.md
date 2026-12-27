# 08.9 · Routes, waterways and crossings

## Try it locally

Use fictional maps in this fork. Open **DM Home → Routes & crossings**, enter a printed hex such as F5 and choose **Open routes**. Or open a local map, select a subhex and choose **Routes** there or in **Edit map**.

1. Choose a subhex and **Road** or **River**. Existing drawn and workbook segments are available immediately. **Add route** lets you name a route and leave it unplaced. A road may be a trail, dirt, gravel or paved. A river can be marked navigable or impassable by boat. Leave either choice unknown when appropriate.
2. Select a named route for each existing segment or pick an adjacent subhex and choose **Add segment**. New segments join the selected route. Each segment is recorded at both ends. A route can cover multiple segments within its regional hex. Separate routes can represent changes of quality. Removing the route details leaves its lines available to scouting. Removing a segment erases both halves.
3. At a river, choose a **Bridge**, **Ford** or **Ferry** only when confirmed. One crossing can be recorded per three-mile subhex. A road and river sharing a cell do not create a crossing. Removing the last river segment or river exit removes the crossing. The eraser also clears local exits and incident segment assignments. Undo in Edit map restores them together.
4. **Save route draft** uses the same private map and revision as **Edit map**. Within the editor, **Apply to draft** is undoable and uses normal autosave. Review the changes in **Edit map → Review** before publishing. Only published maps supply the shared route network.

## Stopping at a border

When a single road or river segment reaches a border subhex, the map continues it to the nearest outward side. A bend that already runs back inland stays a bend. The extra line is visual only. It never adds a destination, travel link or crossing.

Select the border subhex and choose **Stop road here** or **Stop river here** to end the line within it. You can also enter `Stop` in the corresponding Inhabitants column. Explicit exits take precedence and clear a stop for that kind. Only a disclosed exit draws its direction for a player. A withheld exit looks like a stopped route.

## Connecting two maps

For a fictional connection from F5 to F4, choose **4.0** in F5, check **N exit**, select F4 and choose an arrival subhex on its southern edge, such as **4.8**. Save and publish F5. On F4, open **Routes**, select the incoming road and choose **Match return to F5**. Review and publish F4. The published connection now works in both directions. Neither side changes the other map.

- Only border cells offer exits. A corner can face either of two neighbors. Neighbors are computed from grid columns and half rows in the same region. Printed numbers can be offset across columns or separated by water.
- A direction can be saved alone. A neighbor can be known before the arrival subhex is known. Partial, mismatched or one-sided records remain unconfirmed. Removing either published exit ends the connection. Drafts retain the previous published connection until confirmed.
- Road and river exits are independent. A crossing, a route segment, an exit and a nearby site each have separate discovery rules. Named routes apply within their own regional hex. The crossing type is recorded independently of a road’s surface.

## What a character learns

In **Reveal discovery**, select characters and check individual features. **Scouted at the table** and **Resolve scouting** select ordinary local segments, confirmed crossings and exit directions by default. The DM can adjust the selection. **DM only** excludes a route’s assigned segments, an exit or a crossing from default scouting. Set each independently. Only explicitly checked secrets appear in a DM report.

An exit initially gives the direction. Check **Also reveal destination** to include its neighboring regional code in the dated report. This never discloses its arrival subhex, the neighboring map or a nearby settlement. The printed Damocles map remains available. Character presence still governs access to local maps. A report, route edit or map inspection never moves a PC, charges a toll or advances time. Step 09 will use confirmed geography for travel.

## Storage and checks

- [Shared geometry and validation](../../shared/routes.ts) keep route IDs and assignments inside the existing versioned map workspace. Each undirected link uses two printed coordinate strings in canonical order. [Migration 0056](../../worker/migrations/0056_routes.sql) adds read-only views for reciprocal segments, confirmed crossings, exits and exact two-way connections. Earlier drawings still work. No data conversion is necessary.
- [Worker validation](../../worker/routes.ts) checks the target against real neighbors at save and publication. [Map publication](../../worker/mapEditor.ts) snapshots the cell’s route details with its immutable sighting. [Knowledge](../../worker/knowledge.ts) restricts player responses to authorized descriptions and symbols. Historical scouting uses the frozen version. Route reports remain independent from the last ordinary report. A stale route report must be reopened before sending.
- [Route editor](../../src/components/RouteEditor.tsx), [discovery controls](../../src/components/RevealDiscovery.tsx) and [map artwork](../../src/components/LocalArt.tsx) share the same records. The editor loads on demand. The phone layout scrolls separately from the save controls.
- Run `npm.cmd run test:world` for the build, bundle budget, API and geometry tests and ten browser journeys. After building, `node scripts/integration/world-routes.mjs --screens` captures the DM dialog and player report in `.wrangler/world-routes/`. The [journey](../../scripts/integration/world-routes.mjs) checks a hidden paved road, a navigable river, a bridge, direction-only knowledge, a later destination grant, matching return and a restore.
- Before upgrading an earlier fork, verify a local backup and run `npm.cmd run d1:migrate:local`. Keep the schema manifest and backup verifier with the matching code. For rollback, stop map editing, preserve a fresh backup and restore the verified pre-0056 backup and matching build in an isolated copy. Earlier clients cannot safely edit route metadata or filter secret routes.
