# 09.11 · Remote orders

[Transportation and campaign time](../step-09.md) · [Land projects](land-projects.md) · [Character availability](shared-movement.md)

## Issuing an order

Select a controlled parcel on the local **World** map or a holding map in **Territories**. Choose an action under **Available orders**. The owner can be anywhere, including on a journey. Orders and crew changes take effect when the server accepts them. No courier, postage, service or travel route is needed. A PC ahead of the calendar can read the property but cannot issue or change orders until their release date. Existing work continues.

Control gives access to dated reports and project records. The local exploration map still requires physical presence. Standard work requires known terrain. **Request other work** opens a [custom order discussion](../step-10.md#custom-order-conversations) immediately, even on unknown terrain. A written ruling finishes the request. It reserves no crew and starts no timer.

The order form previews the duration and review date for the chosen crew. **Order details** shows when the order was received and when work started, reached review or closed. Campaign timestamps appear alongside Eastern dates.

## Estimating work

Each assigned laborer or soldier contributes one worker-day per 24 elapsed hours. There is no reduction for the PC’s journey or time offline. The default for an ore survey is 30 worker-days. Ten people take three days. If ten people work for one day and twenty take over, those twenty finish the remaining work in one more day.

Clearing woodland or scrub, preparing fields, establishing pasture and planting orchards scale with the percentage ordered. Preparing 10% of a subhex requires 1,200 worker-days at the initial rate, or 24 days with 50 workers. For construction, camps, prospecting and mines the effort is per project. The area used to site a building does not shrink the building.

The starting values in [shared/land.ts](../../shared/land.ts) are provisional campaign estimates. In **World → Territories & scouting → Land projects** the DM can do the following.

- **Default work times** changes the estimates for future orders across the campaign. The form separates rates per full subhex from rates per project. **Use suggested values** loads the original numbers into the form. Choose **Save work times** to apply them.
- **Adjust duration** sets the total worker-days for a single order, including work already done. The percentage earned is preserved. **Use manual progress** stops automatic advancement at the displayed percentage.
- **Set automatic duration** opts older manual work, including a previously approved custom project, into the timer. A timed custom project without assigned personnel uses one worker-day per day. An ordinary project requires a crew.
- **Save progress** corrects the percentage. It recalculates the remaining schedule for timed work. Returning a review to less than 100% pauses it so the owner can reassign available people.

Legacy farmland development still uses 50 workers and eight months. Existing troop mission and scouting deadlines stay intact.

## Review and recovery

Pausing releases the crew and keeps the land reserved. Resuming checks crew availability. Changing the crew preserves fractional work. Cancelling unfinished work releases the parcel and crew. Reaching 100% releases the crew immediately and adds one entry to **Needs your decision**. The parcel remains committed. Only **Review completion → Confirm and notify** applies the result, including any survey roll, map change, financial posting or player notification.

The server saves each schedule in the existing append-only project log. Property reads, local map work symbols, crew availability and the decision queue use the same recorded deadline. They can catch up on the first read after downtime, with no recurring writes or extra delivery job. Raw stored revisions are historical snapshots. Consumers of the older crew view must use the shared reservation filter in [landTime.ts](../../worker/landTime.ts) to exclude reviews and elapsed timers.

No database migration is required. The existing settings log stores versioned work rates separately from private survey odds. Commands check current control, campaign revision and applicable settings version. Retries reuse the original command receipt. Reopen a backup with the matching app version to preserve timer behavior.

## Local checks

Run `npm run d1:test -- -t "09[.]11"` for remote issuance, deadline boundaries, crew reuse, time locks, manual overrides and DM confirmation. After building, use `node scripts/integration/world-land.mjs` for the player and DM flows and restore checks. The property and work browser tests cover multiple entrances, map access, mobile behavior and reconnection.
