# 08.19 · World integration and recovery

[Step 08](../step-08.md) · [Access tests](map-access-testing.md) · [Map editor](map-editor.md) · [Land project performance](map-work.md)

## Where World opens

| Verified position                  | First view                                                                                                |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Exact three-mile subhex            | Local map at 220% with the current cell selected. Near an edge the camera stops at the map boundary.      |
| Regional hex or printed settlement | Damocles at 600% on the selected location. A known settlement can be visited when the character is there. |
| In transit                         | Regional destination. Neither local exploration map opens.                                                |
| No placement, no selected PC or DM | Eordeweard. The DM can go straight to a prepared map.                                                     |

Zoom out until the whole map fits. One more outward wheel gesture, pinch, minus key or zoom-out button opens the next wider map. Fit map always stays on the current scale. The map editor and property controls keep their own navigation. Choosing a destination still requires a separate travel confirmation.

World requests the atlas and the selected PC’s location in parallel. It verifies the character and parent geography before starting the visit. A slow request offers **Browse the world map**. The public map remains available if verification fails. The initial view applies once per selection. Periodic refreshes leave a player free to browse elsewhere. Switching characters resets the view.

The server checks each local read against the character and visit. Returning from a suspended page, reconnecting, or losing access requires a fresh check. The existing five-second local refresh can take one polling interval to reflect a remote move in a foreground browser. Regional knowledge remains dated. Remote access to controlled land still uses the separate property view.

## Recovering map work

- **Offline.** Keep the editor open, reconnect and use **Retry save**. Wait for **Draft saved**. Unsaved changes live in this tab. Closing the browser or forcing sign-out can lose them.
- **Leaving an edit.** Back to map, map breadcrumbs, Characters and other sidebar destinations wait for pending changes. On failure the editor stays open with the error visible. Signing out with pending map work asks for confirmation. A browser may suppress its own unload warning.
- **Lost reply.** The editor reads back the draft. It accepts the exact next version only when the hex, published base and complete draft match and the map is current. The editor never automatically merges a second person’s changes.
- **Conflicting edit.** Keep a copy of any text or edits to reapply. **Reload editor** opens the saved revision after confirming the loss of local changes. Reapply those changes and review before publishing. A private save alone changes no player view.

## Verification

Run `npm.cmd run test:world` for the World suite. After a build, `node scripts/integration/world-integration.mjs --screens` repeats the interrupted edit, restore and three-scale journey with fictional data. It replaces one successful response with an HTTP failure after the database commit. The test also writes a competing edit, restores the saved draft to a separate empty database, checks that private notes stay out of player responses and simulates a DM relocation during page suspension.

The local checks covered both TypeScript projects and their tests, the build, startup budget, 445 UI and shared tests, 412 Worker tests, 21 backup tests, five local isolation checks and 16 World browser scenarios run as individual scripts. The restore covered 97 tables. The settlement scenario checked separate taverns, a provisioner purchase, a service request, private profiles and the API draft alert. The assistant was simulated.

## Performance

Chromium ran with fourfold CPU slowdown, 80 ms latency and 5 Mbps download. These are measurements on the development computer. Physical iPhone and Android tests remain open.

| Check                                                    |      Measured |        Budget |
| -------------------------------------------------------- | ------------: | ------------: |
| First World opening at a verified F5 subhex, 390 px      |      1,674 ms |      4,000 ms |
| Populated M4 property, 390 px                            |      3,064 ms |      4,000 ms |
| Selection across all 61 cells, 390 px, 95th percentile   |         56 ms |        200 ms |
| Selection across all 61 cells, 1,366 px, 95th percentile |         57 ms |        200 ms |
| Startup JavaScript, four compressed files                | 122,597 bytes | 142,000 bytes |
| Cold player landing, JavaScript transfer                 | 144,065 bytes | 145,000 bytes |
| Cold DM landing, JavaScript transfer                     | 142,018 bytes | 145,000 bytes |

Opening times include artwork decoding and two animation frames. The F5 number is the median of three standalone runs at 1,674, 1,667 and 1,675 ms. An earlier run with several test suites active took 4,306 ms and missed the target. World now downloads the local viewer module alongside the permission check. Reader still waits for a verified response before rendering. The standalone runs do not establish a worst case under load. The F5 test had one visible keep in a 61-cell grid. It made one location request and one local map request, alongside the atlas and holdings. The political and regional artwork, editor and workbook reader stayed off that path. The M4 test used a populated holding with projects, roads and rivers. The selection measurements run through the second animation frame. The layout checks included 320 px, 390 px and 1,366 px widths.

The four-file build budget passed before the browser test uncovered extra downloads on both landing screens. Navigation pulled in recruitment rules. Purse weight loaded the entire equipment list. DM dates imported the mail scheduler to format a timestamp. Splitting these imports reduced cold player transfer from 146,190 to 144,065 bytes and DM transfer from 148,342 to 142,018 bytes. With `node scripts/performance/measure.mjs dist 3`, median cold landing was 1,009 ms for players and 945 ms for DMs. Both warm visits transferred zero JavaScript bytes. Keep the existing limits. The player landing has less than 1 KB to spare.

The screenshots `08.19-player-start.png` and `08.19-regional.png` in the workspace outputs show the same fictional F5 visit at two scales. Regenerate them in `.wrangler/world-integration/` with the command above.

## Scope and rollback

The UI changes are in AppShell, WorldView, WorldPresence, LocalViewer, AtlasViewport and MapEditor. Startup changes cover navigation, useAppController, catalog, coins, equipment, WalletViews, upcoming dates, MailSchedule and the Vite grouping rules. The integration harness and World tests are in `scripts/integration`. The World test command, README, changelog, memory and Step 08 plan were updated. The API contract, schema, release version and live campaign are unchanged. Save pending work before reverting the 08.19 commit and rebuilding. The prior local UI at `ba2abdb` uses the same database through migration 0061.

Step 09 will settle the clock, travel times, route costs, correspondence and encounters. Regional scale and sea travel are open decisions. Historical scouting import remains part of the Step 15 migration.
