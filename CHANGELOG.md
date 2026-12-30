# Version history

Changes are listed newest first. Dates show when changes were prepared in this
repository; they do not confirm a production deployment. Numbered history starts
at **v1.2.0**. Earlier work was not individually versioned.

## Version numbering

Versions follow **major.database.update**, matching the version shown in the app:

- **Major**: a large app or UI overhaul, such as `1.2.2` → `2.0.0`.
- **Database**: a database release or significant database change, such as
  `1.2.2` → `1.3.0`. This is not the count of D1 migration files.
- **Update**: bug fixes and enhancements, such as `1.2.1` → `1.2.2`.

`package.json` is the version source for the UI. The top-level version and root
package version in `package-lock.json` must match it. Documentation-only changes
can be recorded under **Unreleased** without changing the displayed app version.

## v2.0.3 — 2026-12-30

Prepared for **version-2.0**. The live app is unchanged.

- Recurring wallet charges, scheduled payments, overdue labels and the earliest
  selectable payment date now follow the campaign’s Eastern calendar. Payments
  due tomorrow stay scheduled through the evening, including clock changes.
- Signed-in reads send the session in the Authorization header. The Worker
  rejects session tokens in URLs and accepts the header from allowed origins.
- Treasury access lists and land control snapshots preserve nested arrays when
  SQLite returns JSON as text. The historical migration test now includes the
  missing paused holdings view. Inbox and map tests reflect current behavior.
- Updated Vite, Wrangler, Miniflare, Worker types and their locked dependencies.
- The travel visibility test starts at 8 a.m. Eastern so the route finishes
  during travel hours regardless of when the test runs.
- Removed two unused scouting calls and formatted the integration helpers.

Release the UI and Worker together. Older clients sending sessions in URLs
must reload. No database migration, import or campaign reset is required.

Local validation passed with 556 frontend tests, 744 Worker tests and 30
backup tests. Both type checks, formatting, the build and the startup size
check passed. Player and DM reads succeeded on a disposable local Worker
and URL tokens were rejected. npm audit reported zero vulnerabilities.

## v2.0.2 — 2026-12-27

Prepared for review on **version-2.0**. The live app is unchanged.

- **Recruit Fighting Men** and settlement recruiters use a Soldier type dropdown for every choice roll. Missile troops, footmen, horsemen and specialists or leaders have separate lists. Weapon choices and wages follow the selected type. Captains and lieutenants still require an agreed wage. Return to an open offer on the same day without rerolling.
- Pay once for equipment from the holding’s own treasury, or choose the wallet while present. Treasury purchases appear under **Expenses → Recruit equipment**. Station personnel in Hirelings for monthly payroll. The Worker checks location, ownership, type, kit and balance before charging.

- **Trade history** now holds canceled, declined and expired deals in Food and trade and the county market. Current agreements and pending proposals appear separately. Funded shipments keep their existing delivery terms. This is a UI change with no database migration.

- **Monthly accounts** opens each statement with Income and Expenses collapsed. Expand either total to see its breakdown. The manor now receives 10% of local cotton and wool textile sales automatically at month end. Production after rent and local demand limit sales. Each line shows the provisioner’s prices for finished clothing, gross sales and the manor’s share. Raw goods and exports keep their separate delivery payments. The holding record shows the current statement and a **Statement archive** button for players and DMs. Editing a stockpile percentage keeps the store columns in place on desktop and mobile. The UI and Worker use existing records without a migration.

- **Food** shows how many residents have food available, with local harvest, imports and reserves listed separately. New shortfall orders add 10% for the hex food reserve over twelve monthly closes. Transport is paid once on the combined quantity. Existing purchases keep their terms. Meat from pasture is worth 2 cp per unit.
- **Rent and stores** shows the manor’s stock, stockpile percentage, sale percentage and current sales for each farm commodity. Completed sales appear in income. Residents’ food and commercial goods remain separate.
- **Monthly accounts** separates settlement rent, coin substitutions, mine income, manor sales and residents’ textile shares. Expenses include the church tithe and the annual transport charge in the month paid. Players and DMs can open archived statements. **Overview** now has the church tithe control. Removed the territory Missions panel and its custom orders form.

- **Wallet** now offers **Transfer to treasury** for active holdings where the character can deposit. The courier takes 10% of the amount sent, rounded up to a copper. Players see the fee and net credit before confirming. PC transfers remain free.
- **Holding record → Food** now lets players pay for a saved offer or order a shortfall directly. An underfunded order shows both the treasury gap and the amount to send from Wallet to cover it. Updated the player guide.
- Release the UI and Worker together. The existing ledgers and saved offers remain valid. No migration or data import is needed.
- Checked the build, app and Worker types, treasury and wallet payments, location checks, monthly accounts, trade and recruitment. Disposable browser campaigns covered all four choice rolls, statement expenses, trade history, settlement hiring and backup recovery.

## v2.0.1 — 2026-12-27

Prepared for separate review on the **Version 2.0** branch. No production deployment.

- **New event** starts an active chat for the chosen character from DM Home or Events. The DM can grant land or a custom business in the conversation. Existing notices stay in their original history.
- Use **Grant land** at the top of World. The holding record now puts activation, treasury and land counts first, with separate sections for orders and accounts.
- **Make up shortfall** orders food from nearby farms and markets in one step. Residents buy the food and the treasury pays 5 sp per 1,000 units delivered. Fields on a granted hex count toward farm output without disclosing undiscovered sites.
- Farms pay any gap between the standard harvest share and the rent target in silver. Lowering the share still grants relief. **Rent, stores and accounts** shows the harvest, the goods received and the monthly income breakdown.
- Cotton is valued at 10 sp per pound and wool at 6.5 sp. Delivering resident cotton or wool sales credits 10% of the net proceeds to the holding treasury. Sales of the lord’s goods still pay the full net price. The player guide covers food orders, trade and rent.
- Release the UI and Worker together. No new database migration or map import is required for this patch. Closed accounts and completed transactions retain their original amounts.
- Checked the production build, formatting, rent and market calculations, monthly treasury deposits and textile delivery receipts. Disposable browser campaigns covered DM chat and reply, map grants, the holding record at desktop and phone widths, and food payment.

## v2.0.0 — 2026-12-27

Prepared for separate review as **Version 2.0**. No production deployment or campaign migration has taken place.

- On DM Home, open **Active Events** for the chat window, or select a conversation, adventure or event to go straight to it. The main Events tab keeps the campaign navigation visible.
- DMs can grant an unclaimed regional hex from its world map card or local map, with a review step for the recipient and holding name. Existing holdings open their records instead.
- The new campaign interface brings the world atlas, travel, settlements, characters, money, parties, land management, correspondence and adventures together. The sections below cover the changes since 1.7.0.
- Open **Account → Player’s Guide** to search by task. The [web edition](docs/Players-Guide.md) and [illustrated PDF](public/Players-Guide.pdf) can be shared separately.
- Fresh campaigns start with Eordeweard and Damocles. The optional local seed omits legacy subhex examples. Detailed maps come from the importer or editor. Existing campaign data is never cleared by this change.
- The world and local maps show a class-specific rider or wagon driver when attached. Walking and leading a horse retain the original character. Voyages and owned vessels use a sailing ship. [Preview the animated markers](docs/Travel-sprites.gif). All four use the same animation timing and respect reduced motion.
- Local checks covered the fresh atlas before and after setup, player help on phone and desktop, the 16-page PDF, UI and Worker types, the production build, and travel tests with disposable accounts. DM Home tests opened a saved event, replied to a live chat and checked that the player received the reply. The direct grant test verified ownership of 61 subhexes and duplicate protection.
- A future rollout needs a compatible UI and Worker together, a verified backup, and the outstanding D1 migrations through 0097. A 1.7.0 database current through 0014 needs 0015 onward. Rehearse migration separately before connecting any campaign. This branch uses local configuration and synthetic test accounts only.

### 14.9 · DM Home and administration (local development)

- **Dungeon scouting.** World surveys and successful linked territory patrols that find a dungeon now wait in DM Home → Needs your decision. Scouts return to duty immediately. The DM can withhold each dungeon, show only ruins, reveal its name and symbol, or close the report without sharing anything. The review uses the published map at search time. Ordinary scouting and earlier discoveries are unchanged. Update the local UI and Worker together. No migration or workbook reimport is required.
- **Local maps and Inhabitants.** DMs can inspect, edit and reveal individual sites in a shared subhex. Each location type has its own map symbol. The workbook distinguishes druid circles, monster communities and nests from dungeons. It links counts and reactions to named groups, keeps monster populations out of taxes and separates private dungeon contents and wildlife from information scouts can learn.
- **Workbook guidance.** Download Campaign Bot instructions beside the template. The preview lists farmed subhexes and the starting split of 60% cereal, 10% cotton and 30% pasture. Existing plans are preserved.
- **Inhabitants import.** The preview reports site links and population count conflicts together. It identifies named settlements missing a type and shows the conflicting counts for each affected subhex.
- **DM Home.** Review active events first, with private notes beside New event. Browse settlements from the scrolling directory. Open a populated hex in World to reveal discoveries or inspect holdings. Administration groups the campaign name, players, characters and campaign log. The log includes resolved events, ended chats and correspondence within the viewer’s permissions.
- **World.** Select a regional hex to open its actions over the map. Explore hex indicates when the DM has yet to finalize the local map. Visiting a printed settlement works independently. Select a destination to check party, ride, hitch a wagon and choose meals before previewing the route. Click the outlined date to open the calendar.
- **Services.** New printed directories use the public preset while saved lists stay intact. A coastal town shows a fishing harbor and a coastal city shows a walled port. Custom images take priority. Services retain their own banners, proprietor chat and a way back. A temple or residence combines audience and Talk. Each smith only repairs appropriate gear. Select several items and quantities in a single shop for one confirmation, with separate ledger entries.
- **Mounts & vehicles.** Open it on the character sheet (Mounts on a narrow phone). Collect a local boarded mount, equip tack, check load, park, ride, lead or hitch. Select Move coins & gear under fitted saddlebags, a wagon or a ship and choose Load or Unload. Unload coins before removing the bag. Retrieve remote cargo at its location. A ship uses the wagon cargo limit of 15,000 cn pending vessel-specific limits.
- **Docks.** Public coastal ports get nearby scheduled departures. Negotiate with the dockmaster and record the crew as a new Hirelings entry. The crew must be active for a voyage. Follow the ship on the regional map, go ashore at a stop or send the crew to a connected port. See [water travel](architecture/water-travel.md).
- **Finances and land.** The purse shows illustrated coins and weight. Search or filter to populate the land register. Population and workforce shows known names alongside coordinates. Open Income or Expenses on the monthly statement to see sources, with arrears separate from current expenses. The holding record retains its food forecast with shorter explanations.

- **Settlement entrances.** Select the PC’s current regional hex to see a separate Visit banner for each open, known settlement. Choose a banner for that settlement’s services. The X returns to the list and Leave returns to World. Hidden and unpublished places stay private.
- **NPCs at services.** Use [Hex and Service](docs/NPC-sheet-setup.md) to match a proprietor to a saved shop. Settlement or the exact shop name can resolve duplicates. DM Home shows candidates under Panorama & services. A manual link or profile takes priority. New conversations retain their speaker, and the DM can see the synced bio and tendencies in Events. Inbox → NPCs includes a six-tab fictional sample.
- **DM desk.** Active Events opens conversations, events and adventures. Needs your decision lists pending reviews and requests, including hex details. Administration holds character search. Routine sheet approvals stay quiet. Corrections notify the player. Edit place opens the Inhabitants importer for that hex and preserves existing private fields.
- **Character sheet and chat.** Add a portrait, adjust HP, equip items from the shop or inventory and move gear to a mount or vehicle. Worn armor updates AC. Buy helmets separately. Open the collapsible sheet and roll quick or custom dice during conversations. Events keeps main navigation visible.
- **Travel.** Select nearby PCs to invite them, or bring a whole troop group at its recorded strength. Resize groups in Hirelings. Attach and ride from the sheet or the destination box. The rider, gear, coins and loaded saddlebags affect speed. Fitted saddles and bridles add no load. Catalogue items without a listed weight default to zero. Each service and settlement has its own Leave action.
- **Available Purse.** Pay with personal coins first, followed by attached transport and owned ships in the same regional hex. Weight stays with the coins. Find another PC by name when sending coins.
- **Businesses.** In Events, open Business accounts → Manage earnings → Grant business. Choose the character, name, regional hex, optional settlement name and monthly net income in gp. The settlement can be absent from the map. Income starts at the next campaign month end. The grant charges no purchase price. The player can see proceeds in Wallet, collect locally for free or send a chosen amount to the purse or an eligible owned treasury for 10%.

Requires matching UI, worker and local migrations 0094–0097 for review notices, troop locations, custom businesses and private proprietor links. Local sync uses sample data only. Existing deeds, balances and income history carry forward. Fresh local seeds include coastal schedules and public services. Preserve existing custom directories and routes. No production release.

### 14.8 · Inbox, Events and adventures

- Split Inbox into Letters, Reports, Diplomacy and Sent. Count letters on the envelope and mark a selected message read without resolving a decision. Keep the original NPC identity on a reply and show the previous message. Courier journeys remain visible under Sent.
- Keep the Inbox tabs visible in Diplomacy. Choose on map, Dispatch an envoy and Trade open beside the list on desktop and slide into view on phones.
- Open conversations and active DM events together. Keep ended encounters in each participant’s list until they read the ending. Place the viewer’s messages on the right and retain separate dice controls.
- Request a solo adventure or propose the whole party as its leader. The DM reviews the opening before committing anyone. Keep existing adventures, old drafts, awards, property grants and manual character changes.

### 14.7 · Hirelings, forces and diplomacy

- Find a retainer or fighting force in a searchable roster. See assignments, full squads available, equipment, wages and stationing. Keep loyalty checks private to the DM.
- Contact the chosen authority from World. Generic local letters go to the DM. Start an envoy draft from World, Hirelings or Diplomacy and follow one mission through the return journey.
- Use one Inbox list for factions, missions and agreements. Keep negotiation freeform, save agreements with separate readership and find closed records in Sent.
- Local UI, shared types and Worker updated together. New envoy records include departure time. Existing agreements, missions and wages carry forward. No migration or version change. App and Worker checks, disposable browser flows and backup recovery covered the changes.

### 14.6 · Territories, land orders and economy

- Open a mapped holding from its card, switch holdings, rename an active holding and issue orders by selecting land. The desktop order panel sits beside the map. On phones, collapse the panel to see more land without losing the draft.
- New field, pasture, orchard, clearing and logging orders use the remaining eligible ground. Existing partial plots retain their acreage. Buildings can share a farm without reducing its yield.
- Find projects on Land. Review people, food, rent, stores and monthly accounts in the holding. Manage agreements in Inbox → Diplomacy → Trade and station personnel in Hirelings.
- Updated the local client, shared rules and Worker together. Existing holdings, balances, time locks and setup holds carry forward. No migration or version change.

### 14.5 · Wallet, banking and transactions

- Wallet shows carried coins, weight and recent transactions. Add funds and Record expense remain available for table play. Transfer to other PC sends exact coins between carried purses for free at any distance. Equipment purchases live at merchants.
- Visit a moneychanger to manage personal stashes and move funds between the purse and authorized local treasuries. Account transfers use the configured fee, initially 4% of the coins sent. The preview shows both resulting balances. Personal storage and bank deposits remain separate.
- Open a transaction to see its details or correct manual income and expenses. Removing or editing a manual entry preserves the original and records the correction. Transfers and automatic charges are read-only.
- Updated the local client and Worker together. No database migration, import, deployment or version change. Verified with app and database tests, phone and desktop browser checks and a moneychanger backup and restore.

### 14.4 · Characters, equipment and Journal

- Open the active character’s name to see Overview, Equipment, Combat and Training. Change current HP by tapping it. See the DM review state, carried purse, class abilities and shortcuts to Wallet, Hirelings and Journal.
- Manage equipment from the inventory list. See how carried coins, gear and armor affect movement. Older weekly ration packs can be unpacked into daily uses without changing the load or buying anything.
- Open the THAC0 row for the attack chart, Weapon for armor comparisons and Conditions for effects. View saving throw targets and expand their modifiers.
- Resume an unfinished Journal entry or edit after closing it or switching screens in the same session. Saving still uses the existing offline queue. The calendar and sheet show the return date for a character ahead of campaign time.
- Local interface changes only. No migration, import, deployment or version change.

### 14.3 · World, exploration, services and travel

World opens on the regional map. Visit a settlement from the current hex and
request details of the surrounding land independently. Settlement and service
banners work on phones and desktop. DM map tools follow the selected location
and include exploration requests and discovery review for nearby characters.

Choose a destination to plan routes, companions, meals and transport together.
The solo traveller or leader can end a land journey at its current location.
Existing voyages still run to port. Local migration 0093 adds exploration
requests and early journey records to the synthetic database and backup.
Existing route history, map drafts and service lists are preserved.

Verified the local build, type checks, formatting, 533 app tests and 128
targeted database tests. Browser checks covered desktop and phone layouts,
party travel, settlement access, purchases, banking, teleportation,
map editing, a 131-night journey and database recovery.

### 14.2 · Shared visual design, controls and navigation

Replaced the sidebar with desktop tabs and a compact bottom bar. Players can
open World from a character card, open the sheet from their character’s name
and return to the same map. Wallet and Inbox sit together. Events opens the
existing chats and shows unread replies. Shared controls, headings, keyboard
focus and page colors follow the reviewed design.

Separated DM Home from Administration. Private notes are beside New event.
The campaign name is editable in Administration. Switching accounts clears
the prior sheet and ignores stale roster responses. This local interface
change requires no migration or data import.

Checked both roles at widths from 320 to 1,440 pixels. The 533 unit tests,
core browser integration run, role switching, World recovery, type checks,
formatting, production build and startup budget passed. The map check now
verifies the selected PC and all 61 subhexes at the initial fitted zoom.

### 14.1 · Design audit and navigation review

Recorded [feedback on pages 63–74](docs/step-14.md#pages-6374) and prepared
desktop and phone mockups for the services list, shop banners, stock
purchases, DM commissions and monthly results. All 74 pages have been
reviewed. No application or data changes.

Recorded approval of the revised screens for pages 44–62. Prepared a
bookmarked copy of the remaining examples, pages 63–74, for review.

Recorded approval of the previous screen studies and documented
[pages 44–62](docs/step-14.md#pages-4462). Prepared phone and desktop
mockups of player adventure requests, active conversations, NPC replies,
diplomatic history, players, the campaign log and map-based DM controls.
The review continues at page 63. No app or data changes.

Recorded [pages 27–43](docs/step-14.md#pages-2743) and prepared separate phone
and desktop studies for service banners, map orders, accounts, land, chats,
Inbox and DM Home.

Recorded the approved screen revisions and the phone settlement banner in
the [design review](docs/step-14.md). The page 16 mockup keeps shops available
while the player requests local details for exploration.

Updated the [review notes](docs/step-14.md) through page 26. The design uses
the same six primary destinations on phones and desktop. End journey replaces
Pause and Resume and leaves the PC in the current hex. Recorded map actions,
Wallet and Inbox changes, the pending Hirelings review and holding cards.
Documentation only. No application, database or interactive prototype changes.

Recorded the first twelve pages of feedback and added revised design pictures.
Desktop navigation runs across the top. The Wallet proposal pairs a shortcut
beside Inbox with links from character sheets, journeys and treasuries.
The [review notes](docs/step-14.md) also cover selection, travel, holding
names and DM controls. This design review leaves the app and data unchanged.

Compared the existing player and DM workflows on desktop and phone. Added
[layout proposals and an audit](docs/step-14.md) for review. Recorded the four
player phone destinations and the split between Events, Letters and Reports.
The Player’s Guide follows the interface overhaul. No runtime, schema or
campaign data changes.

### 13.10 · Adventure integration and recovery

- Check the original save when an adventure confirmation goes missing. A confirmed reply or roll keeps its original result. When another public turn arrives first, keep the draft and prompt the sender to read the latest message.
- Local migration 0092 speeds up long conversations by looking up each reader’s latest visible message directly. Existing transcripts, private messages, dice and XP stay in place.
- Check restored awards, return choices and Eastern release times. Added a 10,000-message comparison, interrupted browser saves, concurrent replies, ownership and end-of-adventure rollback tests.

### 13.9 · Adventure conclusion and awards

- End an adventure from its DM card. Review the date, elapsed days, optional ending, party treasure and each PC’s XP before confirming.
- Apply equal whole XP shares to the original party once. The whole party sees the result and can keep talking in the same chat to divide coins and items manually.
- Let players stay put or choose a return in Damocles for each PC. Future endings keep orders locked until the campaign catches up.
- Local migrations 0090 and 0091 preserve endings, XP references and individual return decisions. Backup checks cover the new records and older schemas.

### 13.8 · Referee tools

- See outstanding leader replies, pending rolls and rolls to review on each active adventure card. Use **Speak as NPC** from the existing chat menu or narrate normally. Both the DM and authorized assistant can keep replying throughout the adventure.
- Save author-only working notes independently of the conversation. Existing preparation and message notes remain intact. Players and the assistant receive no working notes.
- Local UI, worker, assistant API and backup checks updated. Migration 0089 adds optional NPC names and versioned private notes. Older messages retain their original attribution.

### 13.7 · Character reference

- Open a participant’s sheet beside the adventure or in a phone drawer. On mobile, tap the character’s name and class to open the full sheet. Pull down on the plain handle above the name to return to chat. Messages, rolls and pending requests stay in place.
- Players can tap the lightly outlined HP button on their regular sheet or during play. The edit changes only current HP through the existing sheet save. Dice stay independent. The DM’s adventure reference stays read-only.
- Local UI update using the existing sheet records and permissions. No migration or import is required.

### 13.6 · Combat in adventure chat

- Tap a die or enter a roll in the small **custom roll** field. The chat box always sends text. DM rolls start private and can be shared.
- Moved **End adventure** to the DM’s **In play** card with an inline confirmation.
- Run combat through the conversation and existing character sheets. Calling for an attack needs only a message. Players track their own HP.

### 13.5 · Adventure dice

- Players can roll for the party or answer a roll request above the conversation. Referees can roll for a PC, share a result or keep a roll private.
- The first answer settles a request. Advancing the scene closes unused requests. Rolls leave the leader’s response clock and unsent messages intact.
- Local migration `0088_adventure_dice.sql` preserves results in the transcript. Added assistant support and checks for privacy, retries and recovery.

### 13.4 · Scenes and responses

- Opening questions start a 24-hour clock for the adventure leader. Everyone can speak. The referee judges the conversation without marking answers.
- The DM or authorized assistant can advance after the leader speaks or 24 hours pass. DM Home flags silent leaders. Choose an acting leader if the travel leader stays behind.
- Local migrations `0086_adventure_turns.sql` and `0087_adventure_leaders.sql` preserve earlier chats and save an independent adventure leader. Added deadline, privacy, retry, assistant and recovery checks.

### 13.3 · Adventure conversation

- Players can describe speech and actions together in one message. Check Private to write to the referee. The DM can answer privately or narrate to everyone. Separate drafts prevent private text from carrying into a party message.
- Local migration `0085_adventure_conversation.sql` keeps earlier transcripts and tracks which messages reach each player. The assistant’s reply to a private turn stays private.
- Added checks for per-player badges, history, paging, stale sends, draft isolation, assistant replies and recovery from backup.

### 13.2 · Adventure party integration

- Choose an existing travel party, a subset or one PC when opening a scene. The DM reviews participants and can resolve individual conflicts before starting the group together.
- Each adventure keeps one conversation and a fixed roster. Players can speak and consult sheets as their own participating characters. Ending the adventure releases the group and keeps the ending available to each player until read.
- Local migration `0084_adventure_parties.sql` preserves earlier solo adventures. Added party membership, concurrent opening, player privacy, mobile and restore checks.

### 13.1 · DM setup and opening scene

- Added private adventure drafts and a preview for one player character. The DM can start from DM Home, a character search result, a regional hex, a conversation or an encounter. The player responds directly in Active chats.
- The DM and player can read the character sheet without losing a draft reply. An authorized assistant can narrate in the conversation. Only the preparing DM sees the location, cue and private notes.
- Added local migration `0083_adventures.sql`. An adventure reserves the PC until the DM ends it. The player can read the conclusion before the transcript moves to history. Party selection and awards are scheduled separately.

### 13 · Play-by-post adventures (plan)

- Recorded 1d6 initiative per side each round. The higher roll wins. On a tie, lower Weapon Speed Factor strikes first and equal factors give simultaneous attacks.
- Added standing combat instructions to the plan. Players can declare a repeated attack in chat and have the DM roll for them across rounds without a new reply deadline each round.

- Revised the [Step 13 plan](docs/step-13.md) so the DM can open an adventure directly from ordinary play for a solo PC or existing travel party. Removed the separate application and approval flow. Maps and handouts stay at the table. Documentation only.

### 12 · Factions and diplomacy (local)

- Added factions, ranks, representative authority, personal audiences and retainer missions. DM Home shows requests when the envoy arrives. Active chats accept DM and authorized assistant replies.
- The DM can save existing agreements or link negotiated terms to a conversation, characters, factions, NPCs and holdings. Reader access is separate. Standings, money, ownership and economic rules remain under manual control.
- Added migration `0082_diplomacy.sql`, backup checks and a disposable browser test covering agreement visibility, verified assistant replies and restoration. See [Step 12](docs/step-12.md). Local work only.

### 11 · Hidden loyalty and conduct (local)

- Added optional private loyalty and morale checks to DM Home, decisions and Hirelings. A DM can consult a reference, roll d100, or keep a private base, service date and note. Checks never notify players or change orders, pay, alignment or scouting.
- Added a read-only lookup for the authorizing DM’s verified personal assistant. Grouped administrative history queries to keep history available as the number of sources grows.
- Updated the local UI and Worker together on schema 0081. Existing rosters need no migration. Verified the DM and player views, mobile layout, saved record recovery, access and assistant isolation in a disposable campaign. No deployment.

### 10.14 · Economy oversight, integration, recovery and performance (local)

- **DM Home → Administration → Economy overview** puts problems first, searches player holdings and opens the existing holding controls. It flags missing links, delayed updates, unpaid bills, food shortages, stopped mine payroll and outstanding trade or material issues.
- Each active player holding sends one dated **Monthly report** per close to the owning character’s Inbox. The latest summary is also available in the holding record. It distinguishes posted net income from other ledger activity and explains zero dues when the class and level do not qualify. The server queues each report with its month-end records and retries delivery independently. NPC management and months on hold stay outside the process.
- The matching local Worker and UI use the existing 0081 schema. No migration, reset or retrospective mail for already closed months. No live campaign changes.
- Verified the client and Worker suites during development, then 176 Step 10 Worker tests and 40 focused client and shared tests after refinements. Passed 27 backup checks, five local safety checks, both TypeScript checks, formatting, build and startup budget. Browser checks covered phone and desktop access, Inbox reports, search and opening the controls. A fresh restore of 146 tables preserved balances and four reports after replay. The local 60-holding sample took 22–23 ms per 20-row page.

### 10.13 · Custom order conversations (local)

- **Request other work** now opens one conversation per new player order. The order, **Active chats** and the DM’s **Needs your decision** entry all lead to the same proposal and replies. Either side can close and reopen a pending discussion.
- A written ruling from the DM or authorized assistant finishes the order. The player records any costs or character changes manually. The chat keeps the terms without sending duplicate Inbox messages. Private DM notes stay with their author.
- Apply `0081_order_chats.sql` with the matching Worker and UI. It adds order discussions and read markers and indexes previous chats for shared pagination. Older projects keep their existing workflow. No live campaign was changed.
- Verified 517 client and shared tests, 682 Worker tests, 27 backup checks, five local safety checks, both TypeScript checks, formatting, the build and the startup budget. Browser checks covered the order, Active chats, history, DM decisions, private notes and recovery across 146 tables. The assistant used a simulated local connection.

### 10.12i · Shop inventories by trade (local)

- Provisioners carry travel essentials and ranged equipment. Missing trades add basic gear or grain. Stables sell mounts, tack, wagons and grain and appear in new villages, towns and cities. Purchases never deplete inventory.
- Buy religious goods at temples and send priced cleric requests in chat. Levels 5–7 require a city. Thieves can buy tools and send custom orders to their guild for a DM ruling.
- Compare each shop with its local default in the editor or the assistant stock tool. Explicit shop lists and existing services stay intact. Update the UI and Worker together. No database migration is required.
- Verified 517 client and shared tests, 679 Worker tests, both TypeScript checks, formatting, the build and the startup budget. Disposable browser tests covered shop edits, checkout, resale, city and town spell menus, transport, phone layouts and backup recovery across 143 tables.

### 10.12h · Guildhalls, libraries and noble audiences (local)

- Send a custom order to a guild, ask a librarian for information or request an audience. The DM gets the request with its location in Needs your decision. Deliver message opens an ordinary letter to a known NPC.
- Quote library research in chat. The PC can decline or accept while at the library. Acceptance charges the carried purse once and commits the PC for the agreed days. Travel resumes on time and the DM receives a reminder to send the result in chat.
- New town and city presets include guildhalls. Cities gain libraries. Cities, keeps and castles gain noble residences. Saved lists stay intact. Update UI and Worker together. Existing chat, record and ledger tables need no migration.
- Verified 513 UI and shared tests, 677 Worker tests, both TypeScript checks, formatting, the client build and the startup budget. Browser checks covered the new requests, existing settlement and temple actions, phone layouts and a restored research stay across all 143 tables in a disposable local campaign.

### 10.12g · Docks and paid water travel (local)

- Buy passage at a scheduled port or in World → Water travel. Choose each PC's berth, propose shares in silver and approve contributions from carried purses. Confirming boarding pays for the group and reserves the seats together. Meals are included.
- Mark open sea and dangerous waters on the route. Each fare covers the scheduled sailing dates. Weather changes the arrival time without changing the ticket price. Add Docks to a settlement for charter negotiations in chat.
- Update the UI and Worker together. No migration is required. Existing bookings keep their original terms. PC-owned vessels remain fare-free. Verified the mobile purchase and restored purse and voyage in a disposable campaign.

### 10.12f · Moneychangers (local)

- Visit a town or city to change currency, deposit coins for free or withdraw from any counter in that settlement. Review the exact coins, balance and carried weight change before confirming. The DM can change the 4% fee on exchanges and withdrawals.
- Keep personal and local treasury deposits separate. Coin storage lists balances alongside the existing personal stash controls. Published, named towns and cities can offer a counter before you register the symbol. Explicit closures and audience limits still apply.
- Uses existing local accounts, settings and transaction receipts. No migration or change to saved service lists. Tested the mobile transaction flow and recovery in a disposable campaign.

### 10.12e · Recruitment and training (local)

- Visit a settlement recruiter for a daily troop offer, equip a new force from the carried purse, hire a fixed-rate specialist or negotiate for henchmen. Hirelings refreshes after a hire. Wages follow existing holding assignments.
- Request training at a settlement or from Manage XP. The existing approval screen includes the public trainer and settlement when requested there. Fees and deadlines still come from the DM.
- Update the local UI and Worker together. Saved services and territory offers stay intact. No migration is required. The client loads workbook parsing and draft reconciliation on demand.

### 10.12d · Temple services and magical delivery (local)

- Visit a temple to buy a wound spell, donate, request an audience or talk. New town, city and castle presets include a temple. Saved service lists stay intact. Each temple starts with Cure Light Wounds. The DM can change its spell list under Panorama & services. Heal and special care go to chat.
- Spell fees, HP changes and receipts commit together. Donations appear in Wallet and in the DM's Temple donations list under Settlements & places.
- Send an instant NPC letter from Magical services or Inbox for 10 gp by default. The DM can change the rate under Inbox → NPCs → Courier prices. Local migration `0080_magical_postage.sql` preserves existing letters and receipts, including free deliveries. Use a verified local backup before upgrading. Update the local database, Worker and UI together.

### Teleportation circles (local)

- Travel instantly between the 40 named regional settlements, including keeps and castles. One to six PCs cost 1,000 gp in total. Seven to twelve cost 2,000 gp. Larger parties must split.
- The leader chooses travelers and proposes shares. Paying companions approve their own shares. Departure checks everyone at the same settlement, collects the fare and moves the travelers together. Mounts, wagons and their cargo stay there. Assigned squads are released.
- Existing party, visit and wallet records support this feature without a migration. Added a two-player browser test for split fares, approval, departure and recovery.

### 10.12c · Equipment resale, repairs and smith commissions (local)

- Sell ordinary carried equipment to a provisioner, blacksmith, armorer or weaponsmith that stocks it. Review the quantity, payout and resulting purse and load before confirming. The DM can change the default 50% rate in Settlements & places.
- Ask a smith to repair an item or make something new. Review the draft in proprietor chat before sending it. Players and the DM settle the terms manually.
- Sales use existing gear history, purse entries and receipts. Backup verification checks the sale against both records. No new migration or change to shop inventories.

### 10.12b · Stables, mounts and animal upkeep (local)

- Buy and board individual horses and ponies at stables. Prepay at the daily rate and settle extra days from Mounts & wagons anywhere in the original regional hex. Ordinary parking remains free.
- New land trips charge for animal feed at inns or use carried, packed or wagon grain. Check grain in route previews. Share feed or cover a stable fee through a separate 48-hour party request. Hungry animals require rest.
- Added the supplied north and south walking frames for all seven figures on player and DM maps. Existing idle and lateral animations retain their artwork.
- Local migration 0079 adds boarding records and overnight feed receipts. Earlier journeys keep their terms.
- Saved the desktop and mobile Events character sheet designs for the Step 14.5 UI review.

### 10.12a · Inns, taverns and travel rations (local)

- Purchase rooms, board, meals and drinks at open establishments from the carried purse. Set campaign prices in Settlements & places. Start complete bedrest with a room booking or end it early in World.
- Start a rumor, carousing, employment or custom request with the tavern proprietor. The player can edit the message before sending it.
- New overland trips charge each traveler separately. One weekly pack supplies seven ration days. The party can cover a missed meal within 48 hours using coins or part of a ration pack. Unresolved hunger costs marching time.
- Local migration 0078 records hospitality and traveler assistance. Earlier journeys keep their original terms.

### 10.11 · Business ownership and special events (local)

- Negotiate through Talk. The DM can review and confirm a business or land grant in the same chat. Record the agreed price and settle it manually.
- Added separate on-site balances, editable monthly earnings, same-hex collection in Wallet and a choice about the seller's outstanding proceeds. No existing business, payment or ownership data is inferred.
- Local UI and Worker use additive D1 migration 0077. Backup verification checks the new accounts and recognizes older census and land schemas. Recorded per-viewer encounter history and chat alignment for the UI overhaul.
- Verified local migration, schema manifest, both type checks, the UI build, 637 Worker tests, 501 UI tests, 27 backup tests and the two-session settlement browser test with a disposable campaign.

### 10.10a · Commodity stores and allocation (local)

- Added [Commodity stores](docs/architecture/commodity-stores.md) to the holding income view. Lords can reserve or use rent goods and graded ore, send gifts, dispatch transfers and commit materials to projects and proprietor chats. The DM can record partial use and release the rest. Committed goods stay out of merchant sales.
- Existing unreserved farm goods become eligible for profitable sales at month end. Mine policies carry forward. Goods sent to a PC can wait for pickup or travel to a designated place. Players settle that freight themselves.
- **World → Mounts & wagons** now shows waiting goods and where animals and wagons are parked. Owners can retrieve them within a regional hex. Setting a horse to **Self** selects riding or driving with a draft horse and wagon. Changing transport refreshes route estimates.
- Uses existing inventory, travel, settings, shipment and holding records. No migration or reimport is required. Existing unlocated mounts begin with their character. These changes are local only.
- Verified locally with TypeScript, Prettier, the production build and all 501 UI tests. The full Worker run passed 631 of 632 tests. One correspondence test exceeded five seconds and passed with the rest of its group on a longer timeout. All 12 focused stores and transport checks passed, along with the browser test for parking, riding, driving, cargo and backup recovery.

### 10.10 · Mine income and expenses (local)

- Added **Ore reserve** to each mine in Monthly accounts. Lords can keep a fixed weight, enter a project requirement at 100% quality or stockpile everything for each metal and grade. Only excess ore goes to market. Existing mines keep their sales behavior until the lord opts in. No migration is required.
- Added a 10% merchant commission for guarded long-haul ore caravans. The DM can adjust it under Mine production and prices. Only profitable shipments beyond 162 miles incur the fee. Monthly accounts show commission separately from freight. Existing settings inherit the default, and posted or reserved sales retain their terms. No migration is required.
- Towns and keeps now buy cold iron, adamantite and mithral alongside cities. Raised the ordinary demand per resident and the additional city guild orders. Local buyers still trade first, with optional long-haul sales for remaining ore. Existing mine prices, wages, stored ore and closed statements are unchanged. No migration is required.
- Mines serve buyers within six traveled hexes first. Lords can switch off long-haul surplus sales per mine in Monthly accounts. The DM can try either setting in the mine forecast. Existing mines default to selling surplus. Saved statements and existing reservations stay intact.
- Travelers and carriers can use ordinary river crossings. Known bridges still appear on routes. The route from M4 via L3, K2, J2, J3 and J4 to I5 is six moves. New route calculations can also find shorter paths. No database migration is needed.
- Updated the mineral d12 for new discoveries. Iron occupies 1–4, cold iron takes 9, and platinum takes 12. Existing veins and the independent quality roll are unchanged.
- The Damocles and Beryll mints now buy all four coin metals. Copper mines can still sell to counties and dwarven guilds. The DM can price platinum and record veins manually. Existing seven-metal settings gain a default platinum rate when read. Posted accounts are unchanged.
- Ore freight rises by 10% of the carrier rate per additional 27 miles beyond 162 miles. Monthly accounts show mileage and the included surcharge. Mine forecasts, competition and actual sales use the same rate. Food, other trade and character travel are unchanged. No migration is required.
- Mines now compete for monthly orders across active player holdings. Buyers favor cheaper freight and reassign unused shares. Hired dwarven engineers unlock additional city guild contracts for copper, iron and magical metals. The forecast and month-end accounts use the same sales rules. Existing monthly totals and closed statements are preserved. No migration is required.
- Raised the default copper price to 40 cp per pound and the annual county market to 0.6 lb per resident. Existing DM price settings still apply.

- Rebalanced gold and silver around standing purchases at the royal mints in Damocles and Beryll. Freight, open routes and transport capacity still matter. Raised magical metal prices and limited city demand to 240 lb of cold iron, 60 lb of adamantite and 36 lb of mithral per 10,000 residents each year.
- Added **Mine production and prices** to the DM holding record. Test different grades and crews against both engineers, then save monthly yields and prices across the campaign. Existing ore keeps its weight and grade, and posted statements remain intact. This uses the existing settings table with no migration. The [UI overhaul](docs/roadmap.md#145--uiux-overhaul) includes a shared World settings tab.

- Working mines require an explicit engineer hire. Standard engineers cost 150 gp per month. DM approval of a recruitment order unlocks a dwarven hire at 300 gp per month with 20% higher output. Stopping extraction releases resident miners while the engineer stays on payroll until dismissed. Monthly accounts, completed sites and local orders distinguish stopped, operating and on-hold mines. Existing crews without a hired engineer start stopped. Closed statements retain their original totals. No migration is needed.
- Added [mine operations](docs/architecture/mining.md). A survey uses the three-mile subhex, with 10% for all lowlands, 40% for hills and 80% for mountains. Preserve saved DM odds. Successful surveys roll the campaign mineral d12 and quality d100 once. The DM can record earlier discoveries or correct a vein.
- Mines start idle. Assign up to 30 available residents in Monthly accounts. The holding treasury receives automatic sales and pays wages, site costs and freight. Unsold ore stays with the mine and can sell even with no crew. Limited rare metal markets operate in cities. Transfer releases the crew and preserves the vein and stock.
- Updated the local UI and Worker together. Existing holdings need no migration or reset. Older ungraded mines wait for DM input. Checked the UI, account settlement, retries, frozen holdings and conquest with synthetic data.

### 10.9 · Taxes, rent and upkeep (local)

- Added [monthly accounts](docs/architecture/holding-accounts.md) with real silver receipts, a dated statement, treasury costs and unpaid balances for the lord and DM. Existing holdings start prospectively. Active months close once and on-hold territories remain frozen.
- The DM can value the ruling manor or keep from the local map. Upkeep is 1% per month. Lords can station hirelings and forces and add recurring bills. Wages follow roster terms and exemptions. Trade and Wallet schedules remain separate.
- Applied the church tithe before reserving sales and storing rent goods. A missed harvest can recover the last dated basket once. Updated the local client, Worker and scheduler without a new migration or deployment.
- Verified 596 Worker tests, 68 related client tests, both type checks, the build, formatting and the startup budget. Tested seat valuation, recurring bills, mobile layout and backup recovery in the isolated browser run. Checked Rowan’s M4 and I2 records locally without issuing orders or changing balances.

### 10.8f · Food shortages and settlement growth (local)

- Connected [monthly food and population](docs/architecture/harvest-forecasts.md#108f--month-end-food-and-population) to reserves and actual deliveries. Last month’s result shows food gaps, departures, growth and treasury spending. Stored food can prevent losses. A dependable surplus is required for growth.
- Added a separate confirmation for paid **Attract settlers** orders. Old previews remain free. Insufficient food or treasury funds skip the payment and preserve the remaining term. Owners can stop early.
- Updated the local client, Worker and scheduler together using the existing census, household and account records. No migration or deployment. Regular silver taxes and upkeep remain planned.

### 10.8e · Treasury funding and shipment delivery (local)

- Added [shipment funding and delivery](docs/architecture/shipments.md), standing renewals, one-time merchant orders and dated food arrivals. Existing forecasts require explicit authorization. No player purse is charged.
- Added the lord’s uncommitted rent goods, sales to county buyers and food releases. Ordinary sales still pay producers. Changed terms pause renewal for an Inbox decision. The DM can interrupt, resume, return or rule on losses for undelivered cargo.
- Updated the local client, Worker and scheduler together using the existing trade, household and treasury records. No migration. Hunger departures, paid growth and regular tax postings remain off.

### 10.8d · Standing trade agreements and supply planning (local)

- Added a [supply plan](docs/architecture/supply-planning.md) to the county market. Set a reserve target, choose whether to sell surplus, take a market quote, request custom terms or negotiate directly with another holding.
- Added finite or recurring agreements, counteroffers, DM review and instant setup on paused holdings. Keep merchant offers separate until the lord accepts. Recheck agreed stock, buyer demand, travel, cargo space and dated arrivals. Show how much food remains uncovered.
- Updated the local client and Worker together. Terms use the existing land settings and command history. No database migration, treasury deductions, stock transfers, dispatches or population changes.

### 10.8c · Orchard balance and profitability (local)

- Added [orchard comparisons](docs/architecture/orchards.md) to planting orders and holding records. Compare the first, second and mature harvests with fields, including a provisional planting cost, lost sales, freight and food purchases.
- Each orchard can feed residents first, sell to buyers first or remain a cash crop. Merchants must deliver fresh fruit within three travel days. Existing orchards start mature. New plantings advance at All-Harvest and pause with the holding.
- Forecasts leave funds and stock untouched. The existing land log stores the planting year and fruit choice. No migration is required.
- Planned business negotiations through Talk, proceeds held on site and DM grants in special event chats for the later establishment work.

### 14.5 · UI design references

- Saved the [Diplomacy and Hirelings brief](design/14.5/Diplomacy-and-Hirelings/Diplomacy-and-Hirelings.md) and all four mockups for the UI overhaul.
- Saved the [DM Home and Events brief](design/14.5/DM-Home-and-Events/DM-Home-and-Events.md) and its five linked mockups for the overhaul. Review the dashboard, navigation, event actions and player views together at that stage.

- Saved the [World, Wallet and Inbox brief](design/14.5/World-Wallet-Inbox/World-Wallet-Inbox.md), nine mockups and a capital city sprite for review during the UI overhaul. The app is unchanged.

### 10.8b · Food imports and freight (local)

- Added the supplied [regional city sprites](design/Regional-cities.png) for Seameet, Everwinter, six large cities and the two 60,000-resident capital cities, Damocles and Beryll. Their zoomable artwork uses lightweight build copies of the originals.
- Set demand and daily merchant capacity for ten cities, three keeps and 27 towns. Each capital provides a finite food surplus independent of local farming. DMs can adjust any printed market from the holding record, including removing food exports while leaving other trade available. Existing harvest modifiers now apply to the net surplus. No migration is required.
- Clarified the difference between estimated county production and a settlement's actual stores. The forecast now identifies the largest supplier and route distance, shows the lord's food and freight subsidy in gold, compares it with the holding treasury and shows the risk of departures without funding. Freight rates remain unchanged.
- Added a delivery forecast under the county market on player and DM holding records. It checks the nearest market and alternate suppliers, shares daily carrying capacity across staples and shows costs, arrival dates and unresolved shortages. Added an explanation of county demand and a mature orchard comparison for holdings with a confirmed full farm.
- Uses public land routes and open waterways. Trial freight rates and the two-pound food allowance can be adjusted during playtesting. No migration, live shipments, reservations, payments or changes to population or harvests.
- Checked Rowan’s two holdings and the four city designs in the local app. After the original forecast passed both full suites, reran 39 targeted app tests and 13 Worker tests for the market and artwork changes. See [food imports and freight](docs/architecture/food-freight.md).

### 10.8a · Commodity pricing and automatic market calculations (local)

- Added a county market forecast beside rent in Manage Territory and Holding record. Owners and DMs can see annual supply, local demand, potential sales and staple gaps for ten ordinary commodities. The 40 printed Damocles capitals share the existing public land route graph. Grazing and crop production vary independently.
- Published Inhabitants data replaces regional estimates at the next Eastern month boundary. Player land stays out of NPC estimates. DMs can change county harvest conditions, close a market or restore automatic calculations, including during holding setup.
- No new migration or activation. The local Worker stores a monthly map baseline on publication and saves explicit DM changes in existing settings. Reads move no money, food or population. Existing rent, harvest, stock and retail prices remain intact.
- Checked both of Rowan’s holdings, all 40 markets and the player and DM panels at 360 and 900 pixels. The full suites passed 486 app and 539 Worker tests. See the [forecast assumptions](docs/architecture/county-markets.md).

### Bard artwork (local)

- Replaced the original six-frame bard with the supplied eight-frame strip. The bard uses the thief’s animation timing and sequence, then alternates between two front-facing poses when stationary. Map scale, positioning, travel speed and all other sprites are unchanged.
- Updated the World artwork gallery to show the current cleric and bard sheets with the same animations as the map.

### Settlement dues and cleric artwork (local)

- Each settlement now owes 20% to 90% of its assessed dues in silver according to size. The remaining value is the goods target. The holding record shows harvest shortfalls separately from the produce the lord chooses to waive. The adjustable 10% farm share, census limits and forecast-only balances remain in effect. No migration or saved setting changes.
- Clerics use the supplied eight-frame strip on player and DM maps. Both walking directions return to the front-facing idle pair. The existing atlas, timing, placement, scale and other classes are unchanged.
- Verified the animation sequences in a browser and checked rent previews at 360 and 900 pixels. Passed 476 application tests, 537 Worker tests, both TypeScript checks, formatting, the local production build and the startup size check.

### 10.7 · Rent in coin and goods (local)

- Forecast silver and goods against one monthly assessment. Players can reduce the standard 10% farm share to leave more food with residents. Silver stays fixed. The preview updates harvest quantities, the subhex breakdown, tithe and food coverage. Existing holdings start at 10%. No migration, payment, currency exchange or inventory transfer is required.
- Show active player characters together on DM maps. Find a PC by name, see who shares a location and follow travel. The roster is DM-only.
- Recorded the Step 14.5 wording decision. One food unit feeds one person for one day. Added a single-view Inbox with automatic read status to the same UI plan.
- Checked rent previews for active and paused holdings at desktop and phone widths, and followed a character through the DM’s continent, regional and local views. Passed 472 application tests, 537 Worker tests, both TypeScript checks, formatting and the production build locally.

### Wallet transfers

- Fixed duplicate transfer forms and stale balances after a wallet refresh. Confirming a payment now leaves a single receipt. Added a regression test for closing and reopening the transfer form with payment requests on screen.

### 10.6 · Raids, conquest and changes of control (local)

- Added the DM’s **Raids & control** panel in the holding record. Review damage and transfers, release captured crews, keep private reasons and send an optional Inbox message. Whole holdings allow an exact split between a former owner’s purse, the captured treasury and coins removed from play. Partial losses leave the original treasury intact.
- Added local migration `0076_changes_of_control.sql`. Existing undisputed grants begin with all 61 subhexes. New partial grants track individual cells. NPC custody preserves the holding for setup and a later grant. No existing test territory was captured.
- Added the [art gallery](map-art.html), gold grain rows, travel inn, barracks and wooden watchtower. Added supplied class sprites on the local and regional maps with directional land travel and a reduced-motion option.
- Checked the DM preview at desktop and phone widths, player artwork in M4, and synthetic raid, transfer, privacy, retry and recovery cases. The worker suite passed 535 tests locally. No remote changes.

### Trade and automatic NPC markets (design only)

- Add automatic NPC supply and demand, shared market limits, trial price bands, orchard maturation and a comparison of sales, imported food and freight to the Step 10 trade plan.
- Treat printed Damocles settlements as county capitals. Plan for trade with unrolled communities and replace provisional estimates as local maps are filled in, preserving earlier transactions.
- Plan food import costs by route distance from county capitals to player holdings. Include freight once in the delivered price.
- Add player-facing wording about county capitals as cultural, economic and political centers and the role of neighboring markets.

### Building catalogue (design only)

- Record whole-subhex land orders and settlement-based construction in Step 10 and the 14.5 UI brief. Allow standalone forts, keeps and watchtowers. Only standalone inns need a road. The playable prototype retains its current rules.

### 10.5 · Existing player holdings (local development)

- Limit holding agriculture and population simulation to player-controlled holdings. Migration 0075 starts I2, M4 and S13 in Damocles on hold when player-held. The DM can pause or activate any linked player holding in its holding record.
- Keep food forecasts visible during setup. Suspend growth, food accumulation and consumption, new land orders and timed land development. Resume without backdating the pause.
- Let the DM record completed improvements on controlled subhexes during setup without construction costs, crews, timers or completion messages. A building can share a developed farm.
- Record the later trade, settlement and property management design in Steps 10 and 14.5, including the food requirement for founding a Thorp.

### 10.5 · Food supply and settlement forecasts (local development)

- **Food** in Manage Territory and the holding record compares the current population with the next harvest, identifies the first shortage and shows how long surplus reserves can cover a loss. Open **Food details** for the calculations.
- Household food estimates carry unused supplies forward automatically. DMs can correct reserves, mark rich soil and enable persistent druidic or clerical help. Each choice adds 10% until switched off.
- Owners can preview a monthly **Attract settlers** budget, set its duration and stop it early. The forecast shows potential departures in a hungry month. These previews leave the census, trade goods, treasury and existing income rules unchanged.

### Territories · Income projections (local development)

- Manage Territory uses the holding record’s confirmed field allocations and taxable residents. Its monthly projections include fractional fields, maintain the workbook’s May–October farm share, and show domain taxes year-round. Unlinked territories keep the older allocation preview.
- The property map shows projected monthly taxes separately from the treasury balance. The player and DM holding records show the calculation. Corrected the earlier claim of automatic deposits. The projections neither create payments nor change the census.
- Verified both entry points to management, the player holding record and narrow-screen sizing in the local app. The matching UI and Worker use the existing schema. No migration, reimport or deployment.

### Inhabitants · Established farmland (local development)

- Published field markings and the Territories workbook's **Fields** column now supply eight fields per known, controlled land subhex. Existing published maps count on the next read. Repeated imports preserve crop choices and keep a single site per coordinate. Existing projects retain their actual area.
- The property map identifies established farmland and prevents repeat development. Owners can change the crop mix in **Holding record → Land capacity**. The change uses the existing schema and requires the matching local UI and Worker. No migration or deployment.
- Verified both workbook readers, discovery limits, partial fields and repeated publication. Checked the player and DM totals and the player screen for the local I2 holding.

### Inhabitants · Population by community (local development)

- Fixed first publication of maps with population counts in unvisited, unclaimed hexes. The editor creates the local grid before recording the opening census in the same transaction. A complete census without older cards now clears the warning about the default zero on a fresh holding. Drafts stay private and no migration is needed.
- Added an optional **Population** worksheet with coordinate and type dropdowns, a fictional example and a [guide for people and assistants](docs/Inhabitants-for-Grok-Bot.md). Taxable and tax-exempt residents enter the census. Hostiles, travelers and creatures remain separate. The DM can check groups by site in the map preview, editor and holding census.
- Both workbook uploads read taxable counts. Detailed rows replace matching summary figures once per subhex. Mismatches, duplicate groups and ambiguous site names require correction. Older workbooks still work. Revisions to an existing census remain subject to DM review. New groups use existing record storage. No new migration or deployment. Use the matching local UI and Worker.
- Recorded the centered hex cutout and collapsible order panel for the Step 14.5 phone design.

### World · Terrain, discoveries and holding details (local development)

- Exact visits and completed local walks reveal basic ground, including the subhexes crossed. Known terrain stays in full color with dates and sources in the detail panel. Unknown ground remains fogged and a new note preserves known terrain. Scouting and explicit discoveries still control additional details.
- Added **Reveal map area** with multiple subhexes, optional features, recipient preview and one Inbox report per character. Clarified **Review & publish** and the warning when a report has no published terrain.
- World and the property map show authorized residents and taxable residents by parcel. Prepared local M4 test data for Rowan with illustrative census, treasury, projects and capacity. These additions use the existing local schema and require the matching UI and Worker. No deployment or new migration for these changes.
- Added the [World and character play design brief](design/World-Adventures-and-Character-Play.md) and recorded direct destination previews and parcel orders for Step 14.5. Recorded the Step 10 design for whole-subhex land improvements with individual buildings. Existing project areas and progress remain unchanged.
- The local prototype exposes **Available orders** directly on controlled parcels in World and Territories. Ordering and crew changes stay beside the interactive map or below it on phones. Clearing and farming default to all available area. Existing allocations remain intact. Attached the phone territory screens, phone order flow and desktop order panel to Step 14.5 with the proposed World and Territories split.
- Verified the local map, player privacy, crew management, project recovery and bulk discovery workflow in browser checks. Frontend and Worker type checks passed.

### 10.4 · Land capacity and commodities (local development)

- The holding record now shows confirmed capacity, provisional records, completed sites and potential goods. A full subhex represents eight fields. The default mix for prepared fields is 60% cereal, 10% cotton and 30% pasture. Players can change those percentages. Dedicated pasture and orchards retain their use.
- DMs can match older records and identify ore in verified mines. A receiving settlement counts linked fields once. Saved allocations, project deadlines, crews and balances stay intact. The UI and Worker share the existing land history with no new migration.
- Synthetic checks cover fractional areas, privacy, stale or invalid entries, review, matching, restored crop choices and phone layouts. No live changes.
- Recorded Step 14.5 priorities. Simplify World travel menus and review journey cancellation, keep routine DM reviews silent and offer clickable travel invitations to PCs in the same regional hex.

### 10.3 · Population and workforce (local development)

- Added **Manage census** to the DM holding record. Compare Inhabitants and legacy figures, resolve missing counts, confirm control, adjust population, transfer residents and set annual growth per holding. Monthly growth defaults to 1% annually and preserves fractional growth and taxable shares. Reuploads and field changes preserve current populations.
- Linked holdings share one labor pool across Territories and World. Every two eligible taxable residents supply one worker. Hidden settlements require discovery or DM confirmation. Missing taxable figures wait for review. Existing assignments survive shortages.
- Requires the matching UI, Worker and local migration 0074. Backed up the local database before migration. Synthetic checks cover private counts, stale edits, transfers, failed writes, leap day, downtime, crew reservations, browser workflows and backup restoration. No live deployment or private import.

### 10.2 · Holding records and land control (local development)

- Players can open a searchable land register from the property map, jump to a controlled subhex and switch between the selected PC’s linked holdings without moving. The DM can inspect the same holding from World → Territories & scouting, compare census sources and review disputed links, missing field sources, mines and overlapping work.
- The new read-only queries use existing IDs, treasury balances, dated knowledge and project history. Treasury delegation grants no land access. Inconsistent controllers lose access to the property and its orders pending review. The new views need the matching local UI and Worker. No migration, automatic correction, economic posting or change to the monthly population job.
- Verified with 160 selected database tests, 51 client and contract tests, type checks, a build and the startup size check. The synthetic browser runs cover player and DM views, switching holdings, loss of control, privacy and a backup and restore.

### 10.1 · Territory and economic audit (local documentation)

- Documented where the existing population, land, tax and trade rules conflict. Added a proposed split between coin and produce, seasonal supply examples, price checks and a migration checklist. The audit changes no game rules, balances or saved data.

### 09.16 · Travel integration, recovery and performance (local development)

- The travel scheduler uses both deadline indexes and selects 24 due traveler records per pass, keeping parties together. Failed batches give other travelers a turn after a restart. Missed journeys retain their original arrival times.
- DM journey previews now check for overdue encounter checks before offering to save. Grouped small DM controls and navigation icons to keep both landing screens within their existing JavaScript budget.
- Added [repeatable travel checks and measurements](docs/architecture/travel-integration.md) for competing sessions, wagon capacity, delayed work, browser data loss and a restored campaign. A synthetic run completed 498 overdue trips in 21 passes, with one arrival event per traveler.
- Verified the local build, startup budget, both TypeScript checks, 500 Worker tests, 451 client tests, 26 backup checks, five local safeguards and the individual travel scenarios. No database migration, data reset or external connection. The browser and Worker changes remain local.

### 09.15 · DM oversight (local development)

- **Command Center → Upcoming dates → Travel** groups active party journeys and separates travelers who split off. Review land and water routes, edit destinations and arrival times, resume paused trips or open a tabletop correction. Timed journeys still finish automatically. Travel history excludes private session notes.
- **Events → Edit content** lets the scheduling DM review and change the title, choices, outcomes and payment requests for the remaining series. Published mail, past bills and the original delivery cadence stay intact.
- Use the local UI and Worker together with migrations 0072 and 0073. Travel edits retain the original departure, prior plans, booking, nights and encounters. Updated local backup verification covers earlier schemas and revised journeys. No external connection or deployment.
- Verified browser editing and restoration for trips and events at widths from 320 to 1280 pixels. A synthetic 500-character campaign reached a populated DM Home in a median 1,496 ms. Startup JavaScript measured 124,720 bytes compressed.
- Passed 497 Worker tests, 451 client tests, 26 backup tests, five isolation checks, both type checks, formatting, build and startup budget. Reverified the pre-update and intermediate backups and restored the updated database into disposable SQLite. Browser checks also covered ordinary travel, stops, PC switching and reconnection.

### 09.14 · Existing dates and projects (local development)

- Training, conditions, land work, timed adventures and scheduled events share the Eastern campaign clock. Saved deadlines and recurrence zones remain intact. Older orders with only a date retain the legacy zone. New calendar-month projects use the last valid day of a shorter month.
- **Command Center → Upcoming dates → Land projects** shows timed work. At the deadline, map work releases the crew and moves to the existing DM decision queue. Original field and farmland projects still finish automatically.
- Dated adventures release on the first scheduler pass at or after the return. Undated commitments, World scouting reports and separate restrictions keep their own rules.
- Use the local UI and Worker together on schema 0071. No database migration, external connection or deployment.
- Passed 489 Worker tests, 451 client tests, 26 backup checks, five isolation checks, both type checks, build and startup budget. Browser checks covered phones, Eastern dates on a device set to Tokyo, rescheduling, restoration and DM review. The 500-character campaign reached a populated DM Home in a median 1,495 ms. The scale test now checks for the existing Active chats badge and calendar requests.

### 09.13 · Travel encounters (local development)

- New PC and party journeys check for encounters on land and water. Inns protect overnight guests. Scouting stays separate. Encounters never change arrival times, weather, stops or travel costs.
- Private decisions appear on DM Home and pass unseen after 24 hours. The DM or authorized personal assistant can open a party chat, send messages and roll dice. DM-only rolls and hidden encounter details stay off player screens.
- A request for a reply gives the original leader 48 hours. Only the leader’s message or shared roll clears it. A missed deadline flags assumed flight for the DM to adjudicate, including after the party arrives or splits.
- Apply local migrations 0070 and 0071 with the Worker and UI. Existing trips keep their schedules and existing chats keep their history. The new assistant tool was exercised in a disposable simulation. No deployment or external connection.
- Verified 484 Worker tests, 448 client tests, 26 backup tests, five isolation checks, both type checks, build, startup budget and browser journeys with a restored open encounter, phone layout, dice privacy, assistant retries and DM resolution. Updated the settlement test to account for ponies entering the standard inventory in 09.8.

### 09.12 · Scouting (local development)

- New World expeditions and territory patrols use three miles per step, public terrain, the slowest walker and a 1d3-day search. The server saves both travel legs and the search deadline. World recalls release scouts immediately without a report.
- Returning World scouts deliver a limited, dated survey to the character’s Inbox. Missing information goes to **Needs your decision** after the scouts are released. Upcoming dates includes the returns. Existing missions, manual orders, original reports and territory outcome rules stay intact.
- Local migration 0069 indexes outstanding expeditions and pins new territory snapshots at search time. Update the Worker and UI together. Verified pre-upgrade and post-upgrade local backups, 478 Worker tests, 448 app tests, 25 backup checks, five isolation checks, both type checks, formatting, build, startup size and browser flows for personal and troop scouting, early resolution, automatic reports and restored DM reviews. No deployment or external delivery.

### 09.11 · Remote orders (local development)

- Owners can issue or change orders immediately from anywhere without courier fees. New standard projects show a review date and advance automatically. Clearing and farming scale with the portion of land ordered. Changing the crew preserves work already done.
- DMs can edit the campaign estimates, change individual durations and correct progress. Existing map projects and custom requests remain manual unless the DM assigns a duration. Legacy farm and troop deadlines are preserved.
- At 100% the crew is available for other assignments and one decision appears for the DM. Map changes, survey rolls and completion notices wait for confirmation. Returning a project for more work pauses it until a crew is available.
- Update the local Worker and UI together. Existing project and settings logs store the schedules without a database migration. Checked 474 Worker tests, 448 application tests, five isolation tests, 24 backup checks, both type checks, the build, startup budget and browser flows for land, property access, map work and restoring a running project. No deployment or external delivery.

### 09.10 · Correspondence (local development)

- NPC letters and replies now offer walking and mounted couriers with arrival estimates. The DM can set the per-letter prices and override a directory location in **Inbox → NPCs**. Magic is free until Step 10 and requires a service at the sender's location.
- PC postage and mail dispatch save together. Travel time survives a move or restart. Existing scheduled letters retain their controls. Direct messages and Active chats stay immediate. A conversation shows the original campaign meeting date and time.
- The client, Worker and local migration `0068_correspondence.sql` work together. No data import, remote connection or deployment. Verified the pre-migration backup, local mail and permission tests, phone and desktop flows, retry safety, and restoration of an in-flight paid letter. See [correspondence](docs/architecture/courier-mail.md).

### 09.9 · Water travel (local development)

- Added **World → Water travel**. DMs can connect printed settlements, restrict vessel types at crossings, set river currents, schedule daily service and assign vessels to PCs. Players at a port can preview and board with their party, squads and eligible transport.
- Each sailing keeps one weather result. Server checks cover passenger limits, PC availability, vessel access and wagon approval. Arrival uses the existing campaign clock, journey history and notices. The regional map marks both ports without inventing a course.
- Local migration `0067_water.sql` adds passages, vessels and bookings. No data import, fare, purchase or change to prior trips. Verified local backup before migration. Tested the DM and player workflows at phone and desktop widths, including restoration of an active voyage. See [water travel](docs/architecture/water-travel.md) for timing assumptions and commands.

### 09.8a · Terrain expansion and workbook compatibility (local development)

- Paint or import Valley and Mountains in local maps. Both have four variations. A visible mountain site sits in a basin. The downloadable workbook lists 12 map types and six familiar names for existing terrain.
- Valleys use rugged travel rates and mountains use very rugged rates. Ore survey chances start at 10% and 40% respectively. DMs can adjust both without losing existing rates.
- Use the updated client, Worker, artwork and Inhabitants template together. No schema migration or deployment. Tested workbook imports, saved maps, travel, fog, memory, private odds, editor controls at phone and desktop widths and recovery with a synthetic campaign.

### 09.8 · Mounts, wagons and cargo (local development)

- In World, PCs can ride, lead a pack animal or drive a wagon. Travel uses the rider’s recorded weight, equipment, purse and animal packs. The sheet now has optional height and weight fields. Existing characters can walk without filling them in.
- A wagon costs 150 gp and needs one draft horse, sold separately for 30 gp. Share its 15,000 coin-weight cargo space with named PCs. They can move gear and coins when with the wagon. The owner controls dispatch, including approval for a party leader’s proposed leg.
- Apply local migration 0066 with the UI, Worker and backup tools. Tested load thresholds, access, party travel, cargo transfers and restoring a loaded wagon during a journey. No deployment.

### 09.7 · Parties and forces (local development)

- World now has a Travel party panel for invitations, joining, leadership, splits and squad assignments. A leader can start, pause and resume the group. Everyone must start in the same regional hex. A PC can leave mid-leg and continue independently.
- The shared walk uses the slowest PC or armored squad, with a reduced pace for groups over 100. Soldiers stay assigned until released. Scouting, custom orders and land projects respect the reservation. Hirelings now offers exact armor choices. Older combined armor entries retain their labels and use the slower rate.
- Use local migration 0065 with the UI, Worker, scheduler and backup tools. Tested permissions, stale commands, armor, overloads, overnight and arrival recovery, a restored party and independent travel at desktop and phone widths. No deployment or automatic charges.

### 09.6 · PC journeys and stops (local development)

- Players now start timed regional and local walks from the route preview. World shows progress, pause and resume controls, an active regional route marker and recorded nights. Players can finish older manual trips. DMs retain placement and tabletop corrections.
- Each waypoint can be a pass-through or a visit. A visit puts the PC there and saves the onward route for review. Regional walks end at the main printed settlement or the incoming edge. Local walks use the PC’s known route. Arrivals post one Inbox notice.
- The scheduler catches up after downtime and preserves overnight outcomes. The purse and supplies stay unchanged. Use the local UI, Worker, job runner and migration 0064. Tested travel timing, permissions, concurrent arrival, backup recovery and desktop and phone layouts. No deployment.

### 09.5 · Interactive route planning (local development)

- In World, preview walking distance, time, crossings and overnight stops for a selected PC. Compare Fastest and Prefer Kingsroad, then tap or search to try intermediate stops. Existing manual travel remains available.
- Local routes use only that PC’s observations and reports. Distant subhex estimates end at the regional hex and flag the unconfirmed approach. All 40 printed locations count toward the nearby inn chance.
- Verified route calculations, character access, desktop and phone layouts, backup and restore, and startup performance. The UI and Worker use the existing schema. No migration, deployment, charges or changes to saved journeys.

### 09.4 · Distance, terrain and speed (local development)

- World → Character location → Walking pace now shows the selected PC’s walking rates, minimum regional distance and an adjacent crossing estimate or obstacle. Checking pace does not start a journey.
- Added the campaign travel tables, mixed terrain and load calculations, 87 Kingsroad links, seven public bridge sites and separate local connections. The ordinary travel day runs from 8 a.m. to 5 p.m. Eastern. Partial distance carries through rests and daylight saving changes.
- Tested the printed plate, movement calculations, read permissions, small screens and restore. No new migration or deployment. Added a standalone [Campaign Bot guide](docs/Campaign-Manager-Grok-Bot.md) for the hosted service.

### 09.3 · Shared movement and availability (local development)

- DMs can review and record a group’s tabletop destinations, arrival dates, separate availability dates and author-only notes in World. Corrections preserve prior visits and end only the selected PCs’ outstanding journeys.
- Players see when each PC becomes available at Eastern midnight. They can read records, edit the sheet and switch characters. The server blocks actions for that PC until the date, including orders, purchases, travel, training requests and replies.
- Immediate scouting and project notices use the same clock as inbox publication. This avoids a missed first refresh when the database clock runs slightly ahead.
- Requires the local UI, Worker and migration 0063. Earlier locations, training commitments and timers remain intact. Added restore checks for older and current backups, transaction tests and browser checks on synthetic PCs. No deployment.
- Verified locally with 445 app tests, 422 Worker tests, 22 backup tests, five local safeguards, the build, both type checks and formatting. Browser tests saved HP during a lock, switched PCs and restored journeys and dated placements. Median cold JavaScript was 142,174 bytes for players and 143,543 for DMs across three runs, within the 145,000-byte budget.

### 09.2 · Campaign clock and calendar (local development)

- Players and DMs can open the shared date under their name, look up a real date, check the moon and browse all 14 public holidays with descriptions. Personal calendar entries stay private.
- Each Eastern midnight advances the calendar one day. January 1, 2026 corresponds to Dawnlight 1, 2E 131. Low Morning includes leap day. Existing scheduled work and deadlines retain their timing.
- The local UI and Worker use migration `0062_world_calendar.sql`, which adds one setting. The authorized dates lookup includes the public calendar. No external assistant was connected. No release or deployment.
- The calendar view loads on demand. The wallet now loads the equipment catalog when the player opens Purchase. No change to costs, inventory or balances.
- Recorded a Territories switcher for Steps 10 and 14.5. Players should be able to manage multiple owned regional hexes independently of their PC’s location.
- Verified backup and restore before and after migration, 445 app tests, 418 Worker tests, 21 backup tests, five local safety checks, both TypeScript checks, formatting, build and startup budget. Checked the calendar, outage recovery and catalog in a disposable browser campaign and the date read on the running local API. See [campaign clock](docs/architecture/campaign-clock.md).

### Transportation and campaign time audit (local documentation)

- Clarified the 09.1 plan. Future-dated tabletop arrivals place PCs immediately and lock new orders until the campaign date catches up. Ration tracking is deferred.
- 09.1 records the [audit](docs/architecture/transportation-audit.md), [campaign travel rates and load limits](docs/architecture/travel-rates.md) and [Step 09 plan](docs/step-09.md). It covers tabletop availability, travel, shared wagons, parties, scouting, correspondence and recovery. No app, schema or data changes.
- Verified the existing baseline with 412 Worker, 445 application and five local isolation tests. Separate in-memory checks covered the public geography, presence transitions, weekly ration units and 24 mount load boundaries.

### World integration, recovery and performance (local development)

- 08.19 opens World at the selected character’s verified position. Zoom out through the three map scales with a wheel, pinch, keyboard or button. Changing the view leaves travel, scouting and ownership unchanged. DMs keep their overview.
- World fetches the atlas and player location together, checks access again after resuming and loads local artwork only for a verified visit. Changing characters clears the previous view.
- Leaving the DM editor through the sidebar or map breadcrumbs waits for the draft save. A lost response triggers a readback. An offline or conflicting edit stays open. Signing out with pending work warns about possible data loss.
- Navigation and DM Home load less JavaScript. Recruitment rules, equipment and mail scheduling controls now load with the features that use them. Cold and warm browser checks passed the existing limits for both roles.
- Tested the local app and API with fictional campaigns, browser navigation, interrupted saves, access changes, backup restoration and simulated phone and desktop performance. No schema change, import, release or deployment.

### Direct replies, history and assistant map drafts (local development)

- 08.18 lets the DM and verified personal assistant answer the same open chats and incoming DM or NPC letters without assignment. Replies go straight to the existing conversation. The DM sees attribution. The player sees the usual speaker. The assistant can inspect the original contact, read history and finish a chat.
- An authorized assistant can update the private map draft using the editor’s rules. Each committed API edit sends the paired DM one **AI Assistant edited map draft** alert. Normal editor saves and retries stay quiet. Publication and discovery remain DM actions.
- Pending replies can trigger a content-free work signal. Grant, ownership, turn and version checks prevent delayed or duplicate writes. Migration 0061 adds protected receipts for the local Worker, UI, administrative history and backup verifier.
- Verified disconnected API and browser flows, DM handoff, duplicate protection, draft alerts, local backup and disposable restore. The live bot stays disconnected. No release or deployment.

### Active chats and service requests (local development)

- 08.17 adds **Talk** for people and open services, immediate DM decisions, private referee notes, remote follow-ups, an independent unread badge and read-only chat history. The DM can clarify, defer or resolve a request. Either participant can end a chat.
- New visitor setups use size-based service presets. Dwellings and thorps require a ruling. Existing directory records and shop stock are preserved. Dialogue alone changes no funds, equipment or campaign time.
- DM alerts identify the establishment, location and contact. The chat opens its private proprietor bio from the directory revision at the start of the exchange. The personal Campaign Bot lookup supports that same context when authorized.
- Players see only the public name from each NPC bio. Leaving it blank keeps the linked contact private. Age, tendencies and bio descriptions stay out of visitor and player chat responses.
- **Purchase** opens separate blacksmith, armorer and weaponsmith inventories. Blacksmiths start with basic weapons, shields, ironwork and armor through chain mail. Each shop supports overrides and reset. Checkout uses the existing carried purse and equipment rules.
- The Step 10 roadmap includes an individual Active chats discussion and written ruling for each freeform order. Players will record costs and sheet changes manually. The planned establishment actions are also in Step 10. Wallet control placement stays on the 14.5 agenda.
- The UI and local Worker use migration 0060 for the transcript and read positions. Backup checks include both tables and history protections. Campaign Bot remains disconnected pending 08.18. No release or deployment.

### Provisioner purchases and coin storage (local development)

- 08.16 lets a visiting player buy from an open provisioner, review price and movement, and accept an overload warning. The purse debit, gear delivery and receipt save together. Each shop inherits PHB stock until the DM or the verified personal Campaign Bot changes it.
- The entire purse counts as carried. Wallet now supports named storage locations with exact denominations and partial retrieval. Older fixed counts show a dismissible reminder without moving money. Use the updated worker and UI together. No database migration or import is required.
- Verified checkout, interrupted and repeated requests, access changes, stock edits, storage, sheet weight, legacy reminders, browser layouts and database restore with fictional data. The live app and Campaign Bot remain disconnected.

### Settlement panoramas (local development)

- 08.15 adds ten reusable views, including fortified keeps and castles, editable service presets, individual establishments, people, rumors, landmarks and optional visitor-approved images. The DM can preview both ordinary and Thief access.
- Exact presence and discovery govern visits. The server restricts black markets and thieves’ guilds to characters with a current Thief level. Directory revisions retain private settings. No migration or reimport is required. Use the UI and worker together.
- Verified fictional settlement creation, placement, publication, attachment sharing, multiple taverns, phone and desktop layouts, changing class eligibility, departure and database recovery. Added the direct Bot reply and World starting location decisions to the Step 08 roadmap.

### Work on local maps and route endpoints (local development)

- 08.14 adds work markers, individual progress and a shortcut to cycle through work sites on controlled land. Only the DM and controlling character see work. Reduced motion keeps markers still. Confirmed clearing preserves unrelated sites and routes.
- A road or river ending in a border subhex continues to the edge by default. DMs can stop it independently in Routes or enter `Stop` in Roads To or Rivers To. Explicit exits still control travel links and destination visibility.
- Small terrain previews speed up initial viewing. Close zoom loads full local terrain art. The UI build uses Sharp. Update the local UI and worker together. No new migration or reimport is required.
- See [08.14 checks](docs/architecture/map-work.md) for the synthetic workbook, access tests, simulated phone measurements and rollback.

### Land orders and projects (local development)

- Added 22 standard orders and custom requests to the shared property map. Players can divide a subhex between projects, manage crews, pause work and view completed improvements. Existing scouting and farmland commitments count against available crews.
- Added DM progress recording, private notes, request decisions and separate final confirmation. The DM can combine military and economic modifiers with direct troop and treasury adjustments. The owner receives an Inbox message when a decision is sent. Prospecting uses editable terrain chances and a maximum of three completed surveys per subhex.
- Use the UI and Worker together with migration 0059. Applied to the local database after a verified backup. No live changes, campaign data import or external delivery. Project timing, production and loyalty rules remain for later steps.
- Passed 435 frontend tests, 388 Worker tests, 21 backup checks, five local safeguards, both TypeScript checks, build and startup budget. The property and project browser tests covered desktop and phone, DM confirmation, private notes, losing control, repeated commands and restoring the fictional campaign.

### Map layers and shared property management (local development)

- Added **Open property** to controlled land in World and linked holdings in Territories. Both paths open the same selection, treasury, asset count, dated reports and existing territory and mission controls. Owners can select a subhex remotely. Green marks controlled land and gold marks the selection. Phones have expandable details.
- Added independent controls for roads and rivers alongside terrain, landmarks, coordinates, scouting history and ownership. Remote management preserves fog of war. The server verifies the exact character, regional hex and territory before returning the property. Switching characters, going offline or losing access clears the controls.
- Use the UI and Worker together on the existing schema through 0058. No migration, private import, deployment or external connection. The land order catalog and crew controls follow in 08.13. The more detailed holding overview remains a design option for Step 10.
- Passed the World browser scenarios and a dedicated property run on a disposable campaign, 383 Worker tests, 67 map and territory tests, 21 backup checks, five local safeguards, both TypeScript checks, build and startup budget. The property test covers desktop and phone layouts, touch selection, returning through both entrances, reconnecting and loss of control.

### Legacy scouting and territory integration (local development)

- Added **World → Territories & scouting** for DMs to inspect original records, check exceptions, confirm a holding and supply missing dated summaries. Offline report kits and private Markdown evidence support individual DM review. Opened successes retain their markers. Unopened missions, failed missions, center visibility and manual reveals stay distinct.
- An uncontested linked holding controls all 61 subhexes. Owners retain remote orders through Territories without gaining exploration access. The server rechecks the controlling character on territory orders. Automatic scouting summaries omit enemy counts and describe scoutable dungeons as ruins. The DM can explicitly reveal more.
- Update the client and Worker together after a verified backup and local migration 0058. This adds views and reviewed memories without rewriting old missions. The offline rehearsal uses fictional records. No production changes, bot connection or real import. Step 15 covers migration and DM clearance of exceptions.
- Passed the World browser suite, 382 Worker tests, map and territory UI tests, 21 backup checks, five local safeguards, both TypeScript checks, formatting, build and startup budget. The browser rehearsal confirmed that saving a single draft keeps the next draft available and leaves the source records and message counts unchanged.

### Inhabitants workbook and map import (local development)

- The downloadable template retains the original eleven columns and gives settlements, points of interest and dungeons their own names and discovery settings. Set the ruler status of each stronghold independently. The Sites sheet supports additional places.
- Record total and taxable residents separately in the workbook and DM editor. Blank counts on a new map stay unknown, zero remains zero and a reimport preserves existing counts unless you approve a change. Both counts stay out of player reports. The client and Worker use the existing map storage. Territory and tax rules are unchanged.
- The DM import preview lists each site with its subhex and visibility. An older unnamed symbol can receive its first name through an optional reimport change when the match is unambiguous and unlinked. Older templates still work. No database migration or live changes.
- Passed 63 frontend and 36 Worker map tests, workbook and editor browser scenarios including mobile previews, backup and restore, both type checks, formatting, build and startup budget.

### 08.10 · Targeted discoveries and notifications (local development)

- Open **Reveal discovery** on DM Home or a selected local subhex. Choose the audience for each reveal and preview the exact dated report. Each character receives an individual unread Inbox notice and map memory together. Scouting orders keep their original recipient.
- Rumored identifies the broad area. Located marks a site. Only Visited and Surveyed sites can be selected as named destinations. Character-specific search uses remembered labels. Travel restrictions and local map access still apply.
- Local migration 0057 adds optional disclosure details and an index for discovery search. Keep the client, Worker, manifest and backup verifier together. Earlier reports stay intact. See [usage and recovery](docs/architecture/targeted-discoveries.md). No live changes.
- Passed the full 378-test Worker run, then all 36 map Worker checks including the added regional rumor case. All 54 frontend map tests, ten browser scenarios, 21 backup tests, five local safeguards, type checks, formatting, build and startup budget passed.

### 08.9 · Routes, waterways and crossings (local development)

- Name roads and rivers, assign existing drawings, set road quality and navigability, and mark confirmed bridges, fords or ferries from DM Home or a local cell.
- Connect neighboring maps when both published endpoints agree. Show direction first and share the regional destination only on explicit DM reveal. Scouting includes ordinary segments and confirmed crossings, with DM-only options for secrets.
- Local migration 0056 projects route data from published maps with four read-only views. Keep the client, Worker, manifest and backup verifier together. See [route authoring and recovery](docs/architecture/routes.md). No live changes.
- Verified 374 Worker tests, 51 map tests, 21 backup tests, five local safeguards and all nine browser scenarios. The route scenario passed separately after correcting phone scrolling. Build, startup budget, type checks and formatting passed.

### 08.8 · Settlements and points of interest (local development)

- Open **Settlements & places** on DM Home or **Places** at the selected subhex. Search by name, type or coordinate. Add private notes, origin and a campaign date, and assign a precise subhex later.
- Register existing map and workbook symbols individually. New symbols in the private draft start hidden. Check links before publication and keep old visits, printed Damocles labels, other landmarks and terrain intact.
- Local migration 0055 adds revision history and an index. Use the matching client, worker, schema manifest and backup verifier. See [the directory guide](docs/architecture/site-directory.md) for checks and recovery. No live changes.
- Added explicit bridges, fords and ferries, road quality and river navigability to 08.9.
- Verified the local backup before migration, all 371 Worker tests, 21 backup tests, five local guard checks, the map suite including eight browser journeys, and a separate workbook relinking check. Reviewed 390px and 1366px browser previews. Build, startup size, TypeScript and formatting checks passed.

### 08.7c · Spreadsheet-driven map creation (local development)

- Download a blank 61-coordinate Inhabitants workbook in the DM map editor. It includes dropdowns, a separate fictional example and instructions. Original eleven-column sheets still work.
- Preview terrain, fields, adjacent roads and rivers, settlements and other sites before applying the import. Draw or edit by hand and opt into differences on existing maps. Keep private notes and route segments independent.
- Share a cell between several sites. Choose one map symbol, review each discovery and reveal selected sites individually. Player labels and counts include only authorized sites. Existing dungeon flags default to DM reveal only.
- The existing draft and discovery JSON stores the additional sites. Keep the UI and Worker together. No new migration, campaign data import or deployment.
- Passed the local world suite with 26 database tests, 42 app tests, seven browser scenarios and the startup bundle check. TypeScript, formatting, API contract, map artwork, backup and isolation checks also passed. The browser scenarios used fictional data and emulated phone widths.

### 08.7b · Local map fog and scouting (local development)

- Fill neighboring hexes with continuous oak and pine woods on regional and local maps. Visible landmarks automatically use a clearing suited to the terrain. Trees surround forest settlements, and hidden sites leave no trace in the artwork.
- Add pine forests to the brush palette, fill tool and workbook importer. Erasing a subhex removes every layer and connected road and river ends. One Undo restores the edit.
- Use the same golden wheat terraces for every cultivated hex on the Damocles and local maps. Fields remain independently editable.
- Show an unpublished map in the DM viewer when no public local map exists. Opening a draft does not reveal it to players.
- Open unpublished work directly from World. Keep new terrain under fog. Show small settlement names on exact passage and retain dated personal memories.
- Let a player commit an available character, troops or both to scouting. DMs can resolve orders, release scouts without a discovery and record discoveries made at the table.
- Local UI and Worker changes use the existing schema. Keep both together for passage privacy and reservations. No deployment or migration.
- Recorded future map-based property management in Steps 08–10, including control outlines and a shared screen reached from both World and Territories. Order timing remains open.

### 08.7a · Regional terrain and local discoveries (local development)

- The illustrated Damocles map now uses four pine forest paintings and four mountain paintings. Adjacent hexes of either terrain use different artwork. The printed map, hex positions and campaign data are unchanged.
- Both roles can switch between the illustrated and printed Damocles maps, use wheel or pinch zoom, and retain their selection. DMs can open local maps and drafts directly from World.
- Published local settlements follow discovery rules. A DM can reveal a dated, editable account to selected PCs. New successful, linked scouting reports retain the map details from completion. Older scouting keeps its existing markers pending reconciliation.
- The map editor imports scout and site fields, accepts targeted JSON changes after a workbook, and exports a kit for an assistant. Removing a site preserves terrain, paths and independent facts. No account, bot connection or automatic publication is required.
- Migration 0054 adds discovery metadata, art on individual reports and immutable scouting snapshots. Use the matching client, worker, backup verifier and schema manifest together. Applied only to local synthetic D1. Tested the map suite, schema, backup restore, API permissions, type checks, synthetic imports and phone emulation.

- Local development, 08.7. Added a [DM map editor](docs/architecture/map-editor.md) for local hexes. Paint a blank map or import an Inhabitants workbook, compare a private image, save drafts and preview a PC before publication. Local migration 0053 adds a shared DM draft per hex and records fields, roads and rivers with historical observations. Updated the UI, Worker, backup checks and bundle grouping. No live import, deployment or version change.

- Local development, 08.6. Added [map access and travel checks](docs/architecture/map-access-testing.md) for all three scales, character privacy, travel, recovery and remote owner orders. Fixed an issue where opening Active Missions immediately after entering Territories could dismiss it. This UI fix needs no migration or data import. No deployment or version change.

- Local development, 08.5. Added the [interactive local map viewer](docs/architecture/local-viewer.md) with 61 three-mile cells, terrain and landmark layers, character switching and markers for linked, opened scouting reports. Players need physical presence for World. Remote orders remain available in Territories. Added optional symbols in local migration 0052, UI and Worker. The M4 example is read-only. No live import, deployment or version change.

- Local development, 08.4. Added [individual map knowledge](docs/architecture/character-knowledge.md), dated reports, visit-specific DM visibility controls and exact-position observations. Leaving closes live access and preserves the last description. Additive local migration 0051, UI and Worker. No workbook or artwork imported into the app, notification, deployment or version change.

- Local development, 08.3. Added [character location and presence](docs/architecture/character-presence.md) in World. A DM can place or correct a PC at a regional hex, three-mile subhex or printed settlement. Available characters can depart and confirm arrival. The UI and Worker use additive migration 0050. Existing PCs start unplaced. No live connection, private import, deployment or version change.

- Local development, 08.2. Added [geographical records](docs/architecture/geography.md) and an authenticated shared map query. World keeps the printed map available during an outage. Existing territory and mission records retain their IDs. Other territories no longer display I2 fallback details. The UI and Worker use additive migration 0049. No private import, live connection, deployment or version change.

- Local development, 08.1. Added a read-only [World tab and map audit](docs/architecture/world-map-audit.md). Both roles can explore Eordeweard, open Damocles and find printed places or hexes before selecting a character. Artwork loads on demand. The existing Territories screen still handles territory maps. UI and bundled public maps only. No database, API or version change, private map import, Drive sync or deployment.

- Local development, 07.10. Added [Campaign Bot integration and performance tests](docs/architecture/campaign-bot-integration.md) for private access, concurrent ruling approval, restored records, background catch-up and phone performance. The new `test:campaign-bot` command runs the Step 07 suite against disposable campaigns. No app behavior, data, schema or version changes. No live connection or deployment.

- Local development, 07.9. Added [usage pauses and recovery](docs/architecture/campaign-bot-sync.md#079--usage-limits-and-interrupted-work). DM Home keeps manual decisions available. Campaign Manager respects reported retry times and waits for Campaign Bot’s own scheduled check when no time is supplied. Expired requests stop and dismissed letters reject stale replies. The UI, Worker and receiver use bot API 2.6. No migration, live connection or deployment.

- Local development, 07.8. Added [connection health and recent activity](docs/architecture/campaign-bot-connection.md#078--connection-health-and-activity) in DM Home → Administration → Campaign Bot. DMs can check confirmed event syncs, pending work, failures and retry timing and open their own drafts while access is off. The UI and Worker use an optional status request. No migration, import, live connection or deployment.

- Local development, 07.7. Added [private drafts for rulings, letters, replies and announcements](docs/architecture/campaign-bot-drafts.md). Bot API 2.5 accepts verified proposals. **Needs your decision** shows the authorizing DM pending drafts, including after revocation. Only DM approval sends a message or applies proposed HP, XP and bills. Migration 0048 adds draft history and delivery links. No import or live connection.

- Local development, 07.6. Added [DM-authorized lookups](docs/architecture/campaign-bot-lookups.md) for 29 campaign topics through Bot API 2.4 and MCP. Every lookup requires separate verification of the personal DM request. Only the disposable test supplies a verifier. No database migration, UI change or live connection.

- Local development, 07.5. Added [automatic review of saved player edits](docs/architecture/campaign-bot-reviews.md) to the simulated Campaign Bot routine. It clears routine notifications and flags rule conflicts, open corrections and training requests for the DM. API 2.3 checks the grant on review reads and identifies stale decisions. No database migration, UI change or live connection.

- Local development, 07.4. Added [background monitoring and automatic synchronization](docs/architecture/campaign-bot-sync.md) with one generic signal for pending work, grant-bound progress receipts and retry timing that survives restarts. Bot API 2.2 adds two operations. The local test uses a simulated receiver. No database migration, UI change or live delivery.

- Local development, 07.3. Added a [persistent receiver for approved campaign events](docs/architecture/campaign-bot-memory.md) with per-campaign history, revision replacement and resumable synchronization. Bot API 2.1 adds optional checkpoint validation. The receiver uses a separate SQLite file. No app database migration, live connection or background delivery.

- Local development, 07.2. [Campaign Bot authentication](docs/architecture/campaign-bot-connection.md) now requires a server-paired DM. Other DMs can revoke access. Added a local MCP adapter, separate webhook preparation and a browser test with a disposable credential. Version 2 of the bot contract requires the permission revision on reviews, so old queued decisions must be fetched again. Use the matching client and Worker. No database migration, live bot connection or outgoing alert.

- Renamed the local app to Campaign Manager across sign-in, navigation, browser and home screen labels, alert previews and documentation. Saved campaign names, storage keys, internal identifiers and deployment targets stay unchanged.

- Local development, 07.1. [Audited Campaign Bot](docs/architecture/campaign-bot-audit.md) against the existing API and documented cloud routines, usage, privacy, recovery and the proposed permission checks. Clarified polling guidance for standalone clients. Documentation only. No change to permissions, database or connectivity.

- Local planning, Step 07. Recorded the [Campaign Bot integration plan](docs/step-07.md), including access tied to the delegating DM, editable drafts and use of the existing bot apps. No change to app permissions, connectivity or stored data.

- Local development, 06.12. Added [Command Center integration and performance checks](docs/architecture/command-center-integration.md) for large campaigns, interrupted sessions, conflicting decisions, privacy and recovery. Run `npm.cmd run test:command-center` to repeat them. Test and documentation changes only. No migration, deployment or external connection.

- Local development, 06.11. [Campaign Bot](docs/architecture/campaign-bot.md) has a DM-only feed preview and one switch for approved events and routine sheet notification reviews. Moving a log entry to drafts or setting it aside leaves its last approval available. The switch starts off even with an existing key. Use the matching client, Worker, backup verifier and local migration `0047_campaign_bot.sql`. Prior backups remain supported. No connection, live changes or bot handoff.

- Local development, 06.10. [Campaign records](docs/architecture/campaign-log.md) on DM Home include a shared DM log, author-only notes and searchable administrative history. Resolved events create a single draft with editable character outcomes. Closing scouting privately creates only an administrative record. Use the matching client, Worker, backup verifier and local migration `0046_campaign_log.sql`. Existing resolved events receive drafts without resending messages or repeating consequences. Earlier backups remain supported. No live or Campaign Bot connection.

- Local development, 06.9. [Upcoming dates](docs/architecture/upcoming-dates.md) on DM Home now groups events, character deadlines, scouting, orders, the DM’s scheduled mail and private reminders in one chronological list with a due or blocked filter. Financial dates stay in Financial Oversight. Use the matching client, Worker, backup verifier and local migration `0045_dm_reminders.sql`. Existing schedules are unchanged. No live changes.

- Local development, 06.8. [Event resolution](docs/architecture/event-resolution.md) lets the DM review and send one event with private outcomes, optional bills and immediate HP or XP changes for each character. Scheduled outcomes support messages and bills only. Scouting reports enter the decision queue and can be closed privately. Use the matching client, Worker, backup verifier and local migration `0044_event_resolution.sql`. Backups made before this migration remain supported. The [roadmap](docs/roadmap.md) now includes the UI/UX overhaul at 14.5. No live changes.

- Local development, 06.7. [DM correspondence](docs/architecture/dm-correspondence.md) adds a **Needs a reply** count and folder for DM and NPC letters, a **No reply needed** action, preaddressed letters from character search, and DM Home shortcuts for letters, NPC contacts, announcements and scheduled mail. New mail returns a conversation to the queue. Read status and formal rulings stay separate. Use the matching client, Worker, backup verifier and migration `0043_mail_replies.sql`. Existing eligible letters appear automatically. No live changes.

- Local development, 06.6. [Financial oversight](docs/architecture/financial-oversight.md) brings purse and treasury balances, searchable histories, bills and explained adjustments into DM Home and character details. Direct treasury adjustments carry a player-visible reason. DM Home loads scheduled event controls on demand. The ledger draws its first four rows immediately and fills in the remainder of the page after the first paint. The client and Worker change together. The existing ledger supports these operations without a database migration. No live changes.

- Local development, 06.5 clarification. Character edits take effect on save. **Mark reviewed** clears the DM notification. Players can keep changing the same field while a correction is open. A concurrent review alone no longer interrupts a basic sheet save.

- Local development, 06.5. [Character reviews and advancement](docs/architecture/reviews-advancement.md) adds correction follow-ups, direct access to XP and training, private DM adjustment reasons and fee review. DM characters leave the player roster. Player Management supports separate archive, reassignment and permanent removal decisions for each PC. Local migration 0042 records the history and preserves pre-existing records. The client and Worker change together. No live changes.

- Local development. The development server waits for source files to finish saving before updating the browser. This addresses an empty module that prevented DM Home from loading while the database remained available.

- Local development, 06.4. [Character access and navigation](docs/architecture/character-access.md) replaces the name dropdown with player roster controls and record-specific DM tools. Players retain switching, creation, full-size portraits, refresh and recovery. The DM keeps direct access to DM Home and can open saved work without opening a purse. The Worker accepts PC registration only from the owning player. Existing characters and campaign history are preserved. No migration or production change.

- Local development, 06.3a. DMs can schedule an outcome or a question with choices once or every N days, weeks, months or years. Upcoming dates includes each next delivery and supports sending early, rescheduling and cancellation. The server catches up every missed date and creates a separate player-confirmed payment request per billable outcome. The client and Worker use migration 0041 for schedules and delivery history. Existing rulings, letters and balances are preserved. No production changes.

- Local development, 06.3. [Needs your decision](docs/architecture/decisions.md) combines sheet reviews, course requests, events and NPC replies. The DM can act from the original notice or the Command Center. Read and archive flags remain independent. Character search starts empty and highlights the chosen result. Upcoming dates has its own panel. The client and Worker now use a DM-only decision query against the existing schema through 0040. No new migration or production change.

- Local development, 06.2a and 06.2b. Added the grouped DM roster, character details, [rulings queue](docs/architecture/rulings.md), private drafts, player notifications and optional player-confirmed payments from owned funds. Captured the Chronicle UI baseline. Applied migration 0040 to local D1 only. Client and Worker changes require the matching schema. Verified permissions, duplicate publication, payments, insufficient funds and backup restoration with synthetic campaigns. No production change or external delivery.

- Local development, 06.2. [DM Home](docs/architecture/command-center.md) opens without selecting a character, including after a reload. Added character search, training and date summaries, server checks and recovery of earlier device work. Players keep their normal selection behavior. The Worker includes the campaign name on the current DM account. Client tools load on demand. Verified the client and Worker suites, synthetic campaign integration and simulated phone performance. No migration, external integration or deployment.

- Documentation, 06.1. The [administrative audit](docs/architecture/administrative-audit.md) records current DM tools, permissions, click counts and dependencies on character selection. Verified the existing client and Worker suites and exercised an isolated synthetic campaign. No app, database, deployment or integration changes.

- Planning, Step 06. Recorded the [GM command center decisions](docs/step-06.md), including separate DM and player workflows, replacement of the character dropdown, administrative overrides, events, campaign history and private notes. No application, database or integration changes.

- Local development, 05.11. [Messaging integration and performance](docs/architecture/messaging-integration.md) improves access to long Sent, Scheduled and Archived histories and groups unread counts by conversation. Read and archive attempts on inaccessible territory notices now give the same response as missing mail. Apply local migration 0039 and the Worker changes together. Saved mail and read flags are unchanged. Added large mailbox, conflicting decision, privacy and fresh database recovery tests. External delivery stays off.

- Local development, 05.10. The inbox bell opens [notification preferences](docs/architecture/notification-preferences.md) for eight categories, opt-in banners and a private phone preview. All unread inbox mail still counts. The Worker and client use migration 0038 for per-login preferences and delivery order. Existing mail stays quiet. The preview uses the local app only. No live phone delivery or deployment.

- Local development, 05.9. [Delivery scheduling](docs/architecture/delivery-scheduling.md) adds **Deliver later** for letters, replies and DM announcements and a **Scheduled** folder with change time, send now and cancellation controls. Recipients gain access only at delivery. Migrations 0036 and 0037 preserve existing messages and store schedule revisions. The server releases overdue correspondence after downtime. The UI, Worker and backup verifier were updated together. Verified 366 client tests, 245 server tests, phone flows, a 100-recipient send and cancel race, restart recovery and a 59-table campaign restore. No external notifications or live deployment.

- 05.8a setup. Installed the automatic NPC ID script in the six-tab spreadsheet, independently of the app. Verified the saved code and a successful open event. Existing IDs and the original automation were unchanged. New-row tests used fictional NPCs.

- Local development, 05.8a. The DM can enter a name and optional title in **Send as** or select a saved sender from five suggestions. Replies retain their identity. Directory search is paginated. New rows awaiting IDs no longer block unrelated updates. Added the independently installed [Google Sheets ID script](scripts/google/NpcIds.gs) and fictional tests. No database migration. The local app remains disconnected.

- Local development, 05.8. [NPC correspondence and player decisions](docs/architecture/npc-correspondence.md) adds a DM directory inside the inbox, per-character knowledge and contact rights, named NPC letters and a pending decisions filter. Migration 0035 preserves requests, outcomes, contacts and sync status. The one-way Google Sheets reader uses fictional data in the local fork.

- Local development, 05.7. [Interactive campaign notices](docs/architecture/interactive-notices.md) show current bills, training and sheet reviews below the original message. Use the inbox to decide, pay or review without selecting another character or marking a message read. Character selection preserves the shared refresh timer. The Worker verifies delivery and uses the existing game records. No database migration or external connection. The disposable preview includes practice funds for both characters. Verified competing payments, DM and player decisions, 356 client tests, 229 Worker tests and a 100-player campaign with backup and restore. Added one-way NPC directory synchronization to the 05.8 plan.

- Local development. The disposable inbox preview now builds its own temporary copy and offers **Quick Login as Player** and **Quick Login as DM**. Both use normal sign-in with synthetic accounts. Verified both inboxes and checked that the standard build excludes these shortcuts and test credentials.

- Local development, 05.6. Added [campaign notices](docs/architecture/campaign-notices.md) for financial, character and territory events. A training approval includes the bill in one notice. The DM receives grouped sheet updates. Reading a notice leaves payments, decisions and map visibility unchanged. Migration 0034 brings forward outstanding items and adds recoverable delivery through the local Worker. The disposable preview now includes training and billing examples. Verified mobile reading, retry and recovery, permission changes, grouping and a 100-player campaign with a 52-table restore. External delivery remains disconnected.

- Local development, 05.5. Added [private letters and DM announcements](docs/architecture/correspondence.md) inside the inbox. Includes exact-name confirmation, a recipient review before broadcasting, private replies and safe retries. Sent letters show the recipient when available. Verified private exchanges on phone and desktop, one delivery each to 100 synthetic players, and backup recovery. The inbox and local API use the existing communication tables. No new migration or external delivery.

- Local development, 05.4. Added the [player inbox](docs/architecture/player-inbox.md) to the top bar, including before character selection. Letters stay unread until **Mark read** is chosen. Includes character filters, sent and archived folders, paged conversations and a separate synthetic preview. Tested on desktop and mobile including competing updates, restoring messages and keeping a draft in place. No new database migration or external delivery.

- Local development, 05.3. The [messaging API](docs/architecture/messaging-api.md) adds exact character-name lookup, private correspondence, DM and NPC identities, DM announcements, private replies, paged history and per-recipient read and archive controls. Tested ownership changes, unauthorized access, retries and delivery conflicts. Uses migration 0033. The player inbox is planned for 05.4. External services remain disconnected.

- Local development, 05.2. [Communication storage](docs/architecture/communication-storage.md) adds private correspondence, NPC signatures, announcements, notices and independent delivery state in migration 0033. Backup verification now checks the new records. Tested with 100 recipients, simultaneous updates and a restart. Existing gameplay records are unchanged. Messaging endpoints, the inbox and external delivery are still pending.

- Local character sheets. When conditions change THAC0, the character sheet and combat charts now show the base value alongside the adjusted target on screen and in print. Class progression and attack rolls are unchanged.

- Local audit, 05.1. [Messaging and notification findings](docs/architecture/messaging.md) cover existing notices, permissions, recovery and recommendations for the player inbox. Documentation only. No database change or external delivery.

- Planning only. Recorded [Step 05 communication preferences](docs/step-05.md) for Discord, player correspondence, NPC identities and optional phone alerts.

- Local update, 04.14. The DM character selector loads a screenful of players at once and keeps the next group accessible by scrolling or pressing Tab. The ledger shows the first eight entries while the rest of a long page renders. Fixed a startup stall in the bundled demo. The mobile benchmark checks the DM review inbox and isolation of both demo wallets. The [character integration checks](docs/architecture/character-integration.md) now cover equipped characters, spell preparation, simultaneous edits, print privacy and restart recovery in the large synthetic campaign. No schema change, hosted deployment or external connection.

- Local update, 04.13. The [character sheet](docs/architecture/printable-sheets.md) shows equipped attacks and damage, opens armor adjustments for the selected weapon and puts the full THAC0 table behind a button. Print the saved sheet with optional combat charts on a separate page. Print preview excludes DM notes and rechecks for changes before printing. The roster explains how to select a character. Authorized users can enter Player Management before selecting one. UI only. No database change, deployment or external connection.

- Local update, 04.12. [DM sheet review](docs/architecture/sheet-review.md) adds a player change queue in Player Management and Characters. The DM can approve a saved revision, request a correction and keep private notes. A separate key permits Campaign Bot to clear rule-compliant notifications or flag exceptions. The DM character selector loads more player groups as you scroll. The UI and Worker require local migration 0032. Verified both local backups and compared character and financial records. Tested conflicts, retries, private feedback, bot restrictions and corrections on phone and desktop layouts. The live app and external bot remain disconnected.

- Local update, 04.11. [Conditions](docs/architecture/conditions.md) adds temporary adjustments and reminders to the existing character sheet. Players can see the base values. The DM can restrict map adventures and keep rulings private. The matching UI and Worker use local migration 0031. Restored backups before and after migration and compared existing character and financial records. Tested expiry, stacking, saved corrections, duplicate and competing changes, private notes, adventure entry and Cleric casting. No hosted update.

- Local update, 04.10. [Experience and training](docs/architecture/experience-training.md) adds class XP, award and loss previews, manual level corrections, training requests and DM decisions to the existing sheet. The DM chooses a receiving purse or removes the paid fee from play. Cancellation keeps fees and the cap. The scheduler grants the trained level once. The matching Worker and UI use local migrations 0029 and 0030. Verified backups and compared existing characters, sheets and financial records. Tested individual and multiclass thresholds, corrections, earlier professions, access, partial payments, cancellation, waivers and completion after downtime. No hosted update.

- Local update, 04.9. [Magic](docs/architecture/character-magic.md) adds spell selection, books, preparation, casting and manual recovery to the existing character sheet. Class slots stay separate. Only Clerics need Wisdom 17 for sixth-level spells and Wisdom 18 for seventh-level spells. The matching UI and Worker require local migration 0028. Verified local backups before and after migration and compared existing character and ledger records. Tested spell limits, duplicate casts, concurrent changes, access and restore verification. No hosted update.

- 04.9a documentation. Compared the DM’s printed Cleric table to the PDF and recorded the [misplaced Wisdom 17 footnote](docs/architecture/character-rules.md). All slot counts agree. No runtime or database changes.

- Local update, 04.8. [Gear and movement](docs/architecture/character-gear.md) adds private inventory, carried coins, containers, mount cargo, armor, helmets, movement and weapon references to the existing sheet. Record owned gear for free or buy through the database wallet with one linked expense and delivery. Plate barding stays at 500 gp. A great helm omits its AC 1 when the recorded AC is 0 or lower. The matching UI and Worker require local migration 0027. Verified local backups before and after migration and compared existing characters, sheets and ledger data. Tested pricing, access, duplicate requests, failed deliveries, load, helmet rules and recovery. Existing paper lists remain separate. No hosted update.

- Local update, 04.7. The [combat section](docs/architecture/character-combat.md) shows THAC0, attack totals for AC 10 through −10 and all five saving throws. Fighters, Paladins and Rangers improve THAC0 by one per level through 17, then keep THAC0 4. The optional Weapon vs. armor popup loads on demand and dismisses on an outside click or tap. It checks 59 melee and missile rows against nine armor types and shows the die result needed when target AC is known. Verified the printed values, player and DM views, draft recovery and read-only lookups. Fixed clipped missile choices on small screens and rechecked layouts from 320 to 1280 pixels. The synthetic campaign restored successfully. No database change or hosted update.

- Documented the campaign's [weapon card ruling](docs/architecture/first-edition.md#weapon-versus-armor) for 04.7. The DM can assign an armor equivalent independently of the AC used to hit. Documentation only.

- Local update, 04.6. The [character sheet](docs/architecture/character-rules.md) now checks race, class, alignment, multiclass combinations and level limits. It preserves sequential careers, displays special abilities and lets the DM grant or revoke individual exceptions. Map adventure entry rechecks the saved rules. Spell levels use class progression pending the printed review in 04.9a. Local migration 0026 adds an empty exception list to older sheets. Existing characters and wallets stay intact. The UI and Worker were tested together with a large synthetic campaign and backup restoration. No hosted changes.

- Local update, 04.5. [Ability modifiers](docs/architecture/ability-modifiers.md) now appear on the saved sheet and update during edits. Players and the DM can check exceptional Strength, class and level effects, limits and book references. The calculations leave recorded scores, HP, AC, gear and wallets untouched. The UI loads the rules with the sheet. Verified the tables, draft and saved views, mobile and desktop layouts, DM and player access, startup budget and large synthetic campaign restore. No migration, API change or hosted update.

- Project notes. Each completed roadmap step or substep now gets a brief explanation of the next step and its purpose.

- Local update, 04.4. **Character Sheet** now opens the saved record with **Edit Sheet** inside. **Done** confirms pending changes and returns to reading. **Select Character** chooses who to run. Added optional equipment and skills lists to the versioned sheet shared by the local UI and Worker. Manual entries leave balances and adventure requirements unchanged. Existing records need no migration. Checked mobile and desktop use, permissions, saves and reloading. No hosted changes.

- Local development, 04.4. [Character registration](docs/architecture/character-registration.md) now offers a shorter form, an explicit DM owner choice, same-name review and an optional **Continue sheet** shortcut from the new wallet. **View sheet** displays saved values separately from editing. The matching local UI and Worker protect against duplicate submissions. Existing IDs and history are preserved. Verified registration, retries, concurrent submissions, isolation, sheet access and restoration in a synthetic campaign. No new migration or hosted changes.

- Local fix, 04.3. Rapid character switching could show an empty journal after the server had returned entries. A delayed browser save now ignores a superseded copy of the journal, hirelings and territories. The database records were unaffected.

- Local UI fix, 04.3. Opening Characters previously hid the sidebar and phone navigation, forcing a return through the roster before switching tabs. Characters now keeps navigation visible and preserves the previous view while previewing a sheet. The running character's journal, hirelings and territories stay attached to the same selection. No Worker or database change.

- Local development, 04.3. [Characters](docs/architecture/character-roster.md) now appears before Wallet. A fresh sign-in lets the player choose which character to run. The DM can search all characters by owner. Sheet previews and edits keep the active wallet separate. The matching local UI and Worker report missing fields and check eligibility for future map adventures. Migration 0025 tracks active training or adventure commitments and protects their history. Verified account isolation, selection, saves and backup recovery in a synthetic campaign. No hosted changes.

- Local development, 04.2. [Basic character sheets](docs/architecture/character-sheets.md) now persist adjusted ability scores, separate class levels and optional details in local D1. Players and DMs can edit, review conflicting drafts and reopen saved values. DM decisions apply to the reviewed revision. Migration 0024 preserves existing character IDs and purses and adds sheet history. The matching local UI and Worker use the new registration contract. Earlier successful creation requests remain replayable. Checked registration, access, retries, conflicts, recovery, simulated mobile performance and a large synthetic campaign. No hosted changes.

- Local planning, 04.1. Recorded the campaign rulings for adjusted paper scores, DM exceptions to race and class limits, conditional weapon adjustments, [separate multiclass XP caps and training](docs/step-04.md#multiclass-xp-and-training), and deferred psionics. Two-class and triple-class XP shares round down before caps apply. The remainder and capped shares are lost. Documentation only.
- Local audit, 04.1. Mapped [character storage and integration risks](docs/architecture/characters.md) and [First Edition sheet fields, rulings and test examples](docs/architecture/first-edition.md). Verified the existing API and a 500-character roster in temporary databases. Documentation only. No schema, campaign, runtime or deployment changes.
- Local planning, 04.10. [Training bills](docs/step-04.md#outstanding-training-bills) survive cancellation and must be settled before another session. The DM can cancel a bill separately, including for a task in lieu of payment. Documentation only.
- Local planning, 04.10. Recorded [XP adjustments, automatic level loss and training](docs/step-04.md#experience-and-training). The XP cap stops gains until training completes. DM approval starts training immediately and sends the bill. The character is unavailable and cannot lose XP during training. Players can cancel after a warning that paid fees are nonrefundable. Documentation only.
- Local planning, 04.1. Recorded [character sheet rules and a proposed short registration flow](docs/step-04.md). New characters require all six ability scores. Incomplete characters cannot enter map adventures, and notices must list missing fields. Documentation only.
- Local development, 03.9. Added [integration and recovery tests](docs/architecture/integration.md) for a 500-character campaign. The DM character menu shows the first groups sooner and the treasury prepares its recipient list on first use. Background jobs can now pick up an overdue scouting or custom order alongside the regular character check. The backup verifier groups local exports into a single import transaction in a scratch database. UI, Worker and local tools only. Existing saves, permissions and schema through 0023 remain compatible. No deployment or migration.
- Local development, 03.8a. Reduced wallet startup JavaScript and made ledger pages quicker to open. Maps, hirelings, player management and DM checks load on demand with a retry that keeps the current session and edits. Inactive screens reuse confirmed data while checking for new revisions. Added [performance checks](docs/architecture/performance.md) for player and DM workflows, including recovery after a download fails during an automatic save. UI and local tests only. No change to the database, login lifetime, wallet permissions, navigation or live app.

- Local development, 03.8. Expanded the DM's [Backend status](docs/architecture/administration.md) panel with schema checks through 0023, job delays and retries, save activity, recovery checks and an anonymous summary. DMs can review local drafts and verify pending saves without resending them. The Worker keeps an unresolved failure marker until the affected character succeeds. Verified against local D1 and disposable databases with late migration gaps, changed triggers, failed jobs, damaged uploads and inconsistent account totals. Updated the UI, Worker and local launcher. No schema migration, import, external delivery or deployment.

- Local development, 03.7. [Server time and background jobs](docs/architecture/server-time.md) run scouting, custom missions, field projects and month-end population with the browser closed. The local launcher checks for due work and catches up after downtime. The UI shows a pending order until confirmed, the DM retains Complete Mission and old drafts can still be reconciled. Custom orders keep the selected officer and use the campaign calendar without requiring Discord in this fork. Delivery stays disabled. Verified with synthetic overlap, retry, rollback, reporting and missed-date tests. Updated the UI, Worker and local launcher together. Existing 0023 schema, no import, migration or deployment.

- Local development, 03.6. [Automatic saves](docs/architecture/automatic-saves.md) now cover player and DM journal, roster and territory edits, including work on another player's character. Removed the manual push controls. Older unpublished DM drafts require review before sharing. The app checks for competing changes and saves queued edits across character switches. The Worker updates journal and hex revisions in the same transaction as each write and checks previous field and tithe values. Verified with synthetic player and DM profiles, interrupted saves and a restored database. UI and Worker use the existing 0023 schema. No import, migration or deployment.

- Recorded [contacting sages](MEMORY.md#step-12--factions-and-diplomacy) as a future diplomacy feature for Step 12. Design note only.

- Local development, 03.5. Added [persistence and recovery](docs/architecture/recovery.md) for interrupted commands, local drafts and scouting timers. Players and DMs can check a save without repeating it, compare pending edits with the campaign and download their working copy. DM pushes preserve concurrent roster additions. Custom missions retain their creation IDs. Added lost-reply, conflict and permission tests and verified a synthetic backup by restoring it into a new database and reopening with empty browser storage. The UI and Worker use the existing 0023 schema. No migration, import or deployment.

- Local development, 03.4. Centralized [permissions and access control](docs/architecture/permissions.md) for 107 API actions. Recheck the current role, character control and treasury access during saves, reads and retries. Hide anonymous login choices and protect DM details across role changes. Verify saved D1 sessions before reopening cached campaign data, preserve separate drafts and scope recovery downloads to the active account. Added tests for revocation during sign-in, saves and reads, including after a commit. The UI and Worker use the existing 0023 schema. No migration or deployment.
- Local development, 03.3. Added [versioned API contracts](docs/architecture/contracts.md) for the app and Worker, preserving unversioned requests. Wallet checks after an uncertain save and versioned ledger pages cannot initialize a wallet or collect payments. Ordinary owner openings still process due payments. Added compatibility, validation, replay and read-only tests. The UI and API changes belong together on the existing 0023 schema. Performance optimization and code splitting are planned for 03.8a. No migration or deployment.
- Local development, 03.2. Moved journal, hireling, force and territory saves into [shared application services](docs/architecture/services.md). New hirelings and forces retain their creation ID so an interrupted save can be reconciled with later edits. Added tests for lost replies, conflicting changes, character switching and separate player and DM sessions. Uses the existing 0023 schema. No UI redesign, feature retirement or deployment.

- Local development, 03.1 follow-up. Moved Complete Mission from retirement review to an [open question for map movement and campaign time](docs/step-03.md#open-question-for-steps-08-and-09). The DM control is unchanged.

- Local development, 03.1 follow-up. [Marked outdated functions for later review](docs/architecture/retirement.md) and identified workflows that need a replacement before retirement. Documentation only. All features remain available.

- Local development, 03.1. Documented [application architecture and data dependencies](docs/architecture/overview.md), including the API, D1 schema, browser drafts and timers. Recorded the remaining conditions for retiring Push to Sheet. Documentation only. No application, database or deployment changes.

- Local development, 02.8. Rechecked ownership and roles when committing transfers and debt decisions, kept scheduled debt payments behind pending recurring charges and tightened checks on opening histories. Filtered ledger pages now reuse a single search. Added repeatable stress tests, stricter backup verification and a recovery rehearsal. No database migration or permission change for player funding.

- Local development, 02.7. Player Management now shows the DM each active character's wallet and searchable ledger. The DM can add or remove exact coins with a player-visible reason. Players retain independent funding of their own wallets. Reviewing someone else's wallet no longer collects recurring expenses. Uses the existing 0023 schema.

- Local development, 02.6. Added categories, searchable history and expandable transaction details to wallets and treasuries. Migrations 0022 and 0023 link existing entries to their source events and record attribution for new postings. Backup verification checks those links.

- Local development, 02.5. Added requests, explicit debt approval, installments, one-time scheduled settlement and payment history in the wallet. Migration 0021 stores terms and decisions in D1. No debt or payment is created by default. Step 03 now includes server persistence for remaining browser drafts, synchronization and timers.

- Local development, 02.4. Transfer exact coins between active purses and authorized territory treasuries. Review payments before sending, share a wallet code for private lookup and inspect treasury history as the owner or DM. Migration 0020 adds recipient lookup and duplicate transfer protection. Backup verification checks both sides.

- Local development, 02.3. DMs can share a specific territory treasury with a character and change or revoke their permissions in the wallet. Migration 0019 records access changes separately from money. Existing purses and treasuries start with no delegates.

- Local development, 02.2a. Removed the lifetime transaction cap. Full Ledger pages through history with balances after each entry. Exports include all pages. Added balance checks during backup verification, protected funded characters from deletion and corrected short-month recurring dates.

- Step 02.2 introduces independent account IDs, account histories and paired transfer records. Local migrations 0016 and 0017 preserve the previous D1 ledger and reuse the same account on entity reimport. The existing wallet screen and current access rules continue to apply. No hosted changes.

- Step 02 moves the fork's character wallets to local D1 migration 0015. Wallet edits, purchases, recurring schedules, reversals and treasury transfers persist across logins. Explicit paid game actions use the D1 purse. Previous device wallets remain available for export. UI and Worker use the database wallet together. No live data imported or deployed.

- Added Quick Login as DM and Quick Login as Player on the local development sign-in screen. Both use normal authentication with the seeded test accounts. No schema changes or deployment required.

- Created the offline development branch from 4605352. Added a loopback-only launcher, dedicated synthetic D1 database, local UI banner and tests for blocked deployments and remote database commands. External notification delivery and scheduled triggers are disabled. Removed prebuilt distribution and build caches from the fork. No hosted deployment or production database change.

## v1.7.0 — 2026-12-15

### Club games and attendance

- Store club games, capacity, member sign-ups, and attendance in D1. Referees and administrators can manage games, add members or named guests, and correct attendance; sign-ups default to attended.
- Support reusable, revocable guest keys with optional expiration, bound to one guest on first use. Administrators can correct a guest's name, and referees and administrators can remove mistaken sign-ups.
- Return guest key identifiers and hints only to schedule managers for attendance reporting; full keys remain private. Schedule signup dates use Eastern time.
- Store an optional last name in profile data without clearing it when older clients omit the field. Existing accounts require no migration for this field.
- Requires the updated API and database migrations 0012–0014. Existing campaign data and the legacy schedule remain unchanged; old games are not imported automatically.
- Document the existing requirement for a clean committed checkout when publishing to Cloudflare.

**Validation:** D1 tests (86), D1 TypeScript checks, formatting, four backup tests, and six deployment guard tests passed.

## v1.6.0 — 2026-12-10

### Site user roles and setup keys

- Add site administrator, club membership role, and independent referee management for existing active accounts.
- Add administrator-managed, hashed, single-use expiring member setup keys with retained status and a separate permanent deletion action. Existing configured shared setup keys remain supported.
- Requires database migrations 0010 and 0011 and the updated API. Existing users default to player, and existing campaign DMs receive the independent referee assignment. Campaign roles and data are preserved.

**Validation:** D1 tests (75), D1 TypeScript checks, and formatting checks passed.

## v1.5.2 — 2026-12-09

### Member profile updates

- Add an authenticated profile update for display name and login email, requiring the current password. Existing sessions and player data remain compatible; no database migration is required. The API must be deployed for website profile editing.

**Validation:** D1 tests (72), D1 TypeScript checks, and formatting checks passed.

## v1.5.1 — 2026-12-09

### Delete club documents

- Allow site administrators to delete club documents and their stored parts.
  Member and campaign permissions remain unchanged; no migration is needed.

**Validation:** Formatting and API TypeScript checks, all 71 API tests, four
backup tests, and a Worker deployment dry run passed.

## v1.5.0 — 2026-12-09

### Larger club documents

- Support PDF documents up to 5 MiB using chunked storage, while keeping existing
  documents readable and retaining the 32 MiB total encoded storage limit.
- Database migration 0009 is required; existing player and campaign data remain compatible.

**Validation:** API TypeScript and formatting checks, all 70 API tests, four
backup tests, the local D1 migrations, and a Worker deployment dry run passed.

## v1.4.0 — 2026-12-03

### Member-only club documents

- Add private PDF document storage with member-only reads and site-admin-only
  uploads. Limit PDFs to 1 MiB and total encoded document storage to 32 MiB.
- Requires database migration 0008. Existing game data and permissions are
  unchanged.

**Validation:** Formatting, API TypeScript checks, all 67 API tests, and all
three backup tooling tests passed.

## v1.3.2 — 2026-12-03

### Allow the society website to access the API

- Add the society website origin to the API allowlist, preserving existing
  player manager and local development origins.
- No database migration or import is required. Deploy the API for the change
  to take effect; the player manager UI does not need deployment.

**Validation:** All 66 API tests, API and frontend TypeScript checks, and
repository formatting checks passed. No Cloudflare deployment was performed.

## v1.3.1 — 2026-12-03

### Validate website administration access

- Return the site administrator flag for the authenticated account at login and
  provide a session validation action for the website.
- Add a server-side administrator access check independent of the DM/player
  campaign role; changes to the flag take effect on the next request.
- No user accounts are promoted and no user-management actions are added.
- Stabilize existing demo-wallet tests by fixing their date, so later recurring
  wages do not change the expected starting balance.

**Deployment:** API revision `d2fe31d` was deployed to the society Cloudflare
account on 2026-12-03. Migration 0007 had already been applied. No UI deployment
or workbook import was required.

**Validation:** All 66 D1 tests passed, including independent site-admin and
DM permissions, session validation, and immediate revocation checks. Worker and
frontend TypeScript checks, repository formatting checks, and all 167 frontend
tests passed. The Wrangler API dry run passed; no separate staging deployment
was performed. After deployment, the health endpoint responded successfully and
the administrator check rejected a request without a session.

## v1.3.0 — 2026-12-03

### Prepare website administrator accounts

- Add a site administrator flag independently of existing DM/player campaign roles.
  Existing and new accounts default to non-administrator; no account is promoted.
- This schema change alone does not enable administration or grant API permissions.
  Server-side authorization and administrator management still need implementation.

**Deployment:** Migration 0007 was applied to the society D1 database on
2026-12-03 after a verified backup and local restored-backup rehearsal. No
workbook import was required. No API or UI behavior changes are included, and
no API or UI deployment was performed.

**Validation:** All 65 D1 tests passed, including migration coverage for existing
and new accounts, role independence, and the allowed flag values. Worker and
frontend TypeScript checks and repository formatting checks passed. Wrangler
also applied all migrations to an isolated local D1 database. A verified live
backup was restored in memory and migration 0007 passed integrity and role
preservation checks against that copy. After migration, the live database reported
no pending migrations and no accounts with administrator access.

## v1.2.4 — 2026-10-30

### Stop repeated checks for pending DM drafts

- Do not start the 2.5-second automatic-save timer for a DM viewing another
  player's character. Those drafts remain local until an explicit Push to Sheet.
- Keep ordinary background reads, explicit DM pushes, and automatic saves for
  player-owned and DM-owned characters. Wallet storage and backups are unchanged.

### Stable dropdown status during background work

- Hide dropdown loading bars, changing refresh labels, and busy announcements for
  routine background reads and automatic saves. Pending, offline, storage-failure,
  and error feedback remain available; refresh stays disabled while work is active.
- Keep progress for initial loading and explicitly requested refreshes or pushes.
  Automatic saves also stay quiet beside the character name.
- At the user's request, these related refresh fixes share v1.2.4. Desktop and
  mobile version labels continue reading that version from package.json.

**Deployment:** Rebuild/deploy the UI from a clean committed checkout. No API
update, database migration, or workbook import is required. The DM timer fix in
commit fac000c was deployed on 2026-10-30; the dropdown changes are prepared locally
and have not yet been deployed.

**Validation:** All 167 frontend tests passed, including DM draft scheduling,
explicit pushes, automatic saves, slow background refresh, manual refresh, pending,
offline, and error feedback coverage. TypeScript checks, production build, and
formatting checks passed. Build reports a chunk-size advisory; no lint script is
configured.

## v1.2.3 — 2026-10-28

### Quiet automatic refresh

- Routine automatic campaign checks no longer show Updating/progress beside the
  character name or change the header to Refreshing campaign.
- Initial loading, manual refreshes, saves, errors, and detailed dropdown progress
  remain visible. Automatic checks and data synchronization continue unchanged.
- Desktop and mobile version labels now read v1.2.3 from the package version.

**Deployment:** Rebuild/deploy the UI from a clean committed checkout. No API
update, database migration, or workbook import is required. Prepared locally;
not confirmed deployed.

**Validation:** All 164 frontend tests passed, including quiet automatic refresh
and visible manual refresh coverage. TypeScript checks, production build, and
formatting checks passed. Build reports a chunk-size advisory; no lint script is
configured.

## v1.2.2 — 2026-10-19

### Sign-in and password recovery

- Removed the player-name dropdown from D1 sign-in. Players now enter only their
  email and password, without waiting for a player list to load.
- Changed D1 password recovery to identify the account by email.
- Kept display-name entry during registration and the existing name selector for
  the legacy Google Sheets backend.
- Normalize email capitalization and surrounding whitespace while preserving
  passwords exactly as entered. Added email autofill support.
- Prevent duplicate submissions while a request is running and keep recovery
  questions tied to the email used to request them.
- Check that an email-only login response belongs to the requested email before
  saving its session.
- Retained support for older login/recovery requests containing a player ID.
  Login throttling uses the same account bucket across old and new requests.

**Deployment:** API first, then rebuild/deploy the UI. No database migration or
workbook import required; existing accounts and passwords remain valid.

**Validation:** 163 frontend tests, 64 API tests, frontend and Worker type checks,
production build, and formatting checks passed.

## v1.2.1 — 2026-10-19

### Version visibility on mobile

- Display the app version beneath the character name in the mobile header, where
  the sidebar is hidden.
- Use the same version source for mobile and desktop.

**Deployment:** Rebuild/deploy the UI. No API or database update required.

**Validation:** Production build passed.

## v1.2.0 — 2026-10-19

### First displayed version

- Established `v1.2.0` as the numbered baseline for the current D1 app.
- Display the version beneath the campaign name in the desktop sidebar.
- Read the displayed version from `package.json` and document the numbering
  scheme.

### Territory sync fixes included in this baseline

These fixes were prepared immediately before numbered releases were introduced:

- Treat saved Develop Land results as confirmed campaign data rather than queue
  them again as unsaved field edits.
- Preserve both returned hex updates and any newer local edits.
- Acknowledge territory revisions after successful saves and explicit campaign
  refreshes so the next edit does not trigger a false conflict.
- Describe conflicts as campaign updates instead of attributing every change to
  the DM.
- Add **Download working copy** and **Load campaign copy** beside territory
  conflicts. Replacing pending edits requires confirmation; failed or cancelled
  refreshes keep the local draft.

**Deployment:** Rebuild/deploy the UI. These changes require no additional D1
migration or workbook import.

**Validation:** Territory sync fixes passed 157 frontend tests and type checks.
The production build, including the initial version label, passed.

## Maintaining this history

For each app update, add an entry containing the version, date, user-visible
changes, relevant data or compatibility effects, deployment requirements, and
checks actually completed. Keep new entries above older versions. Move any
applicable Unreleased notes into the numbered entry when preparing that version.

Do not guess older version numbers, test results, deployment dates, or deployment
status. Record confirmed deployments separately when that information is known.
