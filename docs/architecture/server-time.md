# 03.7 · Server time and background jobs

[Step 03](../step-03.md) · [Automatic saves](automatic-saves.md) · [Recovery](recovery.md)

## Test the local app

Start the app with `npm.cmd run dev`. The [launcher](../../scripts/local.mjs) starts Vite, the Worker and a [loopback scheduler](../../scripts/local-jobs.mjs). The API-only command also runs jobs. Look for **Local campaign jobs running** in the console. Leave that process running when closing the browser. If the computer sleeps or the server stops, processing pauses. Confirmed deadlines stay in D1 and overdue work resumes on restart.

1. Choose a synthetic character with a fighting force and ten available soldiers. Start scouting an undiscovered hex. **Awaiting confirmation** means the order is still a device draft. Wait for confirmation before closing the browser or clearing storage.
2. Sign in as the DM to see the duration and deadline. The player sees the one-to-three-day range. **Complete Mission** lets the DM resolve a confirmed mission early. A later job leaves the outcome intact.
3. Reopen the character to see the saved result. A visible page normally checks for changes every 30 seconds. Opening a report remains a separate decision that can reveal a hex. Test custom orders without configuring Discord. Notices stay in the local outbox.

Run `npm.cmd run d1:test -- -t 03.7` for the [Worker tests](../../worker/tests/d1.test.ts). They use disposable databases and controlled time to exercise delayed runs, deleted sessions, overlapping invocations, an intervening DM command, a replaced lease, casualties, a failed commit, a leap year, daylight saving time and multiple missed months. Leave the computer clock and development data unchanged.

## Time and orders

- The [Worker](../../worker/gameRules.ts) sets a scout's start to the current server time and rolls 1d3 elapsed 24-hour days. The [database transaction](../../worker/game.ts) saves the assignments, mission ID, deadline, receipt, revision and queued notice together. A matching retry replays the receipt. A conflicting reuse of the order ID fails.
- Existing confirmed missions retain their deadlines. Legacy scouting drafts can carry old timing fields for exact retries. The server ignores them when setting a new deadline. Recovery links old timers by character, territory, hex and order identity. Unmatched legacy data remains available to export. No browser timer starts or resolves a patrol. The older `scouting.complete-due` command checks the saved deadline. The legacy `scouting.notify-start` action no longer creates a separate alert.
- Custom orders accept a campaign date from today onward and 1–365 days. The Worker uses Eastern midnight for new orders and preserves the original zone for older date-only records. Duration still uses 24 hours per day across clock changes. A delayed pass can both start and finish an order. The selected officer stays assigned until the order ends.
- Successful responses supply `X-Campaign-Time`. Bootstrap supplies `campaignTimeZone`. The [display clock](../../src/app/campaignClock.ts) advances using elapsed browser time between responses. Offline displays are estimates. The Worker decides whether a deadline has passed.

## Scheduling and recovery

The [scheduler](../../worker/scheduled.ts) uses the existing D1 schema through 0023. The local launcher calls the emulator's scheduled handler about every ten seconds. Each pass advances the cursor by one active character, wrapping without an empty pass. A full rotation takes roughly ten seconds per character plus processing time. Jobs use real time. Campaign movement and travel rules remain in Step 09.

Since [03.9](integration.md), the same pass can also process one other character with an overdue scouting mission or a custom order due to start or finish. The oldest eligible deadline goes first. Both the character and player must be active. A failed character waits for its regular retry so a broken order cannot hold up other deadlines. Projects, population and orders without usable deadlines still rely on the rotation. A large backlog can take multiple passes.

The `backend.scheduler` setting records a run ID, times and a sanitized outcome. A job holds a two-minute lease. The commit checks both the run ID and character revision. A stale runner cannot replace a newer cursor or status. A crash after commit can cause a repeat visit. Terminal mission states, project completion markers and period checkpoints protect the result. The scheduler also clears a bounded number of expired challenges and retired media files. Hosted Cron and external delivery stay disabled.

Field expansion and farmland development use saved deadlines. Population updates use the start of the last calendar day in the campaign zone. Each character's `jobs.population.<characterId>` checkpoint commits with the changes. On the first pass, unmarked settlements keep their population until a boundary. Existing dated hex records can establish missed work. Since population is a snapshot of supportable residents, multiple missed months produce one update from the current saved allocation. Unopened scouting results retain their population credit without exposing the hex.

Wallet collection still follows the [owner activity rules](../step-02.md). Jobs never collect wages, taxes, income, recurring expenses or obligation payments.
