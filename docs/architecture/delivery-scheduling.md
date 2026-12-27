# 05.9 · Delivery scheduling

## Using the inbox

Open the envelope in the top bar. **Write letter** and **Reply** send immediately unless you check **Deliver later**. This also works for a DM writing as an NPC or sending an announcement. Announcements retain their audience review. Confirm the intended local date, time and time zone before scheduling. A reply to an announcement still goes privately to the DM.

Choose **Scheduled** in the existing folder selector to see your mail in delivery order, earliest first. Open a message to **Change time**, **Send now** or **Cancel delivery**. The last two ask for confirmation. To change the body or audience, cancel and write a new message. A canceled message remains visible to its author in **Sent** with a canceled label. It cannot be reactivated. Sent letters show the result of the delivery attempt, including a count for announcements. Receipt and read status stay separate. Opening a letter still leaves it unread.

These are real-world times. The composer proposes an hour ahead and displays the device's time zone. The server stores UTC milliseconds. This step introduces no travel calculations or fictional calendar rules. Step 09 can supply a calculated arrival for the same delivery mechanism. Bills, reviews, training events and decision answers retain their existing timing.

## Enforcement and recovery

- `mail.send`, `mail.announce` and `mail.reply` accept optional `releaseMs`. The original send receipt covers the date, audience and content. An identical retry after release returns the same message. Senders can see their scheduled letters. Other participants cannot read, mark, reply to or act on a held message, including one in an existing conversation. A decision becomes pending only upon actual delivery.
- `mail.inbox` accepts the `scheduled` folder. Its cursor is the pair of effective due time and message ID, in ascending order. Other folders retain their prior ordering. Sender-only `schedule` details appear in the list and conversation. Recipients never see edits or audience details.
- `mail.schedule` requires the original active sender, message ID, expected schedule version and an operation of `reschedule` with a new time, `now` or `cancel`. A stale device receives a conflict. A DM has no override on another sender's private mail. One SQLite update takes the schedule revision, records the transition and releases eligible deliveries together. If cancellation wins, no one receives a copy.
- The server checks due times during background jobs and inbox or unread-count refreshes. Each pass processes up to 32 due messages, oldest first. The local scheduler runs every ten seconds. Downtime or a backlog can delay delivery. A closed browser or cleared phone cache cannot erase a saved schedule. A due message is visible on a subsequent successful pass. Recipients start at delivery version one and must choose **Mark read**.
- A change of owner never redirects correspondence. At release, the server checks current participants against the original identities, including active character ownership, DM and NPC roles, and first-contact permission for an NPC. A player who joins later cannot receive an earlier announcement. Unavailable recipients are skipped permanently. If none qualify, the sender sees **Undelivered**. Restoring an account does not resurrect a skipped delivery.
- [0036](../../worker/migrations/0036_delivery_scheduling.sql) creates the queue, append-only history and delivery guards. [0037](../../worker/migrations/0037_player_delivery.sql) extends private delivery to player senders. Backups check both the original send and the full sequence of schedule revisions. Apply both migrations together to a fresh local copy. No new secrets or external services are used.

## Verification

Run `npm.cmd run d1:test -- -t 05[.]9` for permission checks, decision visibility, competing edits, missed jobs, pagination, audience changes and first-contact revocation. The client tests cover date validation, cancellation confirmation, announcement review and retry safety. `npm.cmd run test:integration` checks the phone interfaces, a server restart, concurrent delivery attempts, a 100-recipient race and restoration of queued, canceled and released correspondence in a disposable campaign.
