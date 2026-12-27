# 14 · Interface overhaul

## 14.1 · Design audit, navigation and overall layout

**Review through page 74.** Feedback covers every page of the original overview. The service banners and the revised screens for pages 27–43 and 44–62 are approved. The last gallery covers revisions to pages 63–65 and 67. The bookmarked excerpt at `outputs/14.1/Pages-63-74.pdf` preserves the original examples from `outputs/14.1/Campaign-Manager-UI-Review.pdf`. The examples below describe the app at the time of the audit. The Player’s Guide follows the redesign.

The earlier [character flow](../design/14.1/Player-flow.png), [Wallet study](../design/14.1/Wallet.png), [DM flow](../design/14.1/DM-flow.png) and offline prototype in `outputs/14.1/review-01-12` predate these revisions. The six player destinations and **End journey** below supersede their four-link player bar and pause control. The prototype’s role switch is for review only.

### Decisions for pages 1–12

- **Navigation (1–8).** Use the top bar throughout desktop for both roles. On desktop and mobile, give players the same six primary destinations in order. **World · Characters · Journal · Territories · Events · Hirelings**. Keep all six directly accessible, including Journal and Hirelings on phones. Wallet and Inbox sit together near the active name. Retain access to account tools. DM navigation stays distinct.
- **World (2, 7).** Tap a different regional hex to see **Travel here**. Plan the route, stops, roadside meals, mounts, wagons and party in one panel with the map in sight. Offer eligible companions at the departure hex using the existing invitations and acceptance rules. Keep cargo permissions, availability, fare and travel checks. Previewing cannot move the PC, spend money or expose local information. Starting travel requires a deliberate departure. Keep progress, next stop, arrival and **End journey** within reach above the phone bar.
- **DM Home (3, 8).** Put Private notes next to New Event. Put Settlements & places in its own scrollable section below Events. Keep replies, rulings and upcoming dates distinct. Campaign log belongs in Administration. Offer Reveal discovery on the DM’s World map when the selected hex contains a PC. Let the DM check exact recipients and the report before sending. Selecting a hex never reveals it.
- **Events and Inbox (4, 5, 7, 8).** Keep each conversation and its history in Events. Across roles, align the viewer’s messages right and everyone else’s left. Preserve names, timestamps, audience and readable contrasting backgrounds. Use separate Letters and Reports views in Inbox. Displaying the full item marks it read. Reading never accepts a request, spends money or resolves a decision.
- **Territories (6, 8).** Use the remote holding overview as the working design. Let the owner change the holding’s display name. Keep its regional coordinate for directions and disambiguation. Show the name to everyone already able to see that holding on the map. Authorize a name-only change on the server. Preserve ownership, settlement names, record IDs, fog, DM edits and financial permissions. Changing holdings leaves the character’s World position alone.
- **Character access (9–11).** Preserve sign-in, registration and recovery. Make each character card one keyboard-operable button, with current activities and any incomplete-sheet notice. Remove both nested buttons. Choosing a PC opens World at that PC’s current location or active journey. The active name opens the sheet directly. Returning preserves the selected PC and map. Keep a clear way to add a first character.
- **Sheet (11–12).** Keep the approved identity, class, review state, core stats and HP control with access to editing and printing. Provide direct access to Wallet, combat, saving throws and training. The player adjusts HP manually.

### Pages 13–26

The revised screen pairs in the parent workspace at `outputs/14.1/paired-pages` are the approved direction for pages 13, 16–23 and 25–26. Page 16 now shows the requested phone banner. Page 24 still awaits roster suggestions.

#### Equipment, Journal and calendar

- **13 · Equipment and movement.** Keep the proposed layout, carried load and speed. Use exactly “uncovered head - AC 10 for the head”.
- **14 · Campaign journal.** Approved. Keep Journal directly accessible from both desktop and mobile, including a clear first entry action.
- **15 · Campaign calendar.** Approved. Keep the date as the calendar shortcut and show when a character becomes available.

#### World and travel

- **16 · Regional map.** Lead with the map. Tapping the PC’s current hex offers the settlements available there. Tap a settlement for its shops and services. In any unbuilt hex, let the player request local details from the DM to explore, including around Edinshire or Stonebridge. A visible regional settlement always offers its available services immediately, even without a local map or while the request is pending. Keep unpublished details and hidden services private. Another hex offers travel.
- **16 · Settlement banner.** On phones, use the desktop panorama across the top of the settlement panel. Place the name and “You are here” over a shaded lower edge. Keep the map visible above the banner and the services and optional exploration request below. Use a shallower banner on short screens.
- **16 · Service banners.** Show the selected establishment’s own panorama above its actions, inventory and prices. Use the indoor shop counter for the Provisioner. Keep the settlement one tap away. Set the service name separately from the art so custom names work. Respect visibility rules before showing a service or its artwork. The design gallery at `outputs/14.1/service-banners/index.html` includes 22 types and the teleportation circle. The examples illustrate menus and sample stock. They do not assign services to particular settlements.
- **17 · Journey in progress.** The current player controls only pause and resume a land trip, leaving the PC in transit. Replace both with **End journey**. End the active trip in the regional hex the character occupies at that moment, clear the remaining route and leave the PC there. Further movement starts a new journey. Planned stops remain route choices. Preserve the distinction between the travelling PC’s position and any highlighted destination.
- **18 · Travel party.** Show **Travel party** on progress only when actually travelling with companions. Open the current travelling group and identify its leader. Hide the button for solo travel.
- **19 · Mounts and wagons.** Omit the panel and button from active journey progress. Select transport before departure. Keep separate access to cargo, parked animals, stable accounts and wagons.
- **20 · Diplomacy.** Keep letters and agreements in Inbox. Open Diplomacy from World or Hirelings. Live discussions stay in Events. See 14.7 for the implemented flow.

#### Wallet and Hirelings

- **21 · Carried purse.** Show carried funds and weight. Keep **Add funds** and **Record expense** for table play. Remove **Purchase**. Buy equipment from merchants. Keep the Wallet shortcut beside Inbox and the balance link on the character sheet. Keep **Transfer to other PC** in Wallet for splitting loot or paying a companion.
- **22 · Coin transfers.** Pay another character from a carried purse for free at any distance. Use a local moneychanger to transfer between accounts for the configured fee. Personal stashes with location notes are managed at moneychangers and remain separate from deposits.
- **23 · Transaction history.** Tap a row to see the transaction and recorded balance. Keep the selected account, search and filters when returning. Only manual income and expenses offer **Edit** and **Remove**. Preserve the original and the correction.
- **24 · Hirelings and forces.** Use two searchable rosters, Retainers and Fighting forces. Open one record alongside the list on desktop or at full width on a phone.

#### Territories

- **25 · Choosing a holding.** Use one clickable card per territory. Replace the three action buttons with a miniature map of that holding and its subhexes, respecting map visibility. Tapping anywhere on the card opens that holding’s management screen. Move **Recruit Fighting Men** there. Remove **Active missions** from the card. Preserve the underlying work and mission records.
- **26 · Manage Territory.** Holding pauses are an occasional DM setup tool when bringing established characters and holdings over from the old app. Keep setup out of routine player management. When an actual hold prevents work, explain it briefly. Keep the existing freeze and DM setup controls independent of journey controls.

### Pages 27–43

The parent workspace gallery at `outputs/14.1/pages-27-43/index.html` pairs desktop and phone mockups for the revised screens. The sample holdings, agreements and amounts illustrate the layout. Page 36b shows where the player manages an agreement. Continue using the original page numbers.

#### Territory map and orders

- **27–30 · Select land on the map.** Tapping a subhex selects it and immediately opens the orders available there. Remove the selected-hex dropdown, the “Your land” and “Selected” legend, and routine “Controlled” badges. Only flag exceptions such as contested ground or an actual setup hold. Explain a block at the point where it prevents work. Keep the holding switcher distinct from subhex selection.
- **27–30 · Keep the panel focused.** Put finances in the financial view. Keep the map visible next to the orders on desktop and above a collapsible panel on phones. Carry the selected tile, terrain, features and coordinate through crew selection and review. Let players type the worker count or use the stepper. Show the work and duration before confirmation. Selecting land alone never issues an order.
- **31–32 · Holding record and food.** Retain the record and its current entry point. Keep the food and growth summary there.

#### Accounts, agreements and land

- **33–34 · Rent and commodity stores.** Align every value beneath its header. Keep quantities in separate In store, Committed and Available columns with units alongside the commodity. Keep the same alignment on phones. Show reserve and sale choices for the selected item.
- **35 · Monthly accounts.** Keep the monthly bill control and the financial effect of wages. Put Station with fighting forces in Hirelings. The implementation is in 14.7.
- **36 · Trade.** List agreements and their status at the holding. Create, negotiate and manage trade and agreements in Inbox → Diplomacy. Preserve the holding and agreement when moving between the two.
- **37–38 · Land.** Replace the capacity section with a simple list of orders and improvements by subhex. Select land and issue work on the map. An entry returns to the corresponding map tile. Preserve search, filters and return position.

#### Communication and DM Home

- **39 · Active chats.** Keep adventures, encounters, orders and other conversations together under Events → Active chats. Show dialogue notifications on Events and the affected chat. Unread indicators belong to each viewer. Preserve access to business records.
- **40 · Encounter history.** Retain the agreed per-participant transition to History after each person reads the ending.
- **41–42 · Inbox and letters.** Keep the correspondence, reports and existing composer. Use the reviewed Inbox with Letters, Reports and Diplomacy. The later DM review adds Sent on page 48. The page 41 mockup assumes the old mixed Inbox layout is retired. Keep full-item reading separate from any decision.
- **43 · DM Home.** Use DM Home as the screen title and navigation label. Retain the page 3 layout, including Private notes beside New Event and a separate scrollable Settlements & places list below Events. On a phone the example shows counts for decisions and upcoming dates. Keep discovery on the map and the campaign log in Administration.

### Pages 44–62

The parent workspace gallery at `outputs/14.1/pages-44-62/index.html` pairs phone and desktop mockups for the revised screens. Lettered pages show another step or selection. Names, balances, locations and activities are illustrative. These decisions describe the intended redesign.

#### Administration and Events

- **44 · Administration.** Keep a separate destination. Select the campaign name to edit it in place. Remove the separate Edit Campaign Name command.
- **45 · Active events.** Use one list. Show Waiting on the relevant row. Remove the separate Waiting, Needs Ruling and Completed views. Finishing an event adds it to the campaign log. Keep New Event and a direct path to Active chats.
- **46 · Adventures.** Players request an adventure through Events → New Event using an existing party or a single PC. The request reaches the DM in Active events with the participants and their proposal. Show the opening scene for review before approval. Remove the standalone DM New Adventure flow. This revises the earlier DM-initiated design. Preserve existing adventures and the assistant’s authorized review path.
- **47 · Active chats.** Default to all active conversation types the viewer can access, including adventures, encounters, NPC and service conversations, orders, party chats and direct conversations. Keep one entry and one unread count per conversation. Retain the existing audience for private messages.

#### Inbox, players and the chronicle

- **48 · Inbox.** Use Letters, Reports, Diplomacy and Sent. Set the reply identity from the incoming letter’s recipient. When Rowan writes to Mira Vale, the reply is from Mira Vale to Rowan. Show that identity before sending. Ask the DM to choose only when the original recipient cannot be identified.
- **49 · Letters.** Remove Scheduled and the option to schedule outgoing letters. The DM sends when ready. Keep normal courier travel time, magical delivery and existing letters in transit. The campaign calendar and scheduled events retain their own timing.
- **50 · Diplomacy.** Combine factions, missions and agreements in one list with a shield, flag and handshake respectively. Pair symbols with readable types. Put diplomatic history in Sent alongside sent mail. Keep access to the original record.
- **51 · Players.** Select a player to see account details and associated PCs. Include Delete player with a separate confirmation identifying the account and affected records. Remove View ledger and Adjust here. The mockup makes no decision about deletion of linked campaign records.
- **52 · Characters.** Keep search and grouping by player. Show a compact banner with the character, class, level, location and activity. Character Sheet is the only button.
- **53 · Holdings.** Select the map hex to identify the holding, its owner and its current state. Open the holding record there. Remove the separate economy overview from the DM navigation. Keep access to the underlying accounts and corrections.
- **54 · Campaign log.** Put the DM’s chronological record in Administration. Include resolved events, finished chats and correspondence grouped by thread. Open each item in context. Keep administrative history and private notes separate. A finished encounter can enter the DM log while individual players still have an unread ending.
- **55–56 · Calendar and world overview.** Approved as shown.

#### World and discoveries

- **57 · Regional map.** Use the full width. Select a hex to see a temporary menu with the local details, map status and relevant actions. Offer editing or an Inhabitants import for an unbuilt hex. Include PCs passing through at their current position, even mid-journey. Show holding, scouting and water options only where relevant. Remove the fixed right column and general Territories & scouting and Water travel shortcuts.
- **58 · Subhexes.** Select a tile directly. Double-click on desktop or tap on a phone to inspect its contents. Support keyboard activation. Keep the map visible while inspecting places, routes and work. Remove the coordinate dropdown and standalone Manor/Keep Value control. Keep any valuation inside the relevant building record.
- **59–60 · Editor and settlements.** Keep the current editor for now and retain the settlements and services view.
- **61 · Discovery.** Select a subhex and choose the individual facts to share with specific characters. Carry the location into the form. Preview the chosen details and recipient before sending. In the example Rowan sees the forest, keep and road. The population and woodland clearing remain private, including in images and icons. Preserve multi-hex selection for bulk reveals, existing discoveries and the separation between map drafts, publication and disclosure.
- **62 · Tabletop placement.** Approved as shown.

### Pages 63–74

The parent workspace gallery at `outputs/14.1/pages-63-74/index.html` shows the four revised pages on desktop and phone. Pages 65b and 65c compare buying an ordinary shield with commissioning one bearing the arms of Ignis Keep. Edinshire’s services and stock are examples.

- **63 · Settlement arrival.** Keep the settlement banner and a list of available services. Remove People and Known Landmarks from this screen. Keep exploration on the regional hex. Only list services the current character may see.
- **64 · Visiting a service.** Select an establishment to open it directly. Put the approved banner above its actions, including shopping and Talk where available. Keep the service list one tap away. A player can return without losing the selected settlement.
- **65 · Smith inventory.** Show ordinary stock, quantities, prices and the effect on the carried purse. Fulfill a confirmed stock purchase automatically. A commission requires DM involvement. Send the request to the smith’s conversation in Events → Active chats, where the DM and player agree on the item, price, materials and timing. They record payment and delivery manually. Sending a request never charges the player or grants an item.
- **66 · Custom work.** Approved. Keep the discussion in Events and the written ruling as the conclusion.
- **67 · Monthly results.** Remove the Controlled land count from the holding summary. Use the territory map for land control. Keep the treasury, known residents, improvements and monthly figures. Open the same month from the Inbox report and holding record.
- **68–71 · DM loyalty, agreements and adventure reference on desktop and phone.** Approved. Carry these functions into the reviewed navigation, including the combined Diplomacy list on page 50.
- **72 · Private referee notes.** Approved for now. Keep the private notes distinct from messages shared with the party.
- **73–74 · Adventure conclusion and returning to play.** Approved. Keep the ending action on the adventure card and retain access to the ending, return choice and discussion.

### Account context

Show the carried purse next to travel costs. A treasury balance should open that holding’s account for review. Keep direct PC payments separate from moneychanger transfers. Return to the same draft, preserving all selections. Keep one ledger per existing account, retain source and recipient checks, and require deliberate confirmation for transactions. Opening an account never transfers coins.

### Implementation checks

Test the same flows on narrow desktops, phones and tablets with long names, large text and keyboard navigation. Keep all destinations reachable before labels wrap. Check PC switching with no location, a future date and unsaved edits. Try an occupied and empty DM hex, a renamed holding from authorized and unauthorized accounts, a three-person chat, and a round trip from a travel draft to Wallet. A design preview cannot verify server permissions or live transactions.

### What the audit found

The review used a disposable copy of the synthetic local campaign. We captured 54 views at 1,440 × 900 and 390 × 844. The gallery pairs desktop and phone views, including scrolled portions of long screens. We also measured World and the holding record at widths of 320, 768 and 1,024 pixels. Measurements describe those examples. The earlier playtests illustrate services and scenes unavailable during Rowan’s journey. This is a navigation review. Transaction, permission and recovery tests still belong in each implementation step.

| Area                      | What happens today                                                                                                                                                                                       | What to test in the redesign                                                                                                                                                                                                                                                                                 |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Start and switch          | Fresh sign-in opens the roster. Selecting a PC opens Wallet. Inspecting a sheet can leave the previous PC active. The header truncates Rowan’s name on a phone.                                          | Start in World when a PC is selected. Switch with a whole card and open the active sheet from the name. Keep selection, owner and save status understandable for players with several PCs. Retain account recovery, registration and a route for players with no PC.                                         |
| Navigation                | The desktop sidebar uses 260 pixels at full width. At 768 pixels the app still reserves 210 pixels for it while stacking the map and controls. The six player phone buttons occupy 86 pixels vertically. | Check the top bar and six player destinations on mobile. Test menu access to every function under each permission level, including administration, portrait, account, sign out, version, offline recovery and pending changes.                                                                               |
| Calendar and availability | The date opens the calendar. The phone hides part of the date.                                                                                                                                           | Keep the campaign date and availability explanation accessible. A future-dated PC can edit their sheet. Switching holdings or viewing a different sheet cannot move a PC or unlock orders.                                                                                                                   |
| World and travel          | On a 390 × 844 phone the fixed bar starts at y=758. Pause walk begins at y=816. Rowan’s World page is 2,295 pixels tall. The map and character controls repeat the current identity.                     | Show End journey, progress and arrival above navigation. Test ending in the current hex, travelling solo or with companions, and opening settlements in the current hex.                                                                                                                                     |
| Discovery and commerce    | Shops, transport and NPC services depend on where the character is. A separate Purchase path still exists in Wallet.                                                                                     | Keep selection distinct from physical presence. Keep fog and hidden services private. Shop in settlements. Record manual expenses in Wallet. Preserve equipment entry on the sheet.                                                                                                                          |
| Character and Journal     | Combat data, equipment, abilities, XP and training span a long sheet. Journal has its own main link.                                                                                                     | Keep HP editable, load tied to movement, and the full sheet, training, print and personal notes easy to reach. Keep unsaved work through navigation.                                                                                                                                                         |
| Wallet and hirelings      | Carried coins, storage, treasuries and account tools share one page. Retainers, squads and their assignments live elsewhere.                                                                             | Show source, recipient, capacity and balance before transfer. Preserve searchable ledger, obligations, recurring bills, coin storage, stables, shared wagons and backups. Show staff location, wage source and availability beside the person or force.                                                      |
| Land                      | The holding name opens the map. Manage Territory opens a second path. A third view opens through Holding record.                                                                                         | Give each holding one overview. Link an active order to its parcel. Keep crew, duration, cost and the selected tile together. On phones preserve the draft when collapsing the panel. Use separate World and Territories positions.                                                                          |
| Economy                   | Larkspur Keep’s record has 9,467 pixels inside a 758-pixel phone window, about 12½ screenfuls. At desktop size it has 8,190 inside 808. Commodity headers break inside words on the phone.               | Provide direct access to food and growth, work, treasury, production, mining, reserves, trade, accounts and bills. Distinguish held, projected, unpaid and collected amounts. Keep the land register searchable. Preserve a route to business accounts when replacing Active chats.                          |
| Conversations and mail    | Active chats, Inbox, DM decisions and adventures can all involve the same matter. The player Inbox mixes reports and correspondence.                                                                     | Keep the same thread and sender context. Count unread items separately from items needing action. Show an ended encounter to each participant until that person reads it. Decide whether an Inbox report also links to the ending. Avoid duplicate alerts. Keep diplomacy and scheduled delivery accessible. |
| Adventures                | Private tools, character reference and dice share limited dialog space.                                                                                                                                  | Keep ordinary chat, a compact custom roll and quick dice. Preserve private DM rolls, the player’s editable HP, drafts, roll state and scroll position. End from the adventure card. Keep XP automatic, treasure manual and the return choice available.                                                      |
| DM workflow               | DM Home opens Command Center. Time-sensitive matters share space with search, administration and diagnostics.                                                                                            | Separate replies, decisions and upcoming dates. Distinguish creating a conversation from publishing a ruling. Preserve event participants, notes, outcomes and scope. Keep private loyalty, drafts, assistant tools and oversight on the DM side.                                                            |
| DM map and settings       | Map drafts, publication, placement, reveals, service defaults and prices are spread across multiple tools.                                                                                               | Preserve the selected region and parcel, warn before abandoning drafts, and keep preview, publication and targeted disclosure distinct. Separate campaign rules from local overrides. Keep economy exceptions linked to the holding.                                                                         |

### Baseline for the next review

Count taps from a ready screen. Record scrolling and deliberate confirmations separately. Compare the same PC and data after implementation.

| Task                                                   | Current path                                                                | Proposed test                                                                        |
| ------------------------------------------------------ | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| End Rowan’s current journey on a phone                 | Only Pause walk is available. Rowan remains in transit.                     | End journey leaves Rowan in the current hex and removes onward travel.               |
| Find Larkspur Keep’s monthly accounts from Territories | Open the holding map, open Holding record, scroll through multiple sections | Open the holding, then Monthly accounts                                              |
| Read a PC sheet from World                             | Characters, then Character Sheet on a roster row                            | Tap the active name and return to the same map                                       |
| Read a completed encounter                             | Active chats, History, select the exchange                                  | Open the unread ending from Events, retaining independent read state for each player |
| Find a DM problem holding                              | DM Home, scroll to Administration, Economy overview, select a holding       | Preserve the filtered overview and link the DM to the affected record                |

### Existing briefs and implementation boundaries

Keep the saved [visual baseline](../design/Chronicle-UI.md), [World, Wallet and Inbox](../design/14.5/World-Wallet-Inbox/World-Wallet-Inbox.md), [DM Home and Events](../design/14.5/DM-Home-and-Events/DM-Home-and-Events.md), [character reference](../design/14.5/Events-Character-Sheet/Events-Character-Sheet.md), [diplomacy and hirelings](../design/14.5/Diplomacy-and-Hirelings/Diplomacy-and-Hirelings.md) and [territory interactions](../design/World-Adventures-and-Character-Play.md). The original folder name preserves the incoming links. Use the decisions above where older navigation proposals conflict. Sample values in the mockups have no effect on rules or balances.

The current navigation lives in `src/components/AppShell.tsx`, `src/app/navigation.ts` and `src/app/useAppController.ts`. Check `src/index.css`, `WorldView.css`, `ChatButton.tsx`, `InboxButton.tsx`, `CommandCenter.tsx`, `PropertyMap.tsx` and `HoldingRegister.tsx` before moving controls. Keep one source for the active PC, permission checks, calendar, polling, save feedback, receipt recovery and draft protection. Account for the current tests that locate the desktop and mobile navigation separately.

## 14.2 · Shared visual design, controls and navigation

The local app now uses one walnut header and a campaign date strip. Desktop navigation runs across the top. At 900 CSS pixels and below, a fixed bottom bar leaves room for the phone’s safe area. The account menu contains profile actions, sign out and the version. Escape closes it and returns focus to the menu button. The shared styles use parchment surfaces, serif headings, sans serif controls, visible focus outlines and burgundy actions.

| View               | Main destinations                                                | Other controls                                                 |
| ------------------ | ---------------------------------------------------------------- | -------------------------------------------------------------- |
| Player, both sizes | World · Characters · Journal · Territories · Events · Hirelings  | Wallet, Inbox and the active name in the header                |
| DM, desktop        | DM Home · World · Characters · Players · Events · Administration | Inbox and account menu                                         |
| DM, compact        | DM Home · World · Events · Players                               | Characters and Administration in the menu, Inbox in the header |

Access still follows the signed-in role and campaign permissions. In the database-backed campaign, choose a character card to open World. Tap the active name to read or edit the sheet. Back restores the previous page. A brief visit to Wallet also preserves the same PC’s map. A DM inspecting a character keeps the Dungeon Master identity and uses the existing record tools.

Events opens the existing active conversations with a single unread count and refresh cycle across both layouts. Inbox remains separate. The full Events and Inbox redesign belongs to 14.8. Private notes are beside New event on DM Home. Administration groups the existing campaign records, map, correspondence, economy and system controls. Click the campaign name there to change it. World and DM tools remain accessible during the later screen redesigns.

Screenshots from the running synthetic campaign are in `outputs/14.2` in the parent workspace. To check the handoff, switch from a player with an open sheet to a DM in the same browser. DM Home should open immediately and Administration should have no stale roster warning. The browser regression is in `scripts/integration/character-access.mjs`.

## 14.3 · World, exploration, services and travel

**Player.** World starts on the regional map at the selected character or their journey. Choose the current hex to visit a settlement or open the local map. A printed settlement can offer its public services even before the surrounding land is published. **Request hex details from DM** asks for the rest of the hex. Duplicate requests from the same PC are combined. Publication clears the request. It does not reveal private details.

The settlement panorama opens onto services. Choose an establishment to see its banner and actions, then **Services** to go back. Stock purchases show the purse, price and change before payment. A smith’s commission goes to an establishment conversation for agreement and manual settlement. Saved service lists, class restrictions and exact departure checks for circles and boats still apply.

**Travel.** Choose another hex and **Travel here** to compare routes, pick stops and meals, invite companions at the origin and select transport. Previewing and opening Wallet leave the party in place. Confirm departure separately. In progress, the travelling group is available for parties and there is no cargo menu. **End journey** asks for confirmation at the current marker. A solo traveller or party leader can end a land trip, including an older paused walk. If the marker has moved into another hex, check the new position before confirming again. A voyage continues to its port.

**DM.** World opens across the full width. Select a hex for its map, editor, Inhabitants import and characters, including anyone passing through. **Map requests** lists unbuilt locations that players asked to explore. **Reveal discovery** beside a character takes their name into the local map. Inspect a subhex by double-clicking, tapping or using the keyboard. Review the recipients and selected facts before sharing. Bulk reveals, publishing a map and saving a draft are separate actions.

Local migration 0093 records early journey endings and exploration requests. It preserves the original route and existing movements. The synthetic walkthrough is in `scripts/integration/world-visits.mjs`. Run it after building with the `--screens` option for desktop and phone captures. Open `outputs/14.3/index.html` in the parent workspace to review eight views from the local app.

**Verification.** The app suite passed 533 tests. The targeted database suite passed 128 tests covering settlement access, travel, services and World. Browser checks covered the player and DM sides of an exploration request, hidden entries, a purchase, a commission form, party leadership and splitting, circle fares, banking, and an interrupted trip restored through 131 nights. The final cold phone run from character selection through all 61 decoded local tiles took 3.79 seconds. An earlier concurrent run took 4.06 seconds. The budget remains four seconds.

## 14.4 · Characters, equipment and Journal

Choose a character to open World. Select the active name to open the confirmed sheet. Return to the previous screen with the back link. Edit keeps the full autosaving form, including the character’s career, ability scores and paper lists. Print uses the existing preview.

- **Overview** shows class, level, race, alignment, review, HP, AC, movement and ability scores. Tap HP to record the current value. Temporary effects remain separate. The active player can open Wallet, Journal and permitted Hirelings from this view.
- **Equipment** shows carried weight, coins, movement, head protection and the factors that limit travel. Select any row to manage it. Add item records gear already owned. The linked purse opens Wallet. Unpack an older weekly ration into seven daily uses to consume days separately.
- **Combat** shows THAC0, weapons, conditions and saving throws. Select the rows for the chart, weapon adjustments or current effects. Expand the modifier breakdown for class sources, bonuses and situational saves.
- **Training** opens XP and training directly. It loads on the first visit. Switching sections keeps open controls in place.
- **Journal** keeps unfinished new entries and edits separate by signed-in user, character and entry. Closing the editor or changing screens preserves the text. Signing out or reloading clears unsubmitted text. Saved entries retain their existing offline recovery and conflict checks.
- **Calendar** opens from the campaign date. A future placement shows the PC’s availability on the calendar and sheet. Session notes remain private.

Review the local captures in `outputs/14.4/index.html` in the parent workspace. After building, run `node scripts/integration/character-tabs.mjs` to exercise the flow in a disposable campaign.

**Verification.** All 533 app tests passed. Local browser checks covered HP edits, weekly ration conversion, using a day of rations, printing, attack charts, conditions, training, World return, Wallet, Journal drafts, future dates and DM access. The checks used a disposable campaign. The separate review images use the existing synthetic player without changing saved records.

## 14.5 · Wallet, banking and transactions

Open **Wallet** beside Inbox or tap the balance on the character sheet. The main balance gives the value of carried coins in gold pieces. The denomination counts show the coins actually available. Each ten coins weigh one pound. The four latest entries open directly. Recurring expenses, obligations, treasury access and file tools remain available below.

- **Add funds** and **Record expense** record table play. Buy equipment in World at a shop.
- **Transfer to other PC** sends exact coins from one carried purse to another for free at any distance. Choose a character or use their wallet code. Check the recipient, amount, shared note and remaining balance before sending. The recipient’s balance stays private.
- **World → Settlement → Moneychanger → Transfer between accounts** moves exact coins between the carried purse and eligible treasuries in that regional hex. The configured fee comes out of the amount sent. At 4%, sending 25 gp credits 24 gp. The preview shows the fee and both balances. The Worker rechecks the visit, quote, local control, account revisions and granted direction. Paused holdings stay frozen. The linked entries and fee commit together.
- **Coin storage** at any open moneychanger keeps personal location notes. Storing and retrieving coins are free. A **Deposit** is a separate account at the settlement. Deposits are free. Withdrawals and exchanges use the configured fee.
- **View all** opens Transactions. Open an entry to see the note, balance and source. Only manual income and expenses offer **Edit** and **Remove**. Both preserve the original, post a correction and keep the current account and filters. Use a new payment to return transferred coins.

**Compatibility.** No data conversion is required. The client sends the current moneychanger visit with personal storage moves. Historic ledgers and named stashes are retained. The old deposit and withdrawal commands remain for legacy treasuries without a map address. Mapped holdings use the moneychanger. Existing debt and scheduled payment rules continue separately.

**Verification.** The 533 app tests and 70 targeted Worker tests passed. Local browser checks exercised manual corrections, free PC transfers, treasury fees, stashes and linked entries at 320, 390 and 1440 pixels. The moneychanger recovery check restored the deposit and fee setting. Review the paired captures in `outputs/14.5/index.html` in the parent workspace. After building, run `node scripts/integration/wallet-ui.mjs --screens` and `node scripts/integration/world-moneychanger.mjs` against disposable campaigns.

## 14.6 · Territories, land orders and economy

- **My territories** shows a miniature map and summary for each mapped holding. Only the authorized map records are drawn. Open the card to manage that holding, even while the PC is away. Pick a different holding from its name. The regional coordinate stays beside the name. The owner can rename an active holding from Overview. The map uses the new name wherever that holding is already visible.
- **Overview** links to recruitment, the territory map, land and the accounts. The holding record keeps census, food and growth details. A setup hold keeps the holding readable and freezes new orders. Unlinked legacy records keep their management tools.
- **Map** opens the available orders for the selected tile. Review prerequisites, choose a task, type a worker count or use the stepper, then review and submit. The map and selected tile remain visible. Collapse the phone panel to see more of the map without losing a draft. A custom request opens the existing conversation process.
- **Land** lists orders and improvements by subhex. Search or filter the list, select a result and return to the same list position. Use the tile for crop mix and orchard choices.
- **More** opens Population and workforce, Food and trade, Rent and stores or Monthly accounts. Open a commodity row to manage its reserve or allocate goods. Monthly accounts keeps the bills, wages, mine accounts and treasury. Station personnel in Hirelings. Follow an agreement to Inbox → Diplomacy → Trade with the holding and agreement selected.

**Rules and compatibility.** New fields, pasture, orchard, clearing and logging orders cover all eligible remaining ground. A full plot still yields eight field equivalents. A building can share a subhex with a full farm. The same distinction applies to the production calculation and the DM’s overlap checks. Existing partial work, rates and saved accounts carry forward. Standard orders show the actual crew and duration. The sample prices in the mockups do not introduce any charges. No migration is required.

**Verification.** Run the app and Worker tests, build locally, then run `node scripts/integration/territories-ui.mjs` on a disposable campaign. The browser check covers owner naming, recruitment access, touch selection, crew edits, confirmation, submission, list return and the trade handoff. The separate review gallery in the parent workspace at `outputs/14.6/index.html` uses Rowan’s existing holdings and stops before submission.

## 14.7 · Hirelings, forces and diplomacy

- **Hirelings** has Retainers and Fighting forces. Search the roster or narrow it by role, force type or status. Open a name to see wages, home and current duty. Forces show equipment and the number free in full squads. Station personnel at a holding under Fighting forces. DM loyalty checks stay private.
- **World** shows the known authority for the selected destination. A permitted NPC contact uses ordinary correspondence. Otherwise the letter goes to the DM with the authority named. If the settlement has no known faction, use its local authority. Selecting a destination never moves the character or grants local access. Request an audience in person on arrival.
- **Dispatch an envoy** starts with the chosen authority from World, the selected person from Hirelings, or a fresh draft in Diplomacy. Check the capacity, mandate, message, private instructions and outbound trip before sending. The embedded map preserves the draft. The assignment lasts until the envoy returns or the DM releases them. The map shows the public destination of the current leg.
- **Inbox → Diplomacy** lists factions, missions and agreements together. Search, filter or choose on the map. Follow an audience into the existing conversation. Negotiate freely and use **New agreement** as DM to save the terms. Choose readers separately. Open **Inbox → Sent → Diplomatic history** for completed missions and past agreements. Trade keeps the existing holding controls.

**Compatibility.** No migration is required. The Worker adds the roster details and the departure time for newly sent envoys. Older trips retain their recorded arrival times. Generic authority letters use direct DM mail with no courier charge. Existing NPC delivery rules and trade payments are unchanged.

**Verification.** Run `npm.cmd run test:diplomacy` to build, check the startup budget and exercise diplomacy, recovery and both layouts using disposable campaigns. For screenshots, run `node scripts/integration/hirelings-ui.mjs --screens` after building. See `outputs/14.7/index.html` in the parent workspace.

## 14.8 · Inbox, Events and adventures

- **Inbox** opens a full reader. Letters and Reports have separate unread counts. The envelope counts incoming letters. Choose a message to read it, mark it unread again or archive it. Reading never decides an outstanding choice. Filter by character, status, subject or correspondent. Diplomacy keeps the 14.7 list and Sent includes diplomatic history and letters in transit.
- **Diplomacy** shares the Inbox header and tabs. Choose on map, Dispatch an envoy and Trade use the same reading pane as diplomatic records. Keep the list visible on desktop. On phones, return to the list with the back arrow or cancel the envoy draft. The browser check in `scripts/integration/hirelings-ui.mjs` covers all three actions.
- **Correspondence** keeps the thread’s sender identity. The DM can see who will answer, the previous letter and any linked private NPC notes. The mail submission does not contain those notes. New letters leave when sent. Normal courier time, magic and existing dispatches still apply.
- **Events** brings together active conversations, proposals and the DM’s formal events. Waiting appears on a row. Finished conversations live in History. Each traveler retains an unread encounter ending in Active chats until that viewer sees it. The DM’s log includes resolved events without automatically granting the assistant access to unpublished entries.
- **New event** lets any PC request a solo adventure. A leader can instead choose the whole current party. A pending request does not commit anyone. The DM reviews the cast and scene before opening. The server checks the leader, membership, ownership and availability again. If the party changed, decline the old request and have the leader submit the current party. A declined proposal and reason appear in the requester’s History. Active adventures and legacy DM drafts remain under Adventures in play.
- **Conversation** keeps the list, chat and optional character sheet side by side on desktop. On a phone, tap or pull the sheet bar above the composer. Each viewer’s own replies are on the right. Keep requests for rolls in plain chat, quick dice and custom expressions. Players track their HP and divide treasure themselves. The ending divides XP automatically. Existing land and business grants keep their separate review.

**Verification.** Use a disposable campaign with `node scripts/integration/events-ui.mjs --screens` after building. The browser check covers a letter, a solo proposal, review, opening, replies, private draft preservation and the sheet at phone and desktop sizes. See `outputs/14.8/index.html` in the parent workspace. No migration is needed.

## 14.9 · DM Home and administration

- **DM Home.** Review active events first, with private notes beside New event. Browse settlements from the scrolling directory. Open a populated hex in World to reveal discoveries or inspect holdings. Administration groups the campaign name, players, characters and campaign log. The log includes resolved events, ended chats and correspondence within the viewer’s permissions.
- **World.** Select a regional hex to open its actions over the map. Explore hex indicates when the DM has yet to finalize the local map. Visiting a printed settlement works independently. Select a destination to check party, ride, hitch a wagon and choose meals before previewing the route. Click the outlined date to open the calendar.
- **Services.** New printed directories use the public preset while saved lists stay intact. A coastal town shows a fishing harbor and a coastal city shows a walled port. Custom images take priority. Services retain their own banners, proprietor chat and a way back. A temple or residence combines audience and Talk. Each smith only repairs appropriate gear. Select several items and quantities in a single shop for one confirmation, with separate ledger entries.
- **Mounts & vehicles.** Open it on the character sheet (Mounts on a narrow phone). Collect a local boarded mount, equip tack, check load, park, ride, lead or hitch. Select Move coins & gear under fitted saddlebags, a wagon or a ship and choose Load or Unload. Unload coins before removing the bag. Retrieve remote cargo at its location. A ship uses the wagon cargo limit of 15,000 cn pending vessel-specific limits.
- **Docks.** Public coastal ports get nearby scheduled departures. Negotiate with the dockmaster and record the crew as a new Hirelings entry. The crew must be active for a voyage. Follow the ship on the regional map, go ashore at a stop or send the crew to a connected port. See [water travel](architecture/water-travel.md).
- **Finances and land.** The purse shows illustrated coins and weight. Search or filter to populate the land register. Population and workforce shows known names alongside coordinates. Open Income or Expenses on the monthly statement to see sources, with arrears separate from current expenses. The holding record retains its food forecast with shorter explanations.

- **Settlement entrances.** Select the PC’s current regional hex to see a separate Visit banner for each open, known settlement. Choose a banner for that settlement’s services. The X returns to the list and Leave returns to World. Hidden and unpublished places stay private.
- **NPCs at services.** Use [Hex and Service](NPC-sheet-setup.md) to match a proprietor to a saved shop. Settlement or the exact shop name can resolve duplicates. DM Home shows candidates under Panorama & services. A manual link or profile takes priority. New conversations retain their speaker, and the DM can see the synced bio and tendencies in Events. Inbox → NPCs includes a six-tab fictional sample.
- **DM desk.** Active Events opens conversations, events and adventures. Needs your decision lists pending reviews and requests, including hex details. Administration holds character search. Routine sheet approvals stay quiet. Corrections notify the player. Edit place opens the Inhabitants importer for that hex and preserves existing private fields.
- **Character sheet and chat.** Add a portrait, adjust HP, equip items from the shop or inventory and move gear to a mount or vehicle. Worn armor updates AC. Buy helmets separately. Open the collapsible sheet and roll quick or custom dice during conversations. Events keeps main navigation visible.
- **Travel.** Select nearby PCs to invite them, or bring a whole troop group at its recorded strength. Resize groups in Hirelings. Attach and ride from the sheet or the destination box. The rider, gear, coins and loaded saddlebags affect speed. Fitted saddles and bridles add no load. Catalogue items without a listed weight default to zero. Each service and settlement has its own Leave action.
- **Available Purse.** Pay with personal coins first, followed by attached transport and owned ships in the same regional hex. Weight stays with the coins. Find another PC by name when sending coins.
- **Businesses.** In Events, open Business accounts → Manage earnings → Grant business. Choose the character, name, regional hex, optional settlement name and monthly net income in gp. The settlement can be absent from the map. Income starts at the next campaign month end. The grant charges no purchase price. The player can see proceeds in Wallet, collect locally for free or send a chosen amount to the purse or an eligible owned treasury for 10%.

See the local desktop and phone checks in the parent workspace at `outputs/14.9/index.html`. The full illustrated review follows the first interface pass.

### Future regional editing

Let the DM draw roads and rivers, derive connected hexes and review how changes affect movement and navigation. Keep the current road links and river vectors until this editor is ready.

### Work orders and founding settlements · pending

- Default improvement and job crews, including prospecting, to 25 workers. Cap them at 50 and respect the available workforce. This applies to work orders, independently of staffing an operating mine.
- Require a settlement for ordinary structures. Allow standalone forts, keeps, watchtowers, shrines and dwellings. An inn outside a settlement requires a road and becomes a travel inn. Inns in settlements need no road.
- Completing a dwelling on an unclaimed site marks it for founding a settlement. Let the lord name the place and start attracting settlers. Give a dwelling in an existing settlement no additional settlement or growth effect. Resolve land permissions for unclaimed sites before implementation.

### Treasury transactions · open for 14.11

Review the territory treasury transaction screen separately with the DM. Capture both the transaction list and individual transactions on desktop and phone. Include them in the illustrated overview. Revisit how each payment, source, destination and resulting balance reads. Monthly accounts approval did not settle this design.

## Remaining sequence

| Step   | Focus                                                                                                                                  |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| 14.10  | Campaign settings and overrides                                                                                                        |
| 14.11  | Usability, consistency, accessibility and performance                                                                                  |
| Review | After the first UI pass, create a fresh illustrated overview of all systems and screens for the DM to review before writing the guide. |
| 14.12  | Player’s Guide using the reviewed interface                                                                                            |

Review each flow before replacing it. Preserve existing tools until the replacement can be reached, tested with the right permissions, and exited without losing work. See the [master roadmap](roadmap.md) for the detailed backlog and Step 15.
