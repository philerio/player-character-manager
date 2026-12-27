# Water travel and paid passage

Water journeys use the [travel charts](travel-rates.md#water-travel), [campaign calendar](campaign-clock.md) and the existing [timed journeys](pc-journeys.md). Migration `0067_water.sql` adds routes, moored vessels and bookings. The migration creates no campaign routes or ships.

## Set up a passage

1. In **World → Water travel**, choose **New water route**. Pick two printed settlements, enter a public name and the actual water distance. On rivers and streams, enter the current in mph. The first port is upstream.
2. Confirm the vessel types that can navigate the channel. Use **Restrict a crossing** for each obstruction. If even one crossing blocks a vessel, it cannot sail the route. Private crossing names stay with the DM. Players see the final eligible vessels.
3. Optionally enable daily departures in both directions. Set a vessel, propulsion, passenger limit, animal and wagon permissions and an Eastern departure hour. A schedule represents a service that can run every day, even for passages over one day. Choose **Open sea** for the 1.5 multiplier or clear it for coastal travel. **Dangerous waters** doubles the price on any channel. Older Sea routes default to open sea and all routes start without a danger surcharge.
4. Choose **Open route to players** and save. Close a route to prevent new trips. Edits leave committed trips intact.
5. For private travel, use **Assign vessel** to record a PC owner and mooring. The owning PC can sail solo or lead a party. A DM can edit a moored vessel. Sailing moves it to the destination on arrival. Walking away leaves it at its berth.

The local seed pairs each coastal port with its two nearest reachable coastal neighbors. Repeated pairs share a route. The initial 17 services use a small merchant at 09:00 Eastern with 24 passenger spaces. Existing DM schedules take precedence when initializing an established campaign. Paid passage uses the saved public connections, distance and crossing restrictions.

## Private ships

Use **Visit → Docks** to discuss crew terms with the dockmaster. After a reply, record the agreed monthly wage to create one linked crew in Hirelings. Typical operating crews are 15 for a small merchant, 20 for a large merchant, 15 for a warship, 60 for a small galley and 120 for a large one. Soldiers are separate. The provisional counts are one on a raft, two on a small boat and four on a barge. A voyage requires an active crew.

The public chart follows the coastal water, lakes and traced rivers on the regional map. Owned vessels may sail between connected stops. Choose an adjacent shore, riverbank or port to disembark. The ship stays at anchor. Its crew can also travel independently to a connected port and wait there. The map uses the recorded course and time. The sheet shows stored gear and coins. The 15,000 cn hold limit follows the wagon rule for now. Unload before changing registration. Local hidden maps play no part in these connections.

## Board and travel

The leader must be at the printed departure settlement. Joined PCs meet anywhere in that regional hex under 09.7. In **Visit → Docks**, preview the next daily sailing or a compatible vessel moored there. Every PC and every assigned soldier uses one passenger place. Selected mounts require permission. A driven wagon requires permission for both the draft animal and the wagon, and retains the owner's route-specific approval. The vessel sets the speed. Walking pace, cavalry speed and the large force penalty do not reduce it.

Check the party, expected arrival and weather range before **Confirm boarding**. This reserves the group immediately through arrival, even while waiting for the scheduled hour. A party can split but everyone finishes the leg at the same port. A player cannot pause the ship or disembark early. A DM can correct a PC's location. Correcting an owner's voyage releases its boat at the original berth. A confirmed service reservation keeps its seats. There is no roadside lodging check at sea. Existing reservations and privately owned boats incur no new fare.

## Fares and approval

Use **Visit → Docks → Arrange passage**. A printed settlement on an open scheduled route sells tickets before its panorama is configured. An explicit Docks entry replaces the default, including when hidden or closed. A closed panorama prevents scheduled sales. A configured dockmaster also offers **Hire vessel** in proprietor chat, including at local sites. Agree on terms and handle fulfillment manually. The conversation creates no route, ship, booking or payment.

[The fare table](../step-10.md#docks-and-paid-water-travel) applies to every new scheduled booking. Count Eastern calendar dates inclusively from scheduled departure through steady-wind arrival, including the effect of the current. Waiting before that date is free. Storms and wind affect arrival only. Meals are included and the service consumes no carried rations. Each soldier travels on deck. Animals and wagons are priced separately and cannot use scheduled rafts or small boats.

The leader chooses each PC's accommodation and sets companion contributions in whole silver pieces. The leader pays the balance. Companions review the route, time and their own charge in **Water travel** or **Mounts & wagons**. A paying wagon owner approves both in one action. The leader can reopen **Review proposed shares** and check replies. A change of fare, accommodation, party, sailing or route requires fresh approval. No money or seats are reserved until boarding.

## Timing defaults for playtesting

Use the existing 08:00–17:00 Eastern travel window. Departures are hourly choices between 08:00 and 16:00. At or after the chosen hour, the next scheduled sailing is tomorrow. A private boat can leave during the window or at its next opening. A day of delay preserves local time across a daylight saving change.

The server rolls once per private trip or shared service departure. This provisional weather distribution is a campaign default for review.

| d100   | Conditions                 | Fixed sailing rate | Sailing range |
| ------ | -------------------------- | ------------------ | ------------- |
| 1–5    | Storm, depart one day late | Standard           | Midpoint      |
| 6–25   | Light wind                 | 75%                | Minimum       |
| 26–80  | Steady wind                | Standard           | Midpoint      |
| 81–100 | Fair wind                  | 125%               | Maximum       |

Oars use the rowing rate in any wind. A storm still delays rowing. Apply eight hours of flow after wind, adding the daily miles downstream and subtracting upstream. Reject a direction if the craft cannot make progress under a possible wind. The preview gives a steady-wind estimate and the earliest and latest possible arrivals. Weather persists through a reload, party split, server outage and restore.

## API and recovery

- `world.ship` records an agreed crew, sends a vessel or lands a passenger. `world.transport.change` handles loading and unloading. Chart voyages use the same signed departure and timing checks as other journeys.

- `world.water` returns open passages and the authorized PC's fleet. DMs can see closed routes, private restrictions and all vessels. `world.water.save` requires DM access and the expected revision.
- `world.route` takes a printed settlement target, no land stops and `boarding: { route, boat?, passengers? }`. Omit the boat for a scheduled service. With no passenger list the leader pays for everyone on deck. Otherwise send one `{ token, berth, shareSp }` per PC using the tokens returned by the preview. `world.walk` with `propose` requests consent through `world.transport.change`. Approval of a positive contribution requires the signed quote and exact `shareSp`. The departure signature binds group, vessel, route revision, scheduled slot and destination. The server rechecks location, capacity and access on `world.walk` confirmation.
- The existing atomic departure writes all required purse entries, the group plan, booking, vessel reservation, wagon movements and command receipt together. The database checks shared capacity and weather even when two bookings race. The arrival job uses the saved arrival time and delivers the existing arrival notice once per PC.
- Run `npm run d1:test` and, after a build, `node scripts/integration/world-water.mjs --screens`. The browser rehearsal uses a disposable campaign. It creates a service and an owned vessel, checks phone and desktop layouts, boards and restores a voyage into a fresh database.
