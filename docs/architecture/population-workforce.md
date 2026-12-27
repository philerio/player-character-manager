# 10.3 · Population and workforce

[Step 10](../step-10.md) · [Holding records](holding-records.md) · [Land projects](land-projects.md)

## Review a census

The [Population worksheet](../Inhabitants-for-Grok-Bot.md) attaches private groups to a named site or a subhex. Village residents count as taxable. A separate tax-exempt community such as a Druid Circle adds residents and supplies no labor. Hostiles, travelers and creatures contribute to neither total. The DM can compare the imported groups with the running census here. Growth, migration and corrections continue to apply at subhex level. The original group breakdown stays as imported until revised. A changed workbook cannot reset campaign growth.

As DM, open **World → Territories & scouting**, choose a holding and open **Holding record → Manage census**. Use **Needs review** to find missing taxable counts and conflicting records. Select a parcel number to review its census. A holding needs an active, undisputed regional link before it can supply labor.

- **Review or correct counts** shows the legacy card, the upload and the current count. Choose a source or enter your own total and taxable count. A blank means unknown. An explicit zero means none. A territory-wide legacy total is a reference for allocating residents across subhexes. Counting it again would duplicate people.
- **Confirm control** lets an undiscovered settlement contribute residents and workers to the current owner. This discloses its census at that coordinate. Terrain, encounters and private notes remain subject to their own visibility rules. Clearing this confirmation cannot erase a discovery.
- **Record a gain or loss** takes a signed whole number. Ordinary changes preserve the taxable share, rounded to the nearest person. Enter a new taxable count to set a different share.
- **Move residents** transfers people between two recorded subhexes, including across holdings. Each location retains its own taxable share. Confirm a zero count first for an empty destination. If it has no prior taxable share, review the arrivals before they supply labor.
- **Set annual growth** changes just this holding. The initial campaign setting is 1% a year. Set zero to pause, or a negative rate for decline. The scheduler applies one twelfth of the annual rate to each subhex's current population on the final Eastern day of each month. Signed fractional residents carry forward. It catches up missed months in order. A new rate applies prospectively.

The original Inhabitants count comes from the first published map available to the census. Existing maps begin with the published figures available at migration. When a legacy card disagrees, the DM resolves the opening count. Later uploads flag changes and retain the running census. Population can change privately under fog. Scouting makes existing residents known without adding them twice. Field development changes capacity independently of the census.

## Check labor

A player can use **Territories → Open property → Holding record**. The known population includes discoveries and confirmed control. The workforce uses only confirmed taxable counts. A missing taxable count contributes no workers until the DM reviews it. The older **Land projects** control limit, when set, caps the eligible total. It cannot supply extra workers.

Pool the eligible taxable residents of a holding, divide by two and round down once. Subtract 50 for each active legacy farmland development and the crews assigned to active map projects. For example, 121 taxable residents supply 60 workers. A farm and a crew of four leave six available. A population loss preserves existing assignments and deadlines. A shortfall blocks new commitments until crews become available. Soldiers keep their own allocation rules.

Parcel records show up to six recent changes. Reasons entered by the DM stay private. [10.8f](harvest-forecasts.md#108f--month-end-food-and-population) connects the monthly census to food and paid settler orders. Residents hold steady without a reliable surplus, except for recorded losses or a negative growth rate. Each subhex keeps its taxable share when its count changes. Employment and security effects and regular coin taxes remain planned.

## Persistence and recovery

Use the matching local UI, Worker and [migration 0074](../../worker/migrations/0074_census.sql). Back up before upgrading. The opening figures are separate from the append-only holding history. Reads never initialize a holding. The [census service](../../worker/census.ts) writes through the existing DM-only census operations on `world.order` and the scheduled population job. Each save checks the current revision. Both ends of a move and its retry receipt commit together. Month-end writes share the transaction that advances the character's job marker.

For rollback, preserve the new backup and restore a verified pre-upgrade backup into a separate local database with the matching old app. Check territory links, current counts, crew reservations and the last processed month before continuing play.
