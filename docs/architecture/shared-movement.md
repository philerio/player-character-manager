# 09.3 · Shared movement and availability

[Step 09](../step-09.md) · [Campaign clock](campaign-clock.md) · [Movement audit](transportation-audit.md)

## End a tabletop session

As DM, open **World → Character location → Record tabletop session**. Search for a PC or player. A PC already selected in Character location is included. The selected regional hex is the default destination. You can enter a different regional hex, a three-mile subhex or a settlement printed on the regional map.

Enter the real arrival date. **Available again** starts on that date and can be set later to cover training or other time already played at the table. The form shows the campaign equivalents. Add a private note if needed. Only the DM who wrote the note can read it in the app.

Add other PCs to the same review. They start with the first destination and dates unless they have their own current dates. Check each row before confirming. A save covers up to 20 PCs. If any location, ownership or placement revision changed, refresh and review the group again. No part of a conflicting save takes effect.

For example, record the party in M4 on March 15. Set one PC’s availability to March 19 for training and leave another at March 15. Both are in M4 immediately. Each can act from midnight Eastern on their own date, subject to other ongoing restrictions. Nothing advances the calendar for the rest of the campaign.

## Player access while ahead of the calendar

| Activity                                                                                                 | Behavior                                                                                                                          |
| -------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| View the PC, sheet, existing records and messages                                                        | Available. World keeps its normal presence, discovery and fog rules.                                                              |
| Record sheet changes                                                                                     | Available. This includes HP, classes, XP and level corrections, conditions, equipment and spell entries under the existing rules. |
| Start or cancel training, spend or move coins, cast a spell, use supplies, travel, scout or issue orders | Wait for the PC’s date.                                                                                                           |
| Send mail as that PC, change scheduled delivery, make a decision or continue an active chat              | Wait for the PC’s date. Reading, unread markers and account correspondence remain available.                                      |
| Select a different character                                                                             | That character’s own restrictions apply.                                                                                          |
| Jobs already authorized                                                                                  | Continue under existing rules, including training, due payments and scheduled deliveries.                                         |

Dates alone never grant XP or levels, charge for training, clear an active training course or replay costs from tabletop play. Use the normal sheet and advancement controls to record changes. A pending course still protects its approved target. A DM correction is possible at any time. Correct a locked PC through the dated form to explicitly review the availability date.

## Storage and enforcement

Migration `0063_tabletop_placements.sql` preserves prior movements. `geo_journeys` pairs each departure with its original position and next movement. The next movement either confirms arrival or records a DM override. `geo_travel_reservations` identifies the PC committed to each open journey. A PC in transit cannot begin another trip or start approved training. Older manual journeys can still finish manually. [Timed walks](pc-journeys.md) use the same reservation and arrive automatically. [Parties and forces](parties-and-forces.md) coordinate PC and squad reservations. Vehicles follow in 09.8.

The DM-only `world.tabletop` command writes a receipt, positions and dated records in one transaction. Its inputs include the owner, expected movement version and expected placement revision for every PC. The first character anchors recovery. Identical retries return the saved acknowledgement. A different payload cannot reuse a saved command ID. A correction in the same location appends a revision without creating another arrival or resetting discoveries.

`geo_current_tabletop` uses only the latest revision of the current visit. A separate real save timestamp preserves the difference between entry time and the in-world arrival. The server derives the release instant from the campaign calendar, including daylight saving changes. Every new action checks the current time. Unlocking requires no scheduled task or open browser. The roster, World and the selected PC show the restriction and availability date. The server enforces it even from a stale screen. Mail uses the authenticated thread participant or sender.

Backup verification accepts older schemas and checks the upgraded schema, history continuity, group receipts and release dates. Keep local backups private because they include the DM notes.

## Recheck locally

- Run `npm run d1:test` for permissions, travel, Eastern midnight, stale writes, recovery and correspondence.
- Run `npm run d1:backup:test` for older backups, damaged release times and missing reservation definitions.
- After `npm run build`, run `node scripts/integration/world-tabletop.mjs` and `node scripts/integration/world-presence.mjs`. These use disposable characters and databases. The checks cover placement on desktop and mobile, restored session data, editing HP while locked, wallet restrictions, regular arrivals and switching to another PC.
