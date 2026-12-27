# 08.5 · Interactive local map viewer

[Step 08](../step-08.md) · [Location](character-presence.md) · [Visibility](character-knowledge.md) · [Art key](map-art.md) · [Territory history template](../territory-history-template.md)

## Try it in the local fork

Open World, enter M4 in **Find in Damocles** and choose **Open local map**. The DM can do this without choosing a player. **Preview M4 example** opens a temporary scene on the local DM screen. It shows Ignis Keep at 4.4, water at 2.4, 3.4 and 4.1, and a western road through 0.5 to 3.5. Other terrain and sites illustrate the controls. Return to the saved map to edit. No example is written to D1.

Select a cell by tapping it, using the coordinate selector, or choosing Find. Find matches an exact coordinate or text visible to the viewer. Use **Layers** to toggle coordinates, landmarks, terrain and history. Drag or pinch to navigate. With the map focused use the arrows, plus, minus or Home. **Back** returns to the regional map. World retains cameras, selected cells, layer choices and panel scroll in memory for the current visit while this tab stays mounted. Closing World, changing the character or ending the visit clears the local view.

The gold border marks the inspected cell. A pin indicates a verified position. Unknown ground shows neutral hatching. Visited, scouted or revealed terrain remains in full color. Select a cell for the source and date. There are no clock overlays. A page can mark a text-only account. A later note preserves previously learned terrain. Current observations take precedence over earlier reports. A printed settlement without a precise subhex stays in the details.

## Presence and orders

Only the active character’s physical presence in the parent opens its local map. Departure locks both origin and destination. Ownership, scouts and previous visits cannot open a map. Owners can still give orders remotely through **Territories**. The DM can prepare the destination during travel. A timed arrival or a DM placement at an exact cell reveals the basic ground there. A regional placement has no such effect.

The viewer calls the existing visit-checked `world.local` service. The server verifies control and checks the visit again before returning anything. While visible the player view refreshes every five seconds and the DM view every 30 seconds. Remote changes can take one interval to appear. Hidden, offline or unverifiable views drop restricted data. Reopening requires validation. Changing the active character uses normal character selection and never transfers discoveries.

Select a cell and use **Add local detail** or **Edit** to assign an optional terrain and landmark with a description. Descriptions and landmarks start private. A visit can reveal the ground alone. Observable details share the description and symbols with observers. Keep secret sites separate. Live activity never enters memory. Reports do not borrow current terrain or reveal a hidden landmark.

## Existing scouting

The **S** marker means an active territory has a linked scouting mission for this character whose status is completed and whose results were opened. Resolve its original address using `geo_legacy_records`. Deduplicate the visible coordinate only. The API sends no encounter contents, images, timers or current card details. The older default center reveal, manual reveals, failed missions and unopened reports do not qualify for this marker. Original records and remote order tools remain intact.

The [08.11 reconciliation](legacy-scouting.md) exposes the last known opening date when available. A separate dated memory requires either a saved snapshot or an approved description from historical evidence. Use this rehearsal before migrating real campaign data in Step 15.

1. Preserve original territory, character, mission and hex-card IDs, source timestamps, report state and all manual reveals. Use permanent parent links. Report unmapped or ambiguous parents, changed control, old character aliases, missing cells and conflicting records for DM review.
2. Compare the old player's accessible results with the proposed dated knowledge for each character. Keep unopened successes pending. A failed mission can carry partial news without surveying the cell. Keep default center visibility and DM reveals separate from scouting success.
3. Match territory histories from the [Markdown template](../territory-history-template.md) as supporting evidence. Require a named recipient and source before proposing character knowledge. The whole document remains DM-only. Never infer old conditions from a current card or a current owner.
4. Review a dry run with counts and exceptions. Preserve original IDs for repeatable imports. Replaying an import must not duplicate facts, settle charges, reissue an order, grant physical access or send notifications. No discovery should need to be repeated because the software changed.

## Implementation and checks

[LocalGrid](../../src/app/localGrid.ts) uses the same printed addresses as the territory editor. The union of 61 regular hexes defines the clickable boundary. The [viewer](../../src/components/LocalViewer.tsx) loads on demand and reuses the [atlas viewport](../../src/components/AtlasViewport.tsx). Only generic sprite sheets are packaged. One of four deterministic terrain variants is chosen per cell independently of the character’s knowledge. Full workbook imports, saved roads and simulated work remain later steps.

[Migration 0052](../../worker/migrations/0052_local_symbols.sql) adds nullable, checked fields to the immutable fact table. Historical observations join the observed version only. No existing text or mission data is rewritten. Use a verified local backup before upgrading, then run `npm.cmd run d1:migrate:local`. Roll back UI and Worker together and keep the extra columns. If restoring a previous database, first restore separately and reconcile newer edits before replacing anything.

Run `npm.cmd run test:world`, `npm.cmd run d1:backup:test` and `npm.cmd run test:local`. The [browser test](../../scripts/integration/world-local.mjs) uses a disposable campaign and exercises every cell with mouse and touch, outer corners, pinch and Home, saved symbols, layers, camera restoration, disconnection, switching PCs and loss of access. After a build, `node scripts/integration/world-local.mjs --screens` captures synthetic views in the ignored local-viewer folder. The three-run startup check measured median cold landing times of 1,005 ms for players and 967 ms for DMs. The DM transfer was 144,953 bytes against a 145,000-byte ceiling. Keep future work off the initial path.
