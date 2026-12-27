# 12 · Factions and diplomacy

Open **Inbox → Diplomacy**. The DM can also open **Diplomacy** under Administration on DM Home. Diplomacy gives you a way to talk and remember what happened. Play determines who is a friend or enemy. A promise about a loan, an embargo or a ferry toll changes no balances, trade routes, property or loyalty scores.

## Starting a negotiation

- **Write a letter** uses normal correspondence, including known NPCs such as sages. Existing courier, magical delivery and player messaging rules apply. A faction’s correspondent is preselected only for characters allowed to contact them. Otherwise write to the named authority through the DM. A settlement with no known governing faction uses a generic local authority.
- **Request audience** is available when the character is at a settlement in the faction’s regional destination. Headquarters is a descriptive label. The audience check uses the regional destination and settlement presence. It does not check individual buildings.
- **Dispatch an envoy** dispatches one available individual retainer. Select a faction from the Inbox or the regional map, or start with **Dispatch as envoy** in Hirelings. If the faction has no regional destination, use correspondence.
- **Acting as** offers the character, their own holdings and any faction they have authority to represent. A representative speaking for a faction has no extra access to money or property.

## Factions

The DM chooses **New faction** to add a name, leadership, public description, headquarters, optional correspondent and holdings. New factions start private. The DM can add individual characters, set ranks and authorize each representative. Members of a private faction can see its description and their own role. Players see only their own linked holdings. DM notes stay off the player screen.

## Missions and replies

The retainer departs from an assigned holding when recorded there through upkeep, otherwise from the stationary character’s regional location. Review the estimated walking time before sending. The route uses a 12″ walker and the public travel network. An envoy remains assigned through the return trip. Individual retainers already serving as officers on active or scheduled custom missions cannot be sent.

| Authority       | Instructions for play                                      |
| --------------- | ---------------------------------------------------------- |
| Messenger       | Deliver the message as written.                            |
| Negotiator      | Discuss terms and report back before agreeing.             |
| Plenipotentiary | Agree on the principal’s behalf within their instructions. |

The DM can inspect possible encounters privately and decide whether they matter. A personal request or an envoy’s arrival appears under **Needs your decision**. Choose **Grant audience** with an opening response to start an Active chat. The player’s message and the reply open the conversation. Private instructions stay on the mission. The DM or authorized assistant can respond. A player reply returns to the DM queue.

The DM can decline, report an outcome directly or send the envoy home after negotiating. Finish the mission separately from closing a chat. The player gets the return report when the envoy is back. **Release immediately** lets the DM override travel. Refresh Diplomacy to check a trip already in progress.

## Keeping the result

Choose **New agreement** on a letter, chat or encounter as DM. An audience preselects its parties and links. The DM can also enter earlier agreements from Diplomacy without a conversation. Write the title, parties and terms in your own words. Set the effective date, optional last day and status. Dates use the same civil day in Eastern time as the campaign clock.

**File with** attaches the terms to characters, factions, holdings or NPCs. These links do not share the agreement. **Who can read these terms?** starts with DM access only. Select individual readers or current members of particular factions. Membership changes affect access. The original exchange, reader list and private notes stay out of the player copy. Include only shareable information in the title, parties and text.

Filter Diplomacy by **Agreements** and search for names, places or terms. An active entry shows as upcoming before its effective date and expired after its last day. An optional flag appears in Diplomacy during the last 30 days. The DM can edit the terms or record an early ending or breach. **Inbox → Sent → Diplomatic history** shows past agreements and completed missions. The DM can expand **Revision history** there for the 200 latest changes with links to current records. Revisions remain in the database.

## Local checks

Migration `0082_diplomacy.sql` adds a revision log, envoy reservations and audience conversations. It copies existing chat index references to preserve ordering. It creates no sample factions or agreements. The application and Worker both need this migration. The verified personal assistant has a read-only `diplomacy` lookup and the existing chat reply action. Only the DM can save the formal terms.

Run `npm.cmd run test:diplomacy` for the disposable browser workflow and restore check. Use `npm.cmd run d1:test -- -t '12[.]1 '` for privacy, stale writes, dispatch and decision tests. See [Step 14.7](step-14.md#147--hirelings-forces-and-diplomacy) for the roster and map controls.
