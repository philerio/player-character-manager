# 09.5 · Interactive route planning

[Step 09](../step-09.md) · [Walking rates and crossings](distance-terrain-speed.md) · [Character movement](shared-movement.md)

## Try a walk

In **World → Damocles**, select a destination for an available, stationary PC and choose **Plan route**. DMs can look up a PC under **Character location**. At local scale, start with the character’s exact subhex and choose a different known subhex in the same region.

- Select **Fastest** or **Prefer Kingsroad** when the routes differ. Gold marks the Kingsroad. Dots mark estimated overnights. Expand **Overnight stops** or **Path and crossings** for details.
- Tap a hex or search to add a stop. Tap it again or remove its numbered entry to drop it. The planner visits up to 12 distinct intermediate stops in order, with no added waiting time. **Fit route** brings the whole walk into view.
- Closing the panel clears the preview. [Timed walks](pc-journeys.md) require confirmation. The estimate never moves a PC, discovers a site, rolls an inn check, reserves a room or spends money or supplies.

## What the estimate includes

The server uses the character’s current movement rate and load. A regional step covers 27 miles, a local step three. The graph uses the printed Damocles coordinates and the same terrain, Kingsroad, water and crossing rules as Walking pace. Each leg between stops minimizes walking time. Prefer Kingsroad counts off-road time twice **only when selecting a path**. Ties favor shorter actual time. Both estimates show unweighted distances, times and overnight positions.

For example, at 12″ from M4 to Calvrey (G4) the fastest walk covers 189 miles in 7.5 walking days. The Kingsroad alternative covers 243 miles in 9.25 walking days. The clock uses the remaining portion of the 8 a.m. to 5 p.m. Eastern window and follows changes to daylight saving time. Waiting to start adds no overnight stop. Arriving exactly at 5 p.m. adds no night at the destination.

Each night along the Kingsroad has an inn. Elsewhere in Damocles, a stop within two regional hexes of any of the 40 printed locations has an 80% inn chance, including around castles and keeps. Plan to camp outside that radius. Consecutive nights on the same part of a long leg can share a marker. The overnight summary shows the range of inn and provision nights. The scheduler checks each actual overnight during a walk. Prices wait for Step 10.

## Visibility and recovery

The Worker handles `world.route` as a read with `characterId`, the location’s `expectedVersion`, `target`, optional `knownSite` and an ordered `via` array of regional labels or local coordinates. The optional `wait` array identifies the stops where the PC should stay. It verifies access, current location, readiness, destination and walking pace. Named discoveries require that PC’s Visited or Surveyed record. A distant subhex estimate stops at the regional hex and flags the unconfirmed approach. A printed settlement estimate excludes time inside it.

Local routes use the PC’s observations and dated memories, including when the DM checks a walk for a PC. A settlement marker alone supplies no terrain. Exact visits and intermediate cells of completed local walks supply basic ground without revealing hidden features. Walkers need known terrain and may assume ordinary river passage. The route names only crossings the character knows. A dated report can be stale. The response omits the underlying records and private map data.

An open preview checks again each minute while visible and on return to the page. Changing the character, location revision or scale clears the plan. A failed check suppresses the path until a successful retry. Previews are temporary. The server rechecks the origin, knowledge, availability, load and chosen path before a confirmed departure.

## Verification

- Run `npm.cmd run d1:test -- -t 09[.]5` for routing, visibility, overnight and read-only checks.
- After `npm.cmd run build`, run `node scripts/integration/world-presence.mjs --screens` and `node scripts/integration/world-discoveries.mjs`. These exercise both Calvrey paths, stop entry, a local walk, a distant discovery, phone layouts, timed travel and backup recovery on synthetic PCs.
- Run `node scripts/performance/budget.mjs` and `node scripts/performance/measure.mjs dist 3` to check startup. The local three-run medians were 142,217 bytes for the player and 143,603 for the DM, both below 145,000. These measurements cover the landing screens. They do not measure physical phone performance.
