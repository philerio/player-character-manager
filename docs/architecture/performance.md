# 03.8a · Performance and code splitting

## Repeat the checks

In the isolated development folder with Node 24, run `npm.cmd run test:performance` after changing startup code. It builds the app, counts **all** entry and module-preload JavaScript, and runs the Worker test with 100,000 postings. The build budget is fewer than 480 kB minified and 142 kB gzip in at most five startup files. These are engineering guardrails for this build. Investigate increases before adjusting them.

Run `npm.cmd run benchmark` for those checks and the [browser test](../../scripts/performance/measure.mjs). It uses a temporary, headless Chrome or Edge profile. Set `CHROME_PATH` if the browser is installed elsewhere. The [fixture](../../scripts/performance/fixture.mjs) serves the built files with gzip on a random loopback port and directs requests to the Worker running against an in-memory SQLite database. It uses synthetic accounts, all checked-in migrations and 50 postings per starting wallet. The original measurements used migrations through 0023. See [04.14](character-integration.md) for the character management results. No Wrangler campaign, external service or saved browser profile is needed.

Repeat alongside the [03.9 large campaign checks](integration.md) at each step from 04 through 15. Check the largest new player and DM workflows as they are added. Include a real phone, slow connections and an interrupted session when validating a release.

## Measurements

These are medians of three visits per role and cache condition. Both builds used the same test harness. The mobile simulation used a 390 × 844 viewport, 4× CPU throttling, 80 ms latency, 5 Mbps down and 1 Mbps up. The test starts with a valid session and includes server access verification. A cold run clears browser caches and site data before installing the synthetic session. A warm run reopens the same character after visiting other screens.

| JavaScript at startup                 |      03.8 |     03.8a |
| ------------------------------------- | --------: | --------: |
| Minified, all startup files           | 611.80 kB | 467.39 kB |
| Gzip, Node compression                | 169.49 kB | 136.23 kB |
| Cold transfer including HTTP overhead | 169.79 kB | 137.44 kB |
| Warm transfer                         |      0 kB |      0 kB |

The initial transfer fell 19%. Vite's older 170.94 kB gzip figure used a different compressor. The comparison above uses the same Node compressor on each build. Workbook parsing was already separate and remains on demand.

| Time in milliseconds                      | Player cold | Player warm |     DM cold |   DM warm |
| ----------------------------------------- | ----------: | ----------: | ----------: | --------: |
| Character visible                         |   729 → 659 |   374 → 386 |   705 → 653 | 383 → 397 |
| Wallet usable                             |   985 → 874 |   624 → 590 |   947 → 852 | 613 → 594 |
| Background JavaScript parsing             | 29.2 → 23.1 |       0 → 0 | 27.5 → 22.3 |     0 → 0 |
| Module compilation                        |   1.4 → 1.4 |   1.0 → 1.2 |   1.4 → 1.4 | 1.0 → 1.0 |
| Script execution through wallet readiness |   145 → 102 |   135 → 100 |    138 → 99 |  137 → 97 |
| Add Funds                                 |     66 → 35 |     65 → 35 |     65 → 34 |   62 → 38 |
| Character menu                            |     63 → 35 |     49 → 21 |     69 → 29 |   56 → 30 |
| Full ledger opens                         |    256 → 68 |    252 → 70 |    265 → 67 |  243 → 68 |
| Switch to another character and wallet    |   145 → 157 |   148 → 152 |           — |         — |
| Journal after switching                   |     95 → 81 |     24 → 23 |           — |         — |
| Territories screen                        |    29 → 141 |     22 → 43 |           — |         — |
| Player management screen                  |           — |           — |   129 → 122 |   69 → 49 |
| Backend status results after opening      |           — |           — |   123 → 127 | 126 → 126 |

The target is a usable wallet within 2–3 seconds, switches under one second and immediate visual feedback. The benchmark checks three seconds for startup and 100 ms for median interaction feedback. The slowest individual wallet opening after the changes took 1.99 seconds. Loading the map code on first use adds a short wait. Players saw feedback in 25 ms, DMs in 17 ms for player management. Warm character display and switching were slightly slower in this sample.

Times run through the next animation frame after the controls are present. The ledger check also waits for all 50 rows before closing. Parsing and compilation use Chrome's V8 background parsing and module compilation events. Zero means no measured work in that event, which can occur with cached scripts. Execution uses Chrome's script duration. These measurements can overlap. The test excludes typing login credentials, hosted service latency, map image rendering and any guarantee about a particular handset.

## Correctness and remaining costs

- The wallet and journal stay available at startup. The [screen loader](../../src/components/deferredViews.tsx) shares downloads between each screen and its dialogs. A failed download offers an in-place retry. The browser test interrupts the hirelings download with a journal save pending, retries, verifies one create request, then clears site storage in the temporary profile and reads back the saved note. Keep waiting for confirmation before clearing real drafts.
- The first character check still loads the three gameplay snapshots in parallel. Visible sessions check access and revisions every 30 seconds. Unchanged, verified D1 snapshots have a two-minute refresh interval while in use and a ten-minute fallback while inactive. Opening a stale area triggers a check. A revision change, manual refresh, reconnect or pending save still gets normal processing. Hiding the page suspends periodic polling. The server job runner stays independent.
- The ledger first renders enough rows for the scroll area. It then renders the rest of that page. Individual trace details render when expanded. Normal history uses indexed sequence numbers and at most 50 entries per page. The [Worker stress test](../../worker/tests/d1.test.ts) checked five pages through page 2,000 in 27 ms total on local SQLite, with at most ten queries per request. A separate filtered search took 1.26 seconds. Text search must examine matching history and can slow down as a ledger grows. Retain the name and private reference visibility rules in any future search index.
