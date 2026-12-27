# 10 · Territory and economy

[Master roadmap](roadmap.md) · [10.1 audit and evidence](architecture/territory-economy-audit.md) · [Land projects](architecture/land-projects.md) · [Travel and time](step-09.md)

**Step 10 is available locally through [10.14](#economy-oversight-and-recovery).** The [holding record](architecture/holding-records.md) combines [census and workforce](architecture/population-workforce.md), [land capacity](architecture/land-capacity.md), [food supply](architecture/harvest-forecasts.md), [county markets](architecture/county-markets.md), [food imports and freight](architecture/food-freight.md), [orchard comparisons](architecture/orchards.md) and [supply plans](architecture/supply-planning.md). [Authorized shipments](architecture/shipments.md) now use holding treasuries and dated deliveries. [Monthly accounts](architecture/holding-accounts.md) collect silver and pay upkeep before the [settler order and census changes](architecture/harvest-forecasts.md#108f--month-end-food-and-population).

## Campaign decisions

- Use the Inhabitants worksheet for each subhex’s starting population. Let campaign events and economic conditions raise or lower the current population over time.
- A town can live on trade. Food supply affects reserves and shortages. It does not set the population. Keep total residents, controlled residents and taxable residents distinct.
- Let households farm, harvest, store supplies, eat and trade automatically. Players decide how to develop their land. Use All-Harvest for the annual crop receipt and show forecasts throughout the year.
- Keep current class and level eligibility for domain revenue. No extra stronghold check, clearing requirement or DM approval. Allow commoners to pay rent in goods. Show the value of goods separately from spendable coin.
- Price commodities against wages, food, historical productivity, freight, manufacturing and existing AD&D retail prices. Allow modest magical assistance. Reconsider the spreadsheet's prices and yields before using them for payments.
- Keep [Territories](roadmap.md#08-and-10--manage-property-from-the-map) accessible remotely for every owned holding, independent of the PC's position. Preserve time locks for new orders, fog of war, and DM confirmation of finished land projects.

For the [Step 14.6 order preview](../design/World-Adventures-and-Character-Play.md#issuing-an-order-on-a-phone), supply the actual cost, treasury before and after, workers remaining and duration once pricing is established. The illustration sets no default prices or work rates.

## Setting up an existing campaign

**Available locally in 10.5.** Only holdings controlled by player characters have managed farms, food forecasts and population growth. NPC settlements and mapped fields can remain on the map without an economic simulation. Publishing all 14 maps leaves ownership unchanged.

I2, M4 and S13 in Damocles start **On hold · Pending approval** when player-held. Other holdings start active. In the DM holding record, put any existing player holding on hold again to correct its starting position. Review the census and food forecast, choose a controlled subhex and record finished improvements directly. Skip construction charges, crews, deadlines and completion messages. Activate when ready. Skip the time spent on hold, including missed growth and harvests. Existing timed land work resumes with its remaining time. See [setup rules](architecture/harvest-forecasts.md#holding-setup).

**Planned for trade.** Let the DM enter or change established trade directly whenever a player holding is on hold. No negotiations, travel delay, simulated back payments or waiting for the first shipment to establish the starting supply. Test S13 with a city that depends on imported food. The DM should see the shortfall, enter existing supply and check that residents are supported before activation. Count that supply once when regular deliveries take over.

## Settlements and food distribution

10.8f automatically shares the food available to known residents across the holding. Direct allocations, settlement tiers, founding a Thorp and choosing a capital remain separate settlement work. Design the controls together with [property management in 14.6](../design/World-Adventures-and-Character-Play.md#property-management-and-settlements).

Use the lower thresholds from the DM’s supplied _Dungeon Masters Guide_, p. 173. Each tier continues until the next minimum. Use the residents of the individual settlement, including tax-exempt residents, and exclude unrelated communities, hostiles, visitors and creatures. Keep a fortification distinct from the settlement around it.

| Settlement      | Residents for campaign play |
| --------------- | --------------------------: |
| Single Dwelling |                        1–19 |
| Thorp           |                       20–99 |
| Hamlet          |                     100–599 |
| Village         |                   600–1,499 |
| Town            |                 1,500–9,999 |
| City            |               10,000 and up |

A site with no residents has no populated tier. Unknown counts stay unknown. These campaign bands fill the gaps in the printed ranges and keep City as the top tier. Test the counts immediately below and at each new minimum, in both directions.

- **Food allocation.** Distribute food automatically by default. Let the player direct the hex’s own production and imported food to specific settlements. Show the effect on each community’s needs, reserves and growth before committing. Count each unit once. A deliberate allocation may leave a village short while another settlement grows, even when the holding total looks adequate. Apply the existing departure rule locally after accessible reserves run out. Limit each hungry month’s departures to the smaller of 10% of that settlement’s residents and the number without food.
- **Found a Thorp.** At a controlled keep or castle without an existing settlement around it, charge the holding treasury a flat **1,000 gp once**. Use the minimum of **20 founding residents** for the proposed order. Require enough food allocated to support all 20 from local production or dependable trade, without counting food already committed elsewhere. Show any food shortfall. Recheck the site, food allocation and treasury together at submission. If the order cannot proceed, charge nothing. Preserve the fortification and attach the new civilian community to that same place. Establish its starting population once, then use normal population growth and the optional monthly **Attract settlers** order.
- **Capital.** Let the owner choose one settlement per owned regional hex from Territories. Show the designated capital on the regional map when it reaches Town size (1,500 residents) or larger, including a settlement already that large at designation. Publish its name and marker only. Preserve printed locations, local fog and discovery rules.

Test a holding with two settlements and enough food for both. Redirect part of the smaller settlement’s food to the larger one and show the smaller settlement drawing down its reserves before losing people. Restore supply and verify departures stop. Test a funded Thorp with insufficient food, then enable it by assigning enough imports. A retry must never create a second community or charge twice.

## Whole-subhex improvements · Design decision for a later pass

**Land use.** Drop the percentage-of-subhex mechanic from new orders. Select a controlled three-mile subhex, choose a use and assign workers. A full farm provides eight fields with the default crop mix. Clearing, pasture, orchards and logging also target whole subhexes. Keep crop mix and progress separate from land area. Show duration from the work required and the assigned crew.

### Building catalogue and placement

Apply these rules to new player construction orders when the catalogue is implemented. A building occupies no share of the subhex’s agricultural capacity. For example, a barn in a farming village leaves all eight fields productive.

| Building                                                                          | Where players can build it                | Road required |
| --------------------------------------------------------------------------------- | ----------------------------------------- | ------------- |
| Dwelling, barn, granary, warehouse, stables, well, mill, smithy, shrine, barracks | In a settlement                           | No            |
| Settlement inn                                                                    | In a settlement                           | No            |
| Travel inn                                                                        | Outside a settlement, connected to a road | Yes           |
| Fort, keep, watchtower                                                            | In a settlement or on their own           | No            |

Attach settlement buildings to the selected community, including when several sites share a subhex. For a standalone travel inn, show the road being used in the order review. A road running through a neighboring subhex alone does not establish a connection. Check control, settlement or road eligibility again on submission without revealing undiscovered sites or routes.

Keep the **Found a Thorp** order separate. A player can build a standalone keep, then pay 1,000 gp to found a Thorp once there is enough food for 20 residents. Building a keep by itself adds no civilian population.

For the catalogue, define each building’s cost, labor, duration, upkeep and benefit before applying economic or military effects. Test a settlement without a road, an uninhabited roadside parcel and open countryside with neither. Verify the appropriate orders in both the menu and the server checks.

**Existing records.** The current prototype still accepts partial areas. Preserve existing developments, mixed parcels, project deadlines, production capacity and linked assets when changing the rules. Flag ambiguous conversions for DM review. Never round every partial field up to a full farm. A pre-existing keep or castle can still support the separate [Thorp founding order](#settlements-and-food-distribution).

## Population and workforce in 10.3

The DM can reconcile the opening census, adjust residents, move people and set each holding's annual growth rate. The default is 1% per year, applied monthly with fractions carried forward. A blank count stays unknown. A later upload leaves the running count intact and flags discrepancies for the DM. Counts preserve each subhex's taxable share unless the DM sets a new one.

One worker is available per two confirmed taxable residents, rounded down across the holding before deducting existing crews. Undiscovered places contribute only after discovery or DM confirmation of control. Fields no longer set the census. For example, a village that began with 200 residents, gained 15 settlers and lost 5 residents has 210 residents. Reimporting the original sheet leaves it at 210.

## 10.6 · Raids, conquest and changes of control

Open **World → Territories & scouting**, select the holding and open **Holding record → Raids & control**. A selection of subhexes can include the center. The player keeps issuing orders for the land that remains under their control.

- **Raid** removes only the improvements or unfinished projects you select. The preview shows affected crews and the change in how many people the original holding can feed. Existing household stores, roads, underlying ground and residents remain. A burned field cannot earn food a second time through its older map entry.
- **Change control** sends the selected land to NPC management or directly to a PC. Captured land keeps its population and completed improvements unless selected for destruction. Unfinished work on captured land is cancelled, releasing assigned crews. The recipient’s map knowledge is still their own.
- **Whole holding** also transfers the treasury. Enter exact coins in **To purse** for the outgoing PC and **Remove from play** for losses. **Remove all from play** empties the treasury into neither character’s purse. Any balance left goes with the holding. A partial transfer leaves the treasury with its original holding.
- **NPC management** keeps records in the DM list. **Place improvement** records completed work immediately. These holdings run no player economy. When granted back to a player, a whole NPC holding starts on hold for setup.
- Write a private reason. Only the optional Inbox message goes to the outgoing player, or the incoming player when granting NPC land. Check **Review consequences** before confirmation. A change to the underlying records requires another review. The last 30 decisions for that regional hex appear under **Recent history**.

## 10.7 · Rent in coin and goods

Open **Territories → Manage Territory → Rent in silver and goods**, or open the holding record from the property map. The DM can inspect the same assessment and set the farm share during setup. Players can lower or restore it once a holding is active.

Multiply confirmed taxable residents by the class and level rate to get the monthly assessment. Split the value according to the [settlement's current population](#settlements-and-food-distribution). The following percentages are campaign rules.

| Settlement      | Silver | Goods target |
| --------------- | -----: | -----------: |
| Single dwelling |    20% |          80% |
| Thorp           |    30% |          70% |
| Hamlet          |    40% |          60% |
| Village         |    60% |          40% |
| Town            |    75% |          25% |
| City            |    90% |          10% |

- Use the current census of each controlled and known subhex, including DM-confirmed counts. When the published or legacy Population groups match that census, size each site separately. Count its exempt residents for size alone. Separate communities such as a Druid Circle do not push a nearby village into a higher tier. Hostiles, travelers and creatures contribute nothing. Without a matching breakdown, use the current subhex as one community. Keep the private group records with the DM.
- Weight each rate by taxable residents. An older control limit scales the total proportionally. **Dues by subhex** shows the rate, silver and forecast goods value. Allocate the available goods in proportion to each community's goods target.
- Take up to 10% of the next harvest of grain, pasture food, wool and cotton at [trial values](../shared/rent.ts). Fruit has a trade price and stays outside this basket. Cap the standard basket at the annual goods target. Round down to whole food units and hundredths of a pound. Farms pay the difference between their target and the standard basket in silver. A lower share waives goods without charging additional silver. Fluctuating county prices leave the assessment unchanged.
- Show monthly averages throughout the year. Goods arrive together at All-Harvest. Payments use silver pieces, with paid currency exchange at a moneychanger later. The lord may reduce the standard basket proportionally by lowering the share to any whole percentage down to zero.
- For example, 100 taxable residents in a hamlet at 7 sp each owe 280 sp in silver and have a goods target of 420 sp per month. If the standard share supplies 100 sp of goods, the farms pay the remaining 320 sp in coin for a total of 600 sp in silver. At 5% the lord receives 600 sp and 50 sp worth of goods, waiving 50 sp. At zero, only 600 sp remains.
- Remove just the expected food rent from the next household harvest. Use the remainder for consumption, reserves, shortages and growth forecasts. Never apply a new share to prior reserves. If the church tithe is on, the forecast allows 10% of each portion once.
- [Lord’s stores](architecture/shipments.md) receive the unsold net basket at harvest. [Monthly accounts](architecture/holding-accounts.md) use the same assessment to deposit silver.

## 10.8 · Ordinary commerce and automatic NPC markets

**10.8a · Commodity pricing and automatic market calculations** is available locally. See [the pricing rules and examples](architecture/county-markets.md). The forecast compares one holding at a time with its nearest reachable county market.

**10.8b · Food imports and freight** is available locally. The [delivery forecast](architecture/food-freight.md) shows how much of a shortage reachable suppliers could fill in time, what the food and freight would cost and how converting one full farm to a mature orchard could affect imports.

**10.8c · Orchard balance and profitability** is available locally. [Compare annual returns](architecture/orchards.md) before ordering and set each orchard's use. Fresh fruit must reach buyers within three travel days of harvest.

**10.8d · Standing trade agreements and supply planning** is available locally. The [supply plan](architecture/supply-planning.md) covers county quotes, DM review of custom terms, immediate DM setup on hold, direct player offers and counteroffers, reserve targets, shared capacity and supplemental merchant offers. Let the lord decide whether to accept the price to cover a shortfall.

**10.8e · Treasury funding and shipment delivery** is available locally. [Authorize trade](architecture/shipments.md), follow shipments, manage rent goods and resolve interruptions. The lord approves a standing order once. Any exception pauses renewals and sends an Inbox notice.

**10.8f · Food shortages and settlement growth** completes 10.8 locally. [Month-end food and population](architecture/harvest-forecasts.md#108f--month-end-food-and-population) uses dated deliveries, harvests and reserves for known residents. Require a reliable surplus for positive growth. Owners can approve a monthly treasury budget in **Attract settlers**. Only paid months use up the order. On-hold territories remain frozen.

## 10.9 · Taxes, rent and upkeep

[Monthly accounts](architecture/holding-accounts.md) are available locally. The DM selects one ruling manor or keep on the local map and sets its value. The lord stations personnel and authorizes recurring bills. Each month collect silver, then pay arrears, 1% of the ruling seat’s value, wages and bills from the treasury. Carry any unpaid amount forward. Keep trade on shipment terms and frozen holdings out of the month-end run.

## 10.10 · Mine income and expenses

Use **Holding record → Mine production and prices** to test and save campaign rates as DM. The royal mints in Damocles and Beryll buy copper, silver, gold and platinum on open routes. County and guild buyers can also compete for copper. A mineral roll of 12 reveals platinum. Settle sales within 162 traveled miles first. Offer surplus to distant buyers unless the lord turns off long-haul sales for that mine in **Monthly accounts**. Each extra 27 miles adds 10% of the carrier’s rate. Keep the same mine calculations for previews and actual month-end sales.

Merchants provide guarded caravans on long-haul routes. Their commission starts at 10% of gross long-haul ore sales and can be adjusted by the DM. Keep local sales exempt. Compare offers after freight and commission and retain any ore that cannot be sold profitably.

Available locally. See [mine operations and playtest rates](architecture/mining.md). Every mine belongs to the lord of the holding that controls its subhex. The holding treasury receives the mine’s sales proceeds and pays its operating expenses. Ownership follows control of the land. A mine needs no separate purchase or proprietor negotiation.

- **Discovery.** Keep the terrain-based prospecting check. When it first reveals a vein, determine the mineral and roll 1d100 once for its quality (1–100%). Save both with the vein in that subhex. Construction, repeat visits and changes of ownership preserve the result. The DM can enter or correct either value, including discoveries made at the table.
- **Value.** Multiply pounds sold by the full-quality price per pound and the quality percentage once. A 73% vein earns 73% of the full-quality price for the same load. Quality leaves the extraction weight and freight weight unchanged. Balance ordinary costs and returns around the average roll of 50.5%.
- **Discovery report.** Show the mineral, percentage and a descriptive label. Use Poor (1–10%), Low grade (11–25%), Common (26–40%), Rich (41–60%), Exceptional (61–80%) and Legendary (81–100%). The label has no additional effect on income.
- In **Monthly accounts**, show each mine’s sales, expenses and net gain or loss. Count wages and freight once, including any amounts already paid through payroll or trade. Keep mine proceeds separate from farm rent and ordinary domain dues.
- Match each month's competing mines together, with more of each buyer's orders going to cheaper routes. A hired dwarven engineer gives the mine access to additional city guild contracts. Guilds share finite orders among eligible mines and use the same freight capacity as other buyers.
- Residents run workshops off screen as part of ordinary commerce. Leave workshop staffing, recipes, supply chains and individual workshop accounts out of player management. Existing settlement services remain available.
- Use the campaign’s mineral d12 and grade d100 after a successful survey. The default success rate is 10% for lowlands, 40% for hills and 80% for mountains per three-mile subhex. All other land counts as lowlands. Start with zero miners and let the lord assign up to 30 per mine. Store excess ore by grade and offer it to profitable buyers even with an idle crew. Towns, keeps and cities buy the three specialist metals in proportion to market population. City guilds place extra orders through dwarven engineers.

## 10.10a · Commodity stores and allocation

Ore reserves are available now under **Monthly accounts → Ore reserve**. See [reserve ore](architecture/mining.md#reserve-ore). Use 100% quality for project and artisan requirements. Each pound contributes its quality fraction toward the requirement. A 10 lb commission takes 20 lb at 50% quality. Reserving the ore protects it from merchants while the lord decides how to use it.

Available locally in **Territories → Commodity stores**. See [the guide](architecture/commodity-stores.md) for sales, commitments, deliveries and transport. Unsold ore and rent in kind carry forward across years. Household food and producers’ goods stay separate.

- Set a policy per commodity. **Sell all** offers available stock to profitable buyers, **Maintain reserve** sells only the excess above a chosen amount, and **Stockpile everything** suspends automatic sales. Committed goods stay out of automatic sales under every policy.
- Let the lord **Sell** goods, **Reserve** them against automatic sales, **Transfer** them to another holding or character, **Allocate** them to construction, military needs or a custom order, or **Gift** them to another lord, NPC or institution. Keep the storage location visible. Apply shipment rules when goods need to move.
- For artisan commissions, let players offer materials such as cold iron, mithral or adamantite in a conversation with the proprietor. The DM adjudicates feasibility, quantity, price, timing and the finished equipment. Commit the agreed stock once, then record what was used or released. Keep ordinary workshops off screen.

## Supply planning

**One supply plan.** Default to ordinary trade with reachable suppliers. An agreement reserves part of the same demand or surplus on negotiated terms. Let merchants cover the remainder. Allow **Maintain reserves**, **Sell surplus**, **Stockpile**, **Establish agreement** and **Send shipment** from the holding overview. Forecast the first shortage using arrival dates. Surface exceptions such as an interrupted route, unaffordable imports or a missed delivery.

Keep treasury coin, goods on hand, expected deliveries and monthly net income distinct. When local food and reserves fall short, the lord must fund imported staples and their freight from the holding treasury. Households do not automatically buy the difference. Count only funded food that arrives in time. Apply the existing monthly departure rule to any remaining shortage after reserves run out. No player purse fallback. Show the subsidy required alongside the consequences of leaving it unfunded. Keep holdings on hold frozen.

## Trade and automatic NPC markets

**No NPC market setup is required.** When a trade route or forecast needs a market, estimate what it can buy and sell for the period. NPCs handle their own farms, labor, harvests, stores and household budgets off-screen. Publishing a map does not start another managed economy.

### County capitals and unrolled hexes

The cities, towns and castles printed on the Damocles regional map are **county capitals**. Other large settlements already exist in the fiction and may only be rolled when the DM develops a local hex. An unmarked hex gives no evidence of an empty countryside. A castle can serve as a county trade hub without implying a city-sized population at the castle. A player designating a holding capital does not create another county market.

**County markets.** Let each county capital serve as a contact for merchants across the surrounding area. Include a modest, finite estimate of trade from unmapped communities alongside known NPC settlements. Players can trade through the capital before every hex is rolled. No individual placeholder settlements, population rolls or DM-entered county boundaries are required.

**Player explanation**

> The capital is the heart of the county. Cultural, economic and political life is centered there. Merchants gather at its markets to find buyers and arrange deliveries across the county. The farther your holding lies along those trade routes, the more it usually costs to bring in food through the county market. Nearby towns and cities also buy and sell goods, and you can trade with them directly.

Name the capital as the hub for a county market quote. Goods sold through that market can come from anywhere in the county. Reserve named origins for known suppliers. A newly mapped city may have supplied the region for years before becoming available as a direct trading partner.

- **Estimate once.** Use public regional terrain and access to estimate the goods the surrounding area can offer or buy after local consumption. Keep a provisional share per unrolled regional hex and commodity. Where county links are missing, use the nearest reachable capital by trade route as a provisional trading partner. This makes no claim about political borders. Count each share at most once even if several routes or capitals are reachable. Never invent roads, named destinations or discoveries.
- **Replace estimates as play progresses.** When the DM establishes a hex through its published Inhabitants data, replace that hex’s provisional share with the combined trade of its recorded communities at the next trading period. A draft or a player scouting a site does not change the market. A partial map leaves the unrecorded portion estimated. Remove any corresponding estimate when a holding uses the player economy. Repeated imports must produce the same result.
- **Keep one market across routes.** A newly known town can become a direct partner without creating additional buyers for the same goods via the county capital. Share remaining demand, supply and reservations across both channels. Only show named partners and routes the PC knows. Preserve settled prices, completed trades, existing commitments and shipments already in transit. Report any future supply shortfall through the usual trade forecast.

**Check.** Suppose county merchants can buy 100 units of fruit, including 20 attributed to an unrolled hex. The DM later rolls a town there that can buy 35 units after local production. Next period the combined market can buy 115 units. Selling 10 directly to the town leaves 105 across both channels. Check a smaller market and a confirmed empty hex too. No past sale or shipment changes.

### Estimating a market

- **Demand.** Use the settlement’s resident count when available, otherwise its settlement tier. Use a modest default for a generic settlement with no count or tier. Assume ordinary prosperity unless the campaign supplies a different value. Villages generally buy little imported fruit, towns buy more and cities can support larger markets for fruit, wine and other luxuries.
- **Supply.** Use [capital standards](architecture/county-markets.md#capital-standards) for ordinary demand and the annual staple surplus after feeding the county. Only DM conditions adjust that surplus, including after full map publication. For other goods, estimate local production using terrain, recorded sites and resources. Routes and transport determine how much can reach buyers.
- **Stable estimates.** Use one set of estimates per settlement, commodity and trading period across all routes and sellers. Use a linked regional and local settlement only once. Never attribute an entire hex’s population to each of its communities. Keep an explicit zero distinct from an unknown count. A DM may override an exception, such as a siege, and later return to automatic estimates. No routine review queue or per-settlement worksheet.
- **Scope.** Use the existing holding records for player economies. Never add an NPC estimate for the same production or consumers. Keep private map details out of player quotes and previews. An estimate does not create a census entry, a discovery or stock in a treasury.

### Food imports and distance to county capitals

Use the nearest reachable **county capital** as the starting market for ordinary food imports. Measure the trade route from that capital to the receiving player holding, regardless of the owner’s current location. A player-designated holding capital does not shorten this route.

**Delivered cost = food purchase price + freight.** For the same load, market price, transport and terrain, a longer journey costs more. Calculate freight once over the route using [Step 09 travel and carrying capacity](architecture/territory-economy-audit.md#one-trade-system). Roads and navigable water can make a longer trip cheaper than hauling the same load over rough ground. Include the distance in freight and avoid a second distance surcharge.

If the nearest capital cannot supply enough food or its route is cut, compare other reachable suppliers by delivered cost and arrival date. Only offer food that can reach the holding. For a direct agreement, use the actual supplier’s route and honor any delivery costs already included in the agreement. Keep these purchases automatic within the existing supply plan.

Show the supplying market, route distance, food price, freight, total delivered cost and expected arrival together. Let a player see what switching a farm to an orchard would cost in additional food deliveries. Leave exact freight rates for playtesting.

**Balance check.** Quote the same grain shipment from one capital to holdings one and three regional hexes away along the same road. The farther holding pays more for delivery. Then block the road and verify the next quote reflects a viable detour, a different supplier or a shortfall. Leave accepted shipments unchanged.

### Shared demand and prices

Meet local needs first. Offer the remaining surplus for export or seek imports for the remaining demand. Reserve existing agreements and shipments once, then let ordinary merchants fill the balance. A new agreement gives access to a market and can reserve an agreed quantity. It cannot create extra buyers, goods or cargo space.

For example, if a town uses 100 units of fruit and supplies 70 locally, it can buy 30. A contract for 20 leaves 10 for all other sellers combined. A second route to the same town still leaves 10. A different town with unmet demand is a genuine opportunity. Limit sales to what buyers can afford and receive. Unsold goods earn nothing.

Use these trial prices for ordinary trade, comparing local supply plus reachable offers with demand for the same commodity and period. Honor agreed prices on contracted quantities. Set the boundaries between bands during playtesting.

| Market          | Share of base price |
| --------------- | ------------------: |
| Severe shortage |                150% |
| Undersupplied   |                125% |
| Balanced        |                100% |
| Oversupplied    |                 75% |
| Saturated       |                 50% |

A saturated market may accept no more goods. A lower price never guarantees a sale. Compare delivered costs, including freight, travel time, merchant capacity and disruption risk. Count incoming food toward actual consumption only when it arrives.

### Orchard balance and order preview

See [orchard balance and profitability](architecture/orchards.md) for the implemented forecast. A full standard farm feeds about 300 residents. A mature orchard can feed 150 if all fruit is eaten. New orchards produce 25%, 60% and then 100% from their third harvest. A full planting uses a trial 500 gp establishment estimate. The three-day delivery window limits fresh fruit sales. Compare each use with fields before starting work.

A later cider press or winery can increase value by processing fruit. Deduct the input once and check demand for the finished goods. Keep harvesting and ordinary sales automatic.

Test a city buying from several orchard holdings, a flooded fruit market, a blocked grain route and a settlement with only a name and map position. Verify that previews, retries and additional agreements cannot duplicate supply or demand. Include the existing S13 setup case and the two [supply checks](architecture/territory-economy-audit.md#two-checks-for-the-proposed-supply-rules).

## Business ownership and special events

**10.11 is available locally.** Use **Talk** with a proprietor and negotiate in character. Only the DM sees **Special event → Grant property** in that conversation. The DM chooses the business or land, records the public terms and reviews the recipient, current owner and effects. Confirmation adds a receipt to the same exchange. Settle the purchase price manually. A request, refusal, assistant reply or preview alone changes nothing.

**Business.** Each establishment has its own account, even if two share a proprietor or settlement. A PC may own one without ruling any land. The player sees the agreed terms, location, earnings and balance under **Wallet → Business proceeds**. Return to the same regional hex to collect the full balance into the carried purse. A sale normally leaves earlier earnings available there for the former owner. The DM may explicitly include them in the deal.

**Monthly income.** The first payment is due at the next campaign month end. The DM can edit takings, operating costs including wages and dues, and the owner's share, or enter a fixed net amount. After the negotiation, use **Active chats → Business accounts → Manage earnings**. Edits apply at the next close. The system posts net earnings once per period, with no automatic debit for a loss. A missed close uses the previous terms before a sale or rate change. Independent farm or mine output stays in its own economy.

| Settlement | Ordinary takings per month | Tavern net |  Inn net |
| ---------- | -------------------------: | ---------: | -------: |
| Dwelling   |                      10 gp |     2.5 gp | 3.125 gp |
| Thorp      |                      20 gp |       5 gp |  6.25 gp |
| Hamlet     |                      40 gp |      10 gp |  12.5 gp |
| Village    |                      80 gp |      20 gp |    25 gp |
| Town       |                     200 gp |      50 gp |  62.5 gp |
| City       |                     400 gp |     100 gp |   125 gp |
| Keep       |                     120 gp |      30 gp |  37.5 gp |
| Castle     |                     160 gp |      40 gp |    50 gp |

These editable starting estimates apply only to existing establishments. Inns take in 25% extra for rooms. Costs start at 75% of gross and the PC's share at 100% of the remainder. Round down to whole copper. Setting a share determines this owner's payout. The remainder stays off screen. An override of zero suspends earnings.

**Land.** Grant an unclaimed Damocles hex as a named holding, or select all or part of an existing NPC or player holding. A whole holding brings its treasury. A partial grant leaves the treasury with the original holding. The preview lists interrupted projects. Existing control rules release those crews and preserve completed improvements. Grants do not scout the map. Business rights and land control are independent.

Keep these DM controls in the [Step 14 design review](step-14.md).

## Inns, taverns and travel rations

**10.12a is available locally.** Visit an open inn or tavern from World. The character sees the price, dates and carried balance before confirming. Each purchase has a wallet entry and a dated receipt at the establishment. The business owner’s ordinary takings are already included in the monthly accounts. The same purchase does not produce a second payout.

**DM prices.** Use **Command Center → Settlements & places → Inn, tavern and stable prices**. Prices are entered in copper. The campaign uses 10 cp per sp and 20 sp per gp.

| Service                                          | Starting price                           |
| ------------------------------------------------ | ---------------------------------------- |
| Boarding house                                   | 5 cp per day                             |
| Common or private room                           | 1 sp or 1 gp per night                   |
| Poor, average or rich city room                  | 8 sp, 3 gp or 5 gp per night             |
| Slop, poor, good or rich meal                    | 1 cp, 5 cp, 5 sp or 9 sp                 |
| Small beer, ale, mead, watered wine or good wine | 5 cp, 1 sp, 5 sp, 5 sp or 10 sp per pint |
| Stable and feed horse                            | 5 sp per animal per day                  |

**Bedrest.** Select a room starting today and choose complete bedrest. Each booked night allows one 24-hour day of recovery. The PC can end rest early in World. Only completed days count and booked nights stay paid. A passing overnight, a drink or a meal alone gives no HP. Travel, scouting and spellcasting wait until rest ends. A DM placement ends the stay. Record tabletop interruptions by ending rest before play.

Recovery restores 1 HP per day. A negative Constitution adjustment removes the first days each week. With −2 the first two days restore nothing and the week gives 5 HP. Positive adjustments add to completed weeks after week one. An 18 Constitution fighter can recover 11 HP in week two. At 28 uninterrupted days, recovery reaches maximum HP. Automatic healing requires positive recorded HP and a recorded maximum.

**Tavern requests.** Gather rumors, Carouse, Seek employment and DM request open an editable request addressed to that proprietor. Only Send contacts the DM or assistant. The table decides costs and results.

**Travel.** Each new overland leg records the common room and meal prices at departure. The default is 1 sp and 5 cp. Under **World → Roadside meals** an individual traveler may choose a good meal for 6 sp including the room. If the purse falls short, try the cheaper meal and then carried food. A camp takes one daily ration. Use standard before iron, including food inside carried packs. Stored supplies and animal cargo stay put. Earlier legs, voyages, soldiers and animal feed are outside this charge.

Each week purchased supplies seven daily uses at the original total weight. The first automatic use converts an older weekly stack. A paid inn protects that traveler from night encounter checks. Companions who sleep outside can still have an encounter.

**Party assistance.** An unfed traveler can ask the party for help in World. The journey continues for up to 48 hours from that night without a hunger penalty. A companion can give carried ration days, or enough purse money to cover the basic stay at an inn. Only the first successful response spends anything. The gift covers the requested night first, then other outstanding meals on that leg. The traveler keeps the remainder. At camp only rations can cover supper.

**Hunger.** Solo shortages take effect immediately. Party shortages take effect when assistance expires. The first missed night counts as 10% extra marching. Each further consecutive unfed day adds 20% when marching or 10% while resting. A meal breaks the streak. Mandatory rest costs 1 hour per 10% through 30%, 2 through 60% and 3 through 100%. Previously assessed hours are credited. Each rule hour costs a tenth of the existing 8 a.m. to 5 p.m. travel window. A party rests together, using the longest individual requirement. The app enforces rest at double movement. It does not automatically push beyond that limit or take levels.

## Stables, mounts and animal upkeep

**10.12b is available locally.** Open a settlement in World and visit **Stables**. The DM can enable a stable in the settlement editor and customize its inventory. **Mounts & supplies** offers horses, ponies, wagons, tack and daily grain. Buy one mount at a time so each animal has its own packs and location. See [shop inventories](#shop-inventories-by-trade) for local exceptions.

**Boarding.** At the stable, choose a local mount and prepay from the character’s purse for 1–365 campaign days. Today counts as day one. Each booking keeps its agreed rate. Four days at the default rate cost 20 sp or 1 gp. Boarding a selected animal switches the owner to walking and leaves any wagon there. The mount keeps its load. Collect through **World → Mounts & wagons** anywhere in that regional hex. Each date after the paid-through date, including the pickup date, adds another day at the original rate. Extra fees come due on collection. The animal stays at the stable until paid. Early pickup leaves the prepayment in place. Ordinary parking remains free.

**Land travel.** A new leg records the rate at departure. After the traveler's meal, an inn charges the owner for a ridden, led or hitched animal. At camp or when the purse cannot cover the animal, use one serving of horse grain from carried gear, the selected animal’s packs or the hitched wagon, in that order. Each 1 sp serving lasts one day and defaults to 100 cn when no weight is recorded. Route previews count only the traveler’s accessible grain. A parked animal, unrelated wagon or stored supply contributes nothing. Travel already underway retains its earlier terms.

**Shortages.** A missed feeding has its own request in World. A party member can provide grain, or cover the fee at an inn, within 48 hours of that night. The first successful gift settles it. Extra servings cover other missed feedings on that leg before going to the recipient. Solo shortages and expired requests follow the same hunger and mandatory rest rules as travelers. A party takes the longest simultaneous rest. Any death requires a DM ruling.

### Equipment resale, repairs and smith commissions

**10.12c is available locally.** Visit an open provisioner, blacksmith, armorer or weaponsmith in World and choose **Sell**. The shop buys only goods it currently stocks, including local stock changes. The DM can set the campaign rate in **Command Center → Settlements & places → Equipment resale**. It starts at 50% of catalogue price. Set it to 0% to close automatic sales.

- Ordinary loot entered by hand qualifies when added from the equipment catalogue. Carry the item, unequip it and empty any container you intend to sell. Items in carried bags qualify. Discuss unusual, magical and custom items through **Talk**. Animals and wagons stay outside resale.
- Choose a quantity. The shop prices loose ammunition and opened rations by the fraction of a package sold. It rounds down once to whole copper for the sale. For example, six arrows from a 1 gp dozen pay 5 sp at 50%. Offers below 1 cp require a larger quantity or a conversation.
- Review the offer, purse, remaining quantity and carrying load. Confirmation removes the quantity and credits the carried purse together. Wallet records the shop, place, item, quantity, rate and proceeds. If an offer becomes stale, refresh it. Retrying a confirmed sale returns its original receipt.
- At a smith, **Repair** starts with a carried or equipped item and a description of the damage. **Commission** asks for the finished item and any materials offered. Review the editable request in the proprietor's chat before sending. Private gear notes stay on the sheet. Agree on cost, materials, delivery time and result in chat, then handle payment and equipment changes manually. To commit stored materials, use **Artisan commission** in the holding's stores with that conversation.

See [shop inventories](#shop-inventories-by-trade) for the split and local exceptions.

### Teleportation circles

**Available locally.** All 40 named settlements on the Damocles regional map, including keeps and castles, have public circles. The character must be at the named settlement itself. In **World**, select the current settlement and choose **Teleportation circle**. An open settlement also lists the circle under **Services**. No detailed local map or shop setup is required.

| PCs going through together | Total fare |
| -------------------------- | ---------: |
| 1–6                        |   1,000 gp |
| 7–12                       |   2,000 gp |

The leader selects the destination and travelers. A party of more than twelve must split first. Every selected PC must be at the departure settlement. Adding a seventh rider changes the total for the whole trip. The leader can split the fare evenly or enter each companion's share in whole gp. The leader pays the remainder, including any rounding difference. Zero is allowed.

Paying companions receive a request and can approve, decline or withdraw approval in World. The leader can cancel and propose new terms. The party's membership, leader, visits and proposed amounts must still match at departure. Only the final **Teleport now** charges the selected PCs' carried purses. If anyone cannot travel or pay, everyone stays put and keeps their funds.

Arrival is immediate with carried gear. No overnights, rations, passage encounters or extra travel days apply. Mounts, wagons and their loads stay at the origin. Assigned squads are released. Wallet records each payment with the route. A trip creates a departure and arrival at the same instant for each rider. It grants the same local access as a normal arrival at that settlement.

### Temple services and magical delivery

**10.12d is available locally.** In **World**, visit an open settlement. The town, city and castle presets include a temple. Existing service lists stay intact. As DM, use **Settlements & places → Panorama & services** to add a temple or select one by name, choose the spells under **Healing at this temple**, and save the record. Each temple has its own list. Clear all three options for healing by request only.

**Seek healing** shows the visitor’s saved HP and carried purse. Costs apply per casting even if the roll exceeds the missing HP. A fixed-price cure requires a living, injured character with current and maximum HP recorded. The server rolls at payment, caps recovery at maximum HP and saves the new sheet revision, ledger entry and receipt together. A retry returns the same result. Changed HP, purse, location or temple details require a fresh offer.

| Spell                | Recovery                      |                  Price | Availability          |
| -------------------- | ----------------------------- | ---------------------: | --------------------- |
| Cure Light Wounds    | 1d8 HP                        |                 100 gp | On by default         |
| Cure Serious Wounds  | 2d8 + 1 HP                    |                 350 gp | DM enables per temple |
| Cure Critical Wounds | 3d8 + 3 HP                    |                 600 gp | DM enables in cities  |
| Heal                 | DM rules on HP and conditions | 200 gp per HP restored | City temple chat      |

The automatic spells use the first-edition [DMG pp. 103–104 prices](https://www.1eonline.info/3dmg/hnctcsoud.htm) and [cleric spell dice](https://www.myszka.co.uk/greyhawk/Spells/adndSpells.html). **Request Heal**, other healing and **Request audience** prepare editable messages to this temple. The player sends the message and records any agreed changes or payment manually.

**Donate** takes the confirmed amount from the carried purse. The player has a Wallet entry. The DM can see the latest 50 donations under **Settlements & places → Temple donations**, with the donor, destination, amount and Eastern time.

**Magical services → Send magical letter** opens a draft to a known NPC. The option is also available for NPC correspondence in Inbox. The sender needs a visible, open magical service. Delivery costs 10 gp by default. Set the price in silver under **Inbox → NPCs → Courier prices**. A PC pays at dispatch, NPC expenses stay off-screen and any requested future date still applies. See [delivery and recovery](architecture/courier-mail.md) for migration 0080.

## Recruitment and training

**10.12e is available locally.** Visit a settlement with your active PC in **World**. New town and city presets include Recruitment and Training. For an existing settlement, the DM can add either under **Settlements & places → Panorama & services**. Opening the settlement keeps saved services and visibility rules intact.

| At the settlement              | What happens                                                                                                                                                 |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Recruitment → Recruit troops   | Check one offer per PC per settlement each Eastern day. Every recruiter in town shares it. A PC without a holding can recruit. Territory rolls are separate. |
| Recruitment → Seek henchmen    | Edit and send a request in the recruiter's chat. Agree on terms and record the hire in Hirelings.                                                            |
| Recruitment → Hire specialists | Name a scribe at 15 gp per month, a weapon maker at 100 or a sapper/miner at 4. Use Talk for other trades. Mine engineers still come from the mine panel.    |
| Training → View training       | Review XP for each class and request an eligible level. The DM sees the settlement and trainer when reviewing the request.                                   |

**Equipment and wages.** Choose a troop type when the roll allows a choice. Name the new force and check equipment per soldier, total price, remaining purse and monthly wages including serjeants. Hiring spends the carried purse on equipment and adds the whole force to Hirelings together. Declining consumes today's offer. Use chat for ranks without a fixed wage. Closing the screen leaves an undecided offer available until the next day.

No wages are collected up front. To put a force or specialist on the payroll, choose **Territories → Manage Territory → Monthly accounts → Station here**. Unassigned wages stay on the roster. See [holding accounts](architecture/holding-accounts.md).

**Advancement.** Settlement requests and **Character Sheet → Manage XP** share one [training record](architecture/experience-training.md). The DM decides whether to approve and sets the fee and completion day. Requesting a level leaves the PC available. Approval starts the course and issues any bill.

**Verification.** Build the client and run `node scripts/integration/world-recruitment.mjs --screens` for the phone layout, gear payment, specialist, henchman conversation draft, roster refresh and restored training review. The Worker tests cover expired offers, location changes, private services, separate visitors, prices and retries. Existing roster, recruitment and progression records support this step without a migration.

### Moneychangers

**10.12f is available locally.** In **World**, visit a town or city and select **Exchange currency**, **Deposit** or **Withdraw**. Choose the carried purse or a treasury belonging to that character in the same regional hex. Treasury business requires an active holding with confirmed control. A paused holding is frozen. The purse and each treasury have separate deposits.

| Action   | What happens                                                                                                                                                                                            |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Exchange | Choose the coin to receive and enter the coins to hand over. The counter takes 4% first, pays whole coins in the requested denomination and returns smaller change. For example, 1,000 sp yields 48 gp. |
| Deposit  | Store the exact coins for free. Deposits leave spendable balances and carried weight.                                                                                                                   |
| Withdraw | Choose the gross coins to take out at any moneychanger in that settlement. They return to the original account less the 4% fee. Withdrawing 25 gp returns 24 gp.                                        |

[Step 14.5](step-14.md#145--wallet-banking-and-transactions) adds **Transfer between accounts** and **Coin storage** at the same counter. Local treasury transfers use the shared fee. Personal storage moves are free.

Check the preview before confirming. The DM can change the shared fee under **Settlements & places → Moneychangers**. Round any fraction of a copper up once per transaction. An amount too small to produce a coin is refused. **Coin storage** shows deposits for reference. Personal stashes remain separate and cannot withdraw moneychanger deposits.

**Placing a local settlement.** In **Settlements & places → Add settlement**, choose a specific type, regional hex and subhex. Select **Save & place in draft**, review visibility and publish in **Edit map**. This adds a local symbol. **Save record** alone saves the directory entry. For an existing local symbol, use **Register place** to link the record.

Printed towns and cities and known, published towns and cities have a default counter. Even a named local symbol without a directory entry qualifies. Until you register it, keep its original name and subhex to preserve the link to deposits. Registering that symbol at the same address keeps its balance. An explicit Moneychanger entry replaces the default, including when it is closed or private. Add one under **Panorama & services** to customize access or offer **Talk**. Explicitly closed panoramas stay closed.

**Verification.** Build the client and run `node scripts/integration/world-moneychanger.mjs --screens` for mobile layouts, the DM fee control and backup recovery. The [ledger notes](architecture/provisioner.md#settlement-moneychangers) cover quote validation and account boundaries.

## Docks and paid water travel

**10.12g is available locally.** Set up a daily service in **World → Water travel**. Both printed ports automatically sell passage. Under **Settlements & places → Panorama & services**, add **Docks** for a dockmaster with Talk and Hire vessel. Agree on a charter in chat and settle it manually. Explicit closures and audience restrictions apply to ticket sales, including through World.

Visit the port and choose **Arrange passage**. The leader selects a berth for each PC and enters the contributions in silver. Each contributing companion reviews their own charge in **World → Water travel**. The leader covers the balance and confirms boarding after approval. A proposal spends nothing and holds no seats. Only carried purses pay.

| Passenger or load                          | Daily fare |
| ------------------------------------------ | ---------: |
| Deck, including each soldier               |       4 sp |
| Shared berth below decks                   |      10 sp |
| Private cabin                              |       3 gp |
| Each large animal, including a draft horse |      10 sp |
| Each wagon, in addition to its horse       |      10 sp |

Count the departure date through the normal arrival date in Eastern time. Weather delays add no charge. Meals are included. Open sea multiplies the fare by 1.5 and dangerous waters double it. Both together triple the fare. For example, one shared berth on a dangerous six-day open sea passage costs 180 sp. Scheduled rafts and small boats refuse animals and wagons. [Water travel](architecture/water-travel.md) covers route setup, party consent, recovery and tests.

## Guildhalls, libraries and noble audiences

**10.12h is available locally.** In **DM Home → Settlements & places → Panorama & services**, review a new preset or add a service individually. Existing settlements keep their saved lists. **Add preset** fills in missing services for that size. A visitor must be at the settlement and have access to the open establishment.

- **Guildhall** appears in new towns and cities. Use **Custom order** for a commission, hiring or other commercial work. The DM sees the order under **Needs your decision** with its guild, location and character. Negotiate the details and settle manually. **Talk** remains available. Guild membership is outside this flow.
- **Library** appears in new cities. **Seek information** and **Talk** open ordinary conversations. **Research** sends a question to the DM. In that chat, the DM chooses **Quote research**, sets a fee in whole gp (zero allowed) and a positive number of days, and sends the offer. The player can decline or start during the same visit. The DM can revise unaccepted terms.
- **Noble residence** appears in new cities, keeps and castles. **Request audience** opens a request to the household. **Deliver message** opens the usual letter composer as the visiting PC. Choose a known NPC who accepts correspondence, then review courier or magical delivery, cost and arrival before sending.

Research starts when the PC accepts. The fee comes from the carried purse. Each day is 24 hours at the library. At the deadline the PC can travel immediately. **Research result due** appears in the DM queue until the DM sends findings with **Send result** or resolves the chat with an answer. The same chat remains available through **Active chats** after departure. [Service and recovery notes](architecture/settlement-dialogue.md#library-research) cover payment and access checks.

## Shop inventories by trade

**10.12i is available locally.** In **World**, visit a settlement and choose a shop. The list shows what it sells. Buying an item leaves it available to the next customer.

| Shop           | Usual goods                                                                                |
| -------------- | ------------------------------------------------------------------------------------------ |
| Provisioner    | Rations, clothing, herbs, expedition gear, bows, crossbows, slings, ammunition and quivers |
| Blacksmith     | Basic weapons, shields, armor through chain mail and everyday ironwork                     |
| Armorer        | Armor, helmets and shields, including heavy armor                                          |
| Weaponsmith    | Other weapons, including swords and polearms                                               |
| Stables        | Horses, ponies, wagons, harness, saddles, saddlebags, barding and grain                    |
| Temple         | Beads, incense, religious symbols and holy or unholy water                                 |
| Thieves’ guild | Thieves’ picks and tools. Only eligible thieves see the guild.                             |

**Missing trades.** In a hamlet with just a provisioner, expect a dagger, hand axe, spear, leather armor, small shield, iron spikes and horse grain. A public blacksmith covers all of those except grain. Where there is no blacksmith, an armorer covers the armor and shield and a weaponsmith covers the weapons. Stables cover grain. Temporary closures and custom stock lists still count as a local shop. Private shops do not affect the public selection. Prepared meals and drinks stay with inns and taverns.

**For the DM.** New villages, towns and cities include stables. Saved settlements retain their services. Use **Add preset** to fill gaps or add a single shop in **Settlements & places → Panorama & services**. Open **Stock** to compare the local default with your custom selection. A saved selection replaces that shop’s entire list, including an intentionally empty list. **Reset to trade default** restores automatic updates at that shop. [Shop access and assistant controls](architecture/provisioner.md#stock) use the same rules.

**Requests.** A thief can send a **Custom order** in the guild chat. It appears in the DM’s **Needs your decision** with the character and location. At a temple, **Hire cleric** shows [DMG pp. 103–104 rates](https://www.1eonline.info/3dmg/hnctcsoud.htm) and prepares an editable request. Agree on the result and settle manually. Use **Seek healing** for automatic wound cures. Only cities offer levels 5–7, including Cure Critical Wounds, Raise Dead and Heal. A saved Critical setting stays dormant outside a city.

## Custom order conversations

**10.13 · Available locally.** Select a controlled subhex, choose **Request other work** and enter a title and proposal. Each new request has its own discussion, even if the same character sends two proposals for the same place. The first message preserves the original wording. The heading identifies the character, holding, regional hex and subhex.

- **Player** · Use **Open discussion** on the order or go to **Active chats**. Discuss costs, conditions and revisions from anywhere. Cancelling the order ends it.
- **DM** · Open the single **Needs your decision** entry or use **Active chats**. Reply to negotiate. A private note stays visible only to its author. To finish, choose **Write final ruling**, include any agreed changes, review the text and confirm. An authorized assistant can reply and issue the ruling through the same thread.
- **Closing and reopening** · **Close discussion** leaves the order pending. Either side can select **Reopen discussion** from the order or chat history. A holding on hold allows reading only. A new owner never inherits the conversation.
- **After a ruling** · Read the decision in project history or the full exchange in chat history. The player handles any costs in Wallet and character changes on their sheet. The ruling cannot create a bill, assign a crew, build anything or modify balances or records of gear, troops, XP or HP. Unread replies use the chat badge. No duplicate Inbox mail is sent.

Earlier custom projects, engineer requests, material allocations and standard projects retain their own rules. Use the regular project catalogue to start timed work.

## Economy oversight and recovery

**10.14 · Available locally.** Use **DM Home → Administration → Economy overview** for player holdings. Search by name, character or regional hex. Select **Needs attention** for problems or **On hold** for setup. Choose a holding to access the same record and corrections as World. Returning to the overview refreshes the figures.

Players receive a dated **Monthly report** in their Inbox for each active holding. The latest close also appears above the controls in the holding record. The net includes silver dues and mine receipts less upkeep actually paid and paid settler orders. The ledger shows other transactions, including shipments. A report explains arrears, food shortages and changes to the known population. Pending setup and NPC holdings do not accrue monthly reports.

See [verification, recovery and performance](architecture/economy-integration.md) for the local checks and the scope of the figures.

[Step 11 · Hidden loyalty and conduct](step-11.md) adds private checks at the DM’s discretion. An unpaid holding bill never triggers an automatic loyalty change.

## Build order

1. **10.2 · Holding records and land control.** The read-only record connects each territory to its map parcels, primary treasury, census sources and improvements. It flags conflicting or incomplete records for DM review.
2. **10.3 · Population and workforce.** The map and Territories share one calculation for available labor. Existing workers and deadlines are preserved.
3. **10.4 · Land capacity and commodities.** Each full subhex supports eight fields. New field projects use a player-adjustable 60% cereal, 10% cotton and 30% pasture split. Keep dedicated pasture, orchards and logging camps separate. Match provisional assets to confirmed work without adding a second source of production.
4. **10.5 · Production, consumption and storage forecasts.** Estimate the next harvest, food needs, carried reserves, shortages and settlement growth. Preview a timed investment in attracting settlers.
5. **10.6 · Raids, conquest and changes of control.** Record selective damage, changes of control and treasury splits.
6. **10.7 · Rent in coin and goods.** Assess silver and produce together, with optional farm relief.
7. **10.8 · Ordinary commerce and automatic NPC markets.** Model [supply and demand](#trade-and-automatic-npc-markets) before agreements and transport capacity. Test orchard specialization against limited demand and delivered food costs. Verify the import-dependent town and surplus exporter before enabling financial postings. Count delivered food before migration. Only then activate hunger departures and paid settlement growth. Require a fresh order for real spending. Charge the holding for the chosen number of paid months or until the owner stops it early.
8. Connect taxes, rents, upkeep, [mine income and expenses](#1010--mine-income-and-expenses), [commodity stores and allocation](#1010a--commodity-stores-and-allocation), [business ownership and special events](#business-ownership-and-special-events) and [establishment services](roadmap.md#10--establishments-purchases-and-results). Price lodging, provisions, water travel and magical delivery prospectively. Preserve old bookings and paid orders.
9. [Freeform order discussions](roadmap.md#10--custom-order-conversations) and [economy oversight](#economy-oversight-and-recovery) are available locally. Keep freeform rulings manual. Record treaties and embargoes in [Diplomacy](step-12.md) and settle their effects separately.

The sequence after 10.7 groups related work. The player should be able to leave a functioning holding alone and come back to a short explanation of what changed.
