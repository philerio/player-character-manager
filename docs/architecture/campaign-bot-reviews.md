# 07.5 · Automatic character sheet reviews

**Local simulation only.** The development app stays disconnected and reviews remain available to DMs. The [test campaign](../../scripts/integration/bot-reviews.mjs) uses a simulated wake-up service and the actual review code. No Grok account or live data is involved.

## What the DM will see

Players can save the same field repeatedly. Each save takes effect immediately. Under the existing delegation, Campaign Bot can acknowledge a notification or leave it with the DM. The bot has no tool to change a sheet, grant a rule exception, approve training, charge a wallet or send feedback.

| Situation                                                    | Result                                                                                 |
| ------------------------------------------------------------ | -------------------------------------------------------------------------------------- |
| The save passes the app’s rules                              | Clear the notification. Keep the saved edit in **Sheet changes → Show all activity**.  |
| An edit conflicts with a rule, even if a later edit fixes it | Flag the original edit. A later routine clearance does not clear an earlier flag.      |
| The DM requested a correction                                | Leave subsequent edits with the DM for follow-up until the DM marks them reviewed.     |
| A player requests training                                   | Flag the request. The training decision remains with the DM.                           |
| A DM reviews the character during a run                      | Discard the stale decision and reread the queue. A completed DM review stays complete. |

**DM Home → Needs your decision** keeps outstanding reviews grouped by character. Training has its own decision. The administrative history records individual decisions by Campaign Bot and why an item was flagged. Clearing a notification does not mark a DM’s inbox letter read or alter the original activity.

## Processing a wake-up

The [receiver](../../scripts/campaign-bot/sync.ts) checks pending work, synchronizes approved campaign events and invokes the [review routine](../../scripts/campaign-bot/reviews.ts) if changes are waiting. Event confirmations and notification decisions are independent. Only approved events enter persistent campaign memory.

1. Use the current grant revision from `readWork` for the whole pass. [API 2.3](campaign-bot.openapi.json) accepts this optional revision on `readChanges`. Existing direct clients can still send an empty object. The DM switch and active role are checked on every call.
2. Validate up to 20 changes in save order before sending any decisions from that page. The [server](../../worker/sheetReviews.ts) classifies the current sheet and each edited sheet revision. The receiver uses structured rule results. Descriptions, player text and display messages cannot supply instructions.
3. Submit only the grant revision, activity ID, latest activity ID for the character, sheet revision and decision. The server checks the rules again and guards the exact revisions and authority in the write. Each activity can have only one decision.
4. On a `review_changed` conflict, skip the other decisions for the same stale character snapshot, finish unrelated items and fetch a fresh page. A changed grant stops the old run. A malformed response or lost connection leaves unhandled work available. The next run reads pending changes again.
5. A pass processes at most five pages to bound each run. The [scheduler](../../worker/botSync.ts) can signal again after 30 seconds if the oldest outstanding edit advanced. The normal retry delay applies when there is no progress. A quiet queue sends nothing.

## Verification

Run `npm.cmd run test:bot-reviews` for the [routine tests](../../worker/tests/botReviews.test.ts), [scheduler checks](../../worker/tests/botSyncChecks.ts) and a disposable campaign. The integration test exercises 23 consecutive edits, a mixed event and review batch, a corrected rule conflict, manual review during a run, training, access revocation and administrative history. No database migration or UI change is required.
