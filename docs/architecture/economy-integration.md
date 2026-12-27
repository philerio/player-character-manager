# 10.14 · Economy oversight, integration, recovery and performance

[Step 10](../step-10.md#economy-oversight-and-recovery) · [Monthly accounts](holding-accounts.md) · [Shipments](shipments.md) · [Holding records](holding-records.md)

## Review a holding

In **DM Home → Administration → Economy overview**, select **Needs attention** or search by holding, PC name or regional hex. The number on each filter counts holdings across the campaign. Results show the number matching the search. Select a row to open the existing holding record. Closing it refreshes the list using the same filter.

| What needs attention                                         | Where to check                                                                                                                            |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Unpaid upkeep                                                | Compare the last close, bills and wages with the treasury. Use Financial oversight for ledger corrections.                                |
| Departures or insufficient food                              | Review known residents, food reserves, trade and deliveries. A last-month warning remains attached to that close even after a correction. |
| Settler spending skipped                                     | Review the holding’s food surplus and treasury. The order keeps the unpaid month.                                                         |
| Stopped mine with an engineer                                | The last close included the engineer’s pay. The lord can retain or dismiss the engineer.                                                  |
| Interrupted cargo, changed trade, pending terms or materials | Check the supply plan or stores. DM rulings and player renewals keep their existing authority.                                            |
| Ownership or regional link                                   | Check the holding record and resolve the map link in World. A disputed or missing link cannot start a new economy.                        |
| Incomplete count, missing treasury or delayed month end      | Check the census and treasury. For a failed character update, check the job status and retry after correcting the underlying problem.     |

**On hold** includes player holdings in setup. Their latest statement, if any, is historical. NPC management stays outside this list. Existing controls still enforce who may grant land, revise the census, change accounts or settle a dispute.

## What the player receives

Each active holding with a monthly close sends a separate **Monthly report** to the owning character’s Inbox. The subject names the holding, regional hex and campaign date. The latest statement is also available in the holding record. Earlier statements remain in the Inbox subject to current access. A report includes only the population and food attributed to the owner. Private settlements, DM notes, shipment terms and other players’ accounts stay out.

**Net at month end** adds silver dues and gross mine receipts, then subtracts upkeep actually paid, including prior arrears and mine expenses, and paid settler orders. A debt still outstanding appears separately. Amounts are equivalent values. Dues still arrive in silver. Transfers, purchases, shipments, harvest sales, gifts and separate business proceeds follow their own records. Use the treasury ledger to reconcile the entire balance.

The known population is shown before and after that month’s growth and departures. Food remaining is the closing stock. The shortage counts missed meals across the whole month, including days before a late delivery. One unit feeds one person for one day. The report explains class and level ineligibility when recorded at close. Older statements retain their original data.

## Recovery

The existing Eastern campaign clock, shipment checks, census and treasury rules determine when a month can close. The server replays missed eligible months in order. A hold skips the frozen period. Previously settled months are left alone when installing this change.

- Each close queues a report in the same guarded D1 transaction as the holding changes. The notice identifies the player, character, holding, regional link and month. A failed write rolls back the intent together with the close.
- If publication fails after commit, the next scheduled run or Inbox refresh can deliver the queued message. A retry uses the original report and never reruns the accounting to construct it. Ordinary territory permissions apply at delivery and on later reads.
- During recovery, let the scheduler rotate through the affected PCs. Resolve any blocked cargo or data issue, refresh the overview and compare the latest close with the ledger. Re-entering a payment by hand can create a second payment.
- The read-only DM query uses a single batch of two summary queries. It reads the latest household, account and trade records and returns up to 20 rows per page. It does not open each map, forecast routes or fetch individual ledger histories. Holding detail loads on selection. The destination list for moving residents loads when the DM chooses that action.

## Local verification

Run `npm run test:economy` for the build, startup budget, isolated economy checks and World holding workflow. With a current build, `node scripts/integration/economy.mjs --screens` also opens the player Inbox and the DM overview at phone width. The script uses a disposable campaign and exports and reopens its own backup. It never advances the development campaign clock. The existing 0081 schema is sufficient.

The fixture closes two months on two active holdings while a third waits for setup. It checks four distinct reports, a food shortage, two upkeep charges, a recreated database and an unchanged replay. The scale check expands the sample to 60 holdings and verifies three disjoint pages, problems first, with a 16 KiB response budget per page. This measures local summary reads. It does not predict production latency or simulate 60 simultaneous closes.

Worker tests cover rollback, interrupted publication, missed months, hidden communities, revoked permissions, unlinked holdings, blocked shipments and resuming after a hold. Shared tests cover net amounts and historical statements. The browser checks cover searching, re-opening controls and returning to the overview.
