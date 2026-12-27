# 05.11 · Messaging integration and performance

## What changed

- [Migration 0039](../../worker/migrations/0039_mail_history.sql) indexes a sender's mail by send time and ID, indexes archived deliveries by recipient and delivery order, and replaces the unread index with one ordered by recipient and conversation. No message rows change. Apply it locally after 0038. Backups from both sides of the migration remain verifiable.
- [Mailbox queries](../../worker/mail.ts) now page Sent and Archived in index order. Scheduled starts with the due queue. The badge groups unread deliveries by thread and checks current membership and territory access once per thread. It still counts messages individually, including muted mail. A query plan test checks the intended indexes and rejects temporary sorting.
- A former territory owner could distinguish an inaccessible notice from a missing one by the response to a stale read or archive action. The [API](../../worker/mailApi.ts) now returns the same unavailable response in both cases. A current recipient with a stale version still gets a conflict.
- No navigation, reader, notification defaults, permissions prompts or external delivery changed.

## Evidence from a synthetic campaign

Run `npm.cmd run test:messaging` in the development directory. The [load check](../../scripts/integration/messaging.mjs) uses an isolated local Worker, 100 players, a DM, 500 characters, 501 territories and temporary browser storage. It sends 1,000 announcements through the API in groups of ten, producing 100,000 deliveries. One private conversation adds an opening and 10,000 replies. The replies use a bulk fixture with normal database triggers, valid receipts and identical timestamps. This exercises large histories and pagination without simulating 10,000 independent network sends.

The busiest recipient has 11,000 unread deliveries. The following measurements are medians of seven requests against a local Worker before and after the changes. They exclude phone rendering and hosted network latency. Differences of a few milliseconds can reflect run-to-run variation.

| Operation                        |  Before |   After |
| -------------------------------- | ------: | ------: |
| Unread badge and alert check     | 78.0 ms | 55.4 ms |
| First inbox page                 | 25.0 ms | 25.9 ms |
| Inbox page near the oldest reply | 25.2 ms | 25.8 ms |
| Sent                             | 80.0 ms | 20.3 ms |
| Scheduled, empty                 | 39.1 ms | 20.1 ms |
| Archived, empty                  | 32.4 ms | 21.4 ms |
| Decisions, empty                 | 24.4 ms | 22.7 ms |
| Conversation page                | 23.2 ms | 20.8 ms |

The badge and alert response was 100 bytes. The first inbox response was 6,526 bytes and contained 20 summaries. The conversation returned 20 messages. The tests compare the first three pages and the final reply page across received, sent and conversation views. They retry the oldest reply and check that the original opening remains reachable.

The [browser simulation](../../scripts/performance/browser.mjs) used 320 × 740 pixels, 4× CPU throttling, 80 ms latency, 5 Mbps down and 1 Mbps up. The first opening after sign-in took 558 ms for the inbox and another 324 ms to display the conversation. Three openings gave medians of 206 ms and 238 ms. The check also paged backward, verified the width, and confirmed the unread count stayed intact. Test limits for this workload are a 250 ms local API median and a two-second median per simulated phone interaction. Response limits apply to this fixture's text lengths. Physical phones and external push delivery remain untested.

A second run included simultaneous refreshes. All 100 player logins matched their expected unread counts, alert signals and first pages. Five groups of 20 badge requests took 917–996 ms per group. Checking for eligible alerts after all 11,000 arrivals took 88.3 ms at the median. The page returned after a restart matched the original inbox page. In this run, the median was 28.5 ms for Sent, 55.3 ms for the badge and 227 ms for opening the inbox on the simulated phone.

The unrelated DM character selector measured 114 ms at the median when other test processes competed for resources. Repeating the timing check without competing suites brought it to 72 ms, below the original 100 ms target. Startup JavaScript remained at 475,043 bytes, or 141,834 bytes compressed, in four files. Keep Step 06 screens on demand given the 142,000-byte compressed limit.

## Recovery and conflicts

[Recovery checks](../../scripts/integration/mail-recovery.mjs) use a separate small synthetic campaign. They race duplicate sends, two conflicting answers and a DM withdrawal. Only one outcome persists. A stale archive cannot undo a read. Archiving another request leaves the pending choice available.

The test exports the database, validates the backup and loads the generated restore file into a new, empty local D1 instance. Fresh logins compare active, archived, scheduled and pending mail, preferences, alert position, badge and both sides of the conversation. Retrying the winning decision returns the same receipt. Canceled letters stay hidden. A pending delivery releases once. Reassigning the character keeps the old correspondence private and prevents an outstanding letter from following the character to a new owner.

Run `npm.cmd run test:integration` separately for the broader campaign checks, including this recovery scenario, payment races, review permissions, scheduled delivery across a restart, mobile controls and the large campaign export. Keep timing tests separate from CPU-intensive suites. The existing build budgets and character menu target still apply. Use `npm.cmd run d1:test` for the SQLite query plans, permissions and backup damage tests.
