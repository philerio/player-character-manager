# 08.13 · Land orders and projects

[10.13 · Custom order conversations](../step-10.md#custom-order-conversations) links each new player request for other work to an individual discussion in Active chats. The DM or authorized assistant finishes the order with a written ruling. Players apply costs and character changes manually. The completion controls below apply to structured work, including earlier custom projects.

The steps below describe the current prototype. The [planned building catalogue](../step-10.md#building-catalogue-and-placement) removes area percentages from new land orders and lets buildings share a farm without reducing production. New buildings require a settlement except for standalone forts, keeps, watchtowers and roadside travel inns.

## Try a project

1. Select a character with a confirmed holding. Select an owned subhex on the local **World** map or [open the property](property-map.md) from **Territories**. A DM can confirm an older territory’s link in **World → Territories & scouting**. Ownership allows remote orders. Exploration still requires presence.
2. Under **Available orders**, choose **Clear woodland**. Clearing and farming default to all available ground. For a partial test, expand **Work area**, enter 20% and assign a crew. The map stays interactive. Selecting another tile discards an unsubmitted form. **All orders and requirements** explains blocked jobs. The remaining woodland can support a second crew. Use **Manage crew** to change assignments. Pausing frees the crew and keeps the land reserved. Resuming checks availability again. Cancelling an unfinished order releases both.
3. As DM, use **World → Territories & scouting**, select the linked holding and choose **Land projects**. [09.11](remote-orders.md) times new standard orders automatically. The DM can correct progress and set work times. At 100% a decision appears and the crew is free. Lowering progress after that pauses the work until a crew is assigned again.
4. For a structured project at 100%, open **Needs your decision**. Choose **Review completion**, check the result and any adjustments, then **Confirm and notify**. This applies the changes, releases the crew and sends one local Inbox report to the character. Updating progress alone never sends a completion message.
5. Reopen the property. The cleared 20% is available for a field or building. The parcel remains wooded until 100% is cleared. A completed field is a distinct improvement. Nearby characters keep their own dated observations.

## Catalog and prerequisites

- **Land and farming** includes clearing woodland or scrub, establishing a logging camp, preparing fields, establishing pasture and planting an orchard. Reserve whole percentages of a subhex. Clearing and logging compete for wooded ground. Fields, pasture and orchards need suitable open or cleared land. Existing settlement farmland remains reserved.
- **Minerals** includes prospecting and building a mine on a discovered vein. A survey covers the subhex. Only one survey can be underway there. A mine also needs available land.
- **Construction** includes a dwelling, barn, granary, warehouse, stables, well, mill, smithy, inn, shrine, watchtower, barracks, fort and keep. The project history records improvements. Supported terrain, fields and landmark symbols update the map without replacing existing sites, roads or waterways. Individual buildings do not all have dedicated artwork.
- **Request other work** sends the DM a title, location and proposal even without a terrain report. Use **Open discussion** to negotiate details remotely. **Close discussion** keeps the request pending and either side can reopen it. **Write final ruling** ends the request. The transcript keeps the terms. No crew or land is reserved. Review recurring requests as possible additions to the catalog.

Standard orders require known terrain. Ownership grants no new scouting knowledge. Server checks include the active character, linked holding, terrain report, parcel, reserved space and crew availability.

## DM settings and effects

The [holding census](population-workforce.md) supplies one laborer per two eligible taxable residents, rounded down. The DM can limit the controlled population or clear that limit. Legacy work in progress reserves its existing laborers. Soldiers are assigned in groups of ten and cannot be allocated to overlapping scouting or land assignments. Paid pledged forces and mercenaries share the existing soldier and serjeant rates. Pledged forces may be exempt from upkeep. Cleric fighting forces retain their exemption.

Each confirmed survey rolls a private d100 against the current campaign percentages for its terrain. The [mining defaults](mining.md) are 80% for mountains, 40% for hills and 10% for all other land, including rough ground and marsh. Ocean and pond cells are ineligible. The DM can change the table. An unsuccessful survey leaves another attempt until the third failure. Success ends the search and links the vein to a future mine. Cancelling and retrying a saved command consume no additional attempts. The player receives the result. The DM retains the odds and roll.

At confirmation, the DM may combine a named military modifier, an economic modifier, an adjustment to an existing troop group and a posting to the holding’s primary treasury. Review signed amounts before confirming. The treasury cannot go below zero. A group must retain at least one soldier and all committed personnel. Direct roster and ledger changes take effect immediately. Named flat or percentage modifiers are recorded for adjudication. Pricing, production, combat effects and pledged loyalty await later campaign rules.

## Local storage and verification

Use the UI and Worker together with [migration 0059](../../worker/migrations/0059_land_projects.sql) for projects and [migration 0081](../../worker/migrations/0081_order_chats.sql) for discussions. No private import is required. Back up before upgrading. To roll back, restore a verified pre-migration backup into a separate local database with its matching version. Preserve the newer backup for any subsequent project or ledger records.

For new player requests, the first land revision and first chat line share one transaction. Each reply checks the original owner, current parcel control, hold status and last message revision. A final ruling appends both the public text and a closing order revision together. The assistant uses the same write path. Control transfers exclude past rulings from inherited improvements. Backup validation checks the original proposal, message sequence, closing ruling and shared chat index.

`world.property` returns the authorized project view. `world.order` checks the campaign revision and records a command receipt. An append-only project log separates private information from player fields. Completion writes the project, applicable map facts and owner memory, roster, financial posting, Inbox delivery and receipt in a single database transaction. Retries recheck control. The server rejects stale changes before they can overwrite another decision.

Use `npm.cmd run d1:test -- -t 08[.]13` for the focused checks. After building, run `node scripts/integration/world-land.mjs --screens` to test the player and DM flow and restore a fictional campaign. The [property test](../../scripts/integration/world-property.mjs) exercises both entrances and loss of control. Step 08.14 adds work visuals, reduced motion, integration checks and performance measurements.
