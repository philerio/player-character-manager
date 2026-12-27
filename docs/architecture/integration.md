# 03.9 · Integration and large campaign testing

[Step 03](../step-03.md) · [Performance checks](performance.md) · [Recovery](recovery.md) · [Server time](server-time.md)

## Repeat the local test

In the development folder with Node 24 and Chrome or Edge, run `npm.cmd run test:integration`. Set `CHROME_PATH` if needed. Use an otherwise idle machine for timing. No server setup or manual sign-in is required.

The [runner](../../scripts/integration/check.mjs) builds the UI, checks startup JavaScript and runs the 100,000-posting ledger test. That ledger is a separate workload. The browser test serves the built app on a random loopback port, points it at the compiled Worker under Miniflare and uses temporary D1 storage. It applies every checked-in migration. The original 03.9 run used migrations through 0023. See the [04.14 character integration checks](character-integration.md) for the expanded workload and latest results. Browser profiles are separate, the Worker blocks outbound requests and notices stay queued. The test removes its temporary files on normal exit. It leaves the development database, saved browser profiles and hosted app alone.

Run `npm.cmd run benchmark` as well. That covers warm visits, on-demand screens, demo startup and a failed download during a save using the smaller [03.8a fixture](performance.md).

## Campaign sizes and measurements

The [generator](../../scripts/integration/world.mjs) first fills other characters' records. It then adds 500 journal entries, 150 retainers and 400 visible map hexes to the test character. The final starting totals are **100 players plus one DM, 500 characters, 501 territories, 10,480 journal entries, 5,140 retainers and 10,383 hexes**. Maps use synthetic metadata. The test omits large image files.

The following local measurements are medians of three visits per case. Chrome used a 390 × 844 viewport, 4× CPU throttling, 80 ms latency, 5 Mbps down and 1 Mbps up. Login happens through the form before timing. The test clears the HTTP cache between visits and retains the session. Times run from navigation to usable wallet controls or the campaign confirmation indicator, and from the click to menu feedback or the next wallet. API bytes cover completed responses through the initial check, without compression.

| Character                          |   Wallet |  Menu | Campaign confirmed | Switch | API bodies |
| ---------------------------------- | -------: | ----: | -----------------: | -----: | ---------: |
| Player in large campaign           |   791 ms | 24 ms |             932 ms | 146 ms |    2,975 B |
| DM with full roster                | 1,023 ms | 76 ms |           1,330 ms |      — |  146,041 B |
| Player with large personal history |   822 ms | 36 ms |           1,810 ms | 149 ms |  530,203 B |

The test requires wallet readiness under three seconds, a player switch under one second and median menu feedback within 100 ms. Campaign confirmation time and API size are observations. The DM also switches to the player's wallet during the ledger check. That switch is verified separately without a timing threshold.

## Checks across systems

- [Two browser profiles](../../scripts/integration/gameplay.mjs) compare player and DM permissions, hidden map information, a 25 gp deposit, ledger rows and the DM wallet viewer. A held response arrives after the player switches characters. The journal entry stays with its owner. A conflicting DM edit leaves the confirmed player version intact and the DM draft visible.
- A journal entry created offline stays out of D1 until reconnection. After the service restarts, the test clears site storage in the disposable player profile, signs in again and checks the confirmed entries and wallet. Clearing a real device before confirmation can still lose a draft.
- [Player API sessions](../../scripts/integration/server.mjs) send journal saves in groups of 20. All 100 accounts reuse the same client mutation ID and retry. Each player must read back exactly one new entry with the correct text and a distinct entry ID.
- Two concurrent transfers each try to send 20 gp from a balance of 30 gp. One succeeds. After restart the winning request replays its receipt. A 4 gp payment requires approval and a repeated payment has no additional effect. Final balances are 6 gp and 24 gp, with five ledger entries between the accounts.
- A force starts a patrol. The test moves its saved deadline into the past just behind the scheduler cursor and restarts the service. The first pass resolves the mission. Another pass leaves the result unchanged. The DM sees no overdue patrols or recovery warnings and the outbox contains one notice.
- The [backup verifier](../../scripts/d1-backup.mjs) restores the synthetic D1 export into a fresh SQLite database. It checks integrity, financial history, schema and row hashes against the export. The test compares table names and row counts with the running fixture. The final restore passed across 35 tables, including 26,107 rows in the campaign records table.

## Regression results

The local suites passed 234 frontend tests, 172 Worker tests, 12 backup tests, five local safeguard tests and six Git guard tests. Both TypeScript checks passed. The 100,000-posting test is included in the Worker count. The two browser runs are additional checks.

The smaller 03.8a benchmark passed again. Median cold and warm wallet times were 849 and 560 ms for the player, 830 and 550 ms for the DM. Startup JavaScript totaled 467,751 bytes minified and 136,410 bytes gzip across four files. The browser transferred 137,614 bytes including overhead on a cold visit and zero JavaScript bytes on a warm visit. All measured median feedback times stayed below 100 ms. The interrupted download and retry preserved the pending journal entry.

## Findings and limits

The DM menu initially took about 290 ms to open. Grouping characters once per roster, showing the first groups promptly and delaying the treasury recipient list brought the median below 100 ms. The wallet remained usable while the much larger personal history loaded. For Step 04, measure sheet data separately and keep checking the cost of the initial character download.

A lone overdue scout could previously wait an entire rotation. Each pass now checks one regular character and can also process the character with the oldest eligible order. At ten seconds per pass, a regular rotation through 500 active characters takes about 83 minutes plus processing time. Simultaneous deadlines, failed jobs and field projects can still take multiple passes. Revisit scheduling capacity before expanding campaign time and movement.

The first large backup check committed every imported record to disk separately in its temporary database. The verifier now imports the local export in one transaction, keeping the original file and checksum intact. A standalone rehearsal verified 35 tables in about 11 seconds.

These results cover local mobile simulation and API concurrency. A physical phone, hosted latency, sustained production traffic and real campaign migration remain untested. Repeat the integration and performance checks as each system is added.
