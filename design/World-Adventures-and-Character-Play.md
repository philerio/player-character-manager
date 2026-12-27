# Campaign Manager · World, adventures and character play

**UI design brief** · AD&D 1st edition · Desktop and phone

## The premise

A player opens Campaign Manager between tabletop sessions to answer three questions. **Where is my character? What has happened since I last played? What can I do here?** The world keeps moving while the player is away. A five-minute visit should be enough to answer an encounter, check a journey or give an order. The same app should support a longer evening spent exploring a map or playing through an adventure with friends.

Picture Rowan Ashford arriving at Ignis Keep in Damocles. Rowan can see the keep through the fog because people know where it stands. He may know nothing about the surrounding woods. After a scouting report, he can see a road and a ruined tower. He can travel to investigate, ask someone at the keep about it, or leave with his party. The DM may know who lives there. Rowan sees only what he has learned.

**Design direction.** Give the map most of the screen. Let the selected place, the active character and the current activity determine the available actions. Keep the player in the same scene while inspecting a place, planning a journey or answering a question.

This brief describes existing play and proposed layouts. Sections marked **planned** or **proposed** describe work still to come. Example wording and layouts are starting points for sketches.

## Three things the UI must keep separate

| Question           | Example                                                 | What changes it                                                                  |
| ------------------ | ------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Where am I?        | Rowan is at M4, subhex 4.4.                             | Travel, arrival or a DM placement after a tabletop session.                      |
| What do I know?    | Rowan has a dated map of the woods and knows of a ruin. | A visit, scouting, a report or a DM reveal. A remembered place may have changed. |
| What do I control? | Rowan manages land in M4 while traveling elsewhere.     | A holding and its land records. Owners can manage multiple holdings remotely.    |

Selecting a tile only inspects it. A player can look at a destination without departing. Switching holdings never moves a PC. Revealing a map never awards ownership. A complete map can still be out of date.

## The World screen

| Scale                   | What the player sees                                                                                                      | What the player does                                                                                                              |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| World · Eordeweard      | Countries, borders and the character’s location in the wider world.                                                       | Choose a region or return to the character.                                                                                       |
| Regional · Damocles     | The public illustrated map, named places, the Kingsroad and the character’s own discoveries. A regional step is 27 miles. | Pick a destination, inspect a route, add a stop or follow an active trip.                                                         |
| Local · M4              | 61 three-mile subhexes with illustrated terrain, sites, routes and fog.                                                   | Inspect a subhex, scout, travel locally or enter a settlement. Local exploration requires physical presence in that regional hex. |
| Settlement · Ignis Keep | A panorama and the establishments the character can find.                                                                 | Shop, talk to a proprietor or return to the map. More service actions will arrive with the economy.                               |

**Proposed opening view.** Start at the active PC’s position. During travel, frame the route and show the next stop. Zoom out to choose another destination. Keep a visible way back to the PC after panning, switching scales or following a message. Show the breadcrumb, search, zoom, recenter and layers without requiring a menu for each.

### How a tile should read

- **Unknown.** Fog and a coordinate. Scouting is an action. The UI gives no hint of secret terrain or inhabitants.
- **Known place, unknown ground.** A settlement symbol can stand in fog. Explain this directly when selected, for example “Ignis Keep is marked on your map. Surrounding terrain unknown.”
- **Report only.** A note can describe something without revealing the ground. Show the source and date when opened.
- **Terrain revealed.** On opening a local map, show ground learned through exact visits and along completed local walks. Scouting, exploration and DM reveals can add details. Keep known terrain in full color after departure. Put the source and date in the selection panel. Leave the illustration free of clock badges.
- **Here and now.** Use a distinct marker for the PC and a separate outline for the inspected tile. Show current activity only when the PC has permission to see it.
- **Controlled land.** Outline controlled land. Selecting it should show common orders alongside travel actions in the same panel.

A rumor gives a broad area. Located gives a precise position. Visited or Surveyed can make a disclosed site a travel destination. Passing through a region does not scout all its land. A normal scouting report may mention a lair or ruins while withholding exact numbers and dungeon details.

## Step 14.5 · World and Territories

**Proposed navigation.** World follows the active character. Territories follows the chosen holding. Both draw the same geography and respect the character’s knowledge. They answer different questions.

| Action                    | World                                                          | Territories                                                        |
| ------------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------ |
| Open the tab              | Start where the PC is, showing visited ground and known sites. | List all holdings, with a **You are here** label where applicable. |
| Tap the woods at M4 · 5.6 | Show how to get there or what the PC can do in person.         | Show available land orders, active work and crew assignments.      |
| Leave M4                  | The World map follows the PC.                                  | The owner can still manage M4 remotely.                            |

Keep a single **Manage in Territories** shortcut from owned land in World. Open the exact holding and subhex. Preserve each tab’s map selection and zoom independently. Returning to World restores the PC’s view. Giving an order never starts a journey.

### Property management and settlements

**Food units.** One food unit feeds one person for one day. Lead with people supported and how long reserves will last. For example, 300 food units feed 100 residents for three days. Use “food units” in place of “person-days” throughout the redesigned player screens. Existing counts carry over unchanged.

Design these controls as part of the Territories property management screen in 14.5. Start with a player who manages several holdings remotely. Let them switch holdings without moving the character.

- **Overview.** Show who is fed, growing, drawing down stores or losing people. Flag a shortage at an individual settlement even when the holding has a surplus. Show the capital beside its name.
- **Food.** Keep automatic distribution available. Let a player direct harvests and incoming trade to settlements from one screen. Show the remaining supply and a before-and-after comparison for each affected community, including residents supported, reserve coverage and likely population change. Let the player revise the plan or return to automatic distribution. Avoid requiring percentages or opening each settlement in turn.
- **Import costs.** Label ordinary offers with **County market** and the capital’s name. Beside freight, offer the [county market explanation](../docs/step-10.md#county-capitals-and-unrolled-hexes). Show a direct offer from a known nearby town under its own name and route. Keep map preparation and undiscovered settlements out of the explanation.
- **Map.** Selecting a keep or castle shows **Found a Thorp** when appropriate. Show the one-time 1,000 gp price, available treasury and food needed for 20 founding residents. Explain a shortfall and link directly to food allocation. Return to the selected fortification. Keep the map visible alongside the order on desktop and retain the tile in the collapsible phone panel.
- **Settlement.** Distinguish founding from monthly **Attract settlers** spending. Show ordinary growth, the optional bonus, duration and food limit. Let the owner designate one capital for the hex. Show the current tier, resident count and next threshold. For example, a village at 1,480 needs 20 more residents to reach Town and put its capital marker on the regional map. Use the same population thresholds throughout.

Test whether a player can spot a struggling village, understand which other community benefits, adjust supply, found a supported Thorp and identify the capital without navigating nested dialogs. Include the DM’s setup view for bringing established buildings and trade into play. See [Step 10 rules](../docs/step-10.md#settlements-and-food-distribution).

### Phone reference

![Three phone screens showing My territories, the Ignis Keep overview and its management map](14.5/Territories-mobile.png)

1. **My territories.** Show each holding’s name, country, regional hex, treasury and active order count. Make it easy to switch holdings. Search helps players with many holdings.
2. **Overview.** Show the chosen holding’s treasury, population, workers available and income when the economy supports it. Active orders link directly to their parcels. Keep workforce, assets and taxes within reach.
3. **Map.** Keep the selected parcel visible above a scrollable order panel. Show its known terrain, features, control status and current projects. Show relevant orders as soon as the player selects the parcel. Place rarely needed prerequisites under **All orders and requirements**.

The reference illustrates the hierarchy. The tab names, separate Orders destination, sample holdings, income and worker counts remain design choices. Start by testing active orders on the overview. Consider an all-holdings queue if players need one.

### Issuing an order on a phone

![Expanded order panel with the selected Ignis Keep tile, name, coordinates and features above each of the three order steps](14.5/Territory-order-cutout-mobile.png)

**Expanded panel.** Center a gold-outlined cutout of the actual selected hex above the order controls. Use the same terrain, buildings, roads and visibility rules as the player's map. Show the known place name, address and a short line of known features, for example **Ignis Keep**, **M4 · Subhex 4.4**, **Forest · Keep · Road**. For unnamed land, lead with the coordinate. Never substitute the holding’s name for an unknown settlement. Keep this header consistent from job selection through confirmation. On small screens, shorten the header when the keypad opens so the selected address and worker input stay visible.

**Map and panel.** Give the panel a drag handle and a labeled chevron that also works by tap or keyboard. Collapse to the interactive map with the selected hex highlighted at the previous zoom and position. Allow pinch and pan. Reopen on the same subhex to resume the same step with the draft intact. Keep the order tied to its original holding and subhex. Selecting a neighbor must never retarget a draft.

**Partial height.** When there is room, use the [earlier map-above-panel layout](14.5/Territory-orders-mobile.png) to show the selected subhex and neighboring terrain. Keep the map steady while the player works. Use the centered cutout when fully expanded so the player sees the selected land once.

1. **Choose a job.** Selecting an owned subhex opens its available orders. Show the terrain, known features, current work and a short explanation of relevant unmet requirements. Use whole subhexes for land orders and omit area inputs. Under **Build structure**, show the selected settlement and its eligible buildings. Outside settlements, allow forts, keeps and watchtowers, plus a travel inn where a road connects. A settlement inn needs no road. Show the settlement or road being used in the review. Follow the [building catalogue](../docs/step-10.md#building-catalogue-and-placement). Keep **Request other work** available for a custom request.
2. **Assign workers.** Tap the worker count to select the current value and open the numeric keypad. Keep minus and plus for small adjustments. Update workers remaining, expected duration, cost and resulting treasury balance as the count changes. If the crew exceeds availability, show the maximum beside the field and let the player correct it. **Change task** goes back to the list. **Review order** previews the result without reserving workers, charging money or starting work.
3. **Confirm.** Repeat the exact job, holding and parcel. Summarize workers, duration, total cost and treasury before and after. **Edit** restores the previous inputs. **Submit order** commits once after checking current control, capacity, crew and any applicable funds. If a material value changed, refresh the preview for review. Then show progress on the selected parcel.

The 8 workers, 7 days and 40 gp in the illustration are examples. Use calculated values when available. Keep player submission separate from DM confirmation of completed work. Freeform requests go to the DM for discussion without invented charges or automatic character changes.

**Usability checks.** On a small phone, start at M4 · 4.4, tap the count and replace 8 with 50 in a single entry. Check that the field and selected coordinate remain visible with the keypad open. Collapse the panel to compare parcels, then reopen it and verify the crew and cutout are intact. Repeat at an edge subhex and on unnamed ground with a hidden feature. A different parcel must never receive a previous parcel’s draft. Compare the dedicated review screen against an inline summary for reversible, free actions. Keep a deliberate final check for spending or committing scarce resources.

### Desktop reference

![Territory map with the selected subhex and a persistent order menu to the right](14.5/Territory-orders-desktop.png)

Keep the map visible and interactive throughout order selection, crew assignment and confirmation. The right panel has room for full action names, prerequisites and progress. Selecting a different tile updates its orders without submitting the previous form. The illustrations demonstrate layout only. Use the campaign’s saved coordinates, landmarks and access rules.

**Local prototype.** Both maps currently offer the inline order panel to owners. The proposed tab split moves day-to-day management into Territories. Test the shortcut before removing the World controls.

**Planned whole-subhex improvements.** Select an open three-mile subhex with a road running through it, choose **Prepare fields**, assign workers and confirm. The fields fill the subhex. Later, select that farmland and choose **Build travel inn**. Show the inn beside the road among the fields. All eight fields remain productive. The player chooses what to build and who will do the work. No land percentages, resizing or splitting the field to make space. A progress bar can still show how much of a job is complete.

## One travel panel, changing with the trip

**Proposed interaction.** Click or tap a destination once. Immediately draw the path and show travel time, arrival, any blockers and **Start journey** beside the selected place. There is no travel mode to enter or **Plan route** button to find first. A second tap on a different destination previews that route instead. Only **Start journey** commits the trip. Keep party, cargo and transport settings available for players who need them.

| State    | Keep visible                                                           | Main action                                  |
| -------- | ---------------------------------------------------------------------- | -------------------------------------------- |
| At rest  | Current place and availability                                         | Select a destination on the map              |
| Selected | Path, distance, arrival, pace, companions and any unconfirmed approach | Start journey                                |
| Blocked  | What prevents departure and how to fix it                              | Resolve the blocker                          |
| Underway | Route, distance covered, next stop and Eastern arrival time            | Pause land travel or view voyage             |
| Paused   | Saved progress, reason and what is needed to resume                    | Resume                                       |
| Stopped  | Place, local services, onward destination                              | Continue route or choose another destination |
| Arrived  | Place and available actions                                            | Explore                                      |

- Offer fastest and Kingsroad-preferred routes. A waypoint can mean **Pass through** or **Stop and wait**. Show a clear difference between selecting a place and committing to the trip.
- Walking, riding, wagons and water travel have different requirements. Explain the specific constraint that determines pace, such as armor, carried weight, an accompanying squad or a missing draft horse.
- The party leader starts group travel. Players opt in and assign their own squads. The proposed invitation picker lists eligible character names in the same regional hex. Keep cargo permissions separate from permission to take a wagon on a trip.
- **Cancellation is an open design decision.** Today a land trip can pause, and a DM can correct location. A paused PC remains in transit. Sketch cancel before departure, stop en route and turn back as separate possibilities. Show where the PC would end up and when. Party and voyage rules still need decisions.

## Character play between sessions

Keep the active character’s name, location and availability easy to find. Show the next useful action or the exact reason it must wait. Changing PCs switches the player's private map, wallet, messages and holdings together. Viewing a sheet should leave the currently active PC unchanged.

- **Character.** Put HP, AC, level, XP, movement, carried load and equipped weapons on the first view. Let the player edit from the sheet. Put detailed attack tables, armor adjustments and other reference material behind a single action.
- **Time.** One real day advances one campaign day at Eastern midnight. A tabletop session may finish ahead of that clock. Show the PC at the destination with an explicit unlock date. Sheet edits remain available. The DM’s session note stays private.
- **Messages.** Inbox holds letters, dated discoveries, bills, decisions and reports. Active chats hold live conversations and encounter replies. Link a message directly to its subject. An NPC conversation can continue after the PC leaves.
- **Holdings.** Let the player switch between owned territories from a separate management view. A parcel can show a project, crew, progress and orders. Future forecasts will add production, food needs and reserves.
- **Readiness.** Incomplete sheets, training, travel and adventure commitments can limit play. Name the missing field, relevant action or expected return date and offer a direct way to fix what the player controls.

## Encounters and adventures

**Available today.** A journey may generate an encounter. The DM privately decides whether contact occurs. On contact, the traveling PCs share an encounter chat. Show the scene, speaking character, dice, next person expected to answer and any deadline. A request for a reply gives the original leader 48 hours. A missed response means assumed flight for the DM to resolve. Conversation time never adds days to the journey. A finished encounter remains readable.

**[Planned for Step 13](../docs/step-13.md).** The DM decides when ordinary play becomes an adventure. Open straight to the first scene for the selected solo PC or members of the existing travel party. Skip any application or separate join screen. Use text and dice for these scenes. Reserve adventure maps and handouts for the table. Show the current scene, party, recent actions, outstanding requests and a way to respond or roll. Players have 24 hours to answer a request. The adventure stays open until concluded. Keep combat lightweight and let players consult their own sheet without losing a draft or pending roll. Let the DM track replies, keep private notes, publish a ruling, advance the scene and distribute XP, equipment and treasure directly at the end.

## The DM’s side

The DM enters through Command Center and can inspect any PC without assuming that character’s identity. Keep the route back to pending decisions obvious.

1. **Prepare the map.** Edit terrain and sites or import an Inhabitants workbook. A saved draft is private.
2. **Review and publish.** The published version supplies scouting and discovery data. Public sites can appear while the surrounding land stays fogged.
3. **Reveal knowledge.** Pick an area, recipients, level and date. Preview what the players will actually learn. A whole-map reveal should create one report per character. Keep private records, secret routes and unrevealed destinations out of the handout.
4. **Run the session.** Inspect a trip, correct a position, respond to an NPC conversation or rule on an encounter. Show player-facing outcomes separately from private notes.
5. **Check the result.** Preview the affected character’s permitted view. Show what changed and leave other characters’ knowledge untouched.

## Sketch these screens first

| Desktop                                                                                            | Phone                                                                                                                 |
| -------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Map with a roomy order panel on the right. Keep the selected tile visible while the panel changes. | Map above a collapsible bottom sheet. The collapsed state shows place, status and primary action. Expand for details. |
| Party and equipment open from the route summary. Leave the path visible during planning.           | Show route summary first. Keep confirmation reachable without scrolling through inventory and party rosters.          |
| A conversation can sit beside the scene. Preserve location, party and current prompt.              | Open chat full screen and return to the same map position, zoom and selected tile.                                    |

Follow the Chronicle visual standard. Use parchment, walnut navigation, serif headings, readable sans-serif controls and one burgundy primary action. Reserve detailed pixel art for the map, with varied continuous forests, natural clearings around settlements and connected routes. Use labeled controls, visible keyboard focus and touch targets at least 44 pixels wide.

**Walkthrough for evaluating a sketch.** Open Rowan at M4. Compare an unknown tile, a known keep in fog and a surveyed forest. Check a project and adjust its crew from the map. Preview a solo walk with one tap, then plan a party trip with a stop. Check its arrival time, answer an encounter, then return to the route. While away, issue a holding order and return to Rowan. Count taps, deliberate confirmations and every occasion the player has to hunt for a control. Repeat on a phone.
