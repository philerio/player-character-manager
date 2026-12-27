# 04.14 · Character integration and performance

[Step 04](../step-04.md) · [Original integration checks](integration.md) · [Performance targets](performance.md)

## Run locally

With Node 24 and Chrome or Edge available in the development folder, run `npm.cmd run test:integration`, then `npm.cmd run benchmark`. Use an otherwise idle computer when timing the browser. The first command checks the build budget and a separate 100,000-posting ledger before opening two temporary browser profiles against a disposable Miniflare database. The second repeats the budget and ledger checks and measures the smaller campaign with cold and warm caches. Both use loopback. The fixtures use synthetic credentials and never need the running campaign database, live login or Campaign Bot.

## Character coverage

The [world generator](../../scripts/integration/world.mjs) starts with 100 players, one DM, 500 characters and 501 territories. The [complete sheet checks](../../scripts/integration/complete.mjs) add weapons to 448 Fighters and 49 Clerics. Each Cleric gets 500 XP, a prepared spell and an active condition with a private DM note. Three older characters start with incomplete records to test migration behavior. The later workload includes 10,480 journal entries, 5,140 retainers and 10,383 hexes.

- Verify that browsing the roster does not fetch individual sheets. Open a Cleric, confirm the equipped weapon, XP and adjusted AC, and compare the printout with the screen. Tap all nine armor types with the equipped footman’s mace and compare the printed column names and modifiers. The sheet tests also compare all 59 weapon rows across nine columns with the app’s stored values. These checks verify consistent use of the table. Independently checking all 531 entries against the original cards would require a separate source audit. Check private-note exclusion and mobile width. Change the carried coins in a separate owner session and verify that printing stops until the saved data is refreshed.
- Tab across the first group boundary, scroll to the final player, switch characters and reload. Confirm the selection survives. Check that looking at a sheet alone never opens a purse or triggers collections.
- Test simultaneous edits from independent player and DM sessions, an autosave whose reply arrives after a character switch, interrupted service and a new sign-in with cleared site storage. Also check the registration, gear, spell, training, condition and DM review flows from their respective steps.
- Have 100 owners save their secondary skills in groups of 20, replay the same commands and verify one new revision per character. Preserve all class levels and XP. Try cross-account reads of all five parts of a sheet and a cross-account edit. Race two HP changes on one revision and require exactly one success. Restart the service, retry both and compare the sheet, equipment, conditions, spells and training. Ignore server clock readings in that comparison.
- Export the populated database after registration and verify the restored schema, table contents, linked histories and counts against the source. Saving a local draft alone does not guarantee recovery after clearing that device.

## DM selector

The 04.13 mobile run measured a 111 ms median and a 206 ms first opening. A browser trace showed that the first eight player groups did not fill the menu. The observer requested another twelve as it opened. The selector now starts with twelve groups, uses a smaller scroll margin and draws the disclosure chevron in CSS. Keyboard focus on the last visible player makes the next batch available immediately. The roster stays in its original order. No change to permissions, API responses or saved selections is required.

## Measurement method

The simulated phone uses a 390 × 844 viewport, 4× CPU throttling, 80 ms latency, 5 Mbps download and 1 Mbps upload. The large-campaign check takes the median of three cold HTTP-cache visits with a valid session. The wallet target is under three seconds, switching is under one second and median feedback is at most 100 ms. The first opening is tracked separately. Full sheet, print and confirmation times are individual observations. Roster time includes loading the login form and signing in. The sheet byte count includes the three response bodies for the saved sheet, inventory and conditions. These figures describe the local simulation, without hosted latency or large uploaded images.

## Large campaign results

| Simulated phone           | Usable wallet | Character menu | Campaign confirmed | Switch | API response bodies |
| ------------------------- | ------------: | -------------: | -----------------: | -----: | ------------------: |
| Player                    |        944 ms |          49 ms |           1,048 ms | 163 ms |             3,123 B |
| DM                        |      1,211 ms |          93 ms |           1,506 ms |      — |           178,514 B |
| Player with large history |        867 ms |          31 ms |           1,858 ms | 173 ms |           530,351 B |

The three DM openings took 188, 77 and 93 ms. An earlier run of this layout measured 188, 95 and 84 ms. Both medians meet the target. The first opening still took longer than 100 ms. Keep recording it separately as the menu grows. The large DM response and the busy character’s history remain the biggest transfers.

The DM reached the roster in 931 ms, opened the equipped Cleric in 667 ms and saw the print preview in 450 ms. The initial sheet reads totaled 1,197 bytes. Printing and the full combat reference did not add startup scripts. Four startup files totaled 473,095 minified bytes and 141,225 gzip bytes. That leaves 775 compressed bytes before the 142,000-byte limit. Load the Step 05 inbox on demand.

## Smaller campaign and ledger

The initial check found a 116 ms median for the DM opening the ledger with a warm cache. The first eight entries now fill the visible area while the browser paints the dialog. The rest of the 50-entry page renders on the next frame. The benchmark times the visible dialog and checks that all 50 rows arrive. A separate test changes the page during this process and checks every entry in order. There is no new limit on the transaction history.

The SQLite test adapter now returns rows for batched reads. Previously it dropped those results, causing the DM review request to fail on the benchmark server. The benchmark checks that the inbox finishes loading and fails on API errors.

The bundled demo used to stall while waiting for the same startup code that was waiting on the demo service. The build now puts the shared class names and equipment catalog in the runtime bundle, which loads first. The benchmark checks that the player and DM demos both open Rowan Ashford’s wallet with ledger entries and make no database API requests.

For the smaller campaign, `node scripts/performance/measure.mjs dist 5` made five cold and five warm visits per role after the build. The table shows medians. Each cold visit transferred 142,429 bytes of JavaScript including request overhead. Each warm visit reused the cached scripts.

| Simulated phone | Usable wallet | Open ledger | Character menu | Switch |
| --------------- | ------------: | ----------: | -------------: | -----: |
| Player, cold    |        962 ms |       84 ms |          28 ms | 167 ms |
| Player, warm    |        720 ms |       82 ms |          21 ms | 173 ms |
| DM, cold        |        950 ms |       89 ms |          33 ms |      — |
| DM, warm        |        665 ms |       91 ms |          34 ms |      — |

Individual interactions can take longer. On the first cold visit the player wallet took 2,091 ms and the ledger opened in 195 ms. The interrupted feature download, retry and recovery of a confirmed journal edit after clearing site storage all passed.
