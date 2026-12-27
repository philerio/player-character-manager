# 06.3 · Unified decision queue

[Step 06](../step-06.md) · [Command Center](command-center.md) · [Events and rulings](rulings.md)

## DM Home

Choose **Quick Login as DM** in the [local app](http://127.0.0.1:5174/). No character selection is required.

- **Needs your decision** shows six items per page, oldest first. The pending total includes sheet reviews, training and rulings. [Awaiting correction](reviews-advancement.md) is separate until the player saves another edit. Use **New event** to create a matter. **Waiting on players** shows delivered questions that still need an answer. **Published rulings** opens prior outcomes and their payment status.
- **Find a character** stays empty until you enter part of a character name, player name or class. Pick a match, or press Enter for a single result. The highlight stays in this box. Choose **Details** or **Character Sheet** to inspect the record. Clear the search with **Clear** or Escape in the field.
- [Upcoming dates](upcoming-dates.md) lists the next three dates with more available on demand. Each active series occupies one row. Select an event to preview or manage delivery. The date list uses server time to mark overdue work and displays local times. Opening the sheet leaves the commitment unchanged.
- **Administration** retains the existing player, wallet, backend and device tools.

## What requires a decision?

| Source                                | Direct action                                                                                                          | What clears the item                                                                                         |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Outstanding player edits to a sheet   | Review the group, check any rule issues and read all pages. Approve it or request a correction.                        | A saved review covering those changes or clearance of all outstanding edits under the existing review policy |
| Pending course                        | Check the student's class, level, XP, eligibility and unpaid fees. Approve with date and fee or decline with a reason. | Approval, decline or withdrawal of that exact course                                                         |
| DM-created event                      | Open its private draft and preview the player-facing result.                                                           | Confirming publication                                                                                       |
| Formal reply to an NPC or DM decision | Open the response from the queue or choose **Resolve ruling** in the original conversation.                            | Confirming publication                                                                                       |

The list excludes ordinary correspondence, player payments, canceled questions and questions still waiting on a player. Unpaid fees can block training. A waiver remains a separate DM decision in the billing controls. The full sheet activity history remains accessible from Players and wallets.

## Records, privacy and refresh

[decisions.list](../../worker/decisions.ts) is a DM-only read. One database query returns counts and the page after a time and ID cursor. It groups pending edits using the campaign review rules, reads each character's latest course state and limits events and replies to their issuing DM. An answered question enters the order at the time of the answer. The query uses the active owner and returns no private notes, letter bodies or financial history. Scheduled templates stay out of this list. Migration 0041 adds a separate paginated calendar read for the issuing DM.

The [queue](../../src/components/DecisionQueue.tsx) uses the same sheet, course and [ruling](../../src/components/Rulings.tsx) commands as the inbox. Those commands enforce current authority, record versions and duplicate protection. A read or archived message has the same linked status. The original message remains until handled under its ordinary inbox rules. Confirmed decisions refresh the local list. Other devices see updates at their next account refresh or via **Refresh**. An offline or failed check shows a warning. It cannot report an empty queue.

## Local verification

After building, run `node scripts/integration/decisions.mjs` for home-to-inbox checks, `node scripts/integration/preview-inbox.mjs --check` for the reverse direction and `node scripts/integration/rulings.mjs` for NPC replies and payments. The synthetic campaign in `node scripts/integration/check.mjs` covers search, passive inspection and navigation with 500 PCs. These use isolated browser profiles and disposable databases. No live alerts or bot connection are involved.
