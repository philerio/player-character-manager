# 10.8e · Treasury funding and shipment delivery

[Step 10](../step-10.md) · [Supply planning](supply-planning.md) · [Routes and freight](food-freight.md)

## Start a shipment

Open **Holding record → County market → Supply plan**. The same controls are available under **Manage Territory**. Lords can trade remotely. Holdings on hold are frozen.

| Situation                 | What to do                                                                                                                                            |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Existing or new agreement | Review the quantity and dates. Choose **Start deliveries**, check the treasury before and after, then confirm.                                        |
| Direct trade              | The seller chooses **Authorize sale** first. The buyer confirms funding in their own holding.                                                         |
| Extra food needed         | Accept a merchant offer to put it in the forecast. Choose **Fund once** to review and confirm that purchase. A revised quote requires a new decision. |
| Stop recurring work       | **Halt future shipments** keeps the terms on file. Cancel the agreement to end the terms. Already booked loads keep their original schedule.          |
| Revised terms             | Check the Inbox notice and open the supply plan. Review the revised cost, continue after a ruling, halt future orders or negotiate a replacement.     |

A quote alone never spends money. Each purchase reserves the full delivered cost immediately in the primary holding treasury. The entry appears in the ledger and that money cannot be spent twice. There is no purse fallback. The agreed unit price stays fixed. The buyer covers freight unless it was included in the price, in which case the seller receives the net amount.

An authorized standing agreement renews at each subsequent All-Harvest until its term ends or a lord halts it. A changed load, carrier or freight cost, a missed renewal, insufficient treasury funds or an interruption pauses renewal for a decision. The Inbox identifies the affected holding and partner. A one-off merchant order never renews.

## Where goods and income go

- Residents receive the proceeds of farm surplus sales. On cotton and wool, 10% of the net delivered value goes to the seller’s treasury. Calculate the cumulative share in whole copper and post only the increase with each delivered load. The lord keeps the full net proceeds on rent goods. Transfers, undelivered cargo and estimates earn no share. Regular rent is unchanged.
- At All-Harvest the local scheduler records the eligible rent share after the lord’s reductions. A standing sale from that share reserves the goods first. Unsold grain, pasture food, cotton and wool stay in **Lord’s stores**. Sell available whole units to willing county buyers within the day’s carrying limit or release staples to feed residents.
- A buyer receives food by dated load. One food unit feeds a resident for one day. Food in transit and unfunded estimates are shown separately. Household purchases of non-staples serve existing demand. They cannot be resold as the lord’s inventory.
- The household record folds each delivered amount into the next food checkpoint. A retry cannot add another load. The month-end census uses real deliveries. [Monthly accounts](holding-accounts.md) collect silver and settle upkeep. The optional church share is withheld before the lord can sell or store the harvest.

## Resolve an interruption

In the DM holding record, choose **Interrupt shipment**. Cargo and unsettled payment wait for a ruling. Completed deliveries stay settled.

| Ruling                        | Remaining cargo and payment                                                                       |
| ----------------------------- | ------------------------------------------------------------------------------------------------- |
| Resume delivery               | Preserve elapsed travel and shift outstanding dates by the wait.                                  |
| Return goods and refund buyer | Return the unreceived portion to its source and refund the corresponding cost, including freight. |
| Lost · refund buyer           | Destroy the cargo and refund the outstanding payment.                                             |
| Lost · pay seller             | Destroy the cargo and pay the remaining sale proceeds to the seller.                              |
| Lost · neither party paid     | Remove the cargo and the outstanding payment.                                                     |

For example, if 600 of 1,000 units arrived before a loss, a refund covers the remaining 400. Rounding uses cumulative copper totals, so splitting a shipment never adds an extra coin. Payouts and refunds use silver with copper change.

## Recovery

The local job runner processes due dispatches, arrivals and renewals using Eastern campaign days. The shipment, ownership checks, command receipt, treasury changes and applicable household or store updates commit in the same guarded batch for each operation. Shipment history uses the existing trade records and participates in backup and restore. A holding pause suspends outstanding loads. A transfer ends the previous authority and suspends open cargo for review. No database migration is needed.

[10.8f · Food shortages and settlement growth](harvest-forecasts.md#108f--month-end-food-and-population) uses dated deliveries before assessing hunger or charging an incentive. When due shipments remain in the job queue, the affected characters wait for those shipments before closing the month.
