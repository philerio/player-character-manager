# Campaign Manager · Version 2.0

[Player’s Guide](docs/Players-Guide.md) · [Illustrated PDF](public/Players-Guide.pdf) · [Version history](CHANGELOG.md)

This is a disconnected development snapshot for review. The app includes searchable player help under **Account → Player’s Guide**. Share the guide or PDF directly with players. The rest of this repository includes referee and engineering material.

**Fresh campaign** — Eordeweard and the Kingdom of Damocles ship with their printed map labels. Detailed local maps start empty. To populate a regional hex, use **World → Edit map → Import**, review the workbook preview, then publish when ready. No working database, imported local maps or campaign backup accompanies this source. Existing databases retain their records.

**Local review** — Use the Node version in `.nvmrc`. From a clean checkout run `npm ci --ignore-scripts`, `npm run d1:migrate:local` and, for an empty local database only, `npm run d1:seed:local`. Start `npm run d1:dev` and `npm run dev` in separate terminals. The sample logins and local-only safeguards are described below. Never use the sample accounts in a real campaign.

## Development history

[09.16 · Travel integration and recovery](docs/architecture/travel-integration.md) completes Step 09 locally. Run `npm run test:travel` to check timed travel, map access, recovery and performance with disposable campaigns. No migration or reset is needed.

[09.15 · DM oversight](docs/architecture/travel-oversight.md) uses local migrations 0072 and 0073. In **Command Center → Upcoming dates**, choose **Travel** to edit a journey or correct a PC’s location. Choose **Events → Edit content** to revise an undelivered question, outcome or bill. Timed journeys and events run automatically unless you intervene.

[09.14 · Existing dates and projects](docs/architecture/existing-dates.md) uses the Eastern campaign clock. Open **Command Center → Upcoming dates → Land projects** to see when work finishes. Timed map projects move to **Needs your decision** for confirmation. Dated adventures release automatically. Saved deadlines stay in place. No new migration is required.

[09.13 · Encounters](docs/architecture/encounters.md) uses local migrations 0070 and 0071. Open **Command Center → Needs your decision → Encounters** for private checks. Contact starts a party conversation under **Active chats**. Only the leader’s reply or roll clears the two-day request timer. The DM rules on assumed flight. All travel continues on schedule.

[09.12 · Scouting](docs/architecture/scouting.md) uses local migration 0069. Choose **World → Open local map → Scout this subhex** to send your PC, troops or both. Use **Territories** to dispatch a remote patrol. Travel and search times run on the campaign clock. World reports arrive in the character’s Inbox, with missing details queued under **Command Center → Needs your decision**.

[09.11 · Remote orders](docs/architecture/remote-orders.md) lets owners issue orders from anywhere without postage. Open a property in **World** or **Territories**, choose **Issue order** and assign a crew to see the review date. Adjust campaign estimates in **World → Territories & scouting → Land projects → Default work times** as DM. At 100% the crew is free and the DM confirms the result in **Needs your decision**. No migration is needed.

[09.10 · Correspondence](docs/architecture/courier-mail.md) uses local migration 0068. Open **Inbox → NPCs** as DM to edit campaign courier prices or set a private regional address on an NPC card. Write to a contact or reply in an NPC thread to compare delivery options. Players pay from the sending character’s carried purse. An open magical service at the sender’s location allows instant delivery at 10 gp by default with [10.12d temple services and magical delivery](docs/step-10.md#temple-services-and-magical-delivery). Back up the local database before applying migration 0080.

[09.9 · Water travel](docs/architecture/water-travel.md) uses local migration 0067. As DM, open **World → Water travel** to connect ports, set clearance, add daily departures or assign a vessel to a PC. No routes or boats are preassigned. For [10.12g · Paid passage](docs/step-10.md#docks-and-paid-water-travel), visit the departure port and choose **Docks → Arrange passage** or use **World → Water travel**. Adding a Docks entry under **Panorama & services** also enables charter negotiations.

[09.8a · Terrain expansion](docs/architecture/map-editor.md#098a--valleys-and-mountains) adds **Valley** and **Mountains** to the local editor. Choose **Edit map → Import → Download Inhabitants Template** for the updated workbook. DMs can adjust the campaign-wide survey percentages in **Land projects → Prospecting chances**.

[09.8 · Mounts, wagons and cargo](docs/architecture/mounts-wagons-cargo.md) uses local migration 0066. Buy a wagon and a draft horse separately at a provisioner. In **World → Mounts & wagons**, choose a travel mode, load gear or coins, and grant specific PCs access to cargo. Enter body weight on the character sheet before riding.

[09.7 · Parties and forces](docs/architecture/parties-and-forces.md) uses local migration 0065. Open **World → Travel party** to invite another PC by exact name, join in the same regional hex or assign squads. The leader can plan and start a shared walk. Each PC can leave during travel and finish that leg independently.

[09.6 · PC journeys and stops](docs/architecture/pc-journeys.md) uses local migration 0064. In **World**, select an available PC’s destination, choose **Plan route**, then **Start walk** and **Confirm departure**. For each intermediate point choose **Pass through** or **Stop and wait**. Use **Continue route** after a visit to review the next leg. Only a DM can place a PC instantly.

To try [09.5, interactive route planning](docs/architecture/route-planning.md), choose a placed PC and select a destination in **World → Damocles → Plan route**. Tap the map or search to add stops. Compare the fastest walk with a Kingsroad alternative when the paths differ. On a local map, choose a known subhex to walk from the PC’s exact position. The preview leaves the PC, purse and provisions untouched.

Open **World → Damocles → Character location → Walking pace** for [09.4, distance, terrain and speed](docs/architecture/distance-terrain-speed.md). Pick a neighboring hex to check a crossing and estimated arrival. Checking a pace leaves the PC in place.

The [Grok Bot operating guide](docs/Campaign-Manager-Grok-Bot.md) is a standalone handout for the hosted service. Keep this fork disconnected.

[09.3, shared movement and availability](docs/architecture/shared-movement.md) is available locally with migration 0063. As DM, use **World → Character location → Record tabletop session** to place one or more PCs and set each availability date. Players can view their records and edit their sheets while the campaign catches up.

[09.2, shared campaign clock and calendar](docs/architecture/campaign-clock.md) is available locally with migration 0062. Sign in as a player or DM and select the date under the name in the header to browse holidays or look up a real date.

[09.1, transportation and campaign time audit](docs/architecture/transportation-audit.md) covers the existing systems, [campaign travel rates](docs/architecture/travel-rates.md) and [Step 09 plan](docs/step-09.md).

[08.19, World integration and recovery](docs/architecture/world-integration.md) opens **World** at the selected character’s verified location. Zoom out again at 100% to go from the local map to Damocles, then to Eordeweard. Browsing never starts travel. DMs keep the independent overview. If a map save fails, keep the editor open and choose **Retry save** when connected.

[08.18, direct replies and assistant map edits](docs/architecture/campaign-bot-world.md) uses migration 0061. The development app stays disconnected. The disposable tests let a simulated assistant answer chats and letters, inspect past exchanges and update a private local map draft. Each API edit sends the paired DM one **AI Assistant edited map draft** notice.

Try [08.17, Active chats and service requests](docs/architecture/settlement-dialogue.md). In **World**, visit a settlement and choose **Talk**. Answer from **DM Home → Needs your decision**. Use **Active chats** beside Inbox to continue after departure. Older local databases need a verified backup and migration 0060.

[Master roadmap](docs/roadmap.md) · [14.1 UI audit and navigation options](docs/step-14.md)

Configure **Private NPC bio** or **Stock** under **DM Home → Settlements & places → Panorama & services** for the individual entry. In a DM chat, **View bio** opens the original contact. Only **Name shown to players** is public from a bio. As a visitor, **Purchase** at a blacksmith, armorer or weaponsmith opens that shop's [inventory and checkout](docs/architecture/provisioner.md).

Try [08.16, provisioners and coin storage](docs/architecture/provisioner.md). Visit a settlement with an open provisioner in **World**, then choose **Shop**. For [14.5, Wallet and banking](docs/step-14.md#145--wallet-banking-and-transactions), pay other PCs from **Wallet** or visit **Moneychanger → Coin storage** to set coins aside with a note.

Try [08.15, settlement panoramas](docs/architecture/settlement-panoramas.md). In **DM Home → Settlements & places**, open a settlement or stronghold and expand **Panorama & services**. Compare **Preview visitor** and **Preview Thief**. Visitors can open approved panoramas from World when physically present.

For [08.14, work on the map](docs/architecture/map-work.md), open a linked property from World or Territories and choose **Work sites** to cycle through projects. Use **Layers → Land projects** to hide markers. A road or river ending in a border subhex continues to the edge by default. Use **Routes → Stop road here** or **Stop river here** for an endpoint inside the subhex.

For [08.13, land orders and projects](docs/architecture/land-projects.md), open a linked property, select a subhex and choose **Issue order**. As DM, open **World → Territories & scouting**, choose a holding and select **Land projects** to review work, set controlled population and edit survey chances. Custom requests and final confirmations also appear in **Needs your decision**. The DM can correct progress. At 100% choose **Review completion → Confirm and notify**.

For [08.12, map layers and property management](docs/architecture/property-map.md), select a player character with a linked holding. Choose the green hex in **World → Damocles → Open property**, or choose **Open property** on the holding in **Territories**. A character on site can also open it from the selected local subhex. The property view shows the character’s dated records, treasury balance and asset count. Exploration still requires physical presence.

For [08.11, legacy scouting and territory integration](docs/architecture/legacy-scouting.md), open **World → Territories & scouting** as DM. Check existing records, link an unassigned holding and review missing descriptions individually or from an offline report kit. A linked holding controls all 61 subhexes. Fog of war still applies. Back up earlier local copies before migration 0058. Only fictional records are used for the rehearsal. The old campaign export belongs to Step 15.

For [08.10, targeted discoveries and notifications](docs/architecture/targeted-discoveries.md), choose **Reveal discovery** on DM Home or on a local subhex. Select characters, review their dated Inbox report and share only the chosen details. Search **World → Find in Damocles** for known sites. Visited and Surveyed sites can be chosen for travel. Earlier local copies need a verified backup and migration 0057.

For [08.9, routes, waterways and crossings](docs/architecture/routes.md), open **DM Home → Routes & crossings** or choose **Routes** on a selected subhex. Assign existing lines, draw a segment, mark confirmed crossings or match an exit to a neighboring map. Save the private draft and publish from **Edit map → Review**. Use **Reveal discovery** to share directions and optionally a destination. Back up earlier local copies before migration 0056.

For [08.8, settlements and points of interest](docs/architecture/site-directory.md), open **DM Home → Settlements & places** or select a local subhex and choose **Places**. Save a name, type and regional hex now. Use **Place in draft** once the subhex is known. In **Edit map**, choose **Register place** for an existing symbol. New symbols start hidden. Check discovery and preview the map before publishing. Earlier local copies need a verified backup and migration 0055.

For [08.7, the DM map editor](docs/architecture/map-editor.md), use **World → Damocles**, find a regional hex, then choose **Open local map → Edit map**. Paint a blank grid or choose **Import → Download Inhabitants Template**. Fill the terrain rows or copy the fictional Example rows onto Inhabitants. Use **Point of Interest** and **Point of Interest Name** to place a landmark alongside a settlement or dungeon. Each can have its own discovery rule. Upload the saved workbook, inspect the generated map, select any changes to existing work and choose **Apply to draft**. The original eleven-column format still works. A reference image is optional. Use fictional data in this fork. **Preview** checks one PC’s knowledge and **Review** shows the changes before publication. Older local copies need a verified backup and migration 0053.

For [08.4 map visibility](docs/architecture/character-knowledge.md), open **World**, find a hex and use **Manage details** as DM. Details start private. Make a description observable at a position, or select a PC to record a dated report. For a PC placed in the regional hex alone, use **Show to** to allow an observable detail for that visit. Apply migration 0051 locally after backing up.

See [08.6 map access tests](docs/architecture/map-access-testing.md) for the round trip, remote orders, changes of character, reconnects and screenshots using fictional records.

For the [08.5 interactive viewer](docs/architecture/local-viewer.md), sign in locally as DM. Open **World**, find **M4**, choose **Open local map**, then **Preview M4 example**. Return to the saved map to add a real local test detail. Players can open only the hex where their active character is physically present. Owners can still issue remote orders in **Territories**. Back up first and apply migration 0052 locally.

For [08.3 character placement](docs/architecture/character-presence.md), use the DM login and open **World → Character location**. Find a PC, search for a hex, choose the position and confirm placement. Players can record their selected PC’s departure and arrival when available. Existing local databases need migration 0050. Use `npm.cmd run d1:migrate:local` after backing up.

Open **World → Open Damocles** with either local login. Search by printed hex or place, for example `M4` or `Winterfell`. [08.2](docs/architecture/geography.md) loads the common geography from local D1 after migration 0049. The printed map stays available during an outage. Use **Territories** for existing territory tools. Run `npm.cmd run test:world` for a fresh build, bundle limits, map tests, a disposable database restore and both navigation layouts.

Run `npm.cmd run test:campaign-bot` for the full [07.10 Campaign Bot integration and performance checks](docs/architecture/campaign-bot-integration.md). They use disposable campaigns, a simulated personal bot and a temporary browser profile. No API key or running development server is needed.

Run `npm.cmd run test:bot-recovery` for [07.9 usage limits, interrupted work and delayed responses](docs/architecture/campaign-bot-sync.md#079--usage-limits-and-interrupted-work). The disposable campaign checks manual DM decisions, restart and recovery on the bot’s own schedule. The personal bot stays disconnected.

Open **DM Home → Administration → Campaign Bot** for [07.8 connection health and activity](docs/architecture/campaign-bot-connection.md#078--connection-health-and-activity). The local app stays disconnected. Run `npm.cmd run test:bot-health` to simulate an outage, retry and confirmed sync and check private draft access on a phone layout.

Run `npm.cmd run test:bot-drafts` for [07.7 ruling and correspondence drafts](docs/architecture/campaign-bot-drafts.md). Only a disposable campaign supplies the verified bot requests. Review is under **DM Home → Needs your decision** when drafts exist. The personal bot stays disconnected.

Run `npm.cmd run test:bot-lookup` for [07.6 private DM lookups](docs/architecture/campaign-bot-lookups.md). The disposable test verifies personal requests, character and mail access, revocation and separation from synced campaign memory. The personal bot stays disconnected.

Run `npm.cmd run test:bot-reviews` for [07.5 automatic sheet reviews](docs/architecture/campaign-bot-reviews.md). The disposable campaign checks routine clearances, exceptions, repeated player edits, manual DM review and training. The personal bot stays disconnected.

Run `npm.cmd run test:bot-sync` for [07.4 automatic synchronization](docs/architecture/campaign-bot-sync.md). A temporary service simulates Campaign Bot while the real scheduler checks for work. The development app stays disconnected.

Run `npm.cmd run test:bot-memory` for [07.3 campaign memory](docs/architecture/campaign-bot-memory.md). The test uses a disposable campaign and a separate SQLite file to exercise approved outcomes, interruption, revision replacement and recovery. It never contacts Grok.

The [07.2 Campaign Bot connector](docs/architecture/campaign-bot-connection.md) requires a paired DM and separate server credentials. Use `node scripts/integration/bot-connection.mjs` after a build to try the switch with a disposable simulated connection. Keep the running app disconnected.

Run `npm.cmd run test:command-center` to repeat the [06.12 Command Center checks](docs/architecture/command-center-integration.md). They use disposable campaigns and can run alongside the development app. The full integration suite also runs these checks.

Try the [06.11 Campaign Bot preview](docs/architecture/campaign-bot.md) under **DM Home → Administration → Campaign Bot → Preview event feed**. Leave the switch off in this fork. Previewing works without a connection. Only the latest approved version of each event appears.

Open [06.10 campaign records](docs/architecture/campaign-log.md) under **DM Home → Administration**. Choose **Campaign log → Review drafts** to edit a resolved event, or **New entry** for a session played elsewhere. **Private notes** shows only your notes. **Administrative history** tracks recorded changes across the campaign.

Open [06.9 upcoming dates](docs/architecture/upcoming-dates.md) on **DM Home** to check upcoming work, filter for due or blocked items, open a scheduled delivery or add a private reminder. Financial dates stay in Financial Oversight.

Try [06.8 event resolution](docs/architecture/event-resolution.md) from **DM Home → Needs your decision → New event**. Add characters, review their individual outcomes and confirm once. Scheduled events can send messages and bills. Only a personally confirmed ruling can change HP or XP. Choose **Close privately** on a scouting follow-up that needs no further action.

Open [06.7 correspondence](docs/architecture/dm-correspondence.md) from **DM Home → Needs your decision → Needs a reply**. Use **Administration** to start a letter, manage NPC contacts, review an announcement or check scheduled mail. **Find a character → Write letter** fills in the recipient.

Open [06.6 financial oversight](docs/architecture/financial-oversight.md) from **DM Home → Administration → Financial oversight**. For one PC, choose **Finances** on a highlighted search result or in **Characters → Details**.

For [06.5 reviews and advancement](docs/architecture/reviews-advancement.md), open **DM Home → Find a character → Review and advancement**. Use **Player Management → Manage** for individual PC and player actions. **Archived players and characters** is on the same screen.

[Step 06](docs/step-06.md) adds the [GM command center](docs/architecture/command-center.md). In the [local app](http://127.0.0.1:5174/) choose **Quick Login as DM** or reload a DM session. Open [Needs your decision](docs/architecture/decisions.md) for sheet reviews, training, events and [rulings](docs/architecture/rulings.md). Search for a character, highlight a result and choose **Details** or **Character Sheet**. **Upcoming dates** combines scheduled events with training and adventure returns. **Administration** provides account, wallet and diagnostic tools. See [Character access](docs/architecture/character-access.md) for the new navigation. Players use **Characters** for selection, registration and refresh. DMs work from **Details** without taking over a PC. The [Chronicle UI baseline](design/Chronicle-UI.md) is saved for the redesign.

To [schedule an event](docs/architecture/rulings.md#063a--scheduled-events), choose **DM Home → Needs your decision → New event**, pick a character, and choose an outcome or a question with choices. Check **Schedule delivery** for a one-time date or a repeat interval in days, weeks, months or years. The optional end date includes that day. Choose **Review event → Confirm schedule**. Open the next entry in **Upcoming dates** to change the schedule, send one occurrence early or cancel. The local server catches up every missed delivery in batches after restart. Each billable occurrence creates a separate payment request for the player to confirm.

[Step 05](docs/step-05.md) covers messaging and notifications. Open the envelope in the top bar to see the [player inbox](docs/architecture/player-inbox.md). [Communication storage](docs/architecture/communication-storage.md) and the [messaging API](docs/architecture/messaging-api.md) support exact-name contacts, private conversations and separate delivery, read and archive state for each recipient.

Open **Inbox** and choose the bell for [notification preferences](docs/architecture/notification-preferences.md). Opt into in-app banners or a private preview on this device. Muting a category never changes the unread count. Live phone delivery is disconnected.

To [schedule a letter or reply](docs/architecture/delivery-scheduling.md), choose **Deliver later** in the composer. The DM can also schedule announcements. Use the **Scheduled** folder to change a delivery time, send now or cancel.

For a disposable inbox with fictional letters and [interactive notices](docs/architecture/interactive-notices.md), run `node scripts/integration/preview-inbox.mjs`. It builds an isolated copy. Open the local URL it prints and choose **Quick Login as Player** or **Quick Login as DM**. Choose **Sign out** to switch roles. Both player purses start with 30 gp. Open the 3 gp payment request for Zelda or the 10 gp training approval and look under **Current status**. Ctrl+C discards that preview. The normal development database remains separate.

Try [correspondence](docs/architecture/correspondence.md) in that preview. As `player@example.test`, choose **Inbox → Write letter**, choose Zelda, enter `Test other` and use **Check name**. The recipient is `other@example.test`. As `dm@example.test`, choose **Inbox → Announce** and review the recipients. Sign back in as a recipient to try **Reply privately**. All three test accounts use `local-test-password`.

[Step 04](docs/step-04.md) includes [race, class and special abilities](docs/architecture/character-rules.md), [ability modifiers](docs/architecture/ability-modifiers.md), [registration](docs/architecture/character-registration.md), the [roster](docs/architecture/character-roster.md) and [database-backed sheets](docs/architecture/character-sheets.md). Choose **Characters → Add character** to register. Choose **Character Sheet** to read a saved record, **Edit Sheet** to fill it in and **Done** to return to the saved view. Modifiers update with the scores on the sheet. Your paper HP and AC stay as entered. **Select Character** chooses who you run. Existing characters keep their IDs, wallets and history. Use **Manage XP** for [experience and training](docs/architecture/experience-training.md) and **Print sheet** for the [player copy](docs/architecture/printable-sheets.md). Map adventure gameplay remains in planning.

See [Step 02](docs/step-02.md) for wallet persistence, treasury transfers, ledger searches and legacy exports. Apply all [local migrations](worker/migrations), including 0032 for sheet reviews, 0033 for communication storage, 0034 for campaign notices, 0035 for NPC correspondence, 0036–0037 for delivery scheduling, 0038 for notification preferences and 0039 for mail history indexes. Current wallet balances and transactions are stored in D1, outside browser storage.

[Step 03](docs/step-03.md) covers server persistence for remaining campaign state, drafts and timers. The [03.1 audit](docs/architecture/overview.md) explains which changes still depend on the browser and when the old DM push can be retired.

The [03.3 API contracts](docs/architecture/contracts.md) describe versioned requests, read-only wallet access, retries and conflict handling. The [03.8a performance checks](docs/architecture/performance.md) cover startup, character switching, on-demand screens, interrupted downloads and background saves. Run `npm.cmd run test:performance` for the build budget or `npm.cmd run benchmark` for the full browser comparison.

[Automatic saves](docs/architecture/automatic-saves.md) cover both player and DM edits. Older unpublished DM drafts require review. Wait for campaign confirmation before clearing browser data.

Run `npm.cmd run dev` in this folder with Node 24. Open [the local app](http://127.0.0.1:5174/). Look for the **LOCAL DEVELOPMENT** banner. Stop both services with Ctrl+C. The API listens on 127.0.0.1 port 8788. The browser and local D1 database are separate from the audit instance and the hosted app.

Use only synthetic accounts. Sign in as `dm@example.test` or `player@example.test` with `local-test-password`. Never enter live credentials, keys, webhooks or campaign exports. Local notification requests stay in the outbox. Hosted Cron triggers are off.

Run `npm.cmd run test:messaging` for [mailbox performance and recovery](docs/architecture/messaging-integration.md) with 100 players, 100,000 announcement deliveries and 10,000 replies in one conversation. Run performance suites one at a time for reliable browser timings.

Run `npm.cmd run test:integration` to [exercise a 500-character campaign](docs/architecture/character-integration.md). This creates separate player and DM browser profiles and a disposable local D1 database. It can run while the development app stays open.

[Server time and background jobs](docs/architecture/server-time.md) run with the local API even when you close the browser. Watch for **Local campaign jobs running** in the terminal. Confirmed orders survive a shutdown and overdue work resumes on restart.

As the DM, open the character dropdown and choose [Backend status](docs/architecture/administration.md) to check the database, background jobs, saves and backup readiness. The downloadable summary excludes private campaign data.

Seed a fresh local copy only once, following the setup above. Run `npm.cmd run test:local` to check the safeguards.

Based on upstream 4605352 at v1.7.0. No Git remote is configured. Pushes are blocked by the local hook and Git push defaults. When recreating this working copy, set `git config core.hooksPath .githooks` and `git config push.default nothing`. Portable Git is available in this workspace at `../audit/tools/cmd/git.exe`.

The following upstream documentation is historical reference. Its hosting, credential and deployment instructions do not apply to this fork.

## Original project notes

A React/TypeScript app for campaign wallets, journals, hirelings, fighting forces,
territories, and scouting. Live campaign data comes from an external Google Apps
Script service; working copies and wallet ledgers persist in the browser.

## App version

The sidebar shows the app version beneath the campaign name; on mobile it
appears beneath the character name in the header. Version numbering starts at
**v1.2.0** for the current D1 release. The display reads `version` from
`package.json`; keep the root versions in `package-lock.json` in sync when releasing.

- First number: major app or UI overhaul.
- Middle number: database release or significant database change.
- Last number: bug fixes and enhancements within that release.

This is the app release version, not the count of applied D1 migration files.

See [Version history](CHANGELOG.md) for each version's changes, validation, and
deployment requirements. Update that history whenever preparing an app update;
[repository instructions](AGENTS.md) preserve this workflow for future work.

## Cloudflare deployment rule

Commit all release changes before publishing to Cloudflare. Use `npm run deploy:ui`
or `npm run deploy:api`; both refuse staged, unstaged, or untracked changes. The
UI command builds fresh assets and verifies the checkout again before publishing.
Keep private environment files gitignored. Do not bypass the guard with direct
Wrangler, MCP, or dashboard uploads. See [repository memory](MEMORY.md) and
[deployment instructions](docs/d1-deployment.md). These guards enforce the supported
commands; Cloudflare itself cannot prevent a separate manual upload.

## Cloudflare D1 migration

A local/staging D1 backend is available. Production still defaults to Google Sheets.
See [migration setup, supported operations, and cutover requirements](docs/d1-migration.md)
and [the supplied workbook validation report](docs/d1-import-validation.md).
Wallet backup/restore and explicit wallet file transfer are implemented; the migration guide includes the transfer steps. See [hosted staging setup](docs/d1-deployment.md) to connect the frontend to a Worker and remote D1 database.

Create a verified full-database backup with `npm run d1:backup -- --remote` (or `--local`). See [backup and recovery](docs/d1-recovery.md) for private storage, verification and a restore rehearsal. The live D1 DM character dropdown includes **Backend status** for migrations, scheduled jobs, notifications and upload storage.

## Run locally

Use Node 24 and npm. This repository includes `.nvmrc`:

```bash
source /home/patrick/.config/nvm/nvm.sh # this workstation's nvm location
nvm use
npm install
npm run dev
```

On Windows, use `npm.cmd` in place of `npm` if PowerShell blocks npm scripts.

```bash
npm test
npm run typecheck
npm run build
```

## Demo data

```bash
npm run dev:demo
```

Open the address Vite prints. The banner links to player (`?demo=player`) and
DM (`?demo=dm`) views and includes a reset button. An unconfigured app also starts
in demo mode. These query parameters select a demo even when a live Sheets URL
is configured. Player and DM demos share one simulated campaign in this browser. Each role
keeps separate sessions, caches, and unsaved drafts. All demo service requests
are handled locally without contacting Sheets or Discord. Reset clears the
shared campaign and both roles' demo data; live data is untouched.

On the Territories screen, use **View Map** to open the sample map. In the DM
view, **Unlock Hexes** opens unlock mode: click any locked hex, or choose its
number and press **Unlock selected hex**. **Preview full DM map** shows the
matching detail map for the DM without unlocking any player hexes. The center hex stays unlocked. In
normal mode, unlocked hexes open their details and locked hexes offer scouting.
The map controls also support Enter/Space. DM unlocks persist locally; use
**Push Territories to Sheet** in the map toolbar to share them. Players receive
the changes on their next background refresh, including when they have pending
territory edits. Published reveals merge into their map without discarding those edits.
A DM push verifies the saved reveal flags with a fresh campaign read before
reporting success. If you have an older demo saved, use **Reset demo**
once to load the new sample maps.

The demo includes two characters, wallets, linked recurring wages, individual
hirelings, a fighting force, a territory, a discovered hex, completed scouting,
and a journal. `src/app/mockData.ts` constructs fresh, typed fixtures. The fake
service supports character and journal CRUD, retainer synchronization, territory
CRUD and field allocations, scouting dispatch/completion, wallet backups, and
tab revision changes. Uploads, recruitment adjudication, promotions, custom
mission synchronization, and account/Discord configuration are not simulated;
those operations report that they require a live connection.

Fixtures follow the column shapes and relationships in the local
`playerData/Player Character Manager.xlsx`. They contain synthetic names and IDs,
with no copied email addresses, credential fields, webhook URLs, or live files.
The workbook is reference material, not an application asset or runtime import.
`playerData/` is ignored by Git because the export includes private account data.

## Live campaign configuration

Copy `.env.example` to `.env.local` and set `VITE_APPS_SCRIPT_URL` to your deployed
Apps Script URL. Set `VITE_PCM_ACCESS_KEY` if your deployment uses an access key.
Leave `VITE_DEMO_MODE=false` and remove demo query parameters for live operation.
Restart Vite after changing environment variables. A local backend reference is
now available at `playerData/Code.gs` (the directory is ignored by Git). Apps Script
deployment is separate from the frontend build; this client continues using its
existing action names and data contracts. Vite variables are included in the client bundle, so authentication
and authorization remain the backend's responsibility.

## Code organization

- `src/App.tsx`: connects the app controller to the shell.
- `src/components/AppShell.tsx`: navigation, header, screen selection, and modals.
- `src/app/useAppController.ts`: saved startup and feature composition.
- `src/app/useBackgroundSync.ts`: resource readiness, safe background reads, and automatic sync.
- `src/app/transport.ts`, `errors.ts`, `validation.ts`: bounded requests, error types, and runtime validation.
- `src/app/journalStorage.ts`: durable journal operations and acknowledgements.
- `src/components/DataFeedback.tsx`: loading, progress, retry, and storage recovery feedback.
- `src/app/useAccountCommands.ts`: login, password and journal-send callbacks.
- `src/app/useSession.ts`: account state, roster, character selection and profile actions.
- `src/app/useWallet.ts`: local ledger, purchases, recurring expenses and backups.
- `src/app/useRetainers.ts`: working drafts, conflict checks and synchronization.
- `src/app/useTerritories.ts`: territory drafts, queued operations and scouting timers.
- `src/app/useTerritoryCommands.ts`: callbacks shared by the territory screens.
- `src/app/useJournal.ts`: journal mutations and cached journal updates.
- `src/app/territoryActions.ts`: injectable service for recruitment and development.
- `src/app/core.ts`, `forces.ts`, `catalog.ts`: campaign rules, coin values and equipment.
- `src/app/workbook.ts`: uploads and lazy-loaded workbook parsing.
- `src/app/*Storage.ts`, `wallet.ts`, `storage.ts`: persistence and migrations.
- `src/google-sheets-api.ts`: typed API contracts, transport and session caches.
- `tests/`: character switching, draft persistence, stale responses and demo isolation.

`src/app/shared.ts` retains compatibility re-exports. New code should import from
the module that owns the behavior. Feature hooks receive context getters so an
action can read the other feature state from its render without introducing
circular module dependencies.

## Data loading and synchronization

The app shows each character's saved working copy immediately and refreshes the
campaign data in the background. Unknown datasets show a loading indicator;
dropdowns and actions requiring them stay unavailable until the data is ready.
A successful empty result is displayed separately from a failed or unfinished
request. Cached content stays usable during refreshes and connection failures.
Independent journal, retainer, and territory reads run in parallel and each
screen becomes ready as soon as its own response arrives. Related writes still
run in sequence. Character switches reuse the account roster; it is rechecked
after two minutes or during an explicit full refresh. Recently confirmed
character datasets are reused when their published revisions are unchanged.

Ordinary **Save** actions persist hireling, territory, and journal changes on the
device first. Players and DM-owned characters send pending changes automatically
after a short 2.5-second delay. DM drafts for another player’s character do not
start this automatic-save timer; publishing those drafts requires an explicit push. The app checks for updates when selecting a
character, returning to the app, and reconnecting. While visible it checks
revisions every 30 seconds; unchanged datasets are only fetched again after a
two-minute freshness window. **Refresh now** is available when an immediate
check is useful, but routine edits do not require a Sync click.

| Data or action                                      | Behavior                                                                                                                                                                                                                     |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Wallet                                              | The local ledger determines the purse. Backup and restore remain explicit; background refresh never replaces it.                                                                                                             |
| Hirelings and territories                           | Durable drafts are synchronized a change at a time. New edits made while syncing remain pending.                                                                                                                             |
| Journal                                             | Save, edit, and delete are queued locally, including offline. Notes cannot be sent to Discord until confirmed by the campaign.                                                                                               |
| DM editing another player's character               | Drafts remain local until the explicit **Push to Sheet** action publishes them.                                                                                                                                              |
| Campaign conflicts                                  | Preserve local edits and show an actionable error. A confirmed **Refresh and replace local edits** fetches replacement data before discarding anything. Download a working-copy backup before replacing drafts you may need. |
| Scouting dispatch                                   | Saves the mission/timer and sends a targeted DM notification; this action requires a live connection.                                                                                                                        |
| Due scouting                                        | Submits expired local timers, including when reopening the app.                                                                                                                                                              |
| Uploads, account administration, and backup restore | Explicit service actions; failed forms retain their inputs.                                                                                                                                                                  |

Routine automatic refresh checks and saves run quietly beside the character name
and inside its dropdown. Loading indicators appear for initial loading and explicit
refreshes or pushes. The dropdown retains saved local changes, pending work,
confirmed campaign data, offline status, and retry controls. Refresh controls stay
disabled while background work is active. Errors remain
visible on the page even with the dropdown closed. Cached screens stay usable
without an additional refresh progress bar above their content.
Known operation counts use a progress bar; waiting on an unknown-duration
request uses an indeterminate indicator. Each failed dataset has its own retry
control. Character-specific requests are fenced against the selection's
generation, including A → B → A switching.

Reads have a 20-second timeout, deduplicate simultaneous requests, and retry
transient failures once. Writes are not blindly retried by the transport.
Successful mutations are checkpointed immediately; a failed later operation
cannot resend already acknowledged creations. Responses and restored wallet
backups are validated before replacing the working copy.

The live Apps Script deployment is managed separately. `playerData/Code.gs`
contains a local reference copy. That copy currently does not enforce the
frontend’s expected versions for journal/retainer updates or preserve mutation
IDs for their creations. Stable client mutation IDs are sent for queued creations. If a response is lost and the
backend cannot return that ID with its record, the app stops that creation and
asks for review instead of risking a duplicate. End-to-end deduplication and
atomic conflict checks require backend support; a frontend check cannot close
the race between reading a revision and writing to the server. Journal and retainer
updates and deletes now send `expectedUpdatedAt` from the fetched record (legacy
retainers use `createdAt` when `updatedAt` is absent). The demo rejects stale versions.
The live Apps Script must compare this value with the current record under the
same lock used for the write and return `{ ok: false, error: "Conflict: record
changed in the campaign." }` without modifying data on mismatch. It must update
`updatedAt` after every successful edit. Sending this field alone does not provide
atomic conflict protection until the backend implements that contract.

If browser storage is full or unavailable, the app reports the problem and keeps
an in-memory rescue copy of attempted writes. Keep the tab open and use
**Download working copy** before leaving. **Retry saving locally** attempts to
persist that copy. Export files omit session-token keys. A successful backend
write is not presented as a durable local save when storage failed.

DMs can open **Data checks** inside the character dropdown to inspect validation
failures for the selected character. Each report identifies the request, dataset,
record ID when available, response position, field path, expected format, and
received type. **Download data issue report** exports this metadata without raw
response values, credentials, emails, request bodies, or service URLs. Reports
are scoped to the session, kept in memory, and cleared on sign-out. A successful
retry clears that request’s issue; a later failure replaces its previous field
report. Validation stops at the first invalid field in each response.

These checks cover data returned to this browser, rather than a full spreadsheet
audit. Use record IDs to locate spreadsheet rows. Exact sheet row numbers would
require source metadata from Apps Script. Failures seen only in another player’s
browser are not automatically sent to the DM.

Regression tests cover offline reconnection, automatic synchronization, partial
success, edits during sync, failed refreshes, stale responses, dropdown readiness,
invalid backups, timeouts, and storage failures.
