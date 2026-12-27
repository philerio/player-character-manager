# 06.7 · DM correspondence and announcements

## Using DM Home

- **Needs your decision → Needs a reply** opens one entry per conversation, newest arrival first. The number counts conversations separately from formal decisions. Open the same list through the Inbox folder selector.
- Open a letter and use **Reply** to answer as the DM or the same NPC. **No reply needed** clears that request without changing the letter. Reading and archiving keep the request open. A later letter brings it back.
- **Find a character → Write letter** addresses the highlighted PC and owner. This leaves the DM in their own role. The server checks the owner again at send time.
- Under **Administration**, use **Write letter** to sign as DM, type a one-off name or choose a matching NPC. **NPC contacts** opens the directory and contact permissions. **Announcement** lets you review the audience before sending. **Scheduled mail** handles pending deliveries. This fork uses fictional recipients and sample NPCs.

## Who owes a reply

The [queue](../../worker/migrations/0043_mail_replies.sql) includes delivered player letters addressed to the signed-in DM or an NPC that DM controls. This includes private replies to announcements and one-off NPC identities. Both participants must still have access. Player-to-player mail, notices, outgoing broadcasts and pending deliveries stay out. Formal NPC answers remain in [rulings](rulings.md).

The latest ordinary arrival in a thread determines whether the conversation needs attention. A reply to that letter, immediate or scheduled, clears the request. Canceling the scheduled reply brings it back unless otherwise handled. Responding to an older letter leaves newer mail pending. A late delivery can be newer than a message with a higher ID.

## Storage and checks

Migration `0043_mail_replies.sql` records dismissals against the original DM, thread and delivery. Existing eligible letters appear automatically. `decisions.list` returns a count in the existing refresh. `mail.inbox` pages the DM-only `replies` folder. `mail.thread` identifies the actionable message. `mail.dismiss` checks that exact message at write time. Retrying a dismissal cannot clear a later arrival. The mailbox cursor includes dismissals and the backup verifier also supports older exports.

After building, run `node scripts/integration/dm-correspondence.mjs` with the local test environment. It checks desktop and narrow layouts, NPC identity, unread flags, reopening, scoped announcements and recovery into a fresh database. The [mail tests](../../worker/tests/mailApiChecks.ts) cover separate referees, permissions, paging, stale actions, scheduling and formal choices.

**Next is 06.8 · Event resolution.** Assign events to participants, preview consequences and prevent duplicate effects.
