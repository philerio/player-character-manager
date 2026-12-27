# 08.11 · Legacy scouting and territory integration

## What a DM can do

Open **World → Territories & scouting**. Choose a holding to see its owner, original regional code, card and mission counts and any exceptions. The inventory reads records already in this database. The old app stays disconnected. Use fictional data on the development fork.

1. For an unlinked holding, verify the regional code with the campaign records. **Review link** shows the proposed owner and location. Confirm only a verified match. A permanent link survives edits to the printed code. A second active holding cannot take the same parent.
2. Open **Original records and exceptions**. Filter by **Check** to investigate issues. Compare original IDs, coordinates, source dates and opened state. Review competing claims and changed controllers with the DM. Do not infer a match from a similar character name.
3. For an opened success without a snapshot, choose the mission and write what that individual character learned. Supply a campaign date and a player-visible source. Leave terrain and symbol blank when unknown. Preview the exact memory before saving. A saved memory is permanent and leaves the original record intact. If the history is uncertain, leave the report open for review.
4. For several reports, expand **Campaign Bot drafts and private histories**. **Download report kit** creates a JSON file for that campaign and holding. Fill it manually or ask an authorized assistant to prepare drafts offline. Keep the original IDs, coordinate and opening timestamp. Use the listed terrain and symbol names or leave them blank. Omit reports without evidence. Load the completed file, select a matching report, edit, preview and approve individually. Remaining matches stay available while reviewing the same holding. Closing the screen, refreshing or changing holdings clears unsaved drafts.
5. A private [territory history](../territory-history-template.md) can provide citations in place of JSON drafts. A row needs the exact mission ID, character ID or `Name (ID)`, region, hex, subhex and a source. The DM sees the citation and writes the player text separately. The file itself stays in the browser. Duplicate matches stop the load. Unmatched rows are skipped. Check the file and the original records before proceeding.

A player who is present can select an **S** on the local map. It shows the most recent known report opening date in UTC when available. A separately saved account gives the campaign date, source and what the character learned. The opening date and the in-world date can differ. No approval sends mail, opens another report or moves a character.

## What counts as discovery

| Evidence                                                        | Result                                                                                                       |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Completed, opened mission with matching owner and address       | One marker per subhex. Retain every original mission. Use the stored snapshot if present.                    |
| Opened success without a snapshot                               | Keep the marker. Accept a DM-reviewed memory without reading current map contents.                           |
| Completed, unopened mission                                     | Leave pending until the character opens it.                                                                  |
| Failed mission                                                  | Keep the original outcome and any authorized partial news. No scouting marker.                               |
| DM reveal or default center card                                | Preserve the older territory view. Neither establishes scouting.                                             |
| Missing card with a valid mission                               | Flag the gap and retain the mission as evidence.                                                             |
| Ambiguous parent, alias, disputed controller or invalid address | Flag for investigation. Do not invent an address, silently change ownership or automatically write a memory. |

Automatic summaries use recognized creature or group names and signs of a lair. Unrecognized text falls back to general signs of inhabitants. A scoutable dungeon appears as ruins without its name. Private locations stay hidden. Keep enemy counts and dungeon details out of automatic reports. A DM can explicitly use **Reveal discovery** for investigated details. Review any free text, source and campaign date for spoilers before confirming.

## Storage and access

[Migration 0058](../../worker/migrations/0058_legacy_scouting.sql) adds two views and a table for reviewed memories. Apply it after a verified local backup. It does not rewrite the source missions, map, financial records or orders. Upgrade the client and Worker together. For rollback retain the additive schema and new records. Restore any earlier backup separately for comparison before reconciling newer changes.

- `world.legacy` is the DM inventory. The read has no completion or notification side effects. `world.linkTerritory` checks the original label, active owner and available regional hex at write time. Use the permanent IDs from 0049. The old numeric key `2` resolves to `2.0`.
- `world.holdings` returns the selected character’s linked land. All 61 subhexes belong to the controller of an undisputed active holding. Control grants no new terrain, sites, visibility, physical presence or information about other characters. Both the regional map and **Territories** open the [same property view](property-map.md).
- Existing territory orders recheck authority during the database write and on retry. Linked fields and farmland orders require valid cards in the holding. Unlinked territories retain their previous tools. Keep **Complete Mission** pending Step 09. No changes to finances or population rules.
- `world.legacyReport` requires the DM, correct character, territory, parent, subhex, mission and opening timestamp. The database preserves one approved summary per eligible mission. A repeat with identical input is safe. Stale or conflicting submissions fail. The account follows the original PC. No other PC on the same login inherits the report.

## Migration rehearsal

The normal mission-completion triggers in [0054](../../worker/migrations/0054_discoveries.sql) capture the map at the time of a new success. During Step 15, stage historical missions separately before linking holdings or loading current maps. Inserting them as newly completed missions into a published map could create false snapshots. Verify that every historical snapshot came from contemporary evidence, and that the number of missing snapshots agrees with the dry run.

Run `npm.cmd run test:world`, `npm.cmd run d1:test`, `npm.cmd run d1:backup:test` and `npm.cmd run test:local`. The [browser rehearsal](../../scripts/integration/world-legacy.mjs) uses a disposable fictional campaign, checks phone and desktop layouts, links a holding, previews multiple drafts, saves one and reopens the backup. The actual old-app export, exception resolution and import are part of [Step 15](../roadmap.md#15--integration-testing-and-migration).
