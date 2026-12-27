# 10.2 · Holding records and land control

[Step 10](../step-10.md) · [Economic audit](territory-economy-audit.md) · [Property map](property-map.md) · [Legacy scouting](legacy-scouting.md)

## Inspect a holding

**Players** can select **Territories → Open property → Holding record** or open the same property from World. Use the holding selector under the property name to switch between a character's linked holdings. Each keeps its own selected coordinate for this session. A change of selection leaves the PC's location, orders and travel untouched.

**Monthly accounts** shows the next silver receipt, seat upkeep, stationed personnel, recurring bills and outstanding debt. See [taxes, rent and upkeep](holding-accounts.md) for the map and payroll controls.

The register starts with subhexes that have records. Search by coordinate, place or project, choose **Projects**, or select **All subhexes** to see the entire grant. Choosing a coordinate centers the property map there. Empty rows mean no available details. Land control alone reveals no terrain, site, inhabitants or activity.

**DMs** can use **World → Territories & scouting**, choose the holding and open **Holding record**. This also works for inactive, contested and unlinked holdings. Review the holder, primary treasury, older assets and any problems with control first. For confirmed holdings, compare resident counts, field slots, published sites and projects. Expand **Needs review** for all issues. The register's **Needs review** filter isolates issues tied to individual parcels. A holding-wide warning can appear even when no parcel needs attention.

## How to read the numbers

- **Known residents** sums current census counts available to the owner. These can come from legacy discoveries, visited or surveyed subhexes, or a DM's explicit confirmation. Hidden places without confirmation stay out of the player's workforce.
- **Controlled residents** shows the DM's count when one exists, otherwise the known count. **Legacy total** is the older territory-wide figure. Published residents and taxable residents each have their own subtotal and coverage. A blank remains unknown. An explicit zero counts as a recorded value. These figures can describe the same people and must never be added together.
- **Treasury** is the primary territory account in its actual denominations. A missing account is unavailable. A linked empty account shows zero. A character allowed to deposit and withdraw still needs independent land control to inspect the register.
- A legacy farm can point to the settlement that received its field capacity. Follow that link before counting either row. Older asset entries, recorded slots, and completed projects can describe the same improvement. The register keeps the sources separate and flags possible overlaps. No production follows from a symbol, a note or an asset name.
- Projects use the latest revision per project. Due work can show **Awaiting confirmation**. Only confirmed physical work counts as a completed improvement. Completed improvements on the same holding and parcel remain visible across a change of holder. Prior instructions, decisions, crew assignments and ledger history remain with their original records.

## Data and access

The [read model](../../worker/holding.ts) uses existing campaign, territory, character, regional hex, parcel and account identifiers. The [owner and DM queries](../../shared/holding.ts) read one holding per request. The owner query `world.holding` requires the active character's territory access and exact linked hex. It checks control again before returning. `world.holdingReview` requires a DM and a territory ID. Only this query joins published map census and site records. Neither query reads unpublished map drafts.

An active, uncontested link with matching controller IDs grants the existing 61 parcels. A competing claim, inconsistent owner or missing link gives no parcel list. Historic labels can prompt review but cannot move land. Use the existing **Review link** flow to verify a missing link. Keep disputed records unresolved until the DM can establish ownership.

Inspection remains read-only. The DM can explicitly save changes through [Manage census](population-workforce.md). Monthly growth now runs separately from field capacity. No treasury initialization, project completion, notification or economic posting runs on inspection.

## Verification

Run `npm.cmd run d1:test -- -t 10[.]2` for the holding checks. After `npm.cmd run build`, run [world-property](../../scripts/integration/world-property.mjs) and [world-legacy](../../scripts/integration/world-legacy.mjs) with Node for the owner and DM browser flows. They use disposable synthetic data. The optional `--screens` flag saves local captures under `.wrangler`.
