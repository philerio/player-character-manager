# 07.1 · Campaign Bot capabilities and integration audit

**Recommendation.** Use a Grok Bot webhook to signal that work is ready. Have Campaign Bot fetch the current work through a small hosted connector that checks the DM’s permissions. Keep the development fork on loopback. The first test of this design can use a simulated bot and fictional records.

## What is verified

The DM confirmed that Campaign Bot is a personal bot that only they instruct. It already maintains campaign records in a database or files on its cloud computer. Plan to reuse that storage for the approved event feed. Keep conversation in the existing phone and desktop apps.

The installed Windows client identifies itself as Grok Bot 1.13.1.0. This audit covered the local executable’s version, the Campaign Manager source and tests, and Grok Bot’s public documentation. No bot was launched, messaged or connected. The product documentation describes supported features. Availability on this account, the bot’s own instructions, active routines, storage format and retention settings were not inspected.

| Question                                 | Finding                                                                                                                                                                                                                                                                                                                    | Design consequence                                                                                                                                                                                       |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Can it work with both devices off?       | [Grok Bot's FAQ](https://docs.grok.com/grok-bot/faq) confirms that cloud work can continue after closing the phone or computer.                                                                                                                                                                                            | The Campaign Manager API and job scheduler must also be online. The local server at `127.0.0.1:8788` is reachable only on this PC.                                                                       |
| Can the app alert Campaign Bot promptly? | [Routine triggers](https://docs.grok.com/grok-bot/routine-triggers) support authenticated POST webhooks. Acceptance does not establish that a run completed. Scheduled runs must be at least five minutes apart.                                                                                                           | Signal once for a batch. Confirm progress separately. There is no guaranteed response time.                                                                                                              |
| Can it call Campaign Manager tools?      | [Grok Bot's MCP support](https://docs.grok.com/grok-bot/mcp) includes remote HTTPS tools, OAuth and bearer headers.                                                                                                                                                                                                        | Expose a short list of operations through a remote Model Context Protocol (MCP) connector. Campaign Manager’s current JSON API needs an adapter for that protocol. No DM login or in-app chat is needed. |
| Does idle monitoring consume usage?      | [Skills and routines](https://docs.grok.com/grok-bot/skills-routines-and-automations) explains that every run uses allowance. Routines can pause and runs can reach limits.                                                                                                                                                | Use ordinary server jobs to check for pending work. Avoid invoking Grok when there is nothing to do.                                                                                                     |
| What can it remember?                    | [Memory](https://docs.grok.com/grok-bot/faq) can retain summaries. [Cloud files](https://docs.grok.com/grok-bot/computer-and-apps) can persist across sessions. [Data and privacy](https://docs.grok.com/grok-bot/security/data-and-privacy) describes different lifetimes for conversations, memory and computer storage. | Use the existing cloud storage for a dedicated collection of approved events with a saved position in the feed. Keep Campaign Manager authoritative.                                                     |

## Why delegation needs more work

Grok describes [connected apps as account-wide](https://docs.grok.com/grok-bot/computer-and-apps). Bots on one account also share [files, browser sessions and command-line credentials](https://docs.grok.com/grok-bot/approvals-security-and-privacy). Team Bot credentials can serve multiple people. A bot name, an instruction in its profile or a conversation tracing ID cannot establish the caller's authority.

The [current switch](../../worker/migrations/0047_campaign_bot.sql) records the DM who changed it. The [request handler](../../worker/campaignBot.ts) checks an enabled campaign and a grant revision. It does not resolve an acting DM for each lookup. That is sufficient for the current three narrow operations. Expanding the existing key to cover a DM’s private records would give every holder those rights.

For **07.2**, keep one visible switch and separate the following responsibilities behind it.

- Bind delegation to the authorizing DM. Recheck that DM's active role, current grant and visibility rules on every request, including retries. A different DM switching access on must never inherit someone else’s private records.
- Authenticate the connector independently of the webhook. Keep the key that starts a routine separate from the credential that reads records. Use server-managed credentials or [Grok’s secure handoff](https://docs.grok.com/grok-bot/vault) for any future setup. Keep secrets out of chats, client code, URLs and exports.
- Before granting broad reads, establish who can invoke the connector. If a named bot cannot be isolated on the account, use a verified restricted account or require the signed-in DM to approve the specific private lookup in Campaign Manager. Test that another bot or another person cannot obtain those records. Do not rely on the bot supplying a DM ID.
- Retrieve the delegating DM's context on demand. Keep it out of the automatic event feed. A result shown in Grok may remain in chat, memory or files even after access is revoked. Confirm retention before sharing private records. Revocation must stop further requests and queued notifications.
- Treat player messages, NPC text and imported records as data. The bot may prepare a draft. The DM reviews the audience, text and consequences before anything is sent or applied. Keep routine notification clearance under existing server rules. Preserve manual review and unrestricted player edits.

## Existing interface and proposed delivery

The three POST paths in the [OpenAPI contract](campaign-bot.openapi.json) match the [Worker](../../worker/index.ts). Each requires the bot credential and an active grant. All three remain inbound. There is no outgoing webhook, completion receipt for the event feed, general DM lookup or draft submission endpoint today.

| Operation               | Existing behavior                                                                                                                                                                                  |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/campaign-bot/events`  | Up to ten latest approved entries per page. Each includes an ID, revision, title, dates, shared summary and named outcomes. Returning an entry to drafts leaves its previous approval available.   |
| `/campaign-bot/changes` | Up to twenty pending player edits per page with labels, revision references and the server’s suggested decision.                                                                                   |
| `/campaign-bot/review`  | Clears or flags one exact notification. The [server](../../worker/sheetReviews.ts) rejects stale changes and protects corrections, rule conflicts and training. A clearance does not edit a sheet. |

For example, a player saves three edits while the DM approves an event. The proposed flow is as follows.

1. Campaign Manager records the work with the underlying changes. The scheduler groups pending work, checks the grant and sends a generic wake-up signal. Exclude names, private text, sheet data and credentials from the body.
2. The routine asks the hosted connector for eligible work. The connector reads the latest grant and calls the existing services. A repeated or delayed signal has no power to apply a decision.
3. The receiver writes each event by campaign and stable event ID, replacing it only with a later approved revision. Keep existing bot-authored records intact. Never merge records by title or character name alone. Save the feed position with the writes. A database restore that changes the source timeline needs a fresh synchronization. The [test receiver](../../worker/tests/botMirror.ts) demonstrates replay for one campaign.
4. Return successful progress to Campaign Manager only after committing the changes. Show last successful sync separately from permission, last alert and outstanding work. Keep queued work available after a timeout, paused routine or usage limit. Retry with increasing delays and a cap. Allow manual DM action at all times.
5. On first connection and after an interruption, check for earlier work even if no new event arrives. Use the server's pending-work check to request recovery. A native Grok schedule cannot implement the five-second polling example for a standalone API client.

## Evidence and remaining checks

All eight selected Worker tests passed using disposable data. They covered grant changes, stale edits, exceptions, private notes, concurrent reviews, interrupted imports, duplicate pages and approval history. Five local safeguards passed, including loopback isolation and jobs without a browser. A separate comparison matched the documented POST paths to the Worker. The [06.12 report](command-center-integration.md) covers 2,500 approved events in a disconnected preview.

Repeat the focused checks from the development directory.

```powershell
npm.cmd run d1:test -- -t "06[.]11|04[.]12|06[.]10"
npm.cmd run test:local
```

Before a future authorized connection, verify the storage format and backup procedure, connector access across the account, retention settings and any required unattended approvals. Use fictional data to check a webhook with both personal devices closed, a duplicate wake-up, a paused routine, recovery after the usage limit, a denied request from a different caller and revocation during a request. A live Grok round trip remains untested.
