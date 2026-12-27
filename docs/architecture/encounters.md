# 09.13 · Travel encounters

A meeting takes little campaign time. A conversation about it may take days. The party keeps its original ETA, overnights, stops and reservations. Travelers can arrive, split, pause voluntarily or start another trip while a discussion continues. The encounter keeps the participants, responsible leader, time and area of the original meeting.

## At the table

1. In **Command Center → Needs your decision → Encounters**, open a private check. The DM sees the location, terrain, check odds, strength including assigned soldiers and the traveling PCs. The deadline is 24 real hours after the check is queued, even after a server outage.
2. Choose **Pass unseen** to finish silently. Leaving the check unanswered has the same effect. For contact, enter the group, number and disposition privately and write what the party perceives. Only the opening message goes to the party.
3. Use **Active chats** to continue. Every participating PC may speak or roll. An account with multiple travelers can choose a speaker. **Roll for everyone** records the expression, total and individual dice. The DM can also **Roll privately**. Private rolls have no public revision, unread count or player history entry. Shared dice support 1–50 dice of one size (d4, d6, d8, d10, d12, d20 or d100) and an optional signed modifier.
4. **Needs a reply** starts a fresh 48-hour window. It defaults on at first contact and off on follow-ups. Only a message or shared roll from the original leader clears it. Reading, other party members, ordinary referee messages and referee rolls leave the deadline alone. Solo PCs answer for themselves. Times are shown in Eastern time, with elapsed hours measured across daylight saving changes.
5. If the leader misses the deadline, the next clock run records assumed flight once. The chat displays the result and the DM queue flags it. Only a human DM can resolve this outcome. Send a final message using **End encounter → Close encounter**. The transcript remains in **Active chats → History**. HP, XP, items, money and movement are unchanged. Apply any consequences separately.

## Check schedule

The campaign uses the following starting schedule. It is a campaign interpretation of the [travel audit](transportation-audit.md), with no additional rolls for scouting.

| Journey                                                          | Eastern check times                     |
| ---------------------------------------------------------------- | --------------------------------------- |
| Plains, fields and water                                         | 10 am, 3 pm and 10 pm                   |
| Other land terrain or more than 100 travelers including soldiers | 4 am, 10 am, noon, 3 pm, 6 pm and 10 pm |

Check strictly after departure and before arrival. Use the nearest path center and the road being traversed. A named settlement hex uses 1 in 20. Outside it a road serves as a patrolled route at 1 in 12. Other land within two regional hexes of a printed settlement uses 1 in 20. Wilderness and water use 1 in 10. Local travel uses the known route terrain and its public region. Inn lodging suppresses all overnight checks, including for large parties. A rest on the water has no roadside inn.

The scheduler advances one shared watch for a traveling group with the same guarded transaction as lodging and arrival. A split creates independent future checks. The last overnight record is reused on later ticks. Recovery processes bounded batches of missed periods without rolling again on refresh. A party can have multiple open encounters. Scouting, couriers and time spent waiting at a destination do not generate these checks.

## Interfaces and recovery

- The authenticated app uses `encounter.read`, `encounter.seen` and `encounter.turn`. The conversation list and unread indicators share the existing chat surface. The server checks the original and current owner and uses revision guards and command receipts for writes.
- The verified personal DM assistant can use `travelEncounter` via MCP or `/campaign-bot/encounter` with the same caller proof, grant and retry rules. List open records with `operation: "list"` and follow `after`. Read using `encounter` and `characterId`. Writes include the current public `revision` and a unique `commandId`. Retry the same command only with identical content. An already handled decision needs a fresh read.
- Use `pass` or `contact` for private checks. Contact requires private `description`, `quantity`, `disposition` (friendly, neutral or hostile) and a public `body`. Use `message` with a public body and optional `needsReply`, `roll` with `dice` and optional reason in `body`, or `end` with an optional closing body. Leave any record with `fled` to the DM. No external assistant is connected here.
- Apply local migrations `0070_encounters.sql` and `0071_encounter_responses.sql` together with the Worker and UI. The latter separates chat deadlines from journey state. Existing trips that predate the watch system finish under the previous rules. Existing NPC chats retain their history. The backup verifier accepts earlier schemas and checks participant links, timers, transcript revisions and chat indexes.
- After a build, `node scripts/integration/world-encounters.mjs` runs the isolated browser and assistant simulation. The Worker tests also force both hits and misses, cover concurrent ticks, DST, inns, independent arrivals, changes of leader and missed replies.
