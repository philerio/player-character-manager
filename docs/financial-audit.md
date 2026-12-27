# Step 02.8 · Financial integrity audit

The local development fork passed the financial checks below using synthetic accounts and the schema through migration 0023. No migration is required. Players can continue adding funds to their own wallets. No new automatic income, payroll or taxes were introduced.

## Findings and fixes

| Finding                                                                                                          | Fix and evidence                                                                                                                                                                                             |
| ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A DM could start a transfer, have the character reassigned, and still complete the transfer under the new owner. | Check owner and role inside the database transaction. A forced reassignment between the request and commit now leaves both balances unchanged. The same checks apply to obligation decisions.                |
| A scheduled debt could spend the coins needed for recurring charge 251.                                          | Keep scheduled settlement pending while another payable recurring charge is waiting for the next batch. The owner sees a refresh prompt. Tests cover one long-running schedule and 1,000 separate schedules. |
| An opening history could have a positive final balance despite invalid earlier entries.                          | Replay opening data in posting order. Reject invalid coin amounts, negative running balances, conflicting schedule numbers, unsafe IDs and reversals that do not cancel the original entry exactly.          |
| Matching final balances could mask broken restore logic, a partial reversal or an invalid debt decision.         | Verify the finance schema, paired receipts, reversal amounts, decision order and payment references. Damaged fixtures must fail verification. A restored wallet must also accept a new transaction.          |
| A filtered ledger counted matches and then searched again to fetch a page.                                       | SQLite now retains matching sequence numbers for the count and the requested page in one statement. Regular history still seeks directly to the relevant sequence.                                           |

## Reproducible checks

From the development directory, run `npm run test:finance:stress`. It selects the 02.8 Worker cases and runs the database backup suite. The Worker tests use an in-memory SQLite database with the real migrations and a local adapter for database batches. Recovery tests write only temporary synthetic exports and restores.

| Exercise                             | Acceptance check                                                                                                                                                                                                                                      |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 100,000 seeded change calculations   | Compare against independent integer arithmetic at 1,000, 200, 10 and 1 copper per PP, GP, SP and CP. Preserve the original purse and reject unaffordable payments.                                                                                    |
| 100,000 individual postings          | Insert through the SQL triggers, check every running balance and event link, sample five pages, search page two, reverse the oldest entry and reject an outdated page request.                                                                        |
| 400 seeded transfer attempts         | Model two purses and a shared treasury independently. Compare each denomination and revision after every attempt. The combined holdings stay at 1,000 of each coin through successful transfers, insufficient funds and retries.                      |
| 32 competing payments and 32 retries | Exactly one payment succeeds at the starting revision. Every retry returns the same reference. Only one debit and one credit exist.                                                                                                                   |
| 16 competing debt decisions          | A single installment or release wins. The resulting debt and the two balances agree.                                                                                                                                                                  |
| Recurring expenses                   | Apply 1,000 distinct charges in four batches. Replaying the import and refreshing again cannot charge an occurrence twice.                                                                                                                            |
| Recovery                             | Restore a debt paid in two installments from a treasury and a purse, plus an expense and reversal. Retry the final payment, verify the balances and post another deposit. Verify compatibility with payment entries predating transaction categories. |

The broader Worker suite also covers interrupted writes, revoked grants, insufficient funds, funded character deletion, game costs, migration and a 10,001-entry import read across all 201 pages. Run it with `npm run d1:test`. The application tests use `npm test`, and local isolation checks use `npm run test:local`.

## Performance and limits

On one local run with 100,000 postings, five sampled history pages took 40 ms combined after the change. A search for a label with 100 matches, filtered by source and direction, took 1,617 ms for the second page, down from 2,773 ms in the earlier run. These are single-run SQLite measurements. Free-text search still scans account history. Large accounts may benefit from a dedicated search index if measured usage warrants it.

The volume test inserts database events directly. Concurrency tests interleave Worker requests against a single SQLite writer. They exercise revision checks and atomicity. Hosted D1 latency, distributed contention, rate limits and production data compatibility remain unmeasured. Rehearse a full migration and restore on an authorized copy before Step 15.
