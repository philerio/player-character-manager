# Campaign Manager · Master roadmap

| Step             | Purpose                                     |
| ---------------- | ------------------------------------------- |
| 00               | Repository audit                            |
| 01               | Project fork and isolated local environment |
| [02](step-02.md) | Financial infrastructure                    |
| [03](step-03.md) | Application architecture and API            |
| [04](step-04.md) | Character management and AD&D sheets        |
| [05](step-05.md) | Messaging and notifications                 |
| [06](step-06.md) | GM command center                           |
| [07](step-07.md) | Grok Bot integration                        |
| [08](step-08.md) | World map expansion                         |
| [09](step-09.md) | Transportation and campaign time            |
| [10](step-10.md) | Territory and economy                       |
| [11](step-11.md) | Hidden loyalty and conduct                  |
| [12](step-12.md) | Factions and diplomacy                      |
| [13](step-13.md) | Play-by-post adventures                     |
| [14](step-14.md) | UI/UX overhaul                              |
| 14.12            | Player’s Guide                              |
| 15               | Integration testing and migration           |

## 09 · Transportation and campaign time

[Step 09](step-09.md) is complete locally through [integration, recovery and performance](architecture/travel-integration.md). [10.12a](step-10.md#inns-taverns-and-travel-rations) connects meals and lodging to new land journeys. Preserve stored travel decisions when adding prices for passage, magical delivery and other services.

## 08 and 10 · Manage property from the map

Give players a dedicated **Territories** tab with a switcher for **all regional hexes owned by the selected PC**. Let the player view and manage any of those holdings remotely, including issuing eligible orders. Keep the selected holding and subhex separate from the character’s physical location and World view. Switching holdings never moves the PC, changes the journey or grants new discoveries. Check ownership again when changing characters.

Use the [same property screen](step-08.md#property-management-from-the-map) for direct links from **World**. Highlight controlled land and preserve the selected parcel when returning to the tab.

- **08.11–08.14** connect ownership to the shared property screen, support [land orders and project review](architecture/land-projects.md), show known work progress and test phone and desktop layouts.
- **09.11** adds [immediate remote orders and automatic project timing](architecture/remote-orders.md). Crew size and the amount of land to work determine duration. The DM confirms results.
- **10** adds the territory rules for workers, assets, taxes, treasury costs, prerequisites, production and land improvements to the same screen.

**Whole-subhex improvements.** Remove percentage allocation from new land orders in the [next land design pass](step-10.md#whole-subhex-improvements--design-decision-for-a-later-pass). Preserve earlier partial projects and their capacity. Under the [building catalogue](step-10.md#building-catalogue-and-placement), buildings belong to settlements and leave farms intact. Forts, keeps and watchtowers can stand alone. Only standalone travel inns require a road.

Consider a separate **holding overview** in Step 10, based on the second Ignis Keep mockup. Let players review finances and assets across an entire holding, then choose a land register entry to open that exact subhex on the map. Preserve the way back to the register.

- Show the treasury alongside monthly income and expenses, available and assigned workers and reserves by commodity. Distinguish an unknown figure from a recorded zero.
- Candidate details include land use and work status, trade and tax receipts, wages, upkeep, unpaid taxes, idle workers, active orders and projects needing attention. Keep the taxable population distinct from the total population.
- See [14.6 for holding navigation](step-14.md#146--territories-land-orders-and-economy). The mockup illustrates the desired information. Its example figures, tabs and labels are provisional.

## 10 · Trade, commerce and supply networks

**[Automatic NPC markets and orchard balance](step-10.md#trade-and-automatic-npc-markets).** Infer supply and demand from the map, settlement size and defaults. NPC settlements require no manual setup or ongoing farm simulation. Ordinary commerce and agreements share limited buyers, available goods and transport capacity. Test saturation pricing, orchard maturity and the cost of imported food. Preview the likely net return and food risk before planting.

**[County capitals and unrolled hexes](step-10.md#county-capitals-and-unrolled-hexes).** The printed Damocles cities, towns and castles mark county capitals. Allow for large settlements beyond those markers. Estimate surrounding trade automatically through the capital and replace the relevant estimate as the DM establishes each hex. Keep direct trade and county trade within the same limits.

**[Food import costs](step-10.md#food-imports-and-distance-to-county-capitals).** Base ordinary imports on the nearest reachable county capital. Longer routes to player holdings raise freight costs under comparable conditions. Show food and delivery charges separately.

[Existing campaign setup](step-10.md#setting-up-an-existing-campaign) keeps agriculture specific to player holdings. The DM can place completed improvements while a holding is on hold. In the trade step, allow direct setup of existing agreements and supply on any paused holding, including S13, with no wait or diplomacy.

[Settlement orders](step-10.md#settlements-and-food-distribution) include directing harvests and imports by settlement, founding a Thorp at a keep or castle for 1,000 gp with adequate food, normal growth thereafter and a player-designated capital per hex. A capital of Town size or larger appears on the regional map.

The [10.1 audit](architecture/territory-economy-audit.md), [10.2 holding records](architecture/holding-records.md), [10.3 population and workforce](architecture/population-workforce.md), [10.4 land capacity and commodities](architecture/land-capacity.md), [10.5 production, consumption and storage forecasts](architecture/harvest-forecasts.md), [10.6 raids and changes of control](step-10.md#106--raids-conquest-and-changes-of-control), [10.7 rent in coin and goods](step-10.md#107--rent-in-coin-and-goods), [10.8a commodity pricing and automatic market calculations](architecture/county-markets.md), [10.8b food imports and freight](architecture/food-freight.md), [10.8c orchard balance and profitability](architecture/orchards.md), [10.8d standing trade agreements and supply planning](architecture/supply-planning.md), [10.8e treasury funding and shipment delivery](architecture/shipments.md), [10.8f food shortages and settlement growth](architecture/harvest-forecasts.md#108f--month-end-food-and-population) [10.9 taxes, rent and upkeep](architecture/holding-accounts.md) and [10.10 mine income and expenses](architecture/mining.md) are complete locally. The holding treasury receives mine proceeds and pays operating costs. Residents run workshops off screen.

**[10.10a Commodity stores and allocation](architecture/commodity-stores.md)** is available locally. Lords can sell, reserve, transfer, allocate or gift stored ore and rent in kind. Project materials stay committed pending a DM ruling. PCs can collect goods using available transport or arrange delivery.

**Planned for Step 10.** A holding can feed its population through local production, imports or both. Run ordinary farming, seasonal harvests, storage and consumption automatically. Players can develop land and change priorities without assigning fields or collecting each harvest. Count the harvest once at All-Harvest. Monthly estimates are forecasts. Keep food stores, commodity value and treasury receipts distinct.

**Trade flow.** A holding can agree on quantities and prices with a county market or another player holding for one or more harvests or until canceled. After agreed deliveries, ordinary merchants quote available supplies for the remaining gap. The lord can accept or decline each offer. The lord authorizes the first shipment. Continue on the same terms until halted or expired. Pause on any exception and send an Inbox decision. Count each shipment once and make the goods available on arrival. Respect route capacity, travel time and disruptions from Step 09.

Let players maintain a reserve, sell surplus above it, stockpile goods, negotiate terms or send a one-time shipment from the same overview. Show how long stores will last and flag a projected shortfall while there is time to act. Imported staples and their freight require a subsidy from the holding treasury. Residents may leave when reserves and funded deliveries fail to cover their needs.

**Pricing.** Review wholesale prices against ordinary wages, food costs, agricultural output, freight, manufacturing costs and AD&D equipment and service prices. Account for reasonable magical assistance. Check that a trading town can import its food and that a farming holding can sell a surplus without counting the same goods twice. The audit identifies test values and discrepancies. Final prices remain open.

Use [Diplomacy](step-12.md) to record negotiated tariffs, embargoes and treaties. Any economic changes are handled separately.

## 10 · Economy oversight

**[10.14 · Economy oversight, integration, recovery and performance](architecture/economy-integration.md)** is available locally. **DM Home → Administration → Economy overview** puts problems first and opens the existing holding controls. An active player holding sends its monthly results to the owner’s Inbox and keeps the latest report in the holding record. Time on hold stays frozen.

## 11 · Hidden loyalty and conduct

**[Step 11 · Private loyalty and morale](step-11.md)** is available locally. Open **Loyalty** from a selected character in DM Home, a decision or a hireling. Consult the reference, make an optional d100 check or keep a private note. The DM decides all consequences.

**[Step 12 · Factions and diplomacy](step-12.md)** is available locally. Start from Inbox, World or Hirelings. DM Home lists audience requests. Negotiate freely and save the terms with separate links and reader permissions. Relationships follow play and no economic changes are automatic.

**[13.1 · DM setup and opening scene](step-13.md)** is available locally. Prepare a private scene in DM Home or open one from ordinary play. Review the opening for a solo PC and start the exchange in Active chats. The player can read their sheet and reply immediately. The adventure stays open until the DM concludes it.

**[13.2 · Party integration](step-13.md)** is available locally. Select a travel party member, check who enters and review the opening. The adventure keeps its own roster and shared conversation even if the party changes.

**[13.3 · Adventure conversation](step-13.md)** is available locally. Players can combine speech and actions in one message and check **Private** to write to the referee. Each player sees only their own private exchanges and the party’s shared messages.

**[13.4 · Scenes and responses](step-13.md#ask-for-responses-and-advance-the-scene)** is available locally. The adventure leader has 24 hours to speak. Everyone can participate and the DM or authorized assistant decides when the conversation is ready for a ruling.

**[13.5 · Dice](step-13.md#roll-dice-in-an-adventure)** is available locally. The party sees requested rolls and voluntary PC rolls. The referee can roll privately or publicly, act for a PC or advance past unused requests.

**[13.6 · Combat](step-13.md#combat-at-the-table)** is available locally. Call for rolls in chat, tap a die or enter an expression in the separate roll box. End an adventure from its **In play** card. Use the sheet for reference. Players track their own HP and the referee handles initiative and enemy details.

**[13.7 · Character reference](step-13.md#character-reference)** is available locally. Open a participant’s sheet alongside chat or in a phone drawer. Players can tap their own HP and enter a new total. Rolls never apply damage.

**[13.8 · Referee tools](step-13.md#referee-tools)** is available locally. Check responses and rolls on the adventure card. Speak as an NPC and keep private notes in chat. The DM and assistant can both reply.

**[13.9 · Conclusion and awards](step-13.md#conclusion-and-awards)** is available locally. The DM reviews the ending and party totals. PCs receive equal XP shares automatically, decide how to divide treasure in chat and choose their own return locations.

**[13.10 · Integration and recovery](step-13.md#integration-and-recovery)** is available locally. Adventures check interrupted saves, preserve the original dice and XP, and handle concurrent replies and long histories. Restore checks cover private delivery, returns, awards and release dates.

**Current · [14.9 · DM Home and administration](step-14.md#149--dm-home-and-administration).** Next is 14.10, campaign settings and overrides. A future map editor should derive road and river connections from DM edits. After the first interface pass, produce a fresh illustrated overview of every system and screen for review before the Player’s Guide.

## 10 · Custom order conversations

**[10.13 · Custom order conversations](step-10.md#custom-order-conversations)** is available locally. Each new player order from **Request other work** has its own discussion. Open it from the order, **Active chats** or the DM’s **Needs your decision** entry. It keeps the original proposal, character, holding and subhex together.

The player, DM and authorized assistant can clarify scope, costs and terms remotely. Closing a discussion keeps the order pending. Either side can reopen it. Chat badges and history track replies without duplicate Inbox messages or decisions. DM notes remain private.

**Freeform rulings are text only.** The DM or authorized assistant finishes the order with a written ruling. The player manually records costs in Wallet and character changes on their sheet. Text mentioning coins, items, troops, XP or HP has no automatic effect.

Existing [structured projects](architecture/land-projects.md) retain their completion workflow.

## 10 · Establishments, purchases and results

**[10.11 Business ownership and special events](step-10.md#business-ownership-and-special-events)** is available locally. Negotiate through **Talk**. Only the DM can confirm a grant of land or a business in chat. Prices are settled manually. Business income accumulates on site and owners can collect in the same regional hex.

**[10.12a Inns, taverns and travel rations](step-10.md#inns-taverns-and-travel-rations)** is available locally. Inns offer lodging, board, meals and optional bedrest. Taverns sell meals and drinks and send requests through [proprietor chat](architecture/settlement-dialogue.md). Provisioners and smiths use equipment checkout. The remaining establishment actions follow in Step 10.

**[10.12b Stables, mounts and animal upkeep](step-10.md#stables-mounts-and-animal-upkeep)** is available locally. Buy and board a mount at a stable. Collect through Mounts & wagons from anywhere in the same regional hex. New land trips account for feed, party help and mandatory rest.

**[10.12c Equipment resale, repairs and smith commissions](step-10.md#equipment-resale-repairs-and-smith-commissions)** is available locally. Provisioners and smiths buy ordinary gear they stock. Repairs and commissions are negotiated in chat.

**[Teleportation circles](step-10.md#teleportation-circles)** are available locally at every named settlement on the regional map. One trip costs 1,000 gp for 1–6 PCs or 2,000 gp for 7–12. Party members approve their own contributions before the leader departs.

**[10.12d Temple services and magical delivery](step-10.md#temple-services-and-magical-delivery)** is available locally. Choose automatic wound spells per temple, review donations, and handle Heal and audiences through chat. Instant NPC letters cost 10 gp by default.

**[10.12e Recruitment and training](step-10.md#recruitment-and-training)** is available locally. Each visitor can check one daily troop offer per settlement, hire specialists at fixed wages, negotiate for henchmen and request level training through the existing DM review.

**[10.12f Moneychangers](step-10.md#moneychangers)** is available locally. Towns and cities offer exchange, free deposits and same-settlement withdrawals. Exchange and withdrawal fees start at 4%. Keep purse and local treasury deposits separate.

**[10.12g Docks and paid water travel](step-10.md#docks-and-paid-water-travel)** is available locally. Choose berths and share the cost of scheduled passage. Hire a vessel through dockmaster chat.

**[10.12h Guildhalls, libraries and noble audiences](step-10.md#guildhalls-libraries-and-noble-audiences)** is available locally. Negotiate guild orders and audiences in chat, send letters through the usual couriers or magic, and accept a DM's research terms at the library.

**[10.12i Shop inventories by trade](step-10.md#shop-inventories-by-trade)** is available locally. Provisioners carry expedition and ranged equipment plus basics for missing trades. Individual stock edits take precedence. Cleric requests use DMG rates and levels 5–7 require a city. Thieves can send custom orders to their guild.

| Establishment    | Planned actions                                                         |
| ---------------- | ----------------------------------------------------------------------- |
| Provisioner      | Shop, Sell, Talk                                                        |
| Inn              | Rent Room, Arrange Board, Talk                                          |
| Tavern           | Food & drink, Gather rumors, Carouse, Seek employment, DM request, Talk |
| Blacksmith       | Purchase, Sell, Repair, Commission, Talk                                |
| Armorer          | Purchase, Sell, Commission Armor, Repair, Talk                          |
| Weaponsmith      | Purchase, Sell, Commission Weapon, Repair, Talk                         |
| Temple           | Purchase, Seek healing, Hire cleric, Donate, Request audience, Talk     |
| Thieves’ guild   | Purchase, Custom order, Talk                                            |
| Stables          | Mounts & supplies, Board mount, Talk                                    |
| Recruitment      | Recruit troops, Seek henchmen, Hire specialists, Talk                   |
| Training         | View training, Request training, Talk                                   |
| Magical services | Send magical letter, Talk                                               |
| Guildhall        | Custom order, Talk                                                      |
| Docks            | Arrange Passage, Hire Vessel, Talk                                      |
| Moneychanger     | Exchange Currency, Deposit, Withdraw                                    |
| Library          | Research, Seek Information, Talk                                        |
| Noble residence  | Request Audience, Deliver Message                                       |

Include room and board, drinks and other ordinary consumables when setting prices and results. Keep establishment-specific proprietor profiles accessible to DMs from the conversation.

## 14 · UI/UX overhaul

Follow the [review through page 74](step-14.md). The [original comparison](../design/14.1/Desktop.png) and [first phone sketches](../design/14.1/Phone.png) predate six mobile destinations and End journey. The original mockup folder keeps its historical name. Step 14.5 now covers Wallet.

**Territory follow-up · work orders and founding settlements.** Revisit the [order rules](step-14.md#work-orders-and-founding-settlements--pending) for crews of 25 by default and 50 maximum, standalone buildings including watchtowers, roadside inns and settlement founding by dwelling. This is pending work.

**14.11 · Treasury transaction screen review and redesign (open).** Review the holding treasury’s transaction list and individual entries on desktop and phone with the DM. Include the current screens in the illustrated overview and agree on changes before treating this flow as approved. The earlier monthly accounts and personal Wallet reviews do not cover this screen. Preserve balances, links and correction history.

**DM review.** Players request adventures through New Event. Show one Active events list with Waiting tags and all authorized conversation types in Active chats. Archive outcomes, finished chats and correspondence threads in the campaign log. The DM Inbox uses Letters, Reports, Diplomacy and Sent. Reply as the original NPC recipient. Inspect holdings and passing PCs through the selected World hex and choose individual discoveries from a subhex. See [pages 44–62](step-14.md#pages-4462) for the administration, roster and map decisions.

**Settlement services and land.** Show only services under the settlement banner. Open each establishment with its own banner above the available actions or stock. Ordinary purchases resolve automatically after confirmation. Commissions require the DM in proprietor chat. Select a subhex directly on the territory map to see available orders. Show only exceptional control states. Keep land control on the map and omit the count from monthly results. Keep finances and aligned commodity columns in the holding record, stationing with fighting forces, and a simple list of work and improvements under Land. Manage agreements in Inbox → Diplomacy and list them at the holding. Show adventure and conversation notifications in Events → Active chats.

**Player navigation.** Show **World · Characters · Journal · Territories · Events · Hirelings** directly on desktop and mobile, in that order. Keep Wallet beside Inbox. Keep the regional map central. Open settlements and shops through the current hex. Offer an optional request for exploration details in any unbuilt hex. Visible regional settlements keep their available services accessible immediately. The whole character card opens World at the selected PC’s location. Tap the active name for the sheet. Show the relevant account from the sheet, travel panel and holding. Put conversations in Events and separate Letters and Reports in Inbox. Keep the active PC clear. Preserve the existing navigation until its replacement has been reviewed.

**World and DM Home.** Keep route, meals, transport and party invitations together after the player selects a destination. Owners can name holdings for everyone who already sees them on the map. Keep their coordinates visible. The DM reveals discoveries from occupied hexes. Keep Private notes beside New Event, Settlements & places below Events and Campaign log in Administration.

**Chat layout.** Align the signed-in user's own messages to the right and everyone else's to the left, including other party members, the DM, proprietors and assistant replies. Apply this from each viewer's perspective in active chats, encounters and history. Use two subtly different backgrounds from the app palette with strong text contrast. Keep names and timestamps legible on mobile and desktop.

**Ended encounters.** Keep the conversation in Events and preserve a visible unread ending for each participant until that person reads it. Then move their copy to History. Check a three-player encounter where only one has read the ending. Review whether Reports should link to that same ending without duplicating the alert.

**World settings tab for the DM.** Bring adjustable campaign rules together in one place. Include mine production and prices with the engineer comparison, prospecting odds, work times, county market conditions and the other editable world rules. Distinguish campaign defaults from local overrides and preserve the existing settings when moving the controls. Review the layout with the DM during the overhaul.

**Special event chat.** Design a compact DM-only way to grant land or a business from an ongoing negotiation. Show the recipient, location and proposed transfer before confirmation. Keep proprietor profiles and private rulings on the DM side. Playtest ordinary Talk through the [agreed purchase](step-10.md#business-ownership-and-special-events) on phone and desktop without exposing a purchase shortcut.

**Design review.** Review the [World, Wallet and Inbox brief](../design/14.5/World-Wallet-Inbox/World-Wallet-Inbox.md) with the DM when this step begins. It includes nine desktop and mobile mockups, behavior notes and verification checklists. Resolve differences with earlier plans at that time, particularly which items belong in the Inbox and where players make purchases.

The [Diplomacy and Hirelings brief](../design/14.5/Diplomacy-and-Hirelings/Diplomacy-and-Hirelings.md) informed 14.7. Negotiations stay freeform. The DM uses **New agreement** to save the outcome and separately selects the readers.

Review the [DM Home and Events brief](../design/14.5/DM-Home-and-Events/DM-Home-and-Events.md) alongside it. The five mockups cover the DM dashboard, a DM event, awarding money, the player Events list and the mobile view. Reconcile navigation, attention counts, event actions, rolls and awards with the earlier designs and the planned land and business grants. Save decisions on conflicts for the overhaul.

Consider the [Events character sheet brief](../design/14.5/Events-Character-Sheet/Events-Character-Sheet.md) for the player view. The [desktop](../design/14.5/Events-Character-Sheet/event-sheet/desktop.png) keeps the event list and chat visible beside a collapsible sheet. The [mobile](../design/14.5/Events-Character-Sheet/event-sheet/mobile.png) version expands an HP and AC bar into a drawer. Preserve the player’s ability to edit their own current HP from 13.7. Verify private character access, live updates, keyboard access and preservation of drafts, pending rolls and scroll position.

**Inbox.** Open a message, report or request in one view. Show who sent it, who it concerns, what happened, the full details and any action needed. Keep relevant controls in the same view without opening another window. Mark the item read automatically once its content is displayed and update the unread badge. A list preview or failed load leaves it unread. Reading an item never approves a request, sends a reply, settles a payment or clears a pending decision. Test this on phone and desktop.

**Food units.** Replace player-facing “person-days” with “food units.” One food unit feeds one person for one day. Show people supported and days of reserves first. Retain the current underlying quantity and saved balances.

**Property management and settlements.** Design and test [one Territories flow](../design/World-Adventures-and-Character-Play.md#property-management-and-settlements) on phone and desktop for comparing settlement food, allocating local production and imports, previewing growth and shortages, founding a Thorp, attracting settlers and designating a capital. Keep the selected holding and parcel in view.

**World and Territories.** Use the [three-screen phone mockup](../design/14.5/Territories-mobile.png) and [desktop orders mockup](../design/14.5/Territory-orders-desktop.png) with the [interaction brief](../design/World-Adventures-and-Character-Play.md#step-145--world-and-territories). World follows the active PC for movement, exploration, encounters and conversations. Territories lets the player choose any owned holding and manage it remotely. Use the whole holding card to open management. Replace the three buttons with a miniature subhex map. Move recruitment inside the holding and omit the Active missions shortcut. Keep rare import holds in DM setup. The proposed phone flow is **My territories → Overview → Map**. Link active orders directly to their parcels. The separate Orders tab, exact labels, artwork and sample values are illustrative.

**[Phone order flow](../design/14.5/Territory-order-cutout-mobile.png).** Center the actual selected tile, name, coordinates and known features in the expanded panel throughout [order selection, crew assignment and confirmation](../design/World-Adventures-and-Character-Play.md#issuing-an-order-on-a-phone). The [partial-height panel](../design/14.5/Territory-orders-mobile.png) shows neighboring land. Collapsing restores the wider map and retains the order draft. Tap the crew count to type a number or use the minus and plus controls. Preview available workers, duration, cost and the treasury change. Allow editing before submission. Treat the depicted price, workforce and duration as examples.

**Transition between maps.** From owned land in World, offer one shortcut to the same selected parcel in Territories. Preserve independent zoom and selection. Returning to World resumes the character’s view. The current local prototype has order controls on both maps. Test the dedicated Territories flow before changing navigation.

**Travel directly on the map.** Tap another regional hex for **Travel here**. Keep route, stop, party, meal and transport setup together before departure. On the active journey, show progress, arrival and **End journey**. End travel in the character’s current hex. Replace Pause and Resume. Show **Travel party** only for a travelling group. Omit Mounts & wagons from progress. The [review notes](step-14.md#world-and-travel) cover these changes.

**Manage owned land in place.** Selecting an owned subhex should show its population, current work, crew, available workers and common orders alongside the map. Give the order menu ample space beside the map on desktop and in a full-width sheet on phones. Remove the **Open property** step and nested menus from ordinary parcel actions. Keep travel in World. Open the full holding record only for broader accounts, assets or land management. Reuse the same controls in **Territories** for remote orders and switching holdings. Preserve the selection and zoom. Test a player checking progress and assigning workers without leaving the map.

**Bulk map reveals.** [Reveal map area](architecture/targeted-discoveries.md) now supports **Select all 61**, individual exceptions, one preview and one report per recipient. Test selecting cells directly on the map with mouse and touch as a further improvement.

**Travel invitations.** Show a box of clickable PC names in the inviter’s regional hex. A player should be able to select a nearby PC directly without typing or searching. Keep acceptance with the invited character’s player. The list should expose only the names needed to invite, keeping other rosters, exact subhexes and private records out of the picker. See [Parties and forces](architecture/parties-and-forces.md).

**Notification review.** Keep routine DM review and clearance silent for the player. Remove confirmations whose only purpose is to announce that a DM reviewed something. Retain messages with an actual outcome, requested change, bill or decision the player needs to act on.

Apply the [Chronicle UI standard](../design/Chronicle-UI.md) alongside the updated navigation decisions before writing the Player’s Guide.

- Test switching between multiple owned hexes from **Territories** on phone and desktop, including while the PC is elsewhere. Keep the current holding clear and make the other holdings easy to reach.
- Measure the steps to start frequent tasks and complete them. Count intentional confirmations separately.
- Keep Add funds, Record expense and **Transfer to other PC** in Wallet. Use a settlement moneychanger for local account transfers and personal coin storage. Buy gear at merchants. Preserve correction history for manual entries. Consolidate diplomacy in Inbox for review. Leave roster layout open for the user’s suggestions.
- Simplify navigation and remove duplicate controls. Keep common actions visible and secondary details available on demand.
- Check hierarchy, wording, consistency, readability and keyboard navigation. Design and test phone and desktop layouts separately.
- Recheck player and DM workflows, in-app guidance, privacy, saved state and performance after the redesign.

Review each flow before replacing working screens. Fix broken navigation, severe usability problems and performance regressions as they arise. Flag disruptive changes in advance.

## 14.12 · Player’s Guide

Version 2.0 includes [task-based player help](Players-Guide.md) in **Account → Player’s Guide** and an [illustrated PDF](../public/Players-Guide.pdf). Keep desktop and phone instructions in sync with the screens, including what happens automatically and when to ask for a ruling.

## 15 · Integration testing and migration

Rehearse a read-only export from the old app in an isolated staging database before migrating the campaign. Start with original character, territory, subhex and scouting records. Carry forward successful scouting without making players repeat it. Preserve unopened reports and historical evidence. Keep the original source intact.

Use [08.11 reconciliation](architecture/legacy-scouting.md) to check each character’s map and compare projected results before and after. Present missing, conflicting or unmatched data as DM exceptions. Let the DM fill gaps or have Campaign Bot prepare drafts. The DM reviews, corrects and explicitly clears each exception. Retain the source, decision and any unresolved cases across reruns. Verify that replay does not duplicate discoveries, apply orders, move money or send messages. Verify backup and rollback before switching over.
