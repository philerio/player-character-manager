# 10.8b · Food imports and freight

[Step 10](../step-10.md) · [County markets](county-markets.md) · [Route calculation](../../worker/freightRoutes.ts) · [Delivery calculation](../../worker/freight.ts)

Open **Manage Territory** or **Holding record**. Under the county market, **Food imports** shows the shortfall after rent and reserves, the quantity that could arrive in time and the subsidy needed from the holding treasury. Expand **Deliveries** to see individual suppliers, how the goods travel and when they could arrive.

The heading gives the distance to the nearest county capital. Each [capital type](county-markets.md#capital-standards) offers a predictable annual surplus after feeding its own people. Only the DM can reduce that allowance. Freight follows the route from each available supplier. The forecast highlights the largest supplier by volume.

The lord funds both food and transport. Compare the total cost of the quoted deliveries with today's treasury, counting each period once. This comparison excludes future income and implies no payment schedule. Residents do not automatically cover a shortfall. Without a subsidy, the [first hungry month](harvest-forecasts.md) estimate applies after reserves run out. Even a fully funded order cannot feed people before it arrives.

The quote is a forecast. [Fund a shipment](shipments.md) to reserve money and arrange actual deliveries. An on-hold territory stays on hold. [Standing agreements and accepted offers](supply-planning.md) now share the forecast supply and dispatch space. The lord decides on an additional merchant offer for any shortfall.

## How merchants fill the gap

1. Check the days from today up to the next All-Harvest and the full year between the next two harvests separately. One food unit feeds one person for one day. For the partial period, prorate each market's annual surplus by the remaining days divided by 365, capped at the full surplus.
2. Protect local demand in each county. Exclude closed markets and unreachable suppliers. For each staple estimate the price with a request limited by the gap, spare stock and potential carrying capacity. This is a quote for the proposed request. The final quantity actually needed can be smaller.
3. Find the cheapest and fastest inbound routes. Prefer the cheaper route when it can reach the holding by the first day of need. Otherwise favor earlier arrival. Start with the home county and rank alternatives by delivered unit cost, then journey time. Merchants may combine wagons, pack trains and water transport.
4. Allow one daily load for a keep and two for a town. Small, medium, large and capital cities can dispatch 4, 6, 10 and 24 loads respectively. Grain and pasture food share these loads. The leg with the smallest load limits the entire route. A second road to the same capital adds no new stock or carrying space. Food already at the destination capital needs no onward transport.
5. Allocate food by day using the Eastern campaign calendar and shared travel hours. Early arrivals can wait in storage. A delayed load cannot erase a shortage on an earlier day. Report the first uncovered day and the total still needed. Count only useful quantities and charge freight once.

## Playtest assumptions

| Carrier             | Food units per load | Copper per travel day for a full load |
| ------------------- | ------------------: | ------------------------------------: |
| Wagon               |                 650 |                                   120 |
| Three draft horses  |                 540 |                                   160 |
| Barge               |               3,000 |                                   240 |
| Small merchant ship |               5,000 |                                   360 |
| Large merchant ship |              10,000 |                                   600 |

A food unit weighs two pounds. The wagon allows 2,000 coin-weight for driver and gear. Each pack horse allows 400 for tackle. Rates include a return allowance. Merchants share partial loads, so each leg costs its travel days times the full-load rate divided by load size per unit. Round food and freight separately up to whole copper for each supplier and good.

Land travel uses public regional links and crossing rules. Open waterways must connect known regional ports and admit the relevant vessel. Estimates use steady conditions and account for current direction. Merchants supply their own transport. The calculation leaves PC vehicles, scheduled passenger places and journey weather untouched.

## Ignis Keep example

With the original rates, Stonebridge can offer 365,000 units and dispatch two loads of 540 per day by pack train. The 27-mile journey takes two travel days. In the synthetic test, Ignis Keep needs 347,430 units. The forecast quotes 1,737.15 gp for food and 1,029.43 gp for freight, totaling 2,766.58 gp. At half supply, Edinshire covers the rest for a combined 3,009.79 gp. With no surplus at Stonebridge, the order costs about 3,279 gp through Edinshire.

## Farm comparison

The [10.8c comparison](orchards.md) extends the first eight-field example with staged harvests, fruit use, a planting estimate, reachable buyers, freight and forgone sales. The three-day fruit limit applies only to outbound fresh fruit.
