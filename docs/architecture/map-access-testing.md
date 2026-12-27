# 08.6 · Three-scale map and access testing

[Step 08](../step-08.md) · [Local viewer](local-viewer.md) · [Browser journey](../../scripts/integration/world-access.mjs) · [Server checks](../../worker/tests/knowledgeChecks.ts)

## What a player can do

| Situation                           | World                                                                                | Orders                                           |
| ----------------------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------ |
| Owner or visitor at the destination | Open the current hex. Observe the exact destination and details allowed for that PC. | Only the owner can command that territory.       |
| Away from a hex                     | Use the public atlas and dated reports. No local map or live activity for that hex.  | The owner can still issue orders in Territories. |
| Traveling between hexes             | Neither local map opens until arrival.                                               | Travel grants no new authority.                  |

Two characters on the same login have separate knowledge and command rights. Normal DM inspection does not require selecting a PC.

## Evidence from the local run

- The player followed Eordeweard → Damocles → M4 and back. Returning restored zoom, position and selection. Browsing left movement, memory, campaign record and notification counts unchanged. Both mouse and touch tests selected all 61 cells. The server test filled all 61 with distinct observations, visited each one and verified just one live observation at each stop. Prior observations retained no live activity.
- A second PC with troops visited M4. An order for the first PC’s territory failed and created no record. After moving to F5 the owner sent an order to M4 using **Territories → Active Missions → Issue Orders**. The order appeared exactly once, with no local map read or extra movement.
- Both endpoints refused direct reads in transit. The DM created a destination and changed the original site while the traveler was away. The PC saw the new destination after arrival, retained the old report for M4 and saw the changed site on return. An old visit number failed even after returning to the same coordinates. The test restored 88 tables to a separate database before the return trip.
- A delayed response for the first PC arrived after the second PC’s map opened. The displayed map stayed with the second PC. The test checked private text in search, network responses, the displayed map and browser storage. Moving the PC in a different DM session closed the map on the next foreground refresh and stopped further local polling. Reconnection checked the current position before reopening access.
- The server withheld a prepared response if the DM reassigned or archived the PC, the player signed out, a new visit began or the DM withdrew visibility before the last permission check.

The first browser run exposed a race in **Active Missions**. The reset for the previous character could close a newly opened dialog. [TerritoryViews](../../src/components/TerritoryViews.tsx) now clears the dialogs before paint. The journey passes with an immediate click.

## Reproduce locally

Use the isolated fork with Node and a local Chromium browser. The browser scripts use fictional records, temporary databases and disposable profiles. No private campaign, cloud service or live notification is involved.

- `npm.cmd run test:world` passed the production build, bundle check, 20 targeted Worker tests, 29 frontend tests and all five browser scripts. [package.json](../../package.json) also includes this journey in the larger integration suite.
- `npm.cmd run typecheck` and `npm.cmd run d1:typecheck` passed for app, Worker and tests.
- After a build, `node scripts/integration/world-access.mjs --screens` writes `home.png`, `arrived.png` and `return.png` to `.wrangler/map-access/`. These show the fictional M4 visit, F5 arrival and changed M4 site. Screenshots stay outside Git.

## Limits and rollback

`node scripts/performance/measure.mjs dist 3` passed the existing startup, caching and interaction limits. Median cold starts to the landing screen were 1,089 ms for players and 1,028 ms for DMs. Cold startup JavaScript measured 144,907 and 144,951 bytes respectively against the 145,000-byte limit. Warm runs downloaded zero JavaScript bytes. Keep the editor and workbook reader off the startup path. These timings cover general app startup. A populated local map gets its own benchmark in 08.14.

These checks used desktop and phone-sized browser views. Physical phone testing remains open. An open foreground view can take about one polling interval (five seconds) to reflect a remote move. The server checks each new request independently. Travel is still recorded manually. Timing belongs to Step 09. The historical scouting import remains a separate rehearsal.

No new schema or data migration. The previous local build at `f0293d6` works with migration 0052. Reverting this milestone would remove the added tests and restore the older dialog timing. Keep the database in place. The other changed files are the README, changelog, project memory, Step 08 plan and this report.
