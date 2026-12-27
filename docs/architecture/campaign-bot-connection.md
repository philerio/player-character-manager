# 07.2 · Campaign Bot authentication and connection

Campaign Manager has a local server endpoint and a simulated client. The running development app stays unpaired and off. This step has no external delivery, database migration or copy of the DM’s personal bot data.

## What the DM controls

Open **DM Home → Administration → Campaign Bot**. The preview works without a paired account, credentials or a connection. It shows the latest approved versions. A single switch controls the feed, routine sheet reviews and any separately verified private requests.

| State                                  | Meaning                                                                                                                                       |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| No DM paired                           | A DM can preview. Nobody can turn access on.                                                                                                  |
| Paired, missing or invalid credentials | The paired DM may exercise the switch in a disconnected test. API access stays blocked.                                                       |
| Paired and off                         | The connector is blocked even if the key is correct.                                                                                          |
| On and allowed                         | A correctly authenticated request can use the authorized tools. This says nothing about whether the bot is running or caught up.              |
| On and blocked                         | The saved permission no longer matches current authority. Check the pairing, revoke the old grant and have the paired DM approve a fresh one. |

Only the paired DM can turn access on. Any active DM can stop it, including if the owner is unavailable. This preserves the existing emergency stop. A player cannot inspect or change these settings. Turning access off does not erase copies of records already received.

## 07.8 · Connection health and activity

Open **DM Home → Administration → Campaign Bot** or choose **Refresh** for a dated snapshot. The page reads local records without sending a wake-up, running a sync or making a personal request. Permission and service configuration describe what the server allows. There is no live heartbeat. A quiet campaign may have no recent activity even when everything is working.

- **Last confirmed event sync** advances when Campaign Manager receives a valid receipt for newly saved events under the current permission. A successful wake-up means the receiver accepted the request. The next attempt uses the scheduler’s retry rules and only appears while work is pending and automatic delivery is authorized. The server must be running to perform it.
- **Events awaiting sync** counts the latest approved version per event after the confirmed position. A newer draft preserves the previous approval. A fresh grant starts unconfirmed. While disconnected, the screen can still show the available approved events.
- **Sheet changes** counts outstanding player edits eligible for review. Flags stay separate for DM follow-up. **Your pending drafts** opens the signed-in DM’s own review queue, even with permission off.
- **Recent activity** shows up to 12 dated actions. These include access changes, sheet decisions, that DM’s draft history and the latest confirmation and wake-up results for this permission period. For attribution of access changes and sheet decisions, use Administrative history. Private lookup queries, draft text, player content, service responses and credentials stay out of the status report.

The DM-only `chronicle.bot` request accepts optional `health: true`. The event preview still requires an explicit `after` cursor. Invalid progress yields an unknown sync state. If the report cannot load, the permission switch remains available. The existing `backend.botSync` setting gains an optional last failure time. No migration or external bot API change is needed.

Run `npm.cmd run test:bot-health` for the Worker and phone checks with a disposable campaign. The Command Center scale check includes a separate status request after the DM Home measurements.

## Server boundaries

[The connection check](../../worker/botConnection.ts) uses the following server settings. No browser or bot request can choose the DM.

| Server binding             | Purpose                                                                                                                 |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `CAMPAIGN_BOT_DM_ID`       | Identifies the one DM by stable player ID. The latest enabled grant must have been made by that same active DM.         |
| `CAMPAIGN_BOT_KEY`         | Authenticates incoming connector calls. Existing keys alone no longer enable access.                                    |
| `CAMPAIGN_BOT_WEBHOOK_KEY` | Used only to authenticate wake-ups. Optional for inbound use. Reusing the API key disables both paths.                  |
| `CAMPAIGN_BOT_WAKE`        | Optional service binding supplied only by the local test harness.                                                       |
| `CAMPAIGN_BOT_CALLER`      | Optional independent verifier for [personal DM lookups](campaign-bot-lookups.md). Supplied only by the disposable test. |

Credentials stay outside source control, backup exports and user interfaces. Use separate random credentials of 32–256 non-whitespace characters. Never put them into chat or an ordinary request body. A future hosted installation should disable the switch before changing the owner or restoring a backup, replace the appropriate credentials and deliberately reauthorize. Verify the current account before turning permission back on.

[The Worker](../../worker/index.ts) authenticates bot requests before parsing their bodies. It accepts POST with a bearer header, no Origin or query parameters, and a maximum body size of 64 KiB. The [handler](../../worker/campaignBot.ts) checks the latest grant and active DM before and after each operation. A [review write](../../worker/sheetReviews.ts) additionally checks the same grant, active DM, current character owner and edit revisions in the database statement itself. Revocation prevents further work. A completed action remains in history.

**Caller identity remains limited.** This authenticates possession of a credential delegated by one DM. It cannot prove that the requester is a particular named bot on a shared Grok account. [Grok's app connections are account-wide](https://docs.grok.com/grok-bot/computer-and-apps). For [07.6 private lookups](campaign-bot-lookups.md), the connector must also present a one-use proof of the exact personal DM request. Keep this capability disabled until a trusted service can verify the caller. Tool arguments, trace IDs, user-supplied names and player text confer no authority.

## Connector contract

The [local MCP adapter](../../worker/botMcp.ts) offers stateless JSON responses over [Streamable HTTP](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports) at `/campaign-bot/mcp`. It supports initialization, notifications, ping, listing tools and calling tools. The versions it can negotiate are `2025-11-25`, `2025-06-18` and `2025-03-26`. There is no session that can outlive the permission check, no streaming GET and no generic API dispatcher. A message without an ID never runs a tool.

| Tool             | Direct POST               | Allowed work                                                                                                                                  |
| ---------------- | ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `readEvents`     | `/campaign-bot/events`    | Get up to ten approved entries using the previous cursor.                                                                                     |
| `readWork`       | `/campaign-bot/work`      | Check pending work, the current grant revision and any usage pause.                                                                           |
| `resumeWork`     | `/campaign-bot/resume`    | Resume an undated usage pause on [Campaign Bot’s scheduled check](campaign-bot-sync.md#079--usage-limits-and-interrupted-work).               |
| `confirmSync`    | `/campaign-bot/confirm`   | Acknowledge a committed event position for this grant.                                                                                        |
| `readChanges`    | `/campaign-bot/changes`   | Get up to twenty outstanding player edits. Supply the grant revision from readWork for automatic reviews.                                     |
| `reviewChange`   | `/campaign-bot/review`    | Clear one routine notification or flag it for a DM.                                                                                           |
| `lookupCampaign` | `/campaign-bot/lookup`    | Read campaign records under the paired DM’s visibility rules. Requires separate verification of each personal instruction.                    |
| `prepareDraft`   | `/campaign-bot/drafts`    | Prepare [rulings and correspondence](campaign-bot-drafts.md) under a separate personal proof. Delivery requires the DM’s review and approval. |
| `replyToPlayer`  | `/campaign-bot/reply`     | Send a [direct reply](campaign-bot-world.md) to the current chat or letter with a fresh personal proof.                                       |
| `saveMapDraft`   | `/campaign-bot/map-draft` | Apply verified private map edits and alert the paired DM. Requires a fresh personal proof.                                                    |

Both interfaces call the same services. [Contract version 2](campaign-bot.openapi.json) requires copying `grantRevision`, `id`, `through` and `sheetRevision` from a single change, adding `result` as `clear` or `flag`. Repeat an unchanged request after a lost response. If permission or data changed, fetch the queue again and reassess. Never substitute a fresh revision into an old decision. Tool failures can have HTTP status 200, so inspect JSON-RPC errors and the tool result's `isError` before recording success.

The wake-up preparation function rechecks the grant and creates only a generic work signal with a separate authorization header. The [07.3 receiver](campaign-bot-memory.md) persists approved entries. [07.4](campaign-bot-sync.md) coordinates background dispatch, confirmation and recovery in a disposable test.

## Verification

Run `npm.cmd run d1:test -- -t "07[.]2|06[.]11|04[.]12"` for the grant, credential separation, review and race tests. Run `npm.cmd run build` and then `node scripts/integration/bot-connection.mjs` for the [browser and disposable Worker test](../../scripts/integration/bot-connection.mjs). The latter starts with a fresh generated credential, verifies the connector handshake through the DM switch, revokes access and checks it again after a restart. It never uses the running app's keys or data. The same workflow is included in `npm.cmd run test:command-center`.
