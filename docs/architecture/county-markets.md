# 10.8a · County market forecasts

[Step 10](../step-10.md) · [Harvest forecasts](harvest-forecasts.md) · [Trial prices](../../shared/market.ts) · [County estimates](../../worker/county.ts)

Open **Manage Territory** or **Holding record**. The county market follows the rent figures. **Food imports** compares reachable suppliers. **Potential sales** and **Prices and available quantities** describe the nearest county market. The annual estimates leave stock, population, harvests, agreements and money unchanged.

## Reading a quote

**Prices and available quantities** shows the remaining county opening after [trade commitments](supply-planning.md). The forecast above it tests what the holding's own request or surplus might do to prices.

- Start with gross annual supply and demand. Local consumption takes priority. If demand is 100 and local output is 70, buyers can take 30. A planned reservation of 20 leaves 10. The quote helper counts a reservation and shipment with the same commitment ID once. No actual goods are moved yet.
- A high price can signal that there is nothing available to buy. A low price can mean there is nobody left to sell to. Value only the quantity that fits the opening. Trade values belong to producers and merchants. Only rent uses the fixed assessment schedule.
- Protect the year's food after rent, including any reserves used for the shortfall. Keep earlier stores out of sales. Ask for grain first and pasture food for the remainder. Show any unmet requirement. The comparison covers the interval from the next All-Harvest to the following one. The separate harvest forecast still shows any earlier shortage.
- Allow for ordinary local use of wool and cotton before offering them. A food unit feeds one person for one day. [Orchard instructions](orchards.md) determine how much fruit feeds residents. Fresh fruit sales combine buyers reachable within three travel days and appear separately from the single-county quote.

## How demand works

Demand measures yearly consumption across the county. The capital gives the market its name. Everyone in the surrounding NPC communities contributes, including tax-exempt residents. Player holdings are evaluated separately. No DM-entered list of buyers is required.

For each recorded or estimated community, multiply the resident count by the annual allowance for each good. A standard market year uses 365 food units per person, split into 292 grain and 73 pasture food. The actual holding forecast uses the days between its harvests.

### Capital standards

The [capital list](../../shared/capitals.ts) uses printed regional codes, so changing a name or adding sprites leaves the market intact. Damocles and Beryll are capital cities with 60,000 residents each. Seameet is a small city and Everwinter is a medium city. Porcity, Varum, Stauple, Charm, Roses and Winterfell are large cities. Kingswatch, Saker Keep and Swordbreak Keep are keeps. The 27 other printed county capitals are towns.

| Capital      | Standard demand in residents | Annual fruit demand at the capital | Annual food surplus after local needs | Shared loads per day |
| ------------ | ---------------------------: | ---------------------------------: | ------------------------------------: | -------------------: |
| Keep         |                        2,500 |                           5,000 lb |                         182,500 units |                    1 |
| Town         |                        2,500 |                          10,000 lb |                         365,000 units |                    2 |
| Small city   |                       10,000 |                          80,000 lb |                         730,000 units |                    4 |
| Medium city  |                       15,000 |                         120,000 lb |                       1,095,000 units |                    6 |
| Large city   |                       25,000 |                         200,000 lb |                       1,825,000 units |                   10 |
| Capital city |                       60,000 |                         480,000 lb |                       4,380,000 units |                   24 |

The two capital cities use the DM's population figure. Other default populations, food surpluses and transport limits are playtest estimates. They create no NPC census, troops, farms or expenses. The garrison eats at town strength. A keep has half a town's demand for fruit, cotton and precious metals, with full demand for wool, timber, iron and copper. The surrounding countryside contributes separately. Published community counts replace the assumed residents for demand.

The county arranges its own food supply. Its net staple offer is always the capital's allowance, split 80% grain and 20% pasture food and adjusted only by the DM. Gross supply is estimated local use plus this one surplus. Completing a local map, putting a city in woodland, or adding fields cannot consume or duplicate the allowance. Actual player holdings still depend on their own production, reserves and funded imports.

### Ordinary annual use

| Annual use per resident         |   Amount |
| ------------------------------- | -------: |
| Fruit, fewer than 600 residents |   0.5 lb |
| Fruit, 600–1,499                |     1 lb |
| Fruit, 1,500–9,999              |     4 lb |
| Fruit, 10,000 or more           |     8 lb |
| Cotton                          |  0.25 lb |
| Wool                            |     1 lb |
| Timber                          |    20 lb |
| Iron ore                        |     8 lb |
| Copper ore                      |   0.6 lb |
| Silver ore                      |  0.01 lb |
| Gold ore                        | 0.001 lb |

County totals are rounded in lots to avoid revealing private populations. For example, if Stonebridge uses 840 lb of fruit and grows 560 lb, **Buys up to** shows 280 lb. Of a holding's 480 lb surplus, 200 lb would need buyers elsewhere. The whole offer affects the price estimate. Only the matched 280 lb count toward potential sales. The current model holds consumption fixed as prices change and has no household affordability check.

## Playtest values

Prices are copper pieces per food unit for grain and pasture food, or per pound for other goods. Fractions are estimates for bulk lots. The existing rent assessment and shop prices stay fixed.

| Good                  | Base cp |
| --------------------- | ------: |
| Grain or pasture food |       1 |
| Raw cotton            |      75 |
| Raw wool              |      10 |
| Fruit                 |    12.5 |
| Timber                |     0.5 |
| Iron ore              |      10 |
| Copper ore            |      40 |
| Silver ore            |     500 |
| Gold ore              |   5,000 |
| Platinum ore          |  25,000 |
| Cold iron             |   1,250 |
| Adamantite            |   7,500 |
| Mithral               |  12,500 |

These are starting values. The DM can adjust mine output and ore prices in a player holding’s record. Royal mints in Damocles and Beryll buy copper, silver, gold and platinum at the grade-adjusted rate whenever a profitable route has space. Ordinary local demand does not limit mint sales. Copper also retains county and guild demand. The long-distance freight premium in [mine settlement](mining.md#sell-and-settle) applies only to ore.

An eight-field common farm with the default mix produces goods worth 134,760 cp at base prices, before consumption, rent or freight. A mature orchard's 16,000 lb is worth up to 200,000 cp at base prices, about 48% more. Its surplus still needs buyers. Ore prices apply at 100% grade. [Mines](mining.md) sell their actual stock at month end. Only city markets buy cold iron, adamantite and mithral. Timber quotes remain estimates.

| Supply as a share of demand                   | Condition       | Price |
| --------------------------------------------- | --------------- | ----: |
| Below 50%                                     | Severe shortage |  150% |
| 50% to below 90%                              | Undersupplied   |  125% |
| 90% through 110%                              | Balanced        |  100% |
| Above 110% to below 150%                      | Oversupplied    |   75% |
| 150% or more, including supply with no buyers | Saturated       |   50% |

No supply and no demand gives no quote. The scenario uses the full proposed offer or request to estimate price pressure. Matched volume cannot exceed the original opening.

The first local balance pass had wool sellers in every county. Modeling grazing separately from cereal land gives hill communities more flocks and crop districts more need for wool. The synthetic test campaign then had 25 county buyers, 13 sellers and two with no opening. These counts come from the map and can change as it develops.

## Automatic coverage

The 40 printed Damocles capitals anchor markets. The shared regional walking graph supplies travel times and passable land links, assuming ordinary river crossings. Assign each reachable hex to the quickest capital, breaking ties by mileage and then printed code. Display the actual path distance. This represents access on foot or by pack train. [Food imports and freight](food-freight.md) also checks wagon and water access, carrying capacity, cost and timing. An isolated hex receives no invented route.

Estimate unrecorded land from regional terrain and divide its contribution across 61 subhexes. A named hub has a modest default community. Count a recorded population once, including tax-exempt residents. If there is no count, use settlement tiers or the remaining terrain estimate. An explicit zero removes estimated residents. Farms can still produce goods. Completed farm work supersedes a matching map symbol. Player-controlled land, including paused holdings, is excluded from NPC estimates. Only the selected holding's authorized forecast enters its own comparison.

The first map publication each Eastern campaign month preserves the previous economic inputs for that hex in the existing settings table. Later publications that month leave the opening intact. The latest published version becomes effective at the next month boundary without a job. Drafts, visits and scouting do not contribute. Control changes, completed work and destroyed improvements affect estimates immediately. Only rounded county totals and public hub information reach the player.

In **Holding record → DM · County markets**, choose any printed county capital. **Automatic** restores the standard offer. **Poor harvest** halves the food surplus, **No food surplus** leaves other goods open, **Good harvest** adds 50% to the food surplus and **Market closed** stops all trade there. The setting applies across holdings until reset and uses the selected county's own version check. An on-hold territory stays frozen.

## Delivery forecast

The county quote estimates trade with one market. **Food imports** considers the same shortage across all reachable markets and includes delivery limits. Use the two figures as comparisons. Adding them together would count the same food twice.
