# 08.16 · Provisioners and coin storage

## Try a purchase

1. In **DM Home → Settlements & places**, select a settlement, expand **Panorama & services**, and check **Open to visitors** and **Provisioner**. Save the place. New local places also need a published map symbol and the appropriate discovery. A printed settlement such as Damocles works without a new local map.
2. Place a test character at the settlement itself or the published local subhex. Use the player's Wallet to add funds if needed.
3. As that player, open **World → Visit → Shop**. Search for an item or filter by category. Set the quantity and review the cost, purse after payment, carried load in coin weight and movement.
4. **Confirm purchase** buys one catalogue entry in the chosen quantity. A known overload changes the action to **Buy anyway**. When a weight or Strength is missing, check the known subtotal and complete the sheet before relying on movement. The receipt gives the ledger entry number. The ledger names the establishment and settlement, and the sheet gets the item. The shop neither advances time nor pays a character or treasury.

The catalogue uses the existing PHB prices, including 500 gp for plate barding. See the [10.12i inventory table](../step-10.md#shop-inventories-by-trade) for each trade. The unpriced club remains available through **Add owned item**. Ammunition packs unpack where the existing catalogue provides for it. Stables sell rideable animals, tack and wagons. Other livestock remain optional shop edits. The original Wallet purchase option remains available for manually recording purchases away from a shop.

## Smiths in 08.17

Choose **Purchase** next to a smith's **Talk** button to browse goods and use the same confirmation and carried-purse checkout. The default inventory depends on the trade.

- Blacksmiths carry axes, daggers, hammers, footman’s maces, spears, short swords, small helmets, shields, basic ironwork and armor through chain mail. Banded, splint and plate mail start at armorers.
- Armorers carry all priced armor, shields and helmets.
- Weaponsmiths carry priced arms except bows, crossbows, slings and their ammunition.

## Resale and smith requests in 10.12c

For [player instructions](../step-10.md#equipment-resale-repairs-and-smith-commissions), visit the shop as a character. A dagger entered from the catalogue through **Add owned item** sells for 1 gp at the default 50% rate at a blacksmith stocking the 2 gp dagger. An armorer without daggers makes no offer.

The DM reads and changes the campaign percentage through `world.resaleRates` and `world.resaleSave`. Each shop uses its own current stock in both directions. `world.resale` lists eligible carried stacks. `world.sellQuote` takes the gear stack ID, quantity, shop visit and primary purse ID. `world.sell` verifies those terms again with the quote ID and a unique command ID. The gear removal, purse credit and receipt commit together. Reuse the same command ID and payload when retrying a lost response. Restore checks the quantity removed and the corresponding income against the saved receipt.

Smith requests use [proprietor chat](settlement-dialogue.md). Opening the draft sends nothing. Agreements and settlement are manual, including any separate [commodity allocation](commodity-stores.md).

## Stock

In the settlement editor, select the individual shop and expand **Stock**. The stock view lets you browse the full catalogue, stocked items, local defaults or differences from the default. Search or filter by category. Check or uncheck items individually, or add or remove the shown items as a group. Save the place. An empty selection offers no goods. **Reset to trade default** removes this shop's override. Closing a service also prevents sales. Each shop has a separate list even when two have the same display name. Purchases never deplete stock.

The editor, visitor checkout, resale and assistant all use `defaultStock(trade, entries)` in `shared/provisioner.ts` for inherited shops. Only public trades affect provisioner fallback, so selections cannot expose a private shop. The shop must be open to the visitor and the current visit key must match. Saving any shop change updates the directory revision and invalidates outstanding offers. No saved inventory is rewritten during the split.

The optional `stock` field on a shop listing holds the complete selection of unique priced catalogue IDs. The ordinary visitor preview omits stock. The shop verifies the actual visitor before returning available goods. It never accepts a client price or a recipient account.

The disconnected personal Campaign Bot has a local MCP tool, `provisionerStock`. Use the paired DM's current `grantRevision` and a fresh personal proof bound to the operation and arguments on every call. The tool is absent without the personal caller service. No live connection or credentials are part of this step.

- `operation: "list"` with `hexId` returns the priced catalogue and base `defaults` by trade. Each shop has a `localDefault` including any fallback goods, its actual `stock` and an `inherited` flag. The older catalogue `default` flag describes the base provisioner only. Use the shop’s `siteId`, `serviceId` and current `version`.
- `operation: "replace"` with those two IDs, `expectedVersion` and a complete `stock` array updates that shop. `operation: "reset"` with the same identifiers and version restores the default. The write checks the grant at commit, preserves the rest of the record, and appends a directory revision. Re-read after a conflict.

## Coin storage

The whole primary purse counts toward weight at ten coins per pound. The first time an older fixed count appears, **Equipment & movement** shows the previous count and a reminder. **Got it** acknowledges that reminder for the sheet. The historical number never moves money automatically.

**World → Settlement → Moneychanger → Coin storage** moves exact denominations to a named location. Reuse a note to add to the same balance. **Retrieve** returns some or all of those coins to the purse. The note is a player record, with no map or bank simulation. Visit any open moneychanger to retrieve these coins for free. The note does not restrict which settlement you visit. Fully emptied locations disappear from the list. History keeps the original note. Treasuries and stored money remain outside personal load and cannot pay a shop.

## Integrity and recovery

- `world.shop` and `world.quote` are read-only. Checkout uses `world.purchase`. All three check the current character, visit, published or printed location, discovery, class, audience, opening status and provisioner ID. The quote binds the price, selection, purse, gear, sheet and conditions. Confirmation recomputes the offer and rejects stale changes. Load and movement use the saved character sheet calculations.
- The purchase uses the existing wallet preference for exact denominations and change. The debit, gear event and command receipt share one guarded D1 batch. Inventory and ledger share the transaction ID. Identical retries return the receipt even after departure. A new command needs a current offer.
- `gear.storage` reads the current purse and nonempty locations. `gear.moveCoins` writes the two sides of a transfer under one operation ID. Each location uses a separate character account slot, keyed by the trimmed, normalized, case-insensitive note. Creating the account, moving coins and recording the receipt succeed or fail together. Both commands support `recovery.check`.
- Existing account, inventory, directory and receipt tables suffice. No migration or private data import is needed. Keep the worker and UI together. Preserve a verified backup before rollback. Older clients do not support storage retrieval, custom stock or the new coin rule. Use a separate matching database when testing an older build.

Run `npm.cmd run d1:test -- -t 08[.]16` and `npm.cmd run build`, then `node scripts/integration/world-settlement.mjs --screens`. The disposable Briarford fixture exercises desktop and 390 px browser layouts, DM stock editing, availability, overload, payment, storage, legacy reminders, departure and backup restoration. Physical phone testing remains in 08.19.

## Settlement moneychangers

- `world.moneychanger` rechecks the current PC, exact visit and public service. Its quote covers the establishment, fee revision and source and deposit revisions. A default counter has no fictional proprietor. An explicit counter, even a private one, suppresses the default.
- `world.changeCoins` validates the offered denominations and computes the result again. Treasury choices come from current ownership, parcel control, setup state and the visited regional hex. Personal accounts use character identity. Treasury accounts follow the territory. Only the original source can receive withdrawals.
- `bank:` slots are scoped to a settlement and are separate from the `storage:` slots used for personal location notes. A published town without a directory ID uses the regional hex, exact subhex and unique name. On registration the first recorded name and cell can locate its existing account. Keep the same spelling and coordinates when linking it.
- Deposit and withdrawal transfers use paired ledger entries. Withdrawal fees come solely from the withdrawn bundle. A fee, both transfer entries and the retry receipt commit together. An exchange records the change in every denomination. A free exchange uses two entries under one operation to keep each ledger entry nonzero.
- `world.exchangeRate` and `world.exchangeSave` manage one versioned campaign rate, independent of equipment resale. This setting accepts whole percentages from 0 through 99. The default is 4%.
