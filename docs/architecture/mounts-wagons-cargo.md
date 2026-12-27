# 09.8 · Mounts, wagons and cargo

## Taking a trip

1. Buy a horse or pony at a provisioner or use a catalog animal already in Gear. A wagon costs 150 gp (PHB pp. 36 and 123). Its draft horse costs 30 gp separately. A new wagon stays at the shop’s location until dispatched.
2. In **World → Mounts & wagons**, choose **Ride**, **Lead**, **Drive** or **On foot** and save the mode. Use one selection per PC. Record riding and pack animals individually in Gear. A driver needs one draft horse and a wagon they own at this location.
3. Review the route before departure. At a stop, change mode or unload before continuing. Walking away leaves a parked wagon where it was. A DM correcting a PC during an active leg brings the dispatched wagon along. A placement clears the mode.
4. For someone else’s wagon in a party, the leader selects **Request wagon approval**. The owner checks the route and selects **Approve wagon trip** under **Mounts & wagons**. Approval covers that departure only. After a change to the itinerary, group or load, refresh the route and check approvals again.

## Loads and movement

- Height in inches and body weight in pounds are optional sheet fields. Riding requires body weight. Add the rider at 10 coin-weight per pound, their carried gear and purse, and the animal’s own packs. Remove duplicate rider placeholders from packs. Leading uses both the walker’s pace and the animal’s loaded pace.
- Use the [travel charts](travel-rates.md) and Monster Manual I load limits. Above the normal load an animal moves at half pace. Above the maximum it cannot depart. Unknown required weights must be resolved first. Ponies provisionally use draft horse daily distances with pony load limits. Light riding horses retain the light warhorse load limits.
- One draft horse can pull up to 15,000 coin-weight of cargo. The driver is included. The draft horse’s packs count against its own limits. A wagon can cover 22.5 normal or 9 rugged miles per day. Very rugged terrain blocks it. Party speed follows the slowest member on each stretch, subject to group size and crossing restrictions.

## Sharing and recovery

Use **Manage wagon access** to grant or revoke access by PC. Anyone granted access can take any cargo. Party membership alone grants no access. A parked transfer requires the same regional hex, subhex and settlement as recorded for the wagon. On the road, the guest must still be traveling with the driver on the same party leg. Splitting up ends that access until they meet again.

Transfer exact coin denominations between the carried purse and wagon. A coin always takes one unit of capacity. Unequip worn items first. Loose stacks can be split. A loaded container moves with its contents. The owner can review activity. Empty the wagon before permanently removing its owner.

Local migration `0066_transport.sql` adds wagons, access grants, travel choices, approval requests and history. `world.transport` returns a PC’s transport view. `world.transport.change` uses the current stamp and a command receipt. The Worker checks access, cargo revisions, capacity and gear or purse balances before committing a transfer. Wagon funds are reserved for cargo operations. Departure and arrival track the owner’s movement records.

Run `npm run d1:test` for rules and permissions. After building, use `node scripts/integration/world-transport.mjs --screens` for the synthetic purchase, split stack, cargo controls, trip and restore checks. `node scripts/integration/world-party.mjs` checks shared travel and splitting up.
