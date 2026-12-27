# 06.11 · Campaign Bot event feed and delegated review permissions

## DM controls

Use **DM Home → Administration → Campaign Bot**. One campaign-wide switch controls both reading approved events and triaging character sheet notifications. Since [07.2](campaign-bot-connection.md), only the paired DM can enable it. Any active DM can revoke it. It starts off. **Preview event feed** reads the same fields that a permitted bot could retrieve, even when access is off. The preview never contacts a bot.

The current grant must match an active DM paired on the server. The server also requires a valid credential. [Connection health](campaign-bot-connection.md#078--connection-health-and-activity) shows permission, the latest confirmed event sync, pending work and recent activity. Live uptime remains unknown. Turning the switch off stops new access. Data already copied to another system would remain there. This fork runs on loopback. Leave access off and use the local preview.

## What the bot sees

| Action                                       | Result in the event feed                                                                                                    |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Save a draft or privately close scouting     | Nothing new.                                                                                                                |
| Approve an entry                             | One event with its title, real date, optional in-world date, shared summary and each character’s name and approved outcome. |
| Revise and approve it                        | Same event ID, newer revision, complete replacement.                                                                        |
| Move it to drafts or set it aside            | Keep the last approved version until the next approval. This includes a bot catching up for the first time.                 |
| Add a private note or receive a player reply | No change.                                                                                                                  |

Review the text before approving. Anything written into a shared summary or approved outcome is included. The feed omits DM and player account identities, character record IDs, source rulings, messages, bills, administrative history, private notes and unapproved revisions. Dates come from the approved entry. Character names are as recorded at the time, including after a rename.

## Local API contract

The [OpenAPI file](campaign-bot.openapi.json) documents the six core operations, including recovery from a usage pause, and the optional [private lookup](campaign-bot-lookups.md) and [draft proposal](campaign-bot-drafts.md) over POST and MCP. Both personal tools also require independent verification of each personal DM request. They require a bearer credential and a current delegation. The Worker rejects browser origins and URL parameters. There is no API for the bot to grant itself access. Credentials stay out of browser settings, database exports and the event feed. Never share a DM login with the bot.

### Event catch-up

For the [07.3 persistent receiver](campaign-bot-memory.md), begin with `{"after":0,"checkpoint":""}` and commit each returned checkpoint with the new cursor. The cursor-only interface below remains available for existing clients.

1. Start with an empty JSON object at `/campaign-bot/events` or supply `{"after": 42}` using the last saved cursor. The first request includes qualifying approvals made before access was granted.
2. Process up to ten events per page. Each has `id`, `revision`, `title`, `day`, `worldDay`, `summary` and `outcomes`. Each outcome contains only `name` and `outcome`. The ID is stable within this campaign. Use it as the receiver’s unique key. Revisions can skip numbers.
3. Insert new events and replace a stored event only when the revision is greater. Commit the returned `next` cursor in the same transaction, without moving it backwards. Fetch the next page immediately if `more` is true. Replaying a page must leave newer revisions intact. [07.4 automatic synchronization](campaign-bot-sync.md) adds a separate confirmation after the receiver commits a checkpoint.
4. Use the cursor even for backdated events. It follows approval order. The feed returns the latest approval for each event, so an offline consumer can skip superseded approvals. An empty page retains the supplied cursor. A source rollback or a different campaign requires a fresh receiver snapshot and cursor.

### Delegated reviews

The [07.5 review routine](campaign-bot-reviews.md) uses these operations after a wake-up. It checks the grant on reads and decisions. The simulated service runs only in disposable tests.

Use the [sheet review protocol](sheet-review.md) for `/campaign-bot/changes` and `/campaign-bot/review`. The bot sees only player-initiated notifications on active player characters. These contain revision numbers, categories, field labels and suggested decisions. A clear acknowledges one routine notification. It has no effect on the character sheet or any outstanding training decision. A DM can review manually with the switch in either position.

The server checks the current and edited sheet against the app rules. Open corrections, training requests and rule conflicts require a DM. Flagging a change keeps it in the DM queue. Copy `grantRevision` from the change with the activity and sheet revisions. Revoking and re-enabling access invalidates older review requests. Identical retries use the saved decision. A new edit always produces a new notification. Nothing blocks the player from saving another edit.

### Recovery and checks

[Migration 0047](../../worker/migrations/0047_campaign_bot.sql) supplies the approval view, indexes and append-only switch history. Historical approvals are available without rewriting them. Administrative history shows which DM changed access and which alerts Campaign Bot cleared or flagged. Backups include the switch setting. A restored campaign should have its permission reviewed before any hosted credential is supplied.

[The receiver fixture](../../worker/tests/botMirror.ts) uses a disposable SQLite file. It can interrupt a page before commit, restart and replay without duplicating an event. The [Worker tests](../../worker/tests/d1.test.ts) exercise the real handlers with a synthetic key. The [browser test](../../scripts/integration/rulings.mjs) checks preview privacy, access changes, reload and restore. No external service is involved.
