# 07 · Grok Bot integration

**07.1 · Capabilities and integration audit complete locally.** The [audit](architecture/campaign-bot-audit.md) recommends a webhook for pending work and a hosted connector for authorized requests. Grok connections can be shared across bots on one account. Verify who can invoke the connector before allowing private lookups. The [06.11 API](architecture/campaign-bot.md) began with an approved event feed and delegated sheet reviews. The local fork stays disconnected.

## Campaign decisions

- **Campaign Bot is personal.** Only the DM gives this bot instructions. Plan to sync approved events into its existing cloud database or files and preserve its prior records.
- **Access follows the DM who delegates it.** Campaign Bot should be able to consult any campaign information that DM can see. This includes the DM’s own private notes. Other DMs’ private notes and player conversations that the DM cannot open remain outside that scope. Use a separate bot identity so its actions can be attributed to it.
- **The bot can prepare drafts.** The DM can edit, approve or discard proposed rulings and correspondence. A draft sends nothing, applies no consequences and creates no bill. The existing delegation for routine sheet reviews continues. Rule exceptions, corrections and training decisions stay with the DM.
- **Conversation stays in the existing phone and computer apps.** Keep connection status, access controls, activity and draft review in the Command Center. There is no need for a chat panel or another navigation tab.

## Context and memory

For example, the DM could ask Campaign Bot on their phone to use a private note about a gatekeeper and the party’s history to draft a reply. The DM would review the proposed player-facing text before sending it. Keep the private source material separate from that text.

The automatic memory feed still contains the last approved title, dates, shared summary and individual character names and outcomes. Keep the previous approval when an entry goes back to drafts. For broader questions, the proposed approach is to retrieve the relevant records on demand under the delegating DM’s current permissions. Verify the account’s retention settings before sharing private context.

## Proposed sequence

| Step  | Purpose                                                                                                                                       |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| 07.1  | Audit the existing Campaign Bot’s API, background tasks, storage, retention and ability to work while the DM’s devices are off.               |
| 07.2  | Design authentication, delegation to the correct DM, revocation and a clear record of bot activity.                                           |
| 07.3  | Sync approved campaign entries into bot memory and replace revised entries without duplicates.                                                |
| 07.4  | Check for new work and catch up after downtime without spending AI usage on empty checks.                                                     |
| 07.5  | Clear routine sheet notifications under the app’s rules and leave exceptions for the DM. Keep player editing available.                       |
| 07.6  | Support requests from the existing bot apps for campaign information visible to the delegating DM.                                            |
| 07.7  | Prepare editable rulings and correspondence for DM review. Recheck current records before applying an approved result.                        |
| 07.8  | Show connection health, last successful sync, activity and pending drafts in the existing DM tools. Load these controls on demand.            |
| 07.9  | Handle usage limits, interrupted work and delayed responses while keeping manual DM workflows available.                                      |
| 07.10 | Test privacy across DMs, untrusted player text, draft approval, revocation, retries, recovery and phone performance with synthetic campaigns. |

## 07.2 · API authentication and connection architecture complete locally

The [connection](architecture/campaign-bot-connection.md) pairs the connector with one active DM and serves the original three operations over MCP. Other DMs may revoke access. The webhook and API use separate credentials. Access stays off in the development app. A named bot’s identity on a shared account still needs verification before private lookups.

## 07.3 · Campaign log synchronization and persistent memory complete locally

The [receiver](architecture/campaign-bot-memory.md) saves approved events and their sync position in a dedicated SQLite file, replaces prior approvals by stable event ID and supports history by recorded character name. A changed source stops the import. The synthetic connector test uses temporary files. The personal bot remains disconnected.

## 07.4 · Background monitoring and automatic synchronization complete locally

The [scheduler](architecture/campaign-bot-sync.md) checks for new approvals and eligible sheet notifications. One generic wake-up covers both. The receiver confirms committed event progress and retries can resume after downtime. Only disposable tests supply the wake-up service. The running app has no bot connection.

## 07.5 · Automatic character sheet reviews complete locally

The [review routine](architecture/campaign-bot-reviews.md) processes saved player edits after a wake-up. The app rechecks each decision. Routine notifications clear and exceptions stay with the DM. Players retain editing access. The personal bot remains disconnected.

## 07.6 · DM-authorized campaign lookups complete locally

The [lookup service](architecture/campaign-bot-lookups.md) answers private requests within the paired DM’s scope. It rechecks access for every request. Only the disposable test supplies a personal caller verifier. Private answers stay separate from approved event memory. Live identity and retention checks remain pending.

## 07.7 · Ruling and correspondence drafts complete locally

[Campaign Bot drafts](architecture/campaign-bot-drafts.md) appear under **Needs your decision** when the paired DM has pending work. The DM reviews each player’s text and any proposed bills, HP and XP adjustments. DM letters, NPC letters, replies and announcements follow the same private approval process. Revoking access preserves existing proposals. The live bot remains disconnected.

## 07.8 · Connection health and activity complete locally

[Connection health](architecture/campaign-bot-connection.md#078--connection-health-and-activity) shows the last confirmed event sync, pending events and sheet reviews, flags for the DM, retry status and recent actions. Each DM can reach their own drafts even with access off. The snapshot loads on demand in the existing Campaign Bot screen. The live bot remains disconnected.

## 07.9 · Usage limits, interrupted work and delayed responses complete locally

[Recovery](architecture/campaign-bot-sync.md#079--usage-limits-and-interrupted-work) keeps decisions with the DM during a reported usage pause. Honor the supplied retry time. Without one, wait for Campaign Bot’s next scheduled check. The DM sets that frequency in Campaign Bot. The receiver rechecks outstanding work and ignores expired replies. The local fork stays disconnected.

## 07.10 · Campaign Bot integration and performance testing complete locally

The [integration report](architecture/campaign-bot-integration.md) covers private access, competing DM approvals, recovery after a lost response and a large campaign with pending reviews and drafts. Run `npm.cmd run test:campaign-bot` to repeat the checks. The personal bot stays disconnected. Before any live connection, verify the caller’s identity and how private context is retained.

**Next is 08 · World map expansion.** Review the current editor, map storage, permissions and systems that refer to hexes. Plan how to reuse the editor and support several maps without changing existing locations.
