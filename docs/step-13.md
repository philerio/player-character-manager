# 13 · Play-by-post adventures

**13.10 is available locally for a solo PC or a travel party.** Players decide where to go and what to do through ordinary play. The DM decides when those choices lead into an adventure. Players go straight to the opening scene in Active chats. The adventure remains open until explicitly concluded.

Use play-by-post for short, text-led adventures between sessions. The existing World map can identify a starting location. Leave adventure maps, handouts and tactical positioning for the table.

## Open an adventure

1. On **DM Home**, open **Adventures** under **Administration**. You can also use **Open scene** on a character search result, a selected regional hex, a conversation or an encounter. These shortcuts fill in the character or location when available.
2. Give the scene a title. Save a private draft at any time or go straight to the opening. Only the author can read the location, cue and private notes. The location is a reminder. Moving through it never launches the scene or moves the PC.
3. Enter the narration and an optional question. Pick any participating character under **Character or travel party**. If they belong to a party, all accepted PCs start checked. Invitations and soldiers stay out. Uncheck anyone who stays behind, including the leader if appropriate. Use **Only** for a solo scene or **Everyone** to restore the whole group.
4. Choose **Review opening**. Check the names, players, locations and opening text. The DM decides who is present in the story. A conflicting journey, existing commitment or other availability issue blocks the whole opening. Leave out the marked PC or wait for them. If membership changes, choose **Refresh roster** and select again. Your writing stays in the editor.
5. Review the adventure leader. The travel leader leads when present. If they stay behind, choose an acting leader from the participating PCs. A solo PC leads automatically. **Open adventure** starts the shared conversation. A question in the opening gives the leader 24 real hours to speak. Leave the question blank to start with narration alone.
6. Closing the window leaves the adventure running. Later changes to the travel party leave this adventure’s roster intact. When play ends, open **DM Home → Adventures** and use **End adventure** on the card under **In play**.

Migration [0083](../worker/migrations/0083_adventures.sql) keeps preparation revisions private. [0084](../worker/migrations/0084_adventure_parties.sql) preserves older solo conversations and records the speaking PC on new player messages. The final draft, roster, undated commitments, first line and receipt commit together. The server rechecks party revision, owners and availability. A retry returns the same thread. Reading and replying require the saved participant and current ownership. Only the matching commitments end at conclusion.

## Play in Active chats

Choose the adventure by title in **Active chats**. It opens at the latest visible message. Use **Earlier messages** to read back and **Latest message** to return. If you control several participants, check **Speaking as** before sending.

Describe what your character says and does in **one message**. For example, write “Wait for my signal,” followed by “I climb the tower and look for the watchman.” The referee decides what happens and whether to call for a roll or roll on your behalf.

The party sees your message by default. Check **Private** to write to the DM and authorized assistant. Uncheck it to return to the party. Each PC has a separate private draft and party draft while the chat stays open. Opening a sheet preserves both.

**As DM**, use **Reply privately** on a whisper or pick a character in the audience selector. Check the name beside **Send privately**. Switch to **Narrate to everyone** for the whole party. A **Private note** belongs only to its author and is never a reply. Private messages are addressed to the player account for that character. A player controlling two participants can see their own exchanges under either PC.

[Migration 0085](../worker/migrations/0085_adventure_conversation.sql) retains earlier public messages and gives each player a separate message sequence. Private exchanges stay out of other players’ badges, updates, earlier pages and history. For the authorized assistant, a reply to a private turn automatically goes to the same PC. A stale turn requires a fresh read.

## Referee tools

In **Adventures → In play**, check the leader’s deadline or latest post, pending rolls and results to review. Select the card to read the conversation. A post means someone wrote back. You decide whether it answers the question.

In the audience menu choose **Speak as NPC**, enter a name and write in the ordinary chat box. The party sees that name on the message. You can keep speaking as that NPC or switch back to **Narrate to everyone**. Narration, NPC dialogue and each private exchange keep separate drafts while chat is open.

Open **Private notes** to review your original preparation and keep a running note. Choose **Save notes** before leaving. Only your DM account can read it. Saving leaves the transcript, unread count and leader’s deadline alone. The saved note remains available in history.

You and the authorized assistant can both reply. Coordinate directly about who speaks next. If two replies arrive against the same version, the first goes through. Read the latest line before trying again.

## Ask for responses and advance the scene

1. Choose **Ask** followed by the leader’s name in the DM message menu. Write the question and send it to the party. Everyone can speak. Only the leader needs to respond. For untimed questions or clarifications, use ordinary narration.
2. The leader and referee can expand the clock to see the question and Eastern deadline. A new question starts another 24 hours. The clock follows the PC, even when one player controls several characters. The adventure keeps its leader if the travel party changes.
3. Once the leader speaks publicly or privately, the DM or assistant can rule. You judge what the leader meant. A clarification leaves the question open and the original deadline intact. There is no button to mark an answer. Other players cannot see private activity.
4. If the leader stays silent for 24 hours, DM Home flags the delay. You can wait or choose **Rule and advance**. Write the outcome and optionally ask the leader a new question in the same message. **Publish ruling** advances the scene. Silence has no automatic consequences. Only **End adventure** releases the participants.

[Migration 0086](../worker/migrations/0086_adventure_turns.sql) links questions and rulings to their public messages. [Migration 0087](../worker/migrations/0087_adventure_leaders.sql) saves one participating leader for each adventure. For older rosters, it prefers a participating travel leader, then a PC belonging to the opening player. Older chats without timed questions stay untimed.

## Roll dice in an adventure

Open an adventure in **Active chats**. Call for a roll in your own words, such as “Hilda, roll to hit.” A reply can be a sentence, a die roll or both in successive messages.

- Tap a die above the message box to roll immediately. Tapping a die keeps any draft intact.
- To roll several dice or apply a modifier, enter an expression such as `2d6+3` in the small **custom roll** field. Choose **Roll** or press Enter. Text in the message box always sends as written, even when it looks like a roll.
- Player rolls go to the party. DM rolls are private by default. Uncheck **Private rolls** to share. A roll never sends the private note or counts as a leader response.
- The server rolls d4, d6, d8, d10, d12, d20 and d100, up to 50 dice of one size and an optional modifier from −999 to +999. If the assistant has already requested a specific roll, the named PC or referee can still answer once above chat.

## Combat at the table

The DM can tap **2d6** and read the two faces in order, first for the party and allies, then for the opposition. Compare the faces for initiative and use Weapon Speed Factor on ties. The DM announces what happens in chat.

Open **Character sheet** for reference. Players track their own HP. For a standing attack, write the instruction in chat. The DM or assistant can roll each round and narrate the outcome. Enemy details stay with the referee. The app keeps the conversation and rolls together without running a separate combat tracker.

[Migration 0088](../worker/migrations/0088_adventure_dice.sql) adds dice to the saved transcript and keeps private rolls out of player history and badges. Run `npm.cmd run test:adventure` for a disposable campaign workflow with a restore. Run `npm.cmd run d1:test -- -t '13[.][1234589] '` for solo and party access, privacy, paging, availability, leader deadlines, dice, retry and conclusion checks.

## Character reference

Open **Character sheet** in an adventure. The control shows HP and AC for the selected participant. Players with multiple PCs can use **Speaking as**. The DM can use **View sheet for** to consult any participant’s record. Players can only open their own sheets.

On a wide screen the sheet scrolls beside chat. The app remembers whether you left it open. On a phone, tap the control or swipe up on it. Tap the character’s name and class to open the full sheet. To return to chat, tap or swipe down on the small handle above the name. Your message, custom roll and pending requests stay in place.

Check **Weapons** for equipped attacks, damage against S/M and L opponents and speed factors where available. Expand saves, equipment, spells, abilities or effects for more detail. A dash means the value is unknown.

**To change HP**, tap your HP in the reference, full adventure sheet or regular character sheet. Enter your new current total and press the check mark or Enter. The × or Escape cancels. If a temporary effect changes HP, the editor shows the underlying value and leaves the effect in place. Finish any pending sheet draft first. The DM’s reference is read-only. After an adventure ends, use the regular character sheet for edits. Dice never change HP.

## Conclusion and awards

1. Choose the end date on or after opening day. The date field shows the corresponding campaign date and elapsed days. Add a final narration if you like. Enter the **whole party’s** XP, coins by denomination and any other treasure.
2. Choose **Review ending**. Check the original participants and their XP. Whole shares round down equally. The preview shows leftover XP and the effects of existing advancement limits. Use **Edit** to adjust the totals. If a sheet needs a starting XP value, record it before awarding XP.
3. **Confirm end** posts the ending and awards together, applies XP once, closes pending rolls and releases the party. A future date keeps orders locked until that campaign day. The campaign clock continues normally.
4. Open the adventure in **Active chats** or **History**. Everyone can see the totals and each PC’s awarded XP. Discuss who gets what in that same chat and record coins and items yourselves. The app leaves purses and equipment unchanged.
5. As the player, choose the speaking PC and select **Choose where … returns**. Stay in place or enter a named settlement or regional hex in Damocles. Each participant gets one choice. A later move, DM placement or new adventure supersedes an unused choice.

[Migration 0090](../worker/migrations/0090_adventure_conclusions.sql) records the ending and the party’s positions when released. [Migration 0091](../worker/migrations/0091_adventure_shares.sql) links XP events and individual return choices, and allows discussion after play. Adventures ended before this update keep their original transcripts without retroactive grants.

## Integration and recovery

**Two people reply together.** The first reply is saved. If the conversation changed before your reply reached it, read the new message, revise your draft if needed and send it again. A private exchange on another account does not interrupt your turn or change your unread count.

**A confirmation goes missing.** The app checks for a receipt for that exact opening, message, roll, ending, discussion or return. A confirmed roll keeps its original result. If the app cannot check, reconnect and review the latest messages and any pending saves before trying again. Text you have only typed in chat stays in this open window. Copy unsent text before reloading or closing it.

**An ending is interrupted.** XP, the final message and release of all participants save together. If any part fails, the whole party stays in play. A later edit to a character’s sheet invalidates the previous review. A future release starts at midnight Eastern, including on daylight saving changes. Each login sees the ending in Active chats until they read it.

**Local checks.** Run `npm.cmd run test:adventure-recovery` in the development directory. This uses disposable data, including a restored campaign, interrupted confirmations and simultaneous replies. [Migration 0092](../worker/migrations/0092_adventure_history.sql) looks up the last line for the referee and the last visible line for each player separately. `node scripts/performance/adventure.mjs --plan` compares both views, the clock and a page of older messages before and after the migration on 10,000 lines, including 2,500 private ones.

## An example of party play

Rowan and two companions travel to a ruined monastery in M4. In conversation, Rowan says, “We wait for dusk, then slip through the side gate.” The DM has prepared a scene at the monastery. Passing along the road earlier left it hidden. Now the DM checks the three characters in the travel party and posts the opening.

> As you slip inside, a lantern flares in the bell tower. Someone pulls the gate shut behind you. What do you do?

Rowan leads the party. One companion watches the road and the other stays silent. Rowan checks his equipment without losing his draft, then offers to climb the tower. The DM can rule immediately or ask Rowan how he intends to reach the roof.

If the party fights the guards, the same conversation carries the declarations, rolls and rulings. The DM ends the adventure with 300 XP, 48 gp and a silver cup. Each of the three PCs receives 100 XP, subject to their existing advancement limits. They can agree in chat who keeps the cup and how to split the gold.

## Campaign rules

- **Participation.** The DM can prepare a situation privately or improvise one in response to play. Use a solo character or the existing travel party. The DM confirms the participating PCs when opening the scene. The DM or Grok Bot can then run the conversation.
- **Duration.** Play-by-post adventures have no scheduled return. Keep each participating PC committed until the adventure concludes. The shared campaign calendar continues for everyone else.
- **Pace.** The adventure leader has 24 real hours to respond, independent of the time passing in the story.
- **Combat.** Players can consult their sheets and give standing instructions in chat. The DM can roll attacks and damage on their behalf and adjudicate each round.
- **Initiative.** At the start of every combat round, roll one d6 for the party and its allies and one d6 for the monsters and other enemies. Record each side’s result separately. The side with the higher roll acts first. On a tie, the weapon with the lower Weapon Speed Factor strikes first. If the Speed Factors are equal, both attacks occur simultaneously.
- **Rewards.** The DM confirms party totals. Apply equal XP automatically and let the party divide and record the treasure.

## Step sequence

| Step  | Deliverable                | What the group can do                                                                                                                                            |
| ----- | -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 13.1  | DM setup and opening scene | Prepare a private situation or open a scene directly from play. Show participants the opening narration and prompt.                                              |
| 13.2  | Party integration          | Use the existing travel roster or a solo PC. Let the DM review participants, verify availability and save the roster as play begins.                             |
| 13.3  | Adventure conversation     | Combine speech and actions in one message or write privately to the referee. Return directly to the current scene from ongoing conversations.                    |
| 13.4  | Scenes and responses       | Give the leader 24 hours to speak. The referee judges the conversation and publishes a ruling to advance.                                                        |
| 13.5  | Dice                       | Request a roll or roll on a player’s behalf. Record the roller, acting character, modifier and result once. Support private referee rolls.                       |
| 13.6  | Combat                     | Use chat, character sheets and rolls. The referee calls initiative and players track their own HP.                                                               |
| 13.7  | Character reference        | Open the participating character’s sheet during play. Keep the current message, pending roll and draft intact. Include weapons, saves, gear and relevant spells. |
| 13.8  | Referee tools              | Review replies and rolls, narrate, speak as an NPC and save private notes. The DM and assistant coordinate directly.                                             |
| 13.9  | Conclusion and awards      | Review the date and party totals, award equal XP, leave treasure to the party and let each player pick a return.                                                 |
| 13.10 | Integration and recovery   | Check access, timekeeping, simultaneous replies, interrupted saves, backup restoration and performance on long adventures.                                       |

## Recommended defaults for the first implementation

**Resolving initiative.** Use the die faces shown under the 2d6 total. Consult the [weapon profiles](../shared/weaponProfiles.ts) for ties. The referee decides ambiguous cases.

**Standing combat instructions.** Rowan’s player writes, “I keep attacking the captain with my sword until he goes down or I’m below 10 HP.” The DM can use that message as Rowan’s declared action and roll attacks and damage for successive rounds. Name the character in chat before rolling for them. Keep each round under the DM’s control.

The referee can treat Rowan’s message as standing instructions while they apply. The player can change or withdraw them before the next unresolved action. Start a fresh 24-hour window only when asking the leader for a new decision.

**From play to the first scene.** Let the DM start from a location, encounter or conversation. A private setup can include a location, a cue for the DM, notes and opening narration. Reaching the location alone reveals nothing about the adventure and commits no character. When the DM opens the scene, show it in the participants’ ongoing conversations. Their first action is responding in character.

**Use the existing party.** Reuse [Step 09.7](architecture/parties-and-forces.md) for forming a party and traveling together. Suggest the current members to the DM and allow a subset when someone stayed behind. Opening the scene checks [character availability](architecture/character-roster.md) and commits the selected PCs together. If a check fails, explain the conflict privately and let the DM adjust the group. Save the participating roster so later travel party changes cannot grant access or change the adventure’s history and awards. Players can still use other characters and manage holdings under the usual rules.

**Ask once per decision.** A companion’s reply, a sheet check or ordinary narration leaves the leader’s clock alone. The referee decides when the party has given enough information to continue. Never infer flight, injury or an automatic action from silence.

**Keep the clocks separate.** A request posted Tuesday at 6 PM and answered Wednesday afternoon might resolve a single combat round. Use elapsed hours across daylight saving changes. Reuse undated [adventure commitments](architecture/existing-dates.md) for play-by-post. Preserve existing dated releases, scouting returns and the separate [travel encounter](architecture/encounters.md) rules. If the story ends in the campaign’s future, reuse the existing availability date.

**Preserve the player’s place.** Carry the compact reference and player HP edit into the UI overhaul alongside the [Events character sheet brief](../design/14.5/Events-Character-Sheet/Events-Character-Sheet.md) and [DM Home and Events brief](../design/14.5/DM-Home-and-Events/DM-Home-and-Events.md). Each participant should be able to read the ending before the adventure moves to their own history.

**Review the distribution.** Show each PC’s XP alongside the party’s coins and items. Link each automatic XP grant to the adventure and protect against repeated confirmation or reconnect. Leave treasure distribution to players.

## First acceptance check

In a disposable campaign, prepare the monastery privately. Let Rowan travel past it and verify that no prompt, commitment or private detail appears. When Rowan enters, have the DM open the scene. Verify that Rowan can respond immediately without applying or accepting an invitation. An unrelated PC must see nothing. Retrying the opening must preserve a single scene and commitment. Repeat with a party in 13.2, leaving one companion outside.
