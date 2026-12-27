# 08.2 · Universal geographical database and coordinate architecture

[Step 08](../step-08.md) · [Map audit](world-map-audit.md) · [Migration 0049](../../worker/migrations/0049_geography.sql) · [Coordinate helpers](../../shared/geography.ts)

## Addresses that survive an edit

One campaign occupies one D1 database. It has a generated geography ID independent of its displayed campaign name. A backup retains the ID. A separately initialized campaign gets a different one. Carry that namespace with references exchanged outside the database. Within the database, use the stored IDs and foreign keys.

| Record                          | Permanent reference                                         | What can change independently                         |
| ------------------------------- | ----------------------------------------------------------- | ----------------------------------------------------- |
| World and region                | `geo_worlds.id` and `geo_regions.id`                        | Name, artwork, registration of a replacement image    |
| Regional hex                    | `geo_hexes.id`                                              | Printed code, grid position, controlling territory    |
| Local map                       | `geo_local_maps.hex_id`, one detailed grid per regional hex | Terrain, map layers and artwork can be attached later |
| Subhex                          | `(hex_id, cell_key)` in `geo_cells`                         | Local contents, orders and observations               |
| Settlement or point of interest | `geo_sites.id`                                              | Name, type and exact placement within the parent      |

For example, retrieve the ID for Damocles and printed code M4, then use that ID with `4.4`. F5 also has a valid `4.4`. A different region can have its own M4. Some initial IDs resemble their source labels. Treat them as opaque. Never assemble an ID from a name or split it to discover its parent.

**Regional grid.** Store the printed code separately from the zero-based graphical column and half-row offset. This keeps the existing flat-top map, double-letter columns and irregular coastline intact. Gaps in the labels are intentional. Map positions do not establish travel connections or distances.

**Local grid.** Adding a local map creates all 61 cells in the same statement. The exact set is checked against `geo_grid`. The three-mile cells are point-up. For each row the printed column starts at 2, 1, 1, 0, 0, 0, 1, 1 or 2. The saved address is a string such as `2.0`. Only the legacy adapter accepts an integer in place of the zero row. Row and slot still drive the existing territory controls. They no longer depend on I2's card data.

A site may begin with a regional hex and no exact cell. Once a cell is supplied, a composite foreign key requires that cell under the same hex. A site has no automatic public visibility. A separate printed-label row carries the exact common caption on the current plate.

## Existing territories and missions

- During the upgrade, match only active territory records whose trimmed, uppercased `hexNumber` resolves to a single printed regional code. Skip competing active claims, nonmatching values, sea gaps and missing codes. Do not inspect filenames, territory names, artwork or character names for clues.
- A matched territory receives a permanent link in `geo_territories`. Changing a file, the character's player or the legacy label cannot move that link. Removing control leaves the underlying geography intact. Newly added or previously ambiguous records need explicit placement in later editing work. `geo_candidates` is a lookup aid only.
- `geo_legacy_records` resolves original hex cards, scouts and custom missions without rewriting them. A scout can point to a cell before a card exists. Free-text custom orders retain the parent only. An unmatched target returns a null reference. Gameplay continues to use the original record and mission IDs.
- Linked territory workbooks must have 61 unique legal coordinates. Invalid cells fail before file storage. Reordering and reimporting valid rows retains existing card IDs. The same coordinate rules apply to new reveals and scouting targets on linked maps. Unassigned legacy territories retain their old conventions.
- A territory grants neither presence nor knowledge. [08.3](character-presence.md) records character locations separately. Character-specific observation, intelligence and access follow in 08.4. No local maps or private campaign data were imported.

## What a browser receives

Opening World issues one authenticated `GET world.atlas` for the public Damocles plate. The [Worker](../../worker/geography.ts) returns the geographical namespace, world and region IDs, regional hex IDs, printed codes, grid positions and shared labels with their site IDs. The query excludes local map existence, ownership, exact sites, mission data, private names and referee notes. Both roles get the same response without selecting a PC. There is no new write endpoint or Campaign Bot permission.

The [viewer](../../src/components/WorldView.tsx) checks the complete index against the current artwork. If it cannot load the saved map, the printed geography stays usable without stored IDs. Retry preserves the selection and camera. Demo mode uses the common artwork offline. Adding a new public region or replacing the plate requires its own registration and validation. The multi-region database does not automatically publish a map.

## Checks and recovery

Run `npm.cmd run test:world` for the build budget, migration and API cases, grid and territory controls and both browser roles. The temporary D1 fixture exercises copied coordinates in separate maps, a hidden site, database restore and a missing regional hex followed by Retry. Run `npm.cmd run d1:backup:test` to check restoration and rejection of a damaged grid. `npm.cmd run test:local` checks the schema manifest and isolation safeguards.

The migration adds geography objects only. Back up local D1 before upgrading. To roll the app back, restore the preceding UI and Worker together and leave the new tables intact. For an exact database rollback, stop local services and restore a verified pre-upgrade copy to separate storage first. Compare later changes before replacing any working data. Do not reseed an existing campaign or rerun the migration SQL directly.
