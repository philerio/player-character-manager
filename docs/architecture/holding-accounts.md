# 10.9 · Taxes, rent and upkeep

## Set up a holding

**DM** — In **World**, open the local map and select the subhex where the lord rules. Open **Manor or keep value** and enter the value in whole gold pieces. Check the monthly cost, then choose **Set ruling seat**. You can do this during setup even if the original manor predates the building catalogue. The DM’s selection establishes the site. Only one seat per holding incurs upkeep. Selecting another replaces the previous designation. **Clear ruling seat** ends the assessment.

A manor valued at 1,000 gp costs 10 gp per month, equivalent to 200 sp. No seat charge applies until the DM enters a value. A change on the last Eastern day takes effect the following month.

**Lord** — In **Territories → Manage Territory → Monthly accounts**, select a hireling, retainer or force and choose **Station here**. The holding pays the current roster wage. A temporary trip or scouting assignment leaves the home station in place. Use **Unassign** before stationing someone elsewhere. An existing wage note alone never authorizes payment. Clerical forces and troops with an explicit upkeep exemption cost nothing.

For a standing purchase or agreement outside the trade system, give the **Monthly bill** a name, amount and coin. **Add monthly bill** authorizes automatic payments until **Stop**. These costs record spending. They do not generate goods or transfer money to another player. Use [trade shipments](shipments.md) for deliveries. Keep any individual Wallet schedules separate. The app checks for a linked schedule or a matching name, but two differently named bills may represent the same expense.

Both players and DMs can inspect **Monthly accounts** in the holding record. It shows the next silver deposit, new costs, unpaid balance, estimated net or shortfall and the previous statement. **Wallet → View ledger** shows the actual receipts and payments.

## At month end

On the final Eastern day of the month, each active player holding uses the known, controlled census before growth. New accounts start at the next month end. Opening a record only reads data. NPC management has no player economy. A DM hold freezes income, expenses and payment terms. Resuming skips the paused months.

1. Apply the [community rates](../step-10.md#107--rent-in-coin-and-goods) to confirmed taxable residents. Add the difference between the farm rent target and the value of the standard harvest share to monthly silver. Apply the optional church tithe once. Deposit whole silver pieces as **Domain dues**. Fractional silver accumulates toward the next deposit. For instance, when the harvest covers the goods target, 20 taxable residents at 7 sp in a Thorp yield 42 sp before tithe. With the tithe, the first month deposits 37 sp with 0.8 sp carried. The second deposits 38 sp with 0.6 sp carried.
2. Credit [mine sales](mining.md) to the treasury. Combine prior debt, 1% of the seat value, assigned wages, active bills and mine operating costs including freight. Use the roster’s total for a force, including its serjeants. Monthly wages are due each active month. Weekly wages use completed seven-day periods with remaining days carried. Annual wages are due at the first close and every twelve active months thereafter. Pay as much as the treasury can cover as **Holding upkeep**. Both sides see the outstanding balance. Stopping a bill ends future charges and leaves amounts already due payable. The character’s purse stays separate.
3. Check the remaining funds and food supply for [Attract settlers](harvest-forecasts.md#108f--month-end-food-and-population). An unfunded month preserves the order. Resolve hunger and growth against the actual household food record.

At All-Harvest, remove the household’s gross rent basket once. Deduct the optional tithe before reserving the lord’s sales and storing the rest. Round the retained quantities down to whole food units and hundredths of a pound. A poor harvest or a reduced share never raises the silver bill. Ordinary producers keep their sales. Freight, already paid work and purchase costs use their existing payment paths.

## Recovery and changes of control

The [worker](../../worker/settlementGrowth.ts) saves the statement, fractional carry, week and year counters, food, population and treasury posting in one guarded batch. Stale account revisions or a failed month close roll back the whole batch. The existing census clock prevents a retry charging twice. [Upkeep instructions](../../worker/holdingAccounts.ts) use the existing land settings and order receipts. There is no database migration.

After downtime, the job closes missed active months in order. It uses the saved census and current roster rates. A missed All-Harvest can recover the last dated basket once, less previously reserved sales. The app never invents harvests for years without a recorded assessment.

Losing the seat parcel clears that designation. A whole takeover ends the outgoing payroll, recurring bills and settlement order. The incoming lord starts with a fresh statement and the treasury remaining after the DM’s ruling. Old postings remain in the ledger. The DM can designate the new seat on the map.
