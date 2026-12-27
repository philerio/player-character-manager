# 10.4 · Land capacity and commodities

[Step 10](../step-10.md) · [Holding records](holding-records.md) · [Land projects](land-projects.md) · [Economic audit](territory-economy-audit.md)

## Inspect and plan

As an owner, open **Territories → Open property → Holding record** or open the same property from **World**. As DM, open **World → Territories & scouting**, choose the holding and open **Holding record**. A linked, uncontested holding has a **Land capacity** section. Confirmed sites, unfinished projects and provisional capacity are separate. The numbers describe what can be produced. No stock, payments or income accrue here.

A full developed three-mile subhex represents eight fields. One field contains 10,000 units of area for calculation. A 10% project gives 0.8 fields. The default 60% cereal, 10% cotton and 30% pasture mix gives 0.48, 0.08 and 0.24 fields respectively. Players can set a different mix under **Completed sites & crop plans → Change crop mix**. Enter whole percentages adding up to 100. **Use 60 / 10 / 30** previews the default. **Save crop mix** commits it. The separate older settlement allocation screen retains its calendar window and whole fields.

- A field project reserves its area when work starts. A pause keeps that reservation. Only DM confirmation establishes capacity. Clearing opens land for later use. A woodland symbol alone does not establish timber production.
- Dedicated pastures and orchards retain their own use. Logging camps keep their subhex percentage. Building sites consume space. Completed improvements still occupy their ground if the holder changes.
- A successful survey records the mineral and quality for a future mine. Use **Ore veins** to enter tabletop discoveries or correct the grade. A verified mine starts **Stopped**. The lord hires an engineer and assigns 1–30 resident miners in [Monthly accounts](mining.md). Stopping extraction keeps the engineer on payroll until dismissal.
- **Commodities & units** lists the [shared catalog](../../shared/commodities.ts). Grain and pasture food use person-days. Other goods use pounds. The food measure is a consumption unit. Freight weights, processing, yields and prices still need calibration.

## Count existing farmland

Use **Fields → Yes** on an Inhabitants row for established farmland. Publishing the map makes that symbol count as eight fields on a controlled land subhex. The same rule covers manually painted fields and the Territories workbook upload. The DM can inspect the full holding. The owner sees fields once the map feature or the corresponding territory card is known. A map draft alone contributes nothing.

Each coordinate counts once, including when both uploads mark it. An existing field, pasture or orchard project retains its actual area and completion status. Older farmland links and base expansions use their own records. An inn on established fields leaves the farm intact. Removing the last applicable field marking removes the map-based capacity without deleting any project.

**Completed sites & crop plans** lists these farms as **Established farmland**. Crop choices and private matches are stored by owner, holding, map and coordinate in the existing land settings history. Republishing the same fields preserves those choices. Counting them requires no new work order, workers or treasury charge.

## Check the income estimate

**Manage Territory** and **Holding record** use the same confirmed capacity and taxable resident count. Open the property map for a quick view of monthly taxes alongside the treasury balance. The balance shows actual coin. No forecast changes it.

The current preview applies the [domain rate](../../shared/characterClasses.ts) to taxable residents each month. For example, 680 taxable residents at 7 sp each give a target of 4,760 sp across silver and goods. A missing taxable count stays unknown. Where the DM is still reviewing part of a census, only confirmed counts contribute.

The [monthly estimate](../../src/app/territoryIncome.ts) uses [settlement size](../step-10.md#107--rent-in-coin-and-goods) to determine silver. The farm share limits the goods available at All-Harvest. Lowering the share leaves more produce with residents. Farms pay any gap between the standard 10% share and their rent target in silver. Lowering the share waives produce without increasing silver. The optional church tithe applies once to the silver and goods actually forecast. Fractional fields count at their recorded size. See [orchard forecasts](orchards.md) and [mine operations](mining.md) for pricing. Linked holdings take food capacity from the [harvest forecast](harvest-forecasts.md), using the selected soil, magical help and actual days to the following harvest.

These figures are for comparison during development. The [economy plan](../step-10.md) calls for validating prices and reconciling rents in goods with domain revenue before posting receipts. An unlinked territory retains its older allocation preview.

## Reconcile older land

A completed legacy farmland order backs eight of the fields at its receiving settlement. A completed base expansion backs up to eight. The settlement's recorded capacity caps the result. The source land contributes no second set of fields. Deliberate allocations stay intact. A missing or contradictory source stays provisional. The owner's record only uses accessible parcel evidence.

Older assets with no reliable location retain their recorded quantities in **Provisional capacity**. These are separate counts of farms, fields, camps or mines. Do not add these counts together. To identify a duplicate, find a completed site in **Completed sites & crop plans**, select **Match older record** and confirm the corresponding asset. A match reduces the outstanding quantity by one site or the overlapping field area. It never increases confirmed production. **Remove match** restores the provisional record. Unbuilt assets can wait for a verified site.

## Storage and safety

The [capacity calculation](../../worker/capacity.ts) reads the latest project revision, legacy card links and older assets. It leaves imported data and notes intact. Crop choices, mineral grades and matches use the existing land order history and retry receipts. Matching references stay in private project data. The owner receives only the eligible capacity and public site details. The local UI and Worker use the existing schema through migration 0074. No extra migration, reset or private data import is needed.
