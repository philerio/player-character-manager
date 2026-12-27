# 09.6 · PC journeys and stops

[Step 09](../step-09.md) · [Route planning](route-planning.md) · [Walking rates](distance-terrain-speed.md) · [Character movement](shared-movement.md)

## Take a walk

Choose a destination in **World → Damocles → Plan route** or pick a known subhex on the local map. Add optional stops by tapping or searching. Choose **Pass through** to keep walking or **Stop and wait** to visit. Check the endpoint and arrival time for this part of the trip, then choose **Start walk → Confirm departure**.

- Confirmation commits the PC to travel immediately. Walking time accrues from 8 a.m. to 5 p.m. Eastern. The regional map shows the route and progress. The local map requires physical presence.
- **Pause walk** saves partial progress and keeps the PC in transit. No marching time or additional travel nights accrue while paused. **Resume walk** checks eligibility and ability to walk again and uses the saved pace for the rest of that leg.
- A waiting stop is an arrival. The PC can use available services and stay as long as needed. **Continue route** previews the next walk with the current load and knowledge. A purchase can slow the next leg or leave the PC overloaded. The player can also choose a different destination.
- The Inbox records each stop or final arrival once. The route details show total nights and the latest 30 outcomes for that leg. A pass-through creates no separate arrival or visit.
- Only DMs can place a PC instantly. A DM placement or tabletop correction supersedes an active or paused walk. Older manual journeys can still finish with **Record arrival**.

## Where the PC arrives

A confirmed local walk ends in its chosen subhex. A regional walk ends at the printed main settlement if the hex has one. Otherwise use the midpoint of the edge facing the last regional hex on the path.

| Incoming edge  | N   | NE  | SE  | S   | SW  | NW  |
| -------------- | --- | --- | --- | --- | --- | --- |
| Arrival subhex | 4.0 | 7.2 | 7.6 | 4.8 | 1.6 | 1.2 |

An unconfirmed local approach stays separate. A destination such as a previously visited site might still require a local walk. Edge selection uses public geometry only, so it cannot disclose a hidden feature or detour around undisclosed terrain. A DM can correct an unsuitable landing point. Passing through gives no scouting credit.

## Time and recovery

The Worker verifies the selected route again on `world.walk`. A changed route, pace or position requires a new preview. The server saves the route as far as the first waiting stop or destination and retains the onward choices. A command receipt makes retrying the same request safe.

Migration `0064_timed_walks.sql` links `geo_walks` to the existing departure, movement history and travel reservation. The [scheduler](travel-integration.md) selects up to 24 due traveler records per run and keeps a party together. A long trip can span multiple runs, with up to 90 nights or 360 watch times per pass. It catches up after downtime using campaign time. Each revision guards against simultaneous commands, DM corrections and competing jobs. Arrival uses the calculated arrival time even when the scheduler runs late.

At 5 p.m. Eastern on a travel day before arrival, record an inn on the Kingsroad. Elsewhere within two world hexes of a printed location, a private roll of 1–80 on d100 means an inn. Otherwise record camp. Stored outcomes in `geo_walk_nights` survive retries and restores. No automatic coin or ration deductions apply in this step.

## Local verification

- `npm.cmd run d1:test -- -t 09[.]6` checks travel, access, pauses, stops, load changes and arrival recovery.
- `npm.cmd run d1:backup:test` checks backup and restore invariants.
- After `npm.cmd run build`, run `node scripts/integration/world-presence.mjs --screens` to check the desktop and phone flows with synthetic characters.
