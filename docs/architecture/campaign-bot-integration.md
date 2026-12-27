# 07.10 · Campaign Bot integration and performance

The local tests exercise Campaign Manager, the database and the receiver together. A test service stands in for the personal bot. It verifies requests with temporary credentials and accepts simulated wake-ups. The tests use fictional data and temporary browser profiles. They never sign in to Grok or use the development campaign.

## Repeat the checks

From the development directory with Node 24 and Chrome or Edge installed, run `npm.cmd run test:campaign-bot`. It builds the app, checks the startup budget, runs the Step 07 Worker tests, then runs the integration scripts for 07.2 through 07.10. `npm.cmd run test:bot-flows` uses an existing build. The Command Center and wider integration suites include these flows.

For a focused run after a build, use `node scripts/integration/bot-integration.mjs` and `node scripts/integration/bot-scale.mjs`. Run `node scripts/performance/measure.mjs dist 3` separately to compare ordinary player and DM startup. Avoid running other heavy jobs during browser measurements.

## What happens when two sessions approve the same ruling?

The [combined test](../../scripts/integration/bot-integration.mjs) uses two DMs, two simultaneous sessions for the authorizing DM and two players.

- A private lookup returned only the authorizing DM’s note. A player’s NPC reply contained text resembling a command. It stayed in the letter. A lookup credential could not authorize a proposal, and revoking access during verification stopped the pending write.
- Retrying the same proposal created one private draft. Neither the other DM nor the player could open or approve it. The bot had no approval operation. A player’s HP edit invalidated the original preview, and the authorizing DM could still edit the saved draft after switching access off.
- Both DM sessions submitted the new preview with different command IDs. One won and the other received a conflict. HP went from 9 to 6 and XP from 150 to 250. One 1 gp bill remained open and the purse kept all 3 gp. Each player received only their own outcome.
- The campaign log held one shared draft. The second DM edited and approved the log outcomes. Only the reviewed text reached event memory. Private notes, player mail and the original player-facing outcomes stayed out.
- The test dropped the confirmation response after the server processed it, restored a 75-table campaign backup and retried both approvals and synchronization. The successful command returned its original receipt. The competing command still failed. Messages, effects, the bill and the approved event remained single.

The earlier suites also cover all 29 lookup topics, NPC and DM correspondence, announcements, exceptions, training, expiry, revocation, usage pauses with and without a reset time, and scheduled recovery. During a pause the DM can act manually. The bot controls its own check schedule.

## Large campaign

The [scale test](../../scripts/integration/bot-scale.mjs) uses the [shared world](../../scripts/integration/world.mjs) with 100 players, 500 characters, 501 territories, 9,980 journal entries, 4,990 retainers and 9,983 hexes. The test adds 2,500 approved entries, brings the queue to 500 player edits and prepares 120 private letters of roughly 12 kB each through the draft API.

One simulated wake-up covered reviews and event synchronization. Five consecutive receiver passes finished in **20.38 seconds** locally. Each pass processed at most 100 pages of approved events and 100 review decisions. All 2,500 entries reached memory. Of the 500 edits, 499 cleared automatically. A Fighter’s Strength change from 16 to 6 remained flagged for the DM even after the player corrected it to 18. The correction stayed on the sheet. All 120 drafts remained pending.

A further scheduled tick produced no wake-up. An idle receiver check read the work state and event feed once each with no further decisions or writes. The timing excludes setup, scheduling delays, network round trips to a hosted bot and any model inference. The receiver made 500 separate review calls. Remote latency will matter for a large backlog.

## Phone performance

[Headless Chromium](../../scripts/performance/browser.mjs) simulated a 390 × 844 phone with 4× CPU slowdown, 80 ms latency, 5 Mbps down and 1 Mbps up. Three signed-in visits started with an empty HTTP cache and the full backlog waiting. The first measurement starts at navigation. Each other measurement starts with its own click. The test measures receiver catch-up separately.

| Measurement                      | First visit |   Median |
| -------------------------------- | ----------: | -------: |
| DM Home with draft count         |    1,450 ms | 1,449 ms |
| Feedback on opening Campaign Bot |       27 ms |    22 ms |
| Health totals visible            |      371 ms |   338 ms |
| First 12 draft summaries         |      528 ms |   344 ms |
| Feedback on opening a letter     |       78 ms |    24 ms |
| Full letter ready to edit        |      128 ms |   128 ms |
| Delivery preview visible         |      126 ms |   126 ms |

The checks require median DM Home readiness below three seconds, feedback within 100 ms and each completed bot view below one second. Recent activity and the delivery preview fit at 320, 390, 768 and 1,280 pixels wide. Paging forward and back preserved the list order.

DM Home read the roster, unread count, decisions and dates. It loaded neither the bot screens nor their data before selection. The roster was the largest response at 152,052 bytes. Opening the tools added four reads for status (790 bytes), summaries (1,940 bytes), the selected letter (12,508 bytes) and its preview (12,427 bytes). These are uncompressed JSON sizes. Across ten pages each draft appeared once and no letter body appeared in the list. A page took 18 ms at the median without network simulation.

## Startup and regression checks

The smaller [startup benchmark](../../scripts/performance/measure.mjs) measured median player wallet readiness at 1,081 ms cold and 680 ms cached. DM Home search took 989 ms cold and 536 ms cached. In the first cold player visit, Add Funds took 124 ms and opening the ledger took 167 ms. Their cold medians of 58 ms and 61 ms passed the 100 ms target. The interrupted download, retry, confirmed autosave and isolated demos also passed.

The build started with four JavaScript files totaling 412,860 bytes, or 126,856 bytes gzip. The browser also counts lazy scripts fetched before landing and transfer overhead. A cold visit transferred 144,880 bytes for the player and 144,919 for the DM. Cached visits transferred zero. The DM result is just **81 bytes below the 145,000-byte budget**. Load the Step 08 editor and map data on demand and repeat the browser benchmark when changing shared startup code.

The build and both TypeScript checks passed. The regression run passed 384 client tests, 343 Worker tests, 15 backup tests and five local safeguards. The Campaign Bot suite repeats 50 of those Worker tests before the integration scripts.

## Limits of this result

The checks verify local API permissions and how the app handles text, retries and competing updates. They cannot predict how a live model will interpret a player’s wording. Before connecting any real service, verify that only the intended personal bot can make private requests and confirm the provider’s retention settings. Test on physical phones and over the actual service connection before release. The fork stays disconnected.
