# 05.2 · Communication storage

[Migration 0033](../../worker/migrations/0033_communications.sql) adds six tables and two views to the local D1 database. It leaves existing records in place and starts with empty mail tables. There is no import of old journals, requests, webhook events or Discord history. The [Worker helpers](../../worker/mail.ts) are internal. No messaging route, browser inbox, automatic release job or external delivery runs at this step.

## Records and access

| Record            | What it keeps                                                                                                                                                                        |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `mail_npcs`       | NPC name, title, optional portrait reference, active status and controlling DM. The portrait is a local identifier.                                                                  |
| `mail_threads`    | A stable subject and kind for a letter exchange, a one-way DM announcement or a campaign notice.                                                                                     |
| `mail_members`    | One identity per login per thread. It can be an account, owned character, DM or DM-controlled NPC. Start a new thread to change the participants or identities after the first send. |
| `mail_messages`   | One immutable body, sender signature at send time, optional reply reference, private author and retry details. A campaign notice records its recipient and source revision.          |
| `mail_deliveries` | Each recipient’s delivery, read and archive times and a version for concurrent edits. The sender can see their own sends in the conversation.                                        |
| `mail_versions`   | A per-login counter that changes when mail becomes visible or a recipient changes read or archive state.                                                                             |

The active membership view checks current login status, ownership, character activity, DM role and NPC control where applicable. An unrelated DM has no automatic copy. Transferring a character does not give its new owner access to the previous owner’s letters. The original owner loses access through that character while ownership is absent. Existing records remain available for recovery. Recheck access even when the inbox counter is unchanged.

Use authenticated access for every operation. The server must resolve the sender, allowed contacts and audience before storage. The inbox and conversation queries omit private author IDs, other recipients, source keys and retry details. They never change the selected character. A reply can reference only a message delivered to the author in the same thread. Use separate private correspondence for responses to an announcement.

## Sending and reading

- Create the thread, members and first message in one authorized batch. A failed validation rolls back the batch. Insertion creates a delivery per recipient. Retry the same command with the same content to recover the original message ID. Changed content under the same sender and command ID conflicts.
- Save campaign notices with the originating transaction using `noticeStatements`. Keep the original action’s retry handling. A recipient can have one notice per source kind, ID and revision. The original bill, course or review remains authoritative. Reading mail never pays a bill, decides a request or reveals a scouting result.
- All times are UTC milliseconds. A held delivery starts at version zero and stays hidden until an explicit release at or after the scheduled time. Immediate or released deliveries start at version one. Future work on scheduling belongs to 05.9 and travel rules to Step 09.
- Pass the displayed delivery version when changing read or archive state. A competing update can win only once. Refresh on a stale version. Unread totals exclude archived messages. Restoring an unread archived message makes it count again.
- The queries return at most 21 rows for a page of 20 plus a lookahead. Continue from the last displayed row. Inbox pages sort by delivery time and message ID, conversations by message ID. This keeps tied delivery times stable.

## Verification and next steps

Use `npm.cmd run d1:test -- -t 05.2` for privacy, changes of ownership, NPC signatures, concurrent edits, held messages, source revisions, pagination and damaged backups. `npm.cmd run test:integration` exercises the storage helpers in an isolated campaign with 100 player logins and 500 starting characters. It races two updates, restarts the test server, retries an announcement and checks a backup restored into disposable storage.

The [backup verifier](../../scripts/d1-backup.mjs) checks the schema, participants, delivery coverage, timestamps, counters and send receipts. Use the normal local backup workflow before applying migrations.

The [05.3 API](messaging-api.md) now defines the public operations, exact-name lookup and permission checks. The integration test now calls those operations. **05.4** will add the inbox. Existing event producers, NPC tools and any optional phone alerts remain separate [planned steps](../step-05.md).
