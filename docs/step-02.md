# 02 · Financial infrastructure

The master roadmap places this after 00 (audit) and 01 (isolated development). This document supersedes the numbering in the original audit.

## Decisions from the campaign owner

- [Grok Bot Integration Options](https://chatgpt.com/c/6b2402e7-4be4-83ea-a290-99b2e9666b87) — PCs can commit their personal funds to a territory, keep funds there separately and withdraw some into the personal purse. A settlement bank was the example. Start with one treasury per owned territory.
- [Compare Data Storage Options](https://chatgpt.com/c/6acfac7b-8d04-83e9-b133-588a35985581) — move away from manual synchronization. [File Update and Issue](https://chatgpt.com/c/6a6f844b-edac-83ea-8ee2-11ebd8293d75) explains why the Sheets-era wallet was local. Losing, duplicating or resurrecting entries on reopen is unacceptable. Corrections must remain possible.
- [App Development Discussion](https://chatgpt.com/c/6a6a7c03-dc50-83ea-b5ba-c21041aa06ab) — record actual coins used. Keep PP, GP, SP and CP, change-making, weight and the purchase workflow. Existing rates in copper are 1000, 200, 10 and 1 respectively.
- [File Update and Issue](https://chatgpt.com/c/6a6f844b-edac-83ea-8ee2-11ebd8293d75) — keep personnel and territory figures informational. No automatic wages, arrears, taxes or income. Preserve player-created recurring transactions, equipment purchases and explicitly initiated development costs.
- [Continue Economy Design](https://chatgpt.com/c/6b240b4b-b314-83e9-b9a8-35864bdd9616) — the GM controls consequential outcomes. Tax policy, produce in kind and loyalty consequences belong to 10 and 11. Never translate harvests into an additional cash award by default.

## Local database workflow

The fork enables the database wallet in both Vite and the Worker. Migration 0015 adds finance_events. Authenticate as a synthetic player or DM. Selecting a character reads the current wallet directly from D1. Add funds, expenses and equipment purchases go through finance.post. Refresh, focus, reconnect and reopening the app read the ledger again. A network failure does not create a spendable offline balance.

On first access, finance.read captures the latest D1 wallet backup or, if absent, the original transaction and schedule records. It never combines the two. Browser-only entries are kept separately. Use Export device copy for comparison. Import Wallet can initialize a completely empty wallet once. For an existing wallet, compare IDs, amounts and schedules manually. Do not clear browser storage until device-only records and other drafts are safe.

Wallet changes are immutable versioned D1 events. A retry with the same command and payload returns the current wallet. A stale revision fails without overwriting another session. The browser may retain a pending request ID, but neither the spendable ledger nor balances depend on browser storage. A character owner or campaign DM can transact under the existing character-access rules. Territory transfers also require an active territory owned by that character or shared for the requested direction, plus territory access.

- Open Territory treasury on a character with territories. Deposit or withdraw the specified coins. One transfer writes equal and opposite entries to the purse and treasury. Personal expenses can make change. A transfer requires the exact coins on the sending side.
- Reverse adds the opposite transaction and preserves history. Reversals require the corresponding coins. Related game actions cannot be undone by simply reversing their costs. Explicit field work, farmland, recruitment equipment and promotions use server balances and share a database batch with the game action.
- Player-created recurring payments are evaluated when the owner accesses the wallet using UTC dates, up to 250 occurrences per request. Unfunded occurrences wait. There is no background payroll, automatic taxation or automatic territorial income.
- Use Quick Login as DM and select Test other to see the second character. Quick Login as Player opens Test player, who has the seeded territory.

## Limits and later work

Local D1 state lives under development/.wrangler/state. It survives restarts and clearing browser data on this machine. It is excluded from Git. Preserve the database separately before replacing the workspace. A wallet export alone does not restore the full campaign or treasury history. The separate limit of 1,000 recurring schedules remains.

Independent settlement accounts, shared signatories, bot authority and faction permissions remain open design questions. The production application is unchanged. Reconcile device exports with server balances and verify migration on copies before Step 15.

## 02.2 · Universal accounts

The registry in migration 0016 gives each account a permanent ID. A subject is identified by its kind and entity ID. Each subject has named slots, so a faction could have a primary treasury and a separate reserve. Changing a label, player, lord or officer does not change the account ID. Migration 0017 keeps the same identity when an entity is reimported. Entity IDs must never be recycled for unrelated entities.

- Character and territory primary accounts are created automatically. A character's primary balance alone determines carried coin weight. Territory control follows the existing active territory assignment. Moving a territory between characters preserves its treasury balance and ledger. Previous owners retain their own transaction histories.
- The server can provision accounts for settlements, factions, enterprises, military funds, NPCs and escrow. These are available to future code through the same internal account functions. There are no new player-facing creation controls, grants, fees or automated postings.
- Use ensureAccount to resolve or create a stable account for an entity and slot. loadAccount reads the current totals and revision. accountPosting prepares a database statement for a service to execute in an authorized batch. These internal functions do not authorize callers. Existing routes still validate the session, character and territory. Knowing an account ID is insufficient to access it.
- account_events holds immutable entries. Each account has its own revision, equal to the number of events. An empty account starts at revision zero. A transfer writes two opposite entries in one SQL statement with one operation ID. Stale versions on either side prevent both writes. The character API preserves its existing zero-based version and returns account summaries alongside the familiar balances.
- Migration 0016 copies the character entries once, including the original command IDs, and reconstructs linked treasury entries for past transfers. finance_events remains read-only for comparison. Never add its amounts to account_events. Browser exports cover the character ledger only.

New transfer routes belong to 02.4. Future modules should reuse existing screens and avoid additional navigation until we design the usability overhaul together.

## 02.2a · Ledger history and financial safeguards

Migration 0018 builds account_totals and ledger_entries from immutable account_events. The database maintains these tables in the same transaction as each event. Sequence numbers follow posting order within each account. Each entry shows the denomination balances immediately after it was posted. Schedule edits advance the revision without adding a coin entry.

- There is no lifetime transaction count limit. Full Ledger opens with the newest 50 entries. Older and Newer select indexed ranges, even when the original transactions share a timestamp. Reversals look up the original ID across the entire account.
- History requests require the current character, account ID, version and zero-based page number. They do not charge scheduled expenses. A changed version requires a refresh. Wallet export collects every page at one revision and aborts on a mismatch. Browser memory, the 8 MiB API request ceiling and database row sizes still constrain single-file transfers. Use a full database backup for campaign recovery.
- A character with funds in a purse or assigned active territory must move those funds before deletion. A transfer and its mirror roll back together on failure. Monthly and annual expenses use the last available day in a short month and return to the original day when possible.
- Backup verification checks each account against a separate replay of the immutable events before and after restoring. Stop and investigate any discrepancy before migrating. Run the worker, browser and backup tests on disposable databases. Keep live deployment and real campaign data outside this local fork.

## 02.3 · Account permissions

A character's personal purse stays under the existing character owner and DM rules. A territory owns its treasury. The character assigned to that territory controls deposits and withdrawals. As DM, select the owning character and open Territory treasury in the wallet. Treasury access lets you choose an active character and grant, update or revoke permission. Owners can see the list. Only the DM can edit it. Duplicate names in the picker include a character ID.

| Permission                          | See balance | Deposit | Withdraw |
| ----------------------------------- | ----------- | ------- | -------- |
| No grant                            | No          | No      | No       |
| Balance only (default when sharing) | Yes         | No      | No       |
| Balance and deposits                | Yes         | Yes     | No       |
| Balance and withdrawals             | Yes         | No      | Yes      |
| Balance, deposits and withdrawals   | Yes         | Yes     | Yes      |

Withdrawals can use the entire available balance. A delegate sees the treasury in their own wallet after refresh or refocus. They see their own purse history, including their transfers. Sharing does not expose another character's purse, the delegate list, the territory map or administration. No permission extends to another character on the same login. Reversing a transfer needs permission for the opposite direction. The server checks access inside the transfer transaction even if an old screen still shows the controls.

Migration 0019 adds an append-only access log. A DM command records the actor, account, owner, recipient, permission, timestamp and retry identity. Stale changes are rejected. Revocation and automatic removal preserve the money ledger. Deactivation, deletion or reassignment of either character, or deactivation, deletion or handover of the territory, retires affected grants. Disabling player access or the territory feature suspends use while disabled. The DM can still revoke. Use a database backup to preserve access history.

For local validation, grant Test other balance access to Test Territory while viewing Test player as DM. Switch to Test other and check the shared balance. Return to Test player to change or revoke access. No sharing is seeded. Other account kinds remain inaccessible through these routes. See 02.4 for account transfers.

## 02.4 · Transfers between accounts

Open **Wallet → Transfer**. The source is your purse or a treasury with withdrawal rights. Choose a different purse or a treasury with deposit rights. Transfers use whole PP, GP, SP and CP in any combination, with no automatic change, fees or income. Enter an optional shared note and review the recipient and exact coins before confirming. The amount leaves the source and arrives at the destination together.

- The recipient must open their database wallet first. Complete any planned personal import before accepting coins. A wallet with entries can no longer use the empty-wallet import.
- A player can select another character on their own roster. The DM can select any active character. Other players can share the wallet code shown in Transfer. A code identifies the purse and reveals the recipient's name on lookup. It never authorizes a withdrawal or shares the campaign roster. Codes are stable account IDs.
- Receiving a transfer leaves scheduled charges alone until the recipient accesses their wallet. Refresh or refocus to see incoming funds. A treasury-to-treasury transfer leaves personal balances and coin weight alone. A shared treasury may send to other purses with withdrawal rights or receive with deposit rights. Balance-only access cannot move coins.
- The reference links the two ledger entries. View the personal Full Ledger or open View treasury ledger as the owning character or DM. Delegates do not receive treasury history. Check the ledger before repeating an unconfirmed request. Correct a completed payment by arranging a return transfer. The existing single-denomination deposit and withdrawal controls retain their original reversal rules.
- Migration 0020 adds payment_purses and a unique command index. Reusing a command with different data is rejected. The server verifies current source and destination permissions in the same database batch as both entries. Revisions prevent concurrent spending. Backup verification rejects missing or unequal counterpart postings.

No additional account kinds are enabled. Factions, NPCs, enterprises and other future systems still need their own access rules. No automated wages, tax collection or economic simulation are involved.

## 02.5 · Payment requests and obligations

In Wallet, open **Payment requests & obligations** and choose **New request**. Select an accessible character or enter a wallet code from Transfer. Both purses must have been opened. Enter the reason, exact coins and an optional calendar due date. Confirm the request. Use Refresh requests or refocus the wallet to check for new activity.

- A pending invoice moves no coins. The recipient can approve or decline. The requester can cancel before approval. Only approval establishes a debt. A past due date flags the item without imposing fees, arrears or automatic collection.
- Pay in full or reduce any denomination for an installment. Manual payment can come from the debtor's purse or a treasury they may withdraw from. The server fixes the destination to the original requesting purse. Return payments by separate transfer. Unrelated transfers do not reduce the outstanding amount.
- The payer's owner can explicitly schedule the full outstanding amount for a future UTC date. Authorization applies only to that character's personal purse. It runs when the owner opens or refreshes the wallet on or after that date, including refocus and reconnect. There is no background timer. Previously configured recurring charges run first. Nothing is reserved. Missing denominations leave the schedule pending. Each read attempts up to five eligible payments. Cancel a schedule before paying manually. A DM viewing someone else's character cannot trigger the scheduled debit.
- The requester can forgive the unpaid balance of an approved debt. This closes the item and preserves past payments. Cancel, decline, release and settlement leave a permanent record under Show closed. History shows each decision and the reference for each installment. Outstanding requests and debts must be resolved before deleting either character.
- Requests belong to character accounts. Viewing or operating a shared treasury does not reveal another character's obligations. The DM can manage requests by selecting a party. Shared notes appear in the paying treasury's ledger for authorized viewers. Future entity billing and economic policies remain separate.

Migration 0021 creates fixed terms and an append-only decision history. Revisions reject conflicting decisions. Settlement records the payment and both sides of the transfer atomically. Database backup verification independently checks remaining amounts and transfer receipts. Wallet JSON exports cover ledger entries only. Use the database backup to retain obligations, schedules and decisions.

## 02.6 · Transaction classification and traceability

Choose an optional category when entering income, expenses, recurring expenses or transfers. For example, classify a transfer as a gift or wages. Both sides keep the same category and operation reference. These labels have no effect on debts, wages, taxes or other game rules.

In a wallet or treasury history, enter a name, note or reference and choose **Search**. Combine category, source, initiator and direction filters to narrow the results across all pages. Each running balance shows the full account balance immediately after that entry. **Clear** restores the complete history.

Expand the category line on a transaction to see its posting time, sequence and operation reference. Purchases, recurring expenses, reversals, debt payments and game actions receive their classification from the posting workflow. The server uses matching game receipts to identify actions such as field expansion or recruitment. The details include relevant record IDs when available. To find related entries, search for the shared reference in an account you can view.

The ledger identifies the initiator as Player, DM or System when known. Scheduled payments and recurring expenses belong to System even when opening the wallet triggers them. Only the initiating player and the DM can see or search the recorded player name. Treasury history omits private obligation and schedule IDs. Import attribution identifies the importer. Opening data and older entries may lack the original role or source. Those gaps stay explicit.

Migrations 0022 and 0023 link entries to their original account events and index manual and import batches without rewriting the journal. New postings capture the actor's role and display name at posting time. Database backup checks verify entry links and batch origins.

## 02.7 · DM financial administration and permissions

Players can add funds directly to their own wallets without DM approval. The ledger records the player, amount and description. Character ownership still controls ordinary wallet access. Treasury grants remain separate.

As DM, open **Player Management** (mobile **Players**) and look under **Character wallets**. Each row shows the character, owner, coins and transaction count. **Refresh wallets** retrieves current balances. **View ledger** opens the searchable history without changing the selected character. The history here is read-only. For an unopened wallet, **Open wallet** initializes the original records using the normal opening process. Listing wallets alone never initializes them.

Use **Adjust** to add or remove an exact number of coins in a single denomination. Enter a reason the player can see and review the proposed balance before confirming. A debit requires those coins in the purse. The app makes no change between denominations for this operation. A stale balance or changed owner requires a refresh. If confirmation fails, refresh and inspect the ledger before retrying.

Each adjustment creates a permanent entry under **DM adjustment**. Only the DM can reverse it, using the character's regular **Full Ledger**. The reversal keeps the original entry. An adjustment has no effect on a debt or transfer record. Use the corresponding payment or transfer workflow to move money between accounts.

DM review and administrative adjustments do not collect recurring expenses or scheduled debt payments. The owner's regular wallet workflow still processes eligible charges. No schema migration is required for this step.

## 02.8 · Financial integrity audit and stress tests

Run `npm run test:finance:stress` from this fork to repeat the [financial audit](financial-audit.md) on disposable data. The suite uses the local application code and SQLite. It requires no running servers, player accounts or campaign export.

When more than 250 recurring expenses are payable, the wallet prompts the owner to refresh. Each refresh processes up to 250 more. Scheduled debt collection waits until the payable recurring backlog clears. If ownership or the acting role changes during a transfer or obligation decision, refresh and review the request again.

Opening records and one-time imports must be newest first and reconcile from zero in posting order. If validation fails, preserve the original and check the indicated rows, schedule counts and reversal references. The app never silently reorders transactions or creates a balancing payment.
