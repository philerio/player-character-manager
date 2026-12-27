# 08.7 · DM map editor and workbook import

[Step 08](../step-08.md) · [Local viewer](local-viewer.md) · [Visibility](character-knowledge.md) · [Access tests](map-access-testing.md)

## Browsing the maps

[Assistant API edits](campaign-bot-world.md) use the same local map draft and validation. Each successful change sends the paired DM an **AI Assistant edited map draft** Inbox notice. Open **Review & publish** to compare the current draft with the published map. Only the DM can publish it or reveal discoveries.

Before the first publication, **Open local map** shows the DM the saved draft’s terrain, paths, fields and named landmarks with a **DM draft** label. **Edit map** opens the full draft. The draft shortcut opens the editor directly. Players never receive this preview. Once a map is published, the viewer shows the published version and subsequent draft changes stay in the editor.

In World, scroll over the artwork or pinch to zoom. Pan by dragging. The Damocles terrain view reuses the local art, with public terrain, roads and rivers traced from the regional plate. **Printed map** restores the original image. Both share logical coordinates and camera state. Local edits never change this public artwork. DMs can open a prepared map or draft directly, search for a hex from World, or select the same regional cell twice. The shortcut list is DM-only and contains no map payload. Browsing never moves a PC.

## Make a map by hand

Sign in as DM. In **World**, find a regional hex, choose **Open local map**, then **Edit map**. Exit the read-only M4 example first if it is open. A new local map starts with 61 blank, three-mile subhexes. An existing map starts with its current details. All DMs share one private draft per regional hex.

1. Choose a terrain picture and tap cells to paint. **Forest** and **Pine forest** each have four variations. **Fill unpainted cells** leaves existing terrain in place. **Fields** toggles cultivation. **Eraser** removes the whole cell including private notes and imported details, landmarks, fields and paths. It clears matching road and river ends in neighboring cells. One **Undo** restores the entire edit. The tracing guide is a separate layer.
2. Choose **Road** or **River**. Tap a starting cell and a series of neighboring cells. Retrace a segment to remove it, or tap the last cell to end the line. Drag to pan. Use the existing controls to zoom or fit the map.
3. Choose **Select** and tap a cell, or use the coordinate selector. Set a landmark, description and optional activity. **Move symbol** transfers the icon to a free cell and leaves descriptions at their original positions. The destination starts private. Check both cells during review.
4. Check **Observable at this position** only when someone with sight of this cell should see its details. An exact position gives sight of that cell alone. The DM can grant sight for a regional visit. DM notes, proposals and workbook details stay private.
5. Edits autosave after a short pause. **Save draft** saves immediately. Wait for **Draft saved** before closing the app. Undo and redo apply within this editing session. **Discard** asks for confirmation and leaves the published map in place.
6. In **Preview**, search for a PC or player. The preview uses a snapshot of that character’s actual location, sight, dated observations, reports and opened scouting markers. Use **Refresh preview** if the character moves. A traveler or distant PC has no local view. Previewing records no journey or observation.
7. Open **Review & publish** and compare with the published map. Select any change to return to that cell. Only **Publish** applies the saved draft. A PC with sight can observe the new details. A distant PC retains their last report. Publication sends no letters, changes no wallet and grants no territory authority.

## Optional imports

**08.7c · Spreadsheet-driven map creation.** In **Edit map → Import** choose **Download Inhabitants Template**. The [workbook](../../public/Inhabitants.xlsx) includes 61 text coordinates in map order. Fill **Inhabitants**, using **Instructions** and **Locations** for guidance. To try a complete map, copy the 61 data rows from **Example** to **Inhabitants** and the data rows from **Population Example** to **Population** in a fresh copy. The importer ignores the examples. The [Campaign Bot guide](../Inhabitants-for-Grok-Bot.md) is available beside the workbook download.

On the DM map, select a subhex to see a card for each site. The pencil opens that specific site in the editor. Its Reveal button selects only that site for review. Each group links by subhex and site name. Population column F records the group's reaction independently of its count and type. A Monster Community or Monster Nest cannot be taxable. In a shared subhex, link taxable residents to a separate named site. Use Druid Circle for an organized order.

Use X for the actual dungeon's private contents, Y for incidental wildlife and Sites column F for the private notes of an extra location. The DM reads these through the editor. Player observations, discoveries and the downloadable map kit omit those notes. The importer can offer to replace an unnamed, unlinked and undocumented dungeon with a single nest or monster community on reimport. Review the proposed change before applying it.

The preview lists farmland by subhex. A new full farm starts with eight fields split between cereal (60%), cotton (10%) and pasture (30%). The player or DM can change the allocation under **Improvements and crops → Change crop mix**. Reimporting the map preserves the saved plan.

Use fictional examples in this fork. Neither an AI service nor a file is required. **Import** accepts an Excel workbook, an image or both. The browser parses the workbook when selected. Check the summary before applying the rows to the current draft.

- Export the Inhabitants tab as `.xlsx` up to 5 MB. The reader prefers a sheet named Inhabitants and otherwise uses the first sheet. Include **Hex** and **Terrain**. Keep values within the first 1,024 rows and 64 columns. Formatting below the data can remain. Integer addresses such as 2 mean 2.0.
- The importer checks the complete set of legal addresses. Invalid addresses are listed and skipped. Neither copy of a duplicate is used. Missing rows, duplicates, unknown terrain and unfamiliar proposed site types are flagged until corrected or explicitly accepted. Use **Go to** to inspect the next flagged cell. Manually built maps can be partial.
- Alongside Hex and Terrain, the eleven-column layout supports Inhabitants, Dungeon?, Settlement?, Settlement Name, Settlement Inhabitants?, Potential Hostile Encounter Population, Hex Population Values, Reaction and DM Only Information. Raw rows stay private. The importer copies Inhabitants into the editable scouting field and recognized settlement types and names into the draft. Review these player-facing values before publication. The reader skips extra tabs such as Unique Monsters. Unknown types, ruined sites and conflicting suggestions require DM review. A reference to a city inside a ruin description does not identify an active city.
- For simple totals use H for hostile encounters, I for all residents including tax-exempt communities, and L for taxable residents. Keep hostiles, travelers and creatures out of both I and L. Enter whole numbers of zero or more. The taxable count cannot exceed a known total. Blank means unknown on a new map and keeps the existing count on reimport. Enter zero for a known count of none. Older sheets with only a total leave the taxable count unknown.
- For multiple communities use **Population**. Follow the [worked example and filling guide](../Inhabitants-for-Grok-Bot.md). Match each site by address and name. A group without a named site needs a group name. Rows at a coordinate provide its complete breakdown. Leave H, I and L blank or match the breakdown. Use **Check population by site** in Import to review the selected changes. On reimport, check the population change to replace the breakdown for that subhex. Missing groups for an entire subhex leave its previous breakdown intact. Resolve any broken site links before publishing.
- Use **DM population** to inspect groups or remove the breakdown while keeping totals. Use **Apply counts** to adjust simple totals. Only published maps feed the [holding census](population-workforce.md). The older territory workbook upload also accepts the breakdown and taxable figures for its cards. A matched holding can use both sources without counting them twice.
- **Fields** takes Yes or No. Farmland supplies Plain with fields. Type adjacent addresses in **Roads To** or **Rivers To**. For example, entering `3.4, 5.4` on row `4.4` creates two road segments when entered in Roads To. Enter each link once. Listing both ends is harmless. Invalid or nonadjacent connections stop the upload and identify the row. Leave these columns blank to use the drawing tools.
- A road or river ending at the border continues to the map edge by default. To stop it within subhex `0.5`, enter `1.5, Stop` on that row or just `Stop` if row `1.5` already lists `0.5`. The two columns work independently. Use [Routes](routes.md) to change the stop or connect to another map.
- **Point of Interest** places a landmark at the row’s Hex, even when a settlement already occupies that cell. Choose the type and fill in **Point of Interest Name**. Use **Point of Interest Discovery** separately from **Settlement Discovery**. Set **Settlement Ruled** or **Point of Interest Ruled** to Yes for an active keep, fort, castle or tower. Prefer explicit types over descriptions in private notes.
- **Dungeon?** set to Yes adds a private dungeon. Fill in **Dungeon Name** if known. Use **Dungeon Discovery** to allow Scouting. On the fictional Example row 4.4, Bracken Hall appears on the map, scouts can find Wayside Chapel and only a DM can reveal The Underkeep.
- **Automatic** follows the normal rules for that site. **Scouting** allows discovery by scouts or a DM. **DM reveal only** excludes the site from automatic reports. Older files still accept **Ruled Stronghold** and **Discovery**. The shared discovery setting applies to the point of interest first, otherwise to the settlement or a lone dungeon flag.
- Open **sites on the draft map** during import to check each address, name and visibility rule. On reimport, the editor offers to name a lone unregistered symbol when there is one incoming place of that kind at the same address. Check the change to accept it. Multiple candidates and directory links are never matched by type alone. Choose **Register place** separately to add a directory record.
- **Sites** accepts one additional site per row. Use the same Hex on multiple rows with a different type or name. Check each discovery rule. The first landmark supplies the symbol. **Use as map symbol** changes the order. **Remove site only** keeps the others. Player counts and labels are built from the visible sites. A character passing a hamlet next to a castle can remember the hamlet without seeing a private dungeon.
- A new map previews the supplied layers together. **Apply to draft** starts ordinary draft saving. On existing maps, changed values require selection. Check a single change, several, or **Use all workbook changes**. Site matching uses type and name. A renamed site appears as an addition, so review the old site separately. Remove obsolete sites and paths by hand. An unchecked difference, an omitted route or a blank optional column cannot remove a site or route. Imported worksheet details are compared together per cell. Manual notes and visibility settings stay in place.
- Use **Undo** to reverse a just-applied import in this editor session. Check the PC **Preview**, then **Review & publish**. Only **Publish** changes the player map. The browser discards the original file.
- A tightly cropped PNG, JPEG or WebP up to 10 MB can serve as a private tracing guide. Adjust opacity to compare its grid to the draft. A bounded WebP copy is stored with the DM map. The editor fits it to the grid, so crop margins before import. It does not interpret map art or infer roads from terrain.

## 09.8a · Valleys and mountains

Use **Valley** or **Mountains** in column B of Inhabitants, in the terrain brushes or in a draft change from the assistant. Leave road and river connections in columns V and W. The importer also accepts Mountain and Valleys. When correcting an older saved draft, select the terrain change in the preview. The importer clears the old terrain warning on acceptance and keeps unresolved site questions.

Both workbook dropdowns offer 12 distinct terrain types and six additional labels. Badlands maps to Rough, Lake and Spring to Pond, Swamp to Marsh, Valley Scrub to Scrub and Forest Hills to Forest. The original wording remains in the private import details. Use the resulting map type for assistant JSON.

| Terrain   | Off-road travel | Daily distance at 12″ | Starting ore chance |
| --------- | --------------- | --------------------: | ------------------: |
| Valley    | Rugged          |              18 miles |                 10% |
| Mountains | Very rugged     |               9 miles |                 40% |

Use **World → Territories & scouting** and pick a linked holding. Open **Land projects → Prospecting chances · DM only**, edit the percentages and choose **Save survey chances**. The rates apply across the campaign. The next survey uses the current rate when the DM confirms completion. Earlier results and custom rates for other terrains stay intact.

On disk, the original terrain constraint still applies. An immutable discovery record distinguishes a valley from a depression and mountains from hills. Existing hills, depressions, pine forests and saved reports retain their original meanings. No migration is required. Read and write terrain through the shared fact conversion in the Worker.

## Discoveries and player actions

The local map is still presence-gated. The public Damocles plate and remote orders for owned territory remain available.

- Village, town and city labels and icons appear on the published local map. Check **Has a ruler** to show a controlled castle, tower, fort or keep. A stronghold without an explicit ruler starts unconfirmed. Its parenthetical notes can contain secrets, so the DM confirms whether its ruler is active.
- Unknown terrain is fogged. An exact visit reveals that cell’s ground and can add the label and icon of a dwelling, thorp or hamlet. The ground stays in full color. Inhabitants, paths and hidden sites still need exploration, scouting or a DM reveal. **Observable at this position** is an explicit DM exception for fuller sight. Review any existing observable flags before reimporting. Earlier published maps retain their settings.
- Players physically present in a regional hex can choose **Scout this subhex**. They can commit their PC, available soldiers in groups of ten, or both. Personal scouting requires an available character and blocks travel and training. The order reserves soldiers against other missions. Troop-only scouting leaves the PC free. The player can recall scouts on the local map. Existing timed territory missions remain available separately.
- Ordinary World surveys automatically share the dated terrain, eligible sites, public routes, fields and broad signs of inhabitants. The report omits private notes and creature counts. The DM can resolve a trip early from **World → Resolve scouting**.
- Any dungeon at the searched address, including a secondary site, holds the report for **DM Home → Needs your decision**. The scouts return on time. Review each dungeon separately, check the Inbox preview and send the selected findings or close without a discovery. A missing or incomplete survey also needs review. See [Scouting](scouting.md) for linked territory patrols and historical reports. For a session played at the table, use **Reveal discovery** and **Scouted at the table** for the selected party.
- Select a cell, choose **Reveal discovery**, select one or more PCs, check any details to share and add the account and date. Review the preview. This works for an owner away from home. The regional account contains text, source and date. Symbols appear when the PC can open the local map. For several subhexes, choose [Reveal map area](targeted-discoveries.md#revealing-several-subhexes). Each recipient gets one report. The server stores the disclosures and notices together.
- To resolve a player action, edit the cell and choose **Remove site only**. Amend the independent inhabitants and any description mentioning the site. Compare and publish. Terrain, roads, rivers, cultivation, other cells and older memories are preserved. This is a DM action. Automatic changes from confirmed events come later.

## Assistant files

Use **Edit map → Import**. Apply a workbook to the draft first if you have one. Under **Map Bot or other assistant**, download the kit for that hex. The kit includes editable terrain, paths, visibility and hidden site locations. It omits the raw workbook, reference image, free-text notes and player records. Give the kit and the source map to a trusted assistant yourself. The local app makes no external request.

Additional sites and discovery overrides are context in the v1 kit. Use the editor or workbook to change them. Ask for one JSON object using the kit’s exact hex ID. Only include fields that should change. Import the returned file under **Map changes**, check the affected cells, apply to the draft and review as a character. Only a DM can publish. Files are limited to 256 KB. The kit is a snapshot. Compare proposed changes to more recent edits before applying.

```json
{
  "format": "campaign-map/v1",
  "hexId": "damocles/F5",
  "cells": {
    "3.2": { "landmark": null, "inhabitants": "Wolves" }
  },
  "paths": [{ "kind": "river", "from": "4.2", "to": "3.2", "present": true }]
}
```

Use printed string coordinates. The kit lists supported terrain, landmarks and fields. Null clears an optional value. Use booleans for cultivation, ruler status and sight. Each path joins adjacent cells. Set present to false to remove that segment. A wrong parent hex, unknown field or invalid edge rejects the file. Unrelated layers and the private image survive.

## Storage, recovery and limits

08.7c keeps the existing primary site, storing additional sites and per-site discovery settings in the draft and immutable discovery JSON. No migration or backfill is needed. Keep the Worker and UI together. A reader predating 08.7c cannot safely project mixed passage snapshots. Before rolling back to `483fd81`, preserve a backup and use the corresponding pre-08.7c data or reconcile all newer records offline.

08.7b uses the existing local schema. Pine forests store the Forest base and a pine subtype. Passage snapshots use the observation triggers, with only the settlement projected to players. Keep the Worker and client together. Before returning to an older Worker, resolve active map orders and reconcile passage snapshots. An older reader can expose the underlying details. Active orders live in campaign records under `map-scout`, with a character commitment when the PC joins. The [scouting service](../../worker/localScouting.ts) checks the visit, character, roster and competing missions again at submission.

08.7a adds local migration 0054, the geography schema manifest and backup checks. It adds columns to sight and memory records and a separate table for successful scouting snapshots. The migration does not populate earlier trips. Keep the additive schema and matching backup verifier if returning to the 08.7 client and worker. Suspend map edits on an older build to preserve discovery metadata.

[Migration 0053](../../worker/migrations/0053_map_editor.sql) adds `geo_editor_maps` and an integer drawing to each immutable sighting. The six road and six river bits run clockwise from east. The remaining bit marks fields. Each cell carries only its half of a segment. A historical view uses the drawing attached to the observed version. The older single-detail form preserves those bits.

The [Worker](../../worker/mapEditor.ts) checks both the workspace revision and latest cell fact ID. Saving and publishing use a conditional write in a permission-checked transaction. A server-generated stamp gates the publication batch. Only changed public-facing fields create new sight facts. Publication uses the saved draft. Each private document is limited to 800,000 UTF-8 bytes including a reference up to 560,000 characters. If another edit wins, reload and compare against the latest map before replacing anything. Unsaved local edits cannot survive a forced reload.

Back up and verify before applying the local migration. Roll back the UI and Worker together to the previous local build at `05bf5f0` if needed. Keep the additive schema and backup tooling. Avoid editing map details with older code that cannot preserve drawings. Reconcile newer changes separately before restoring an older database. No production changes or campaign imports are part of this work.

08.7 edits local grids. [08.8](site-directory.md) links named places to individual symbols. [08.9](routes.md) adds route connections, exits and independent discovery. The drawn lines do not yet determine movement. Full regional and world creation for an original campaign remains planned.

## Implementation and verification

- [Editor](../../src/components/MapEditor.tsx), its stylesheet, WorldView and LocalViewer handle entry and editing. [Workbook reader](../../src/app/mapImport.ts), [paint tools](../../src/app/mapPainting.ts), localMap and LocalArt keep the drawing and character preview aligned.
- [Shared model](../../shared/mapEditor.ts), shared knowledge, API types and contracts, Worker request validation, permissions, dispatcher, knowledge and schema manifest cover the data paths. Backup verification recognizes both earlier and current schemas. Vite groups small wallet icons and date helpers. The performance budget excludes the editor and spreadsheet parser from initial assets.
- Run `npm.cmd run test:world` for the production build, bundle check, focused Worker and frontend tests and ten browser scripts. The [workbook test](../../scripts/integration/world-workbook.mjs) downloads the template, fills it with fictional rows and multiple sites, checks a 390-pixel phone layout, saves and reopens a draft, publishes in the disposable database and verifies player payloads, memory and selective reimport. Run `node scripts/integration/world-workbook.mjs --screens` after building to capture desktop and phone views in `.wrangler/world-workbook/`. The [editor journey](../../scripts/integration/world-editor.mjs) starts blank, checks zoom gestures, paints pine forest, erases and restores linked paths, publishes by hand, imports a fictional pair, corrects an error, previews a PC, publishes, discards a subsequent edit and checks restored data. It also sends scouts from a phone layout and checks the player’s report after DM resolution. After a build use `node scripts/integration/world-editor.mjs --screens` to create draft, mobile and preview screenshots under `.wrangler/map-editor/`.
- Also check both TypeScript projects, formatting, the 03.3 contracts, local guards and backup tests. Run `node scripts/performance/measure.mjs dist 3` for the existing startup and interaction limits. The three-run check measured cold startup transfers of 143,603 bytes for players and 144,135 for DMs, with no repeat JavaScript transfer on warm visits. These measurements cover general startup. The fully populated local viewer benchmark is planned for 08.14. Phone checks use emulated Chromium dimensions.
