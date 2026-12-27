# 06.12 · Command Center integration and performance

The local Command Center passed the Step 06 workflows. The checks use synthetic campaigns, temporary database storage and an isolated browser. External delivery is blocked. The release version, schema and app behavior are unchanged.

## Repeat the checks

From the development directory, run `npm.cmd run test:command-center` for a fresh build, startup budget, [DM Home load test](../../scripts/integration/command-center-scale.mjs), [conflicts and recovery](../../scripts/integration/command-center-recovery.mjs) and all DM browser workflows. The shared `test:dm-flows` command expects an existing build.

Use `npm.cmd run test:integration` for the wider campaign, player and messaging checks, including the same DM workflows. For a comparable phone baseline, run `node scripts/performance/measure.mjs dist 3` after the build finishes. Avoid other heavy work during timings.

## DM Home under load

The [campaign fixture](../../scripts/integration/world.mjs) contains 100 players, 500 characters, 501 territories, 9,980 journal entries, 4,990 retainers and 9,983 hexes. The DM started with 497 pending sheet reviews, 500 private reminders, 500 private notes and 2,500 approved events. The test loads historical records in bulk before starting the clock. Its two active sessions use the app API.

[Chromium](../../scripts/performance/browser.mjs) emulated a 390 × 844 phone, fourfold CPU slowdown, 80 ms latency, 5 Mbps download and 1 Mbps upload. Each of three signed-in visits started from a blank page with an empty HTTP cache. The first two measurements start at navigation. The others start at the corresponding input or click. These are local results with simulated network conditions. Physical phones and a hosted service may differ.

| Measurement                       | First cold visit |   Median |
| --------------------------------- | ---------------: | -------: |
| DM Home search available          |         1,322 ms | 1,314 ms |
| First decisions and dates visible |         1,601 ms | 1,581 ms |
| Find Warrior 497                  |            30 ms |    22 ms |
| First decision heading visible    |            87 ms |    36 ms |
| Mark reviewed enabled             |           393 ms |   373 ms |

The test requires median landing and populated lists under three seconds and median search and selection feedback at most 100 ms. It distinguishes initial feedback from the time to load the full decision. Startup JavaScript totaled 126,774 gzip bytes across four files, within the 142,000-byte budget.

Each visit through opening the first review used one roster read, one unread count, one decision page, one date page, one sheet read and one sheet inbox read. The roster accounted for 152,052 of 156,678 uncompressed response bytes. Keep watching that request as the number of characters grows. No wallet, ledger, map or campaign log requests were necessary.

## Paging and recovery

After one review on the phone, another session of the same DM cleared the next open review and moved a reminder forward while the phone was offline. The reconnect closed the obsolete detail and showed the new deadline with one read of each of the four summaries.

The test then followed every page until the queue or history ended, including records with identical dates and times. The following medians cover local API calls without the phone network simulation.

| Collection                                 | Unique items | Pages | Median per page |
| ------------------------------------------ | -----------: | ----: | --------------: |
| Remaining reviews                          |          495 |    83 |           33 ms |
| Reminders                                  |          500 |    42 |           24 ms |
| Campaign log                               |        2,500 |   209 |           28 ms |
| Private notes                              |          500 |    42 |           23 ms |
| Administrative history filtered to the log |        2,500 |   209 |           30 ms |

The disconnected preview returned all 2,500 distinct event IDs in batches of at most ten. No actual bot handoff was attempted.

## Two devices and two DMs

- A player edited the same sheet with a review still open. The previous review and ruling preview both rejected outdated data. A fresh review cleared the notification.
- Two sessions of one DM competed to resolve one private event with different outcomes. One version succeeded. The two characters received separate messages and the DMs shared one log draft. Two different DMs competed to approve it. One version succeeded.
- A verified backup of all 74 tables was reopened in a fresh D1 instance. Replaying the successful commands returned the original receipts. The losing ruling and a changed request reusing the winner's ID were rejected. HP went from 9 to 6 and XP from 150 to 250 once. The single 1 gp bill remained open and the purse still held 3 gp.
- Each player saw only their own outcome. The second DM could see the shared draft and approval but could not read the author's private notes. The offline feed showed the approved text and excluded the superseded outcome and private content.

## Other regression coverage

The [campaign integration suite](../../scripts/integration/check.mjs) also exercised a 100,000-posting ledger in a separate stress case, character access, concurrent saves, training, payment races, scouting after downtime and recovery of 26,107 campaign records. In the large campaign the player wallet opened in 1,072 ms, character switching took 183 ms and save feedback took 93 ms at the median. The DM's explicitly opened wallet took 2,046 ms with 43 ms save feedback.

The DM workflows check the 320-pixel layout and desktop navigation, player and character archival, financial oversight, NPC correspondence, announcements, reminders, repeat delivery, multi-character rulings, the campaign log and the disconnected preview. Broader UI work remains in [Step 14.9](../step-14.md).

The [smaller phone benchmark](../../scripts/performance/measure.mjs) measured both roles three times with each cache setting. The player wallet opened in 1,156 ms cold and 742 ms cached at the median. DM Home search appeared in 1,024 ms cold and 551 ms cached. The first cold player sample took 145 ms to open Add Funds and 175 ms to open the ledger. The corresponding cold medians were 56 and 76 ms. All monitored interaction medians passed the 100 ms check.

The browser counts every JavaScript transfer through landing, including lazy chunks and transfer overhead. Cold medians were 144,802 bytes for players and 144,554 for DMs against the 145,000-byte limit. Cached visits transferred zero JavaScript bytes. With only 198 bytes of headroom on player startup, keep any Step 07 controls on demand and remeasure after changes to shared code.

Regression checks passed for 384 client tests, 293 Worker tests, 14 backup tests and 5 local safeguards. Both TypeScript checks passed.
