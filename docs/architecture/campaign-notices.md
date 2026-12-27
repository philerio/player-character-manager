# 05.6 · Campaign event notifications

Use **Inbox** in the top bar. A **Campaign notice** is a record of something that happened. The character label shows whose update it is. Opening a notice leaves the running character, read flag, game state and map unchanged. Marking it read or archiving it affects only that login’s copy.

A notice describes the event at the time it was recorded. It can still say “Payment requested” after the bill has been paid. [05.7](interactive-notices.md) shows the current state and offers the available actions below the original message. Reports stay in Territories.

## What appears

| Event                              | Who hears about it                                                                                                                                                                                                                                                                  |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Incoming payment                   | The recipient sees the amount. An internal move between the same owner's accounts is quiet. A deposit into another owner's treasury goes to that owner.                                                                                                                             |
| Bill                               | The payer receives requests, withdrawals and forgiveness. The requester receives acceptance or rejection. The creditor gets one receipt per partial or final settlement, including a scheduled payment only once it posts.                                                          |
| XP and training                    | A character's owner gets the cap notice, DM permission, approval, decline, completion or waiver. Requests, withdrawals and cancellations go to the DM.                                                                                                                              |
| Sheet review                       | The DM gets one alert for a group of outstanding edits to a character. The detailed DM review queue retains the individual saves. A new group after clearance can alert again. Only correction requests notify the player. Routine approvals are silent from migration 0094 onward. |
| DM conditions                      | The owner gets the public name and interval, plus an ending or expiry. Ending early cancels the scheduled expiry.                                                                                                                                                                   |
| Scouting                           | The owner learns that a report is ready. The notice contains no outcome, encounter details or hex. Viewing the report is a separate action.                                                                                                                                         |
| Custom orders and land development | Notify the owner of a start or completion. A single catch-up pass crossing both boundaries reports completion. Field expansions and farmland completions are grouped per territory in each update.                                                                                  |

An approval with a fee is one student notice. The course and its authorized bill stay separate in the database. Canceling training leaves unpaid fees due until payment or a DM waiver. A trainer paid through a character purse receives a settlement notice. A fee removed from play has no recipient. Routine wallet entries, monthly population changes and journal saves do not send messages.

## Delivery and recovery

[Migration 0034](../../worker/migrations/0034_campaign_notices.sql) adds `notice_events`. Each source write records the login, optional character and territory, source identifier, revision and just the public fields needed for delivery in the same database transaction. Startup brings forward open and pending bills, requested training, unresolved reviews, current corrections and unviewed scouting reports once. Existing timed DM conditions can expire later. Historical settled items stay in their original records.

The [publisher](../../worker/campaignNotices.ts) runs in the existing background job and when that account refreshes counts or received mail. It processes up to four batches of 100 at a time. The next pass picks up any remaining work. No per-feature timer is required. It checks current access and saves each batch atomically. A simultaneous refresh skips already delivered rows. A failed transaction leaves the work queued. Once delivered, the text is stored in the immutable message and the source link stays internal. Delivery, membership, archive state and unread counts use the existing [mail tables](communication-storage.md). Territory notices also require continuing access to that territory.

No external alerts, Discord posts or Campaign Bot requests are enabled. Use the [temporary inbox](../../README.md) to try the examples. Its data is discarded when stopped.

## Checks

- `npm.cmd run d1:test -- -t 05.6` covers the migration, delivery, permissions, payments, review grouping, conditions and territory updates.
- `npm.cmd run test:integration` covers a 100-player campaign, downtime, browser navigation, financial operations and restoring the database.
- `npm.cmd run d1:backup:test` checks the backup verifier. It accepts older backups and checks the new schema and event links when present.
