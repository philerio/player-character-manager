# 09.4 · Distance, terrain and speed

[Step 09](../step-09.md) · [Daily travel charts](travel-rates.md) · [Availability](shared-movement.md) · [Calendar](campaign-clock.md)

## Try Walking pace

From **World → Damocles → Character location**, open **Walking pace**. A DM can look up a PC here without taking over the character. Select a neighboring hex to see distance, terrain or road, the length of the walk and the estimated Eastern arrival for a departure now. An unavailable character sees the reference without a start-now arrival. A character in transit has no stationary origin. More distant destinations show the minimum grid mileage. Open [Plan route](route-planning.md) to compare the paths and walking times.

The pace panel makes a read only while open. It updates on destination changes, when the page becomes visible and once a minute. DM placement and tabletop corrections remain available. Checks never move a PC, reveal a site, open a wallet, consume supplies, make an inn roll or write a deadline. There is no new migration.

## Distance and passability

- The public Damocles plate and its drawing use the same [terrain data](../../shared/damocles.ts). The regional grid uses vertical doubled coordinates. The 61-cell grid uses horizontal doubled coordinates. Distances count center-to-center steps, 27 and 3 miles respectively. Measure each segment at one scale. A regional step already accounts for its distance.
- The [land calculations](../../shared/travelMap.ts) split a step evenly across its source and destination terrain. This keeps the journey symmetric. At 12″, M4 to N6 takes 13.5/18 + 13.5/27 = 1.25 days. A complete party travels at the slowest allowed rate on each half. An impossible leg blocks the route.
- Plains and fields are normal. Woods, both forests, hills, valleys, scrub, depressions and rough ground are rugged. Mountains and marshes are very rugged. Ordinary walking, mounts and wheels cannot traverse open water.
- Use normal rates on the 87 explicit Kingsroad links, including wooded sections. Public bridges at K2, Q2, X2, L10, H11, S12 and V13 remain named landmarks. Assume ordinary crossings wherever rivers intersect other land routes. The origin counts as zero. M4 → L3 → K2 → J2 → J3 → J4 → I5 covers six steps (162 miles). M4 → L3 → K3 → J3 → I4 → I5 covers five (135 miles).
- Local roads require paired strokes and matching exact exits across a boundary. A line running to the rim, an arrow alone, an unmatched exit or a secret route gives no public road access. Use the same authorized snapshot for internal steps. Callers must check presence and knowledge before displaying any local information. Walking pace uses only the public plate.
- Local rivers allow ordinary passage even when a crossing is unmarked. Display only known crossing details. For vehicles require open terrain or suitable roads. A trail or ungraded road alone cannot carry a wagon across rugged land. Check wheeled access to known fords and ferries separately.

## Speed and time

[Rates](../../shared/travelRates.ts) are campaign miles per ordinary day. A 3–4″ sheet band uses 3″. Above 12″ scale each terrain rate proportionally. Unsupported intermediate ratings require a ruling. The sheet supplies final movement after conditions, carried coins, strength, armor and gear. Missing load data, overloading and zero speed prevent a walking estimate. Mount and vehicle rates, waterway restrictions, sailing ranges and current adjustments are shared calculations for later travel modes.

[The travel clock](../../shared/travelTime.ts) allows nine hours per Eastern date from 8 a.m. through 5 p.m., averaging 3 mph at 12″ on normal ground. A start at 2 p.m. allows 9 miles. The remaining 18 miles finish at 2 p.m. tomorrow. Finishing exactly at 5 p.m. needs no extra overnight stop. Recalculate from the departure and original legs. Carry fractional miles and effort across rests. Resolve each new morning by Eastern civil date, including both daylight saving changes. Round the final clock estimate once to milliseconds.

## API and verification

`world.pace` accepts the authorized `characterId`, `expectedVersion` of the location and an optional printed `hexId`. [The Worker](../../worker/travel.ts) loads the PC’s sheet, conditions, gear and carried balance, current calendar and requested public hexes. Client speed and private map drafts do not supply rates. A stale origin requires a fresh location read.

Run `npm.cmd run d1:test -- -t 09[.]4` and, after a build, `node scripts/integration/world-presence.mjs --screens`. The checks cover the audited tables, 424 printed hexes, 1,127 regional neighbor pairs, 156 local neighbor pairs, access control, changing burden, partial travel, clock changes, phone widths, timed travel and restore. See [route previews](route-planning.md) and [PC journeys and stops](pc-journeys.md).
