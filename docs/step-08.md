# 08 · World map expansion

[Master roadmap](roadmap.md) · [08.1 map audit](architecture/world-map-audit.md) · [Chronicle UI](../design/Chronicle-UI.md)

**World** is one main tab for both players and DMs. **World** and **Territories** open the same [property screen](architecture/property-map.md). The first journey runs from Eordeweard to Damocles to M4 and back. Panning, inspecting and planning never move anyone, charge a wallet or advance the clock.

## Campaign decisions

- Keep three scales in one viewport. At world scale use the political map while continental data is incomplete. Preserve the Damocles geography, water, political boundaries, roads, island and printed labels. Everything on the supplied regional plate is common knowledge. Every local subhex is **three miles**. Eordeweard needs no continent-wide hex grid for Step 08. [Step 09](architecture/travel-rates.md) sets the regional travel scale at 27 miles per world hex.
- M4 is the local geometry reference. F5 supplies the newer layout and worksheet conventions. Use the [isometric pixel-art key](architecture/map-art.md) for terrain and site symbols. Both use 61 point-up cells. Keep referee originals, encounter keys, secret sites and private notes out of player assets. Use the map brief for access, panoramas and service rules where the older design guide differs.
- Verify the active character and its actual parent hex on the server. Only presence opens that local map for a player. DMs can inspect the whole campaign without selecting a PC. Character knowledge never merges by account. Only current observation shows live activity.
- The DM can record a place during play and reveal it selectively. Previously unknown places start hidden. Distinguish new construction from the later recording of a place that already existed. Preserve dated knowledge until another observation, report or reveal updates it.
- Use the existing Inbox, Command Center, approvals, history, permissions and transaction services. Keep Campaign Bot disconnected. Leave the travel simulation to Step 09 and the economic simulation to Step 10.
- Only the owning character can issue territory orders, including while away. Other characters can travel there and observe what they are allowed to see when present. Visiting, scouting or sharing a login with the owner grants no authority. Both local exploration maps stay closed during transit so the DM can build the destination during travel.
- Preserve successful scouting from the older app. The [08.11 rehearsal](architecture/legacy-scouting.md) uses fictional data. Step 15 is the campaign migration and final DM exception review.

## Property management from the map

Use the Ignis Keep reference as a layout example. The illustrated balances, workers, progress and controlled parcels are examples. Read actual values from the selected PC’s records.

- **08.11 · Ownership.** A linked active holding controls all 61 subhexes. A contested link grants no control. The server checks orders against the controller, including changes of character or ownership and two characters belonging to the same player. Fog and physical presence remain independent.
- **08.12 · [Two entrances, one screen](architecture/property-map.md).** Owners can open the same holding and selected subhex from World and Territories. Green outlines show control and gold marks the selection. The panel shows the region, controlled area, treasury, asset count, dated reports and existing territory and mission tools. On phones, expand **Details** for history. Remote management grants no exploration or live sight.
- **08.13 · [Land orders and projects](architecture/land-projects.md).** Owners can issue orders on part of a subhex, assign crews, run simultaneous projects and request custom work. [09.11](architecture/remote-orders.md) adds timed progress. The DM can correct progress, review results and confirm changes. Prospecting gets up to three completed surveys per subhex. Terrain odds, rolls and DM notes stay private.
- **08.14 · [Work visuals, integration and performance](architecture/map-work.md).** Show authorized work, preserve dated map knowledge and check both entrances, retries, revocation, zoom and touch. Verify workbook connections and map edge behavior.
- **Steps 09 and 10.** Decide order timing, costs, labor, taxation and production rules later. Consider a [separate overview for each holding](roadmap.md#08-and-10--manage-property-from-the-map) and measure taps again in 14.6.

## Building a map

### Authoring follow-ups in Step 08

Support a campaign-specific world image with editable country outlines, including islands, linked to each country’s regional map. Give the DM the same regional editing experience with or without a workbook or AI assistant. Regions need a grid, labels, terrain, routes and settlements that can be built by hand or filled from a spreadsheet. Keep permanent IDs independent of pixels, borders and labels. The current Eordeweard and Damocles artwork is the first example. The user-facing world and regional authoring tools are still planned.

At the local scale, use the [08.7a discovery and map change rules](architecture/map-editor.md#discoveries-and-player-actions) below. In the event and terrain work, reuse those changes for confirmed player actions. For example, destroying a camp should remove that site and the affected occupants without repainting its forest, river, road or other facts.

**For other campaigns**, the longer-term goal is a DM who can start an original world, name regions, lay out regional hexes and link them to local grids without needing the Eordeweard or Damocles assets. Keep the editor independent of those examples. Start with local maps in 08.7. Include a blank campaign in the later authoring tests when world and regional creation are available.

**A DM can make a map entirely by hand.** In 08.7, test a fresh local map with no bot, external account, workbook, image or campaign-specific template. Start on a blank grid, paint and erase terrain, place or move landmarks, sketch roads and rivers, then save, reopen, preview as a player and publish. Use the same editable draft for manual work and imports. Step 08.8 adds the site directory and 08.9 connects routes between maps.

Use classic isometric pixel art inside the original clickable hex shapes. Choose terrain with a brush or import it from an Inhabitants worksheet. Give each terrain four stable visual variants. Keep the same artwork on reload and avoid identical neighbors where possible. Use consistent silhouettes for each type of settlement, keep, castle, tower, ruin and other landmark. The DM can apply the same recognizable icon to multiple sites of one type.

Draw separate terrain, land use, water, route, site and activity layers. For example, a worksheet plain may have cultivated fields drawn on the reference map. Review those layers independently. Never infer the whole route from the terrain column. Keep DM-only information, encounter population and undiscovered sites out of player assets. Animate a logging crew only during visible work. Show thinning trees as the saved work progresses, then leave cleared ground until someone issues another order. An absent character keeps their last known terrain.

**Map Bot already produces a map image and an Inhabitants spreadsheet.** Support these two outputs together in 08.7. Let the DM choose a parent hex once and attach the pair to one draft. Use the spreadsheet for editable cell data and the image as a private alignment reference. Show a grid over the image for comparison with the rendered draft. Highlight missing or invalid cells. Let the DM correct mismatches without regenerating the map. Never send a referee image to players. No direct bot connection is required to use the two files.

The DM can start with a blank grid or upload a workbook exported from Google Sheets as `.xlsx`. Use the existing Inhabitants columns to place terrain and proposed sites. Let the DM fill gaps visually, including drawing roads and rivers between cells. Keep private content separate. Preview the result as a specific character, compare against the saved version and publish explicitly. Handle maps without a workbook and workbooks without matching artwork. Players can pan, zoom and tap places on the rendered map. A spreadsheet is never required for play.

Campaign Bot can eventually prepare the same draft from the DM’s directions or an authorized source. Flag invented details and missing information for review. A pending proposal cannot change geography, reveal a site or notify a player. Check the saved map version again on approval. Keep the manual workflow usable while the bot is disconnected.

## Sequence

| Step  | Deliverable                                                                                                                                                                          |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 08.1  | **Local audit and public atlas available.** Inspect existing editors and assets, check coordinates and open the two shared maps from the new World tab.                              |
| 08.2  | **[Geography and coordinate architecture](architecture/geography.md) complete locally.** Permanent map, region, hex and site IDs, public map query and legacy links.                 |
| 08.3  | **[Character location and presence](architecture/character-presence.md) complete locally.** DM placement, player travel, private positions and visit checks.                         |
| 08.4  | **[Character knowledge and visibility](architecture/character-knowledge.md) complete locally.** Exact sightings, visit-specific visibility and dated memories per PC.                |
| 08.5  | **[Interactive local viewer](architecture/local-viewer.md) complete locally.** 61 selectable cells, character switching, layers, zoom, view restoration and scouting markers.        |
| 08.6  | **[Three-scale map and access testing](architecture/map-access-testing.md) complete locally.** Verified travel, distinct PC views, remote owner orders, loss of access and recovery. |
| 08.7  | **[DM map editor and workbook import](architecture/map-editor.md) complete locally.** Paint, import, compare, preview and publish a 61-cell map.                                     |
| 08.7a | **Regional terrain and discoveries available locally.** Wheel and pinch zoom, direct DM access, scouting snapshots, selective reveals and assistant map files.                       |
| 08.7b | **Local fog and scouting available locally.** PC and troop scouting, DM reports, small settlements on passage, pine terrain and a whole-cell eraser with undo.                       |
| 08.7c | **[Spreadsheet-driven map creation](#087c--spreadsheet-driven-map-creation) available locally.** Download the template, preview a map and choose individual changes on reimport.     |
| 08.8  | **[Settlements and points of interest](architecture/site-directory.md) available locally.** Search, draft, link or move named places from DM Home or a selected cell.                |
| 08.9  | **[Routes, waterways and crossings](architecture/routes.md) available locally.** Reuse drawn segments, mark crossings and match neighboring exits.                                   |
| 08.10 | **[Targeted discoveries and notifications](architecture/targeted-discoveries.md) available locally.** Preview the audience and report. Search remembered places and plan a return.   |
| 08.11 | Reconcile older successful scouting, preserve unopened reports and connect territories. Keep Complete Mission available pending Step 09.                                             |
| 08.12 | Layer terrain, roads, water, sites and controlled land. Open the [shared property screen](#property-management-from-the-map) from World or Territories.                              |
| 08.13 | Issue orders on controlled parcels, manage crews and record persistent changes. Clearing woods does not automatically create farmland.                                               |
| 08.14 | Show authorized work activity with reduced-motion support. Benchmark a populated M4 before expanding the art library.                                                                |
| 08.15 | Add settlement panoramas, editable presets, optional safe city attachments and services. Keep settlements within the three scales.                                                   |
| 08.16 | Support routine provisioner purchases using the catalogue, wallet, inventory and encumbrance with one confirmed transaction.                                                         |
| 08.17 | Route other service requests to DM Home for clarification, deferral or a ruling. Keep private notes separate.                                                                        |
| 08.18 | Connect history and authorized Campaign Bot lookups and map drafts. Use the same format, validation, visual editing and DM publication decision as imported maps.                    |
| 08.19 | Test integration, interrupted saves, recovery, permissions, performance and phone and desktop layouts.                                                                               |

## 08.16 · Provisioners and coin storage

[Provisioners](architecture/provisioner.md) inherit the PHB selection until the DM or authorized personal bot edits that shop. Only the visiting character’s carried purse pays. Preview the resulting gear, change and movement before confirmation. Allow an overloaded purchase after warning. Wallet supports separate storage balances by location note. Every coin in the purse counts toward carried weight.

## 08.15 · Settlement panoramas

Use [Panorama & services](architecture/settlement-panoramas.md) in the DM directory for editable service presets, visitor previews, safe artwork and local establishments. A Thief level is required for black markets and thieves’ guilds. Keep the view inside World.

## 08.17–08.18 · Face-to-face dialogue

[08.17 · Active chats and service requests](architecture/settlement-dialogue.md) is available locally. Start in person with the chosen NPC or establishment and finish the same exchange from anywhere. Either side can end a chat. Give chats their own unread badge and history. Keep the Inbox separate. DM Home shows incoming requests. Use settlement size defaults, with subsistence below hamlet size requiring a ruling.

The DM sees the establishment and location in the queue and can open its private proprietor profile in chat. Smiths use **Purchase** to open individual inventories with existing gear checkout. The [remaining establishment actions](roadmap.md#10--establishments-purchases-and-results) wait for Step 10.

[08.18 · Direct replies, history and private map drafts](architecture/campaign-bot-world.md) is available locally with migration 0061. Either the DM or authorized personal assistant can answer the current chat or letter. No assignment or reply approval is required. The owner sets conversational rules with their assistant. Players see the normal speaker. DMs see who answered. Account authentication, the access switch, privacy checks and duplicate protection still apply.

Each successful map edit through the assistant API sends one **AI Assistant edited map draft** notice to the paired DM. Keep the draft private until DM publication. Discoveries and rulings retain their own review steps. The local bot stays disconnected.

## 08.19 · Start World at the active character

[World integration and recovery](architecture/world-integration.md) is complete locally. World opens at the selected PC’s verified subhex, regional hex or printed settlement. Travelers see the destination on the regional map. Unplaced PCs and DMs start on Eordeweard. At full extent, zoom out again with the wheel, pinch, minus key or button to browse the next scale. Travel still requires confirmation. A failed draft save keeps the DM in the editor.

## 08.10 · Targeted discoveries and notifications

Use [Reveal discovery](architecture/targeted-discoveries.md) on DM Home or a local subhex. Choose the PCs each time and review the exact dated Inbox message. Rumors identify a broad area. Located marks the site. Only Visited or Surveyed unlock the named destination. Discovery never bypasses presence, travel restrictions or route privacy.

## 08.9 · Routes, waterways and crossings

Use [Routes & crossings](architecture/routes.md) from DM Home or **Routes** at a selected cell. Reuse hand-drawn and imported segments. Confirm reciprocal exits across regional hexes. Record road quality, river navigability and explicit bridges, fords or ferries. Leave unknown details unset. A road intersecting a river supplies no evidence of a crossing. Scouting reveals ordinary local segments, confirmed crossings and exit directions. Keep secrets and destination codes for explicit DM reveals. Step 09 uses these records for movement and travel times. Step 10 handles construction, upkeep and economic improvements.

## 08.7c · Spreadsheet-driven map creation

The [DM editor](architecture/map-editor.md#optional-imports) accepts the original eleven columns and the [new template](../public/Inhabitants.xlsx). In **World → Open local map → Edit map → Import**, choose **Download Inhabitants Template**. The 61 printed coordinates are text. Use the dropdowns and the separate instructions, fictional example and optional Sites worksheet.

Use the optional [Population worksheet](Inhabitants-for-Grok-Bot.md) to assign separate communities to named sites or to a subhex. Review the breakdown in the DM preview before publishing.

- Enter fields, roads and rivers or draw them by hand. Each route links adjacent cells in both directions. Connecting different regional maps belongs to 08.9.
- Several landmarks can share one cell. Give each site its own discovery rule, show one symbol and count only visible sites. Keep settlement knowledge, scouting and DM-only details separate.
- Inspect the generated map before **Apply to draft**. On existing maps, keep campaign edits by default and choose changes individually. Check the character preview and review the saved draft before publishing.

## Milestone checks

1. **Geography and access, 08.1–08.6.** Select all 61 local cells at phone and desktop widths. Verify that absent characters cannot retrieve local data even by direct request. Preserve known regional destinations. Remove restricted details, subscriptions and cached data on departure or character switch. Recheck after reconnect.
2. **Discovery, 08.7–08.11.** During play add a hidden hamlet using name, type and parent hex. Reveal it only to the selected party. Verify another character cannot find it and a former visitor can plan a return without seeing the local map. A rumor may omit precise coordinates. A village appears to all who can open the local map.
3. **Dynamic terrain, 08.12–08.14.** Start, pause and complete clearing at Ignis Keep. Reload each state. Verify persistent terrain and that distant observers retain the last report. Never use animation time for progress or expose scouting deadlines.
4. **Settlement interactions, 08.15–08.19.** Create a settlement with one provisioner and two taverns without uploading artwork or naming a proprietor. Buy supplies once and send one inquiry to the selected tavern. No automatic rumor, charge, success or time advance for a free-text request. Show only discovered services while physically present.

Record changed files, migrations, rollback, actual checks, screenshots and outstanding uncertainties at each milestone. Defer the full art library, automated NPC conversation and continent-wide simulation.

**Continue to [Step 09 · Transportation and campaign time](step-09.md).** Preserve the distinction between a travel plan and a verified arrival.
