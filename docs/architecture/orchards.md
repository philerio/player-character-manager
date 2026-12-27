# 10.8c · Orchard balance and profitability

[Economy plan](../step-10.md) · [Market prices](county-markets.md) · [Food imports](food-freight.md) · [Comparison code](../../worker/orchards.ts)

**Before planting**, select eligible land and choose **Plant orchard**. The order shows the current trade balance, the standard crop mix on the same area and the change for each orchard harvest. Choosing a use previews it immediately. Only **Start project** submits the order.

**To compare an existing farm**, open **Manage Territory** or **Holding record → County market → Farm or orchard**. The example replaces the first confirmed full eight-field farm using its saved crop mix. With no full farm, the comparison assumes a new plot. This is a planning example. It neither clears the farm nor reserves land.

**To direct an existing orchard**, go to **Holding record → Land capacity → Completed sites & crop plans**. Choose a use by subhex and select **Save fruit use**. Each planting keeps its own instruction. The DM can set it during setup. A player on hold can still compare plans.

| Fruit use                          | How it works                                                                                                                      |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Feed residents first, sell surplus | Default. Cover the year's gap after staple production and rent, preserving reserves where possible. Offer the remainder for sale. |
| Sell to buyers first               | Offer fruit for sale, then feed residents with unsold fruit as needed.                                                            |
| Cash crop only                     | Offer the entire harvest. Unsold fruit generates no receipts and supplies no food.                                                |

When outlets are scarce, sell the dedicated cash crop and feed-first surplus before the fruit that can still cover a shortage. Pool demand once across all plantings. Fruit eaten locally cannot also be sold. Whole pounds go to merchants. Remaining fruit is shown separately. Fruit stays outside the rent basket.

## Yield and time

| Harvest after DM confirmation | Share | Pounds per full subhex |
| ----------------------------- | ----: | ---------------------: |
| First                         |   25% |                  4,000 |
| Second                        |   60% |                  9,600 |
| Third and later               |  100% |                 16,000 |

All-Harvest advances each planting separately. A new planting confirmed on All-Harvest counts that day as its first harvest. Skip harvests that pass during a hold. Existing records without a first crop year and completed improvements placed by the DM start mature. Replanting after a raid starts over. Apply assistance from druids or clerics once, increasing fruit by 10%.

A full harvest can supply 54,750 food units, enough for 150 people for 365 days. Only fruit used by households counts toward that year's local food coverage. The calendar determines how many days actually need feeding.

## Three days to market

Fresh fruit has to reach a buyer within **three travel days of harvest**. A load can leave on harvest day, one day later or two days later if it can still arrive on time. For each departure, use the cheaper route when it fits, otherwise try the fastest route. River currents apply in the direction of sale. A local market needs no onward shipment. Storable goods and imported staples keep their regular delivery windows.

Count one set of outbound loads per county. A food load holds two pounds per food unit. Fruit gets first use of the outbound space, then other crops. County demand already filled by local supply leaves no opening. Closed markets and unreachable buyers contribute nothing. Rank offers by expected value after transport and apply the county price to the quantity offered there. The estimate for one holding makes no reservation against another holding.

**Ignis Keep example.** Stonebridge is two travel days away by pack train. Two dispatch days × two loads a day × 540 food units × two pounds gives 4,320 lb of potential sales, subject to demand. More distant buyers can still supply grain after the fruit deadline.

## Reading the balance

The annual comparison uses gross sales of the holding’s crops less outbound freight, imported food and inbound freight. The first harvest also includes an estimated **500 gp** to establish a full orchard, scaled to the area. This provisional figure uses the existing farmland development price as a reference. Expand a harvest to see lost farm sales, coverage, delivered costs and dependence on a single buyer or supplier. A food shortfall means the estimate leaves some residents unfed. Unavailable supplies have no quoted cost.

Each row varies the new planting alone, holding the rest of the forecast fixed. The figures compare alternatives under today's conditions. They do not compound reserves, predict future population or promise prices. Sales accrue to producers in the comparison. The lord would still need to fund imports. No sales, planting charge, treasury transfers or hunger departures are posted by the forecast. Processing fruit into cider or wine remains future work. [Standing agreements](supply-planning.md) share forecast commitments across holdings.
