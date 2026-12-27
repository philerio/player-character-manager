# 08.3 · Character location and presence

[Step 08](../step-08.md) · [Geography](geography.md) · [Migration 0050](../../worker/migrations/0050_character_presence.sql) · [Worker](../../worker/presence.ts) · [World controls](../../src/components/WorldPresence.tsx)

## DM map markers

**Player characters** shows every placed, active PC belonging to an active player. The continent groups the party over Damocles. On the regional map, expand **PCs on the map** to center a character. The local map shows characters with a known subhex and lists less precise positions separately. Multiple PCs at a point share a group of sprites. An unrecognized class uses an initial.

The DM-only `world.maps` response includes the current leg and fraction for travel. Regional travel shows an estimate along the route, including straight-line progress between ports for boats. Markers refresh on focus, when a placement changes and once per minute while visible. They never grant local access. The player map still receives only its own selected character marker.

## Try it in World

1. As DM, use **Find a player character** under **Character location**. Search by PC or player name and pick one result. This does not change the active character or leave the DM view.
2. Find `M4` on Damocles. Choose **Regional hex only** or **Three-mile subhex** and enter a printed address such as `4.4`. Select **Place here** and review the location before confirming. A labeled hex such as `AB3` also offers **Inside Winterfell**.
3. As the player, select that PC in **Characters** and open **World**. Tap the current position to center the regional map. Find the destination, choose the precision and confirm departure. **Record arrival** confirms that same destination even after browsing elsewhere or signing in on a new device.

| State      | Physical presence                                                 | Available actions                                                              |
| ---------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Unplaced   | None                                                              | DM sets the first location. The public map stays available.                    |
| Present    | One regional hex, optionally one cell or one settlement within it | The owner or a DM can depart if available. The DM can correct the position.    |
| In transit | None, including at the intended destination                       | The owner or a DM can record arrival if available. DM placement ends the trip. |

A DM may correct an active PC during training, an adventure, a blocking condition or an incomplete sheet. Corrections preserve those restrictions. Both normal travel actions use the existing adventure eligibility check, including required fields and outstanding rule exceptions. **Travel unavailable** explains why. Browsing, land ownership, orders, scouting and other characters on the same login never confer presence.

This stage tracks manually reported movement. There is no elapsed travel time, automatic arrival, cost, route calculation or location notification. A printed settlement can be selected without assigning it an invented subhex. The local grid and private discoveries have no player-facing map endpoint in this step.

## Data and access

- The public `world.atlas` query stays identical for both roles. Private queries use an active session and PC, with ownership or DM access verified on the server. No new bot permission is granted.
- `POST world.location` takes `characterId`. It returns the current version, blockers, state and either a current position or an intended destination. Both positions are null for an unplaced PC. Location is read on demand in World, refreshed on focus, reconnect, manual refresh and every 30 seconds while visible. A failed check removes the position and controls. A response for an old character cannot set the new character’s pin.
- `POST world.move` takes `characterId`, `commandId`, `expectedVersion` and `operation`. Only the DM can use `place`. Both `place` and `depart` require a target containing `hexId` with at most one of `cellKey` or `siteId`. The server checks the shared region and the printed site association. The first use of a valid coordinate creates the blank 61-cell grid in the same transaction. This reveals no terrain. `arrive` forbids a target and uses the saved departure.
- Migration 0050 adds immutable `geo_movements` entries with the character, actor, sequence, destination, operation, receipt fingerprint and server time. Version zero means no entry. `geo_latest` gives the last entry and `geo_presence` excludes unfinished travel. Database constraints enforce parent references, sequence and legal transitions. The Worker checks access and availability in the write batch. A stale version cannot overwrite another save. Exact retries return the saved version and `recovery.check` checks the same actor and request.
- Future restricted operations must call `requirePresence` with the authorized character and parent hex, plus the site for settlement services. Complete the read with the access confirmation or use the guarded write batch. This pins the check to one visit, even if the character leaves and returns. DMs have campaign-wide inspection rights. Presence alone grants no knowledge of hidden places. Step 08.4 adds the individual knowledge and observation rules.

## Verification and recovery

Local verification covered 351 Worker tests, 391 frontend tests, 17 backup tests, five isolation checks, both browser roles, the production build, TypeScript and formatting. The three-round startup benchmark measured cold medians of 1.065 seconds for players and 1.044 seconds for DMs. The larger initial script transfer was 144,890 bytes, close to the 145,000-byte limit. Keep map features in the deferred World bundle and check both roles again when adding visibility rules.

Run `npm.cmd run test:world` for the build, map and territory checks, Worker tests and desktop and phone browser flows. The [presence test](../../scripts/integration/world-presence.mjs) uses a fictional campaign, checks a restore while traveling and signs in with a fresh profile. After a build, add `--screens` to `node scripts/integration/world-presence.mjs` for screenshots under `.wrangler/presence`. Run `npm.cmd run d1:backup:test` for backup compatibility and damaged history checks.

Back up local D1 first. Apply `npm.cmd run d1:migrate:local` with the matching Worker and UI. No existing locations are inferred. Reverting the UI and Worker together can leave the additive tables intact. For an exact rollback, stop local services, restore the verified pre-migration backup to separate storage and reconcile any subsequent changes before replacing the working database. Never reseed a working campaign.
