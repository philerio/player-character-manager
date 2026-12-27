# 06.6 · Financial oversight

[DM Home](command-center.md) · [Character information](character-access.md) · [Reviews and advancement](reviews-advancement.md)

## Find an account

- From **DM Home → Administration → Financial oversight**, search by character, player or treasury. Turn on **Only characters with open requests or obligations** to see affected characters. The list shows up to 12 characters per page. A bill between two PCs can appear on both records.
- For one character, use **Find a character**, highlight the result and choose **Finances**. **Characters → Details → Finances** uses the same view. These routes keep you in the DM role without selecting a running PC.
- The same controls remain in **Player Management**. Use **Wallet tools** from a character’s details for established operations such as treasury access and transfers.

The summary groups each owned treasury beneath its character. Shared access does not count as ownership. An unopened purse has an unknown starting balance. Choose **Open wallet** to initialize it from existing records without collecting payments. A treasury can be inspected and adjusted independently.

## Follow a payment

Choose **View ledger** beside a purse or treasury for its searchable history and running balances. **Requests and obligations** shows who owes whom, who should act next, requested and remaining amounts, due dates, payment schedules and linked training or ruling charges. Choose **History** to see the events for one bill. **Show closed** includes settled and canceled requests. These controls leave player decisions, inbox flags and schedules unchanged. Waive a training bill from [Review and advancement](reviews-advancement.md).

## Correct a balance

Choose **Adjust** on the specific row, add or remove one denomination, and give a player-visible reason. Check the account, character, amount and new balance before confirming. Debits require enough of that exact coin. Corrections create or remove coins. Use transfers to move money between accounts. A separate correction with its own explanation can offset a mistake. Players can still add funds to their own purses.

**Refresh wallets** to reload balances after another session makes changes. If a save is interrupted, check the ledger before making another adjustment.

## Implementation and verification

- The DM-only `finance.wallets` query accepts an optional character ID. It reads owned territory balances, pending or open obligation counts and existing purse totals together. No finance query runs from the new DM Home controls until opened.
- The [financial service](../../worker/finance.ts) shares the exact-coin, reason and balance rules between `finance.post` adjustments and `finance.adjustTreasury`. The latter records a single direct posting to the owned account. It checks the DM session, owner, territory, name and revision at commit. Identical retries return the original operation ID. The ledger records the DM, timestamp, amount and reason. No purse debit, mirrored transfer or automatic collection occurs.
- Existing ledger, obligation and history queries enforce access. The app checks returned account IDs, balances, pages and posting revisions. The client and Worker change together. No new migration is required.
- After building, run `node scripts/integration/financial-oversight.mjs` for disposable desktop and phone checks. It covers scoped searches, inspection without writes, cancellation, both kinds of adjustment, the player's still-open request and backup recovery. The [Worker tests](../../worker/tests/d1.test.ts) cover overdraws, unauthorized actions, concurrent submissions, renames and owner changes.

**Next is 06.7 · NPC correspondence and announcements.** Bring pending NPC replies, direct correspondence and campaign announcements into DM Home while keeping private player letters separate.
