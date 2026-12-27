# 04.10 · Experience and training

The DM can open [Review and advancement](reviews-advancement.md) from a highlighted DM Home search result or a PC's Details. Record a private reason for DM XP and level adjustments.

## Player workflow

From **World**, visit an open trainer and select **View training**. Choose an eligible class to send a request to the same DM review queue as Manage XP. The server verifies the exact visit and the trainer's public listing. A request retains the settlement and trainer names even after the PC moves or the establishment changes. The two entry points share the same pending requests, fees, deadlines and class limits.

Open **Characters → Character Sheet → Manage XP**. Choose **Done** first if editing. A player can see their own characters. The DM can use any active character's sheet. Reading or changing XP leaves the running character and wallet selection alone.

1. Check the class list and order. Use **Set starting XP** to copy the paper total for each class. A blank total means unknown. Zero is valid at level 1. The total must be at least the current minimum and no greater than the next threshold where one exists.
2. Use **Add XP** for a single whole award. Enter the final amount after the table has applied any bonuses. Check the per-class gains, new totals and discarded XP before confirming. The server repeats the calculation on the saved sheet.
3. **Remove XP** shows the affected class's new level before confirmation. Removing one point below a minimum costs the level. Larger losses can cross several levels. **Adjust level** is a recorded correction that preserves XP, any earned cap and financial history. Correct a mismatched level before requesting training. If a correction changes a class with a pending request, its preview warns that the old request will be withdrawn. Submit a new request when eligible.
4. At the threshold choose **Request training**. The character stays available until approval. Pending requests appear first in the DM's roster. Each class can have one pending request. Only one class trains at a time.
5. Once approved, the student can view the fee, payment history and completion day. Pay from the character's **Wallet → Payment requests & obligations**. Open **Cancel training** to check paid and outstanding amounts. **Keep training** changes nothing. **Confirm cancellation** ends training, preserves the cap and leaves fees in force.

Once XP is recorded, use the progression controls for level changes. **Edit Sheet → Add later profession** can extend a single or sequential career after outstanding requests and training are resolved. The earlier careers retain their levels and XP. Resolve any rule warnings separately. HP and other adjusted paper values stay as entered.

## DM workflow

Open the requesting character's sheet and choose **Manage XP → Review training**. Choose the completion day in the displayed campaign time zone, enter a fee in whole gp and choose a destination for a positive fee. Initializing a purse requires opening that character's wallet once.

- A PC trainer's purse receives each installment using the existing wallet transfer. The DM chooses the trainer.
- **Remove from play** debits only the paying account. No character or treasury receives the money. The ledger shows a linked, nonreversible payment. The database uses a protected payee reference that cannot hold coins.
- A fee of zero starts free training and creates no debt.

**Approve and send bill** reserves the character and creates one binding obligation. No coins move at approval. Players can make partial payments or schedule payment using the existing wallet. Even a trainer cannot release the debt using ordinary wallet controls. The DM can **Decline** a pending request with a reason or use **Cancel training bill** on an existing balance. Confirm the amount and enter a reason such as a task performed for the trainer. Only the unpaid amount is waived. A waiver leaves the training and previous payments intact.

A balance on any earlier course for this character blocks the next approval. It has no effect on the current completion day, other characters or unrelated bills. The interface lists outstanding training fees first, with recent bills and the latest 15 changes. The full event history remains in the database.

## Rules and decisions

[Progression](../../shared/progression.ts) uses PHB pp. 20–31 and 117. The class tables use inclusive upper bounds. A Fighter stops at 2,001 XP when eligible for level 2. The DM chose to discard all excess on that same award. A capped character retains the old granted level until training completes. Training fees and duration are set by the DM. The app does not assign grades or calculate an automatic price.

For simultaneous classes, divide by two or three and round down before checking individual limits. Discard remainders and capped shares. A character who has changed professions earns XP in the last class alone. Use the published increments beyond the printed rows where supplied. Stop at fixed endpoints with no further threshold. The level 20 Bard row repeats level 16's minimum in the PDF. The local table uses 1,800,001, one point beyond the prior row, pending a printed check.

A binding racial limit stops that share. The DM may use **Allow next level** for the specific proposed level. Recheck the approved issue when applying the level and include the resulting rule exception on the new sheet. Training blocks all XP and level changes. The character remains accessible for wallet, sheet, messages and journal use.

## Server and recovery

- [0029](../../worker/migrations/0029_progression.sql) adds append-only progression events. [0030](../../worker/migrations/0030_training_expenses.sql) verifies the single debit for a fee removed from play. Old sheets, purchases, spell choices and balances are retained.
- The Worker checks ownership, permissions, current sheet and progression revisions, the exact request and the bill revision. It batches events, receipts, sheet snapshots, commitments and bill operations where applicable. A command retry uses the original identity. A stale warning requires refreshed amounts and new confirmation.
- Completion is due at the first instant of the selected day in the campaign zone. Choosing today makes it due at approval. The next server pass, including after downtime, applies due courses in batches of four. Due time alone never releases the character. The level change, commitment release and completion notice are atomic. Other classes remain capped. Later XP comes from new awards.
- The most recent training notice and pending count appear in Characters. Permanent notifications live in the progression history for the future inbox. There is no external delivery. The standalone browser demo has no scheduler or real billing. Test the full workflow in the local D1 app.
- Backup verification replays XP, checks matching sheet snapshots, commitments, obligations and payment receipts, and rejects inconsistent histories. Use `npm.cmd test`, `npm.cmd run d1:test`, `npm.cmd run d1:backup:test` and `npm.cmd run test:integration` for regression checks.
