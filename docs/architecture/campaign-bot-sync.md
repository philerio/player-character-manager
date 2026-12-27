# 07.4 · Background monitoring and automatic synchronization

**Local simulation only.** The development app has no connection to Grok or the DM’s computer in the cloud. A [disposable test](../../scripts/integration/bot-sync.mjs) supplies the wake-up service and a separate SQLite receiver. The app’s scheduler runs on the local computer while its development services are running. No browser needs to stay open. When the computer sleeps, work waits for the next run.

## What wakes the bot

[08.18](campaign-bot-world.md) includes pending player chats and letters when the personal caller is configured. The signal carries no message text or participant details. A receiver can use `repliesPending` to check for work. Chat and letter content stay out of the event feed.

The [scheduler](../../worker/scheduled.ts) calls the [monitor](../../worker/botSync.ts). With no paired DM, distinct credentials and service binding it makes no bot requests. An enabled grant must still match the active DM. The local scheduler normally ticks every ten seconds. A future host will need its own schedule.

- A new or revised approval becomes eligible even if the event occurred years ago. Drafts, private notes and dismissed edits create no new work.
- Player edits still awaiting review can share that wake-up. The monitor uses the same eligibility rules as the [review queue](../../worker/sheetReviews.ts) and skips notifications already flagged for the DM. [07.5](campaign-bot-reviews.md) processes pending notifications in the same run.
- The monitor sends at most one generic signal per claimed batch. Empty checks stay on the server. The only body is `{"type":"campaign.work.available"}`. No names, notes, edits or links travel in the signal.
- The optional `CAMPAIGN_BOT_WAKE` service binding is supplied by the test harness only. Its internal address uses the reserved `.invalid` domain. The scheduler has no external URL, redirect handling or fallback network sender. The service checks a separate webhook credential. The receiver uses the connector credential for authenticated reads and confirmations.

## What counts as success

The [receiver routine](../../scripts/campaign-bot/sync.ts) runs on a trusted wake-up or on first connection. See [API 2.2](campaign-bot.openapi.json) and the [storage and recovery rules](campaign-bot-memory.md).

1. Call `readWork` to obtain the current grant revision, latest approved position, highest confirmed position and whether sheet notifications are pending.
2. Use the same grant revision for each `readEvents` call. Start from the receiver’s own committed cursor and checkpoint. The server's position is only a progress report. Never use it to skip records when restoring an older receiver file.
3. Save each page and its checkpoint together. One pass defaults to 100 pages of up to ten events. Run another pass while `more` is true, including when rebuilding a receiver that fell behind already confirmed progress. A new server check can also wake the receiver if unconfirmed work remains.
4. Call `confirmSync` with the committed position and the same grant revision. The server verifies the immutable approval marker and current permission. An old or duplicate receipt cannot move progress backwards. A receipt records the trusted receiver’s report. The server cannot inspect its disk.
5. Keep sheet reviews separate. A receipt never clears a player notification or approves a character change. The DM can act manually throughout.

## Recovery and retry timing

The original logs and review records remain the work queue. A single server setting, `backend.botSync`, records progress, last attempt, acceptance and retry timing for the current grant. There is no schema migration. Saving a claim compares the preceding state and checks the DM grant in one statement. Concurrent jobs cannot claim the same state twice. The retry deadline is saved before dispatch so a crashed scheduler recovers.

| Situation                                                  | What happens next                                                                                                                                                                          |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Service fails, redirects or takes longer than five seconds | Retry after one minute. Double the delay on consecutive missed runs, up to an hour.                                                                                                        |
| Service accepts the signal but never confirms or finishes  | Allow five minutes for the first accepted run, then increase the delay up to an hour. Acceptance alone leaves progress unchanged.                                                          |
| Only some pages are confirmed                              | Resume from the receiver’s saved position. Pending approvals remain eligible.                                                                                                              |
| Confirmation response is lost                              | The server retains a committed receipt. Replaying a routine preserves the saved entries and progress.                                                                                      |
| A DM handles the remaining work                            | The next idle check clears the retry delay without signaling.                                                                                                                              |
| Access is revoked                                          | Stop dispatch and deny new reads and writes. Existing copies stay on the receiver. A fresh grant rechecks historical work from the beginning and the receiver verifies its own checkpoint. |
| A restored source disagrees with the receiver’s marker     | Stop importing. Verify the campaign before resuming. Preserve the receiver file.                                                                                                           |

The local checks do not consume Grok usage. No live round trip has been attempted. A future connection still needs verified caller isolation, cloud storage, a trusted delivery service and explicit authorization. See [Connection health](campaign-bot-connection.md#078--connection-health-and-activity).

## 07.9 · Usage limits and interrupted work

The DM chooses the daily check schedule in Campaign Bot. Campaign Manager has no schedule for those checks. When the wake-up service reports a usage limit, **Needs your decision** shows a notice alongside the existing queue. DMs can review changes, resolve rulings, handle mail and act on their private drafts throughout. Players can keep editing. Open **Administration → Campaign Bot** for the latest status.

| Signal from the service                     | Campaign Manager behavior                                                                                                                                                                                    |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| HTTP 429 with a usable `Retry-After`        | Save the retry time from delay seconds or a UTC HTTP date. Hold automatic reviews and wake-ups until then, even across restarts, new work or a late event receipt. A zero or expired delay waits one minute. |
| HTTP 429 without a usable time              | Pause automatic reviews and wake-ups. Wait for Campaign Bot’s own scheduled check. A delayed wake-up cannot start recovery in the supplied receiver.                                                         |
| HTTP 503 with a retry time                  | Wait for both the service delay and ordinary failure backoff before another wake-up.                                                                                                                         |
| Timeout or failure without a reported limit | Keep pending work. Use the existing backoff and show the last result separately from a confirmed event sync.                                                                                                 |

The app cannot infer account usage from silence. An accepted request that later stalls follows the unfinished-run policy above. The local harness simulates the delivery service. The live provider’s quota reporting and check schedule remain unverified.

### Receiver and recovery

Use the [receiver routine](../../scripts/campaign-bot/sync.ts) with its default trigger for a generic wake-up. The trusted host calls `syncCampaignWork(memory, call, 100, "scheduled")` for checks initiated on Campaign Bot’s own schedule. Keep this trigger separate from player text and webhook data.

1. [API 2.6](campaign-bot.openapi.json) returns an optional `retryAt` in Unix milliseconds or a one-use `pauseId` from `readWork`. A timed pause stops both types of run. A generic wake-up also stops on an undated pause. Treat `CampaignPaused` as a reason to end this pass.
2. For an undated pause, the scheduled receiver calls `resumeWork` with the current pause ID and grant revision. This clears only that pause. Read work again before processing. If the resume response was lost, start with a fresh check. No bot operation can turn DM permission back on.
3. Give a resumed receiver five minutes to process pending work before a fallback wake-up if it stalls. Event receipts and sheet decisions retain their own progress checks. A change the DM handled during the pause leaves the queue. The database checks the pause and current sheet again before saving a bot decision.
4. Individual receiver requests time out after 30 seconds. The wake-up deadline is five seconds and the personal caller check has three seconds. The caller receives a cancellation signal. Slow responses cannot resume an expired request. A remote write may already have committed, so reconcile against saved records on the next pass.
5. Bot replies must still match the current letter in the DM reply queue. A manual reply, a newer delivered letter or **No reply needed** prevents an old proposal from being sent. A saved proposal stays private and can be discarded. A new letter can enter the queue again.

The existing `backend.botSync` record holds only progress, pause and timing metadata. The DM sees no pause ID, response body or private request. No schema migration is needed.

## Verification

Run `npm.cmd run test:bot-recovery` for usage pauses, delayed responses, revocation, phone takeover and scheduled recovery. The [disposable test](../../scripts/integration/bot-recovery.mjs) restarts the server, handles a review manually, adds a player edit and confirms that the returning bot acts only on the outstanding work.

Run `npm.cmd run test:bot-sync`. The [scheduler tests](../../worker/tests/botSyncChecks.ts) check concurrent jobs, privacy, mixed work, permission changes during writes, receipt ordering, timeouts and retry limits. The [integration test](../../scripts/integration/bot-sync.mjs) exercises the scheduled Worker, simulated service, real connector and receiver with 25 fictional events, interrupted confirmations, a restart, revocation, a verified database restore and an automatically received revision.
