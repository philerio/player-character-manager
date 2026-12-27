# 08.8 · Settlements and points of interest

## Recording a place

Open **DM Home → Settlements & places**. Search by name, printed caption, type, regional hex code or subhex. **Awaiting exact placement** filters for records without a subhex. A search returns up to 25 places at a time.

- Choose **Add settlement** or **Add point of interest**. Enter a name, choose a type and select a regional hex such as F5. Leave **Subhex** unknown if needed. From a local map, **Places** limits results to the current regional hex and preselects the active subhex for new records.
- Optionally choose **Already existed** or **Newly founded**, enter the effective campaign date in the campaign’s own words and add DM notes. The save timestamp is independent. The date does not schedule an event, start production or grant memories to past visitors.
- **Save record** updates only the DM directory. The record stays in its original regional hex. For printed entries, assign a specific type before placing a local symbol. The regional atlas keeps the original public label.
- **Place in draft** adds or updates a symbol. From DM Home or the viewer the app saves a private draft with the current editor revision. Inside **Edit map** the change goes through the editor’s normal undo and autosave. If the draft is stale, resolve the conflict in the editor. A saved record survives a failed placement or a discarded draft.

## Working with a map

1. In **Edit map**, select a manual or imported landmark and choose **Register place**. Accept a workbook proposal into the draft first. Name an unnamed symbol or reuse a matching entry. The selected symbol keeps its discovery rule. Other symbols in the same cell remain independent.
2. Choose **Edit place** to rename or relocate a linked symbol. Save and place it in the draft. A move leaves terrain, roads, rivers, fields, descriptions, inhabitants and notes at their original addresses. Newly placed, relocated or retyped symbols default to **DM reveal only**. An existing matching symbol keeps its rule. Use **Automatic** for the usual settlement and stronghold rules or **Scouting** when appropriate.
3. **Unlink symbol** keeps the symbol editable on its own. **Remove site only** removes it from the draft. Both preserve the directory entry. Review free-text descriptions and inhabitants separately when a site disappears.
4. Preview the map as a character, review, then publish. A linked symbol must match the directory name, type and exact address. After a record-only edit, use **Place in draft** to bring a symbol up to date or unlink it. Only a published map can change current map visibility. No previous scouting snapshot or visit is rewritten.

The directory is shared by DMs. Players continue to use the printed atlas and their own permitted map information. New directory records do not grant travel destinations or start simulation. [08.9](routes.md) handles route discovery. Use [08.10](targeted-discoveries.md) to reveal published places, set knowledge levels and send Inbox reports.

## Data and recovery

- [PlaceDirectory](../../src/components/PlaceDirectory.tsx) loads on demand. The [placement helper](../../src/app/sitePlacement.ts) applies one change to a draft. The [shared types](../../shared/siteDirectory.ts) define the supported fields and reusable checks.
- The [Worker](../../worker/siteDirectory.ts) handles DM-only `world.sites` and `world.site.save`. The existing `geo_sites` identity and optional coordinate remain authoritative. [Migration 0055](../../worker/migrations/0055_site_directory.sql) adds an index and immutable `geo_directory_revisions`. Every revision includes actor, request ID, save time and a full private snapshot. Retrying an unchanged current command returns its existing result. A conflicting version rolls back the entire batch.
- The [map editor](../../worker/mapEditor.ts) verifies parent hex and uniqueness for every linked symbol. Publication rechecks coordinates, type and name inside the write transaction. Directory IDs stay in editor data. Player facts are built by an explicit projection. There is no bulk conversion of existing workbooks, private notes or proposals.
- Back up and verify before running `npm.cmd run d1:migrate:local`. Use the matching client, Worker, schema manifest and backup verifier. No reseed is needed. For rollback, stop map edits, preserve a current backup and restore the verified pre-0055 backup in an isolated local copy with its matching code. An older editor cannot safely round-trip links. Keep newer revisions for reconciliation.

## Verification

Run `npm.cmd run test:world` for the build, startup budget, focused database and frontend tests and ten browser journeys. The [site journey](../../scripts/integration/world-sites.mjs) uses a disposable campaign. After a build, `node scripts/integration/world-sites.mjs --screens` records 1366-pixel and 390-pixel previews under `.wrangler/world-sites/`. Check the DM directory, registration, relinking, two symbols sharing a cell, publication, player privacy and restored links. Run `npm.cmd run d1:backup:test` for older schemas and incomplete migrations.
