# 10.5 · Food and settlement forecasts

Open **Territories → Manage territory → Food**, or the **Holding record** on the property map. The first lines compare residents with the number the next harvest can feed until the following one. **Secure** means the forecast covers both periods. **Covered by reserves** means the holding needs older stores as well as the crop. **Imports needed** gives the first expected shortage. Expand **Food details** for dates, daily use and the forecast balance.

Opening this panel is read-only. On the last Eastern day of the month, [10.8f](#108f--month-end-food-and-population) checks actual food and updates the census for active player holdings. A town can depend on [imported food](shipments.md).

## Holding setup

[Migration 0075](../../worker/migrations/0075_holding_setup.sql) puts the Damocles grants I2, M4 and S13 on hold by default, even if linked later. Publishing a map alone creates no managed farm. The economic calculation requires a controlled holding belonging to an active player character. NPC sites and their artwork remain available to the map.

In **World → Territories & scouting**, select a linked player holding and open **Holding record**. The DM can put it on hold at any time. Under **Existing improvements**, choose a subhex and work already completed, then select **Place improvement**. Placement writes a finished project directly. It creates no purchase, labor assignment, timer, completion message or historical income. Existing buildings can share a farm. A full field improvement contributes eight fields. A mine needs a known ore vein. Review the census and forecast, then choose **Activate holding** and confirm.

During setup, owner forecasts are read-only. The DM can adjust the census, crops, soil, help and reserves. Timed land projects, older farm development, population growth and household food estimates skip the pause. Active project crews remain reserved. [Activation](../../worker/holdingSetup.ts) shifts deadlines and resumes from the saved state without applying missed growth, meals or harvests. A later pause can be used for another round of setup. The holding switch does not pause the campaign calendar or the PC’s personal actions.

See the [trade and settlement plan](../step-10.md#settlements-and-food-distribution) for future allocation, founding and growth rules.

## The food buffer

Each known resident uses one person-day of food a day. Count taxable and tax-exempt residents. Exclude travelers, hostiles and creatures. The owner sees confirmed population and fields available to that character. The DM sees the recorded census and established improvements. A missing census remains unknown. Provisional assets do not supply a second harvest.

The initial estimate supplies the current population to All-Harvest. **Adjust forecast** lets a DM replace that estimate with a count, including zero, before today's meals. Keeping the current reserves preserves unused food. Resetting the estimate starts a new balance. There is no requirement to assign gatherers or construct a granary.

Households save unused food automatically. **Extra reserves** shows how long that surplus alone could feed the current population after allowing for meals until the next harvest. Three successful harvests with 30 spare days each build a 90-day cushion at constant population. Newly built fields cannot earn earlier harvests. Losing a farm reduces future output and leaves the food already gathered available. There is no additional storage limit or spoilage deduction.

The [calculation](../../shared/harvest.ts) adds the crop on All-Harvest before that day's meals, once per campaign year. Use actual calendar days between the fourth Sondas of Last Harvest in consecutive years, usually 364 or 371. Apply dated receipts before consumption. A later shipment cannot undo an earlier shortage. Keep food needed before harvest separate from the following year's requirement.

## Annual output

| Per field            | Common |   Rich |
| -------------------- | -----: | -----: |
| Cereal, person-days  | 18,250 | 22,265 |
| Pasture, person-days |  9,125 | 11,680 |
| Cotton, lb           |    365 |    365 |
| Pasture wool, lb     |    140 |    140 |
| Orchard fruit, lb    |  2,000 |  2,000 |

These are campaign balance settings. A standard 365-day year gives 50 or 61 people per cereal field and 25 or 32 per pasture field. Scale by actual field area. Apply **either druidic or clerical help** once to all five outputs for a 10% increase until the DM changes it. Combine edible fractions before rounding down. [Orchard age and fruit use](orchards.md) determine the fruit available for food after staple rent.

The net yields already allow for seed and usual losses. The [British Agricultural History Society crop accounts](https://www.bahs.org.uk/crop-yields-database/the-data/) illustrate the difference between gross harvests and usable grain. The illustrative wool yield assumes 100 sheep and one annual clip of about 1.4 lb each, informed by [Slavin's study of medieval English wool](https://onlinelibrary.wiley.com/doi/full/10.1111/ehr.12969). Sheep numbers, cotton and orchard weights are provisional game assumptions.

Producer values are 1 cp per unit of grain, 2 cp per unit of meat, 10 sp per pound of cotton and 6.5 sp per pound of wool. A common cereal field yields 18,250 cp a year. Pasture supplies 9,125 food units worth 18,250 cp plus 140 lb of wool worth 9,100 cp. Cotton yields 36,500 cp and supplies no food. These values are before freight. [County markets](county-markets.md) price fruit at a base 12.5 cp per pound. Timber and ore have quotes pending operating rules. Compare these with the [workbook income panel](land-capacity.md) separately. The standard farm share counts toward rent at these values. Any remainder goes into the monthly silver deposit.

## 10.8f · Month-end food and population

**Last month** shows the date, starting residents, arrivals or departures, delivered food, missed meals, remaining reserves and any treasury charge. Forecasts can include offers and planned loads. The month-end calculation uses only food already available on each date.

1. Add the harvest after rent and exports. Add each delivered load before meals on its arrival date. Consume one food unit per resident per day. Bank the unused balance. A later delivery can restore the reserve but cannot feed someone retroactively.
2. If food ran out, divide the missed meals by the days in that month and round up. For example, 90 missed meals over 30 days means three departures. Limit losses to 10% of residents, rounded down. Distribute losses across known communities once, respecting each subhex's cap. Preserve the taxable share. Food is pooled until individual settlement allocations are introduced.
3. When reserves suffice but there is no dependable surplus, positive growth waits. The starting rule estimates annual support from local food after rent plus actual staple imports less exports across the last 12 months. Check that available stores and any harvest due can feed the expanded population through the coming month. A one-time reserve correction alone cannot sustain growth.
4. Apply one twelfth of the DM’s annual rate and carry fractional residents forward. Positive growth is limited to the room available. DM-set declines and direct census corrections are separate from hunger. Unseen residents stay outside the owner’s demand, workforce and spending calculation.

### Attract settlers

Under **Food → Attract settlers**, enter a monthly budget and duration. **Save preview** costs nothing. Earlier previews stay previews. Select **Review paid order** and **Confirm monthly spending** to authorize the holding treasury. The first payment is due at the next month-end assessment. An order entered on the final day starts the following month.

- Each 1 gp per 50 residents adds 1% to ordinary growth, up to 50%. For 1,000 residents gaining four per month, 500 gp gives five and 1,000 gp gives six, provided food is sufficient. The charge is capped at 1 gp per current resident.
- Only successful payments count toward the term. If the treasury falls short, food is insufficient or there is no growth to boost, skip the charge and the bonus. Try again next month. A three-payment order that skips February could pay in January, March and April. **Stop early** cancels all remaining payments.
- On hold, the clock, payments and census are frozen. The DM can adjust setup without billing the holding. A whole holding changing hands ends spending authority.

The [holding treasury](holding-accounts.md) collects silver and pays outstanding upkeep before it checks the settler budget. The [monthly calculation](../../worker/settlementGrowth.ts) saves census changes, food balances, the payment count and treasury entries in the same guarded batch. A failed write can be retried without an extra payment. The first active checkpoint after upgrading starts the food history for migration. Earlier forecast gaps are excluded. No new database migration is required.

## Storage and checks

The [holding read](../../worker/holding.ts) joins the campaign calendar, DM settings, authorized budget or preview and latest food report. Commands use the existing land revision guard and retry receipts. The scheduler saves one due holding per character rotation to a household estimate in settings, separately for the owner and DM. The keys include the controller, territory and regional hex. Neither view reuses the other side's private totals.

A checkpoint stores opening food, daily demand and expected harvest. Refresh at initialization, the first rotation of a month and All-Harvest. Between checkpoints estimate elapsed meals from the last recorded population. Across missed dates use the last recorded yield, never today's newly expanded fields. Read-only views project forward from this checkpoint without posting another receipt.

The [forecast tests](../../tests/harvest.test.tsx) cover the [audit examples](territory-economy-audit.md#two-checks-for-the-proposed-supply-rules). The town's late delivery leaves 400 units at month end despite a shortage on day seven. The manor can offer 150 units after protecting 600 and committing 250. [Worker tests](../../worker/tests/knowledgeChecks.ts) verify access, correction, retries and farm loss. [Calendar tests](../../worker/tests/worldClock.test.ts) cover leap years, accumulation and expiration.
