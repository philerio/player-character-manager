# 06.10 · Campaign log, private notes and administrative history

## Working from DM Home

Under **Administration**, open one of the three views. None requires selecting a running character. The controls load on demand and use pages of 12 records.

| View                   | Who can read it in the app | Use it for                                                                                        |
| ---------------------- | -------------------------- | ------------------------------------------------------------------------------------------------- |
| Campaign log           | All DMs                    | Edit and approve an account of what happened, or add a session played at the table or on Discord. |
| Private notes          | The signed-in author only  | Keep plans and context. Search by title, text or linked subject and archive or restore a note.    |
| Administrative history | All DMs                    | Check recorded actions, times, actors, targets, reasons and changes. This view is read-only.      |

**Review drafts** appears in the log when at least one entry awaits review. Open a draft and choose **Review draft**. Edit the shared summary and each character’s outcome separately. Use **Save draft** to return later, **Set aside** to remove an entry from consideration or **Review entry → Approve entry** to put it in the log. Earlier versions remain readable. Each DM can edit a shared entry. If someone else saves first, reopen the entry before making another revision.

A log edit never sends a message, creates a bill or changes HP or XP. The original ruling remains the record of what the players received. Use **New entry** to record an event that happened elsewhere. Choose its real date and optionally enter the campaign date as text. The log sorts by real date, newest first. Automatic drafts start with the UTC date of the recorded resolution. Adjust it during review if the session or scheduled occurrence belongs on a different date.

Choose **Private notes** on a highlighted character or log entry to find related notes or start one with that link. Notes can also stand alone or link to a character, NPC, territory or event through search. Links use stable IDs and retain the label at the time of linking. An NPC search is restricted to the signed-in DM’s directory. An unpublished ruling is available only to its DM. Choose **Save note** or **Save draft** before leaving the editor.

## When a draft appears

| Action                                                         | Campaign log effect                                                      |
| -------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Confirm a ruling for one or more characters                    | One draft, with the sent outcome for each character.                     |
| Deliver a scheduled or repeating outcome                       | One draft per delivered occurrence, including deliveries after downtime. |
| Schedule a future event, send a question or receive a response | No draft until a ruling resolves it.                                     |
| Close a scouting report privately                              | Administrative history only.                                             |
| Edit, approve, set aside or restore a log entry                | A revision of the same entry. No repeat of the event.                    |

The initial draft takes the event title and individual outcome text. The rule does not copy player replies, situations, referee notes, private notes, payment data or mechanical adjustments. DMs decide how to describe those details in the log.

## Administrative coverage

Filter by area or search by actor, action or target. Expand a row to inspect its reference. Times display in the viewer’s local time zone. Sources include DM sheet edits and reviews, gear, magic, conditions, XP, training, financial postings, treasury permissions, roster decisions, event schedules and results, campaign settings, selected game commands, announcements and log revisions. The history shows the reason when the source recorded one. A treasury change such as **-3 gp (12 → 9)** records both the amount and the running balance for that denomination.

The history draws on existing records. Some earlier actions have only the command and its reference, or a current display name. Settings and schedule changes that previously overwrote their old values gain history from migration 0046 onward. Private notebook contents, player letters, secret review details, raw command payloads, webhook addresses and Discord thread IDs stay out. This view does not reconstruct unrecorded edits.

## Storage and access

[Migration 0046](../../worker/migrations/0046_campaign_log.sql) adds append-only campaign entries, notes and administrative records. It also creates a draft for each eligible earlier ruling. [Confirmation](../../worker/rulings.ts) and [delivery](../../worker/eventSchedules.ts) insert the draft after linking all participants in the same database transaction. A stable source ID and revision prevent duplicates. The [backup verifier](../../scripts/d1-backup.mjs) checks the original outcomes, revision chains, author ownership and schema protections. Backups contain private notes and should remain private.

The [Worker](../../worker/chronicle.ts) checks DM access for `chronicle.list`, `chronicle.targets` and `chronicle.save`. Each note query, history lookup and write is scoped to the authenticated author. Saves use a command ID, a request hash and an expected revision. The [administrative history](../../worker/history.ts) selects specific fields from the underlying records.

Campaign Bot remains disconnected. The [06.11 event feed](campaign-bot.md) keeps the most recent approved version until a DM approves a replacement, including when the current log entry has returned to drafts or been set aside. No private notes, operational history, draft text or player correspondence belong in that feed.

## Local verification

- [Database tests](../../worker/tests/d1.test.ts) cover two DMs, player denial, retry and stale-write handling, per-character identities, recurring outcomes, scouting closures, historical actions, dates and damaged backups.
- The [rulings browser test](../../scripts/integration/rulings.mjs) confirms a group event, edits one outcome, approves the entry, links private notes to the event and a character, records a session from outside the app and restores the database. It checks layouts from 360 to 1,440 pixels.
- The inbox badge validates its small response without downloading the full inbox validator. The backend summary download loads with diagnostic results. Both changes keep inactive administration tools off the initial download path.
