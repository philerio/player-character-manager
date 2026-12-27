# 09.7 · Parties and forces

[Step 09](../step-09.md) · [PC journeys and stops](pc-journeys.md) · [Travel rates](travel-rates.md)

## Planned invitation change for 14.3

Add a clickable list of PCs in the same regional hex to the travel party invitation box. Selecting a name sends the normal invitation. The recipient retains the choice to join. Keep private sheets and precise positions out of the list. The steps below describe the current interface.

## Traveling together

Open **World → Travel party** on the regional map or at the PC’s current local map. Enter the other PC’s exact name, including capitalization. The first invitation creates a party. An invitation goes to the named character’s Inbox. The recipient can decline from anywhere, or join at rest in the same regional hex as the leader. A different subhex or settlement in that hex is fine. Another PC on the same login still needs to join separately.

The leader can withdraw invitations, remove companions, disband or transfer leadership at rest. Handing over leadership closes outstanding invitations. Accepting or starting a party clears the PC’s other invitations. Only the player controlling a PC can accept an invitation or assign its soldiers. The DM can inspect the party and correct locations.

Choose **Plan route** as the leader. The preview lists the participating PCs and total soldiers. A departure takes all joined PCs and their assigned squads together without further prompts. Check **Individual walking pace** for that PC alone. The group estimate reflects everyone’s movement.

- An unavailable or absent companion holds up the whole departure. Each player checks their own private records. The leader sees a problem with travel eligibility without receiving the other player’s sheet, purse, notes or equipment.
- The leader guides local travel using their known route. A local walk needs an exact starting subhex for the leader. If someone already occupies the intended endpoint, choose a different stop or have that PC leave the party before the walk. Companions travel the same leg. Their dated memories and permissions remain separate. The leader keeps the onward plan at a waiting stop.
- Only the leader can pause and resume a shared walk. Each PC can leave while moving or paused. They retain the route to the next stop, progress, current pace, pause state and their own squads. Further controls are independent. Recalculate membership and pace for the next leg. The longest-standing remaining member takes command if the leader leaves. A DM correction during travel detaches the corrected PC and supersedes that walk.

## Soldiers and pace

Use **View my squads** to assign available groups of ten from a PC’s forces, even on a solo walk. The assignment stays in place at visits, after arrival and when leaving a party. Change or release squads while stationary. Scouting, custom orders, land crews and travel share the same available soldiers and serjeant deductions. A deployed group’s armor and reserved numbers are protected until release.

Use the existing equipment catalog’s walking limits for worn armor. Shields change AC without changing the armor type. Mounted movement belongs to 09.8.

| Squad armor                                         | Movement |
| --------------------------------------------------- | -------- |
| None or leather                                     | 12″      |
| Padded, studded leather, ring, chain or banded mail | 9″       |
| Scale, splint or plate mail                         | 6″       |

Older combined entries use the slower applicable speed. Choose the exact armor in **Hirelings** before assigning a squad to use its specific rate.

Count each PC and every assigned soldier. For each terrain segment, take the slowest walking rate and subtract 0.9 miles per day per started hundred above 100 people. Cap the penalty at half that segment’s ordinary rate. Two PCs and 100 soldiers in chain mail with no slower participant cover 17.1 miles per normal day. The Kingsroad uses normal ground rates.

## Persistence and verification

Local migration `0065_travel_parties.sql` adds membership, invitation, squad and leg records. `world.party` reads the selected PC’s board. `world.party.change` checks ownership, command receipts, assignment revisions and current membership. Archived and reassigned characters lose prior membership and invitations. The Worker revalidates departure, including each member’s availability, load, region and squads, before writing everyone’s reservations together.

The shared leg records the issuing player and each PC’s committed squads. Group members share an overnight result and arrive in one transaction. Each receives a separate arrival notice. A split keeps the original history and independent movement records. The scheduler and recovery workflows also accept pre-party walks.

Run `npm.cmd run d1:test -- -t 09[.]7` and `npm.cmd run d1:backup:test`. After a build, `node scripts/integration/world-party.mjs --screens` exercises an invitation, joining, assigning soldiers, leadership changes, route planning, pausing, restoring into a fresh database and splitting with two fictional players.
