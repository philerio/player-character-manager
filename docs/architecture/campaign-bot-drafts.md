# 07.7 · Campaign Bot ruling and correspondence drafts

This page describes the proposal workflow. [08.18 direct replies](campaign-bot-world.md) can also go straight to the existing chat or letter when connected. The owner sets exceptions with the bot. Rulings, announcements and new correspondence retain their approval steps.

## Review a proposal

When a proposal is waiting, open **DM Home → Needs your decision → Campaign Bot drafts**. Only the DM who authorized the proposal can see it. Turning off Campaign Bot stops new proposals and leaves existing drafts available for manual review.

1. Select a draft. Check who will receive it, the sender and the wording. Keep private information out of player-facing text. The app never copies referee notes into a message, but the DM must still review what the bot wrote.
2. Edit the text. For rulings, check each character’s outcome. Add, change or remove bills and HP or XP adjustments independently. Use **Save draft** to pause. For a different sender, audience or original matter, discard the draft and start a new one.
3. Choose **Review delivery** or **Save and review**. Check the exact text for each recipient and the calculated effects. Going back to edit cancels the preview. **Discard draft** requires confirmation and sends nothing.
4. **Approve and send** delivers correspondence immediately. **Approve and apply ruling** sends the separate results, applies any HP and XP changes, creates the requested bills and prepares one campaign-log draft. The players still choose when to pay and which of the affected character’s eligible accounts to use. The log has its own approval.

If a sheet or XP record changes after preview, review it again. If the audience, original reply or matter changes, reopen the source before preparing a replacement. An unopened purse needs to be initialized through Financial Oversight before a bill can be approved.

## Supported work

| Proposal        | How the DM reviews it                                                                                                                                                                             |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| New ruling      | One title and up to 12 individual outcomes. Optional payment to a character purse or removal from play. Optional HP and XP changes use the ordinary ruling engine.                                |
| Existing ruling | Copy the current matter ID, revision, answer ID, title and participant identities from the DM’s needs-ruling queue. The source situation, location and private notes stay in the original record. |
| Letter          | One active PC and owner. Sign as DM, a controlled directory NPC or a one-time name mask.                                                                                                          |
| Reply           | Answer the most recent incoming letter in an accessible thread, using the existing voice. A later message invalidates the old reply. Formal NPC decisions use rulings.                            |
| Announcement    | Select player IDs or all active players. The server captures the audience at proposal time, rechecks it and sends to the reviewed set only.                                                       |

## Authorization and delivery

The [MCP tool](../../worker/botDraftSchema.ts) `prepareDraft` and [POST /campaign-bot/drafts](campaign-bot.openapi.json) share one handler. They require the current paired grant and [personal caller verification](campaign-bot-lookups.md). Bind the single-use proof to `JSON.stringify(["prepareDraft", args])` with exactly the submitted arguments. Use a distinct command ID for each proposal. A retry needs a fresh proof and the same command ID and content. It returns the original creation receipt. The only bot result contains the ID, initial revision and state. The connector cannot list pending proposals, edit them, approve them, discard them or impersonate a logged-in DM.

The DM session uses `drafts.list` (12 summaries per page), `drafts.read`, `drafts.preview` and `drafts.change`. Every change names the expected revision and a command ID. An approval accepts a review key for the exact server preview. It cannot include replacement content. [Review and delivery](../../worker/botDrafts.ts) recheck the source, audience, recipient ownership, selected purses and applicable sheet revisions. Delivery uses the existing mail or ruling transaction. If a concurrent edit or discard wins, the approval and all game changes roll back. A retry of a successful command returns its receipt.

[Migration 0048](../../worker/migrations/0048_campaign_drafts.sql) adds private, append-only draft revisions. Discarded and approved records remain in history for recovery. Drafts never enter the event feed. Backup verification checks grant attribution, revision continuity, terminal state and the link from each approval to a real delivery. The running local fork has no personal verifier or live connection. External caller identity and retention still require verification.

## Local verification

Run `npm.cmd run test:bot-drafts` from the development folder. The [disposable campaign](../../scripts/integration/bot-drafts.mjs) uses fictional DMs and players, single-use proofs and a temporary browser profile. It tests access after revocation, retries, changed audiences, private replies, mobile review and a verified restore. The Worker tests cover stale previews, concurrent ownership changes, XP caps, rollback and private context. Run `npm.cmd run d1:backup:test` for the separate backup integrity checks.
