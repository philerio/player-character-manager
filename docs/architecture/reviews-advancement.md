# 06.5 · Character reviews, advancement and roster management

[DM Home](command-center.md) · [Decisions](decisions.md) · [Review policy](sheet-review.md) · [XP and training](experience-training.md)

## Review player changes

From **DM Home → Needs your decision**, choose a sheet review. Check the player, PC, class levels, XP and any outstanding book rulings. Each line describes a saved change. Read all pages before submitting. A message to the player is required for corrections. The private DM note stays with the review.

**Awaiting correction** lists requests that are still with the player. These are excluded from the pending total. After another player edit the PC returns to the main queue under **Correction follow-up**. Compare the changes with the prior feedback. An unrelated edit can bring the PC back, so verify that the player actually addressed the request. Only a DM can mark the changes reviewed or replace the original correction. A review leaves rule exceptions, course requests, fees and inbox read flags alone.

## Manage experience and training

Under **Find a character**, search by name, class or player. Highlight one result and choose **Review and advancement**. The same shortcut appears in **Characters → Details**. Both use the saved record. Opening these controls leaves the DM in the DM role and never initializes the purse. Open **Review changes** for the grouped review. Close the review to return to the XP controls.

Check the preview before adding or removing XP, setting starting totals or correcting a level. The split, discarded XP, level loss, cap and training rules are unchanged. The DM records a private reason for these changes, a level-limit exception or a DM cancellation. **Recent changes** shows it only to the DM. A player continues to see the public result. The original event stores the actor, PC, server time, operation and sheet revisions for later administrative history. A player cannot supply a private DM reason.

Select an individual **Training** request to see the class, eligibility and unpaid fees. If an earlier balance blocks approval, the DM may cancel that bill with a reason. The request still needs its own decision. Check the completion day in the campaign time zone and fee destination before approving. A positive fee creates one bill to a trainer's purse or removes coins from play on payment. Free training creates no debt. Approval starts training immediately. Canceling training leaves any unpaid bill and previous payments intact.

## Manage accounts and PCs

DM-owned characters stay off the player character roster and out of the DM Home search. Existing records and recoverable device drafts remain available to the DM.

1. Open **Player Management** and choose **Manage** beside the player. Choose **Manage PC** for a single character, **Archive player** for a reversible account suspension or **Delete player** for permanent removal from the app.
2. When removing a player, choose an action for each PC, including previously archived PCs. You can mix **Archive**, **Reassign** to another active player and **Delete**. Reassignment activates that PC for the recipient. An archived PC whose player was deleted can be reassigned later.
3. Enter a DM reason. Choose **Review changes**, verify every character and destination, then type the displayed name and confirm. Both account actions revoke the player's sessions. Each submission succeeds or fails as a whole.
4. Expand **Archived players and characters** to manage archived PCs or restore an account. Check only the PCs that should return with the account. A restored player must sign in again.

An archive retains the sheet, XP, gear, journal, purse and related campaign records. Those records follow the PC on reassignment. Private player correspondence remains bound to the original accounts. Reassignment clears the character's Discord thread destination. Shared treasury grants end on changes of ownership or active status. Review grants again on return.

Deletion permanently removes active access and the restore option. Historical records and IDs remain linked, including the reserved login email. The campaign DM cannot retire another DM or remove site administrator access with these controls.

### Safeguards

- Resolve active training or adventure commitments first. Settle outstanding requests or obligations and cancel or complete linked scheduled events before reassignment or permanent removal. The account cannot be permanently removed with an archived PC that would be unable to return because of these links.
- Clear purse and treasury balances before deleting a PC. If an older wallet has never been opened, inspect it first. Archive or transfer a funded character to keep the balances. No administrative action automatically moves coins.
- Keep device-only drafts separate. Confirm saves before reassigning a PC. The new player receives the database records. Device drafts stay with the original account.
- [Migration 0042](../../worker/migrations/0042_roster_changes.sql) adds explicit archives and an append-only record of admin changes. Earlier inactive rows remain retired. The [Worker](../../worker/rosterAdmin.ts) checks the DM session, account, complete set of choices, version of each PC, destinations and financial constraints. It records the prior state, action, reason, actor and time in the same database transaction. A repeated command with the same ID and inputs returns its original receipt.

## Verification and usability

From DM Home, opening an existing review or course takes one click. Opening advancement from search takes two clicks after typing. From the character roster, choose **Details → Review and advancement**. From Player Management, choose **Manage → Manage PC** or **Manage → Archive player**. Confirmations are separate from these counts.

After building, run `node scripts/integration/advancement.mjs`. It tests a correction, private notes, an XP award, a mixed account deletion, reassignment from the archive, access revocation, backup recovery and hiding a DM character. Phone checks use simulated widths of 320 and 390 pixels alongside 1,280 pixels. The tests use disposable data. The larger campaign run covered 100 accounts and 500 characters and verified a 66-table restore. Campaign Bot and external alerts remain disconnected.

[06.6 · Financial oversight](financial-oversight.md) covers balances, payment requests, obligations and adjustments.
