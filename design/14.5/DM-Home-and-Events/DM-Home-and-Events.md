# Campaign Manager | DM Home and Events

## Implementation brief for Codex

Replace the desktop sidebar with shared horizontal navigation. Make DM Home the place to see what needs attention. Open each event on its own page, with the same conversation available to participating characters. Keep the existing database, role permissions, and campaign calendar. Inspect the current routes, event chats, notification logic and ledger before changing them.

This complements the World, Wallet and Inbox redesign. The five images in the ZIP illustrate layout. Use the text below for behavior and naming. Sample people, dates, rolls and amounts are illustrative. The two older DM detail screens still say “Event chats”. Use **Events** and the newer DM Home header on both. Show each timestamp once.

## 1. Navigation and attention

| Surface | Destinations in order |
| --- | --- |
| DM desktop | DM Home, World, Characters, Players, Events, Administration, Inbox, account |
| Player desktop | World, Characters, Wallet, Journal, Hirelings, Territories, Events, Inbox |
| Player mobile | World, Characters, Wallet, Events, More. Keep the active character and Inbox in the header. Place Journal, Hirelings and Territories in More. |

Keep World as the player landing page. Retain character search in Characters. Keep all existing player management functions under Players. Show the campaign date using the existing calendar. Use the app's cream background, dark brown header, burgundy actions, serif headings and concise text labels. Allow narrower screens to switch layouts before navigation wraps.

| Destination | What belongs here | When attention clears |
| --- | --- | --- |
| Events | Battles, NPC interactions, roleplay, exploration and other ongoing scenes | The character or DM responds, resolves the request or closes the event |
| Needs your decision | Sheet changes, custom orders and other approvals | The DM processes the request through its existing review workflow |
| Inbox | Correspondence, including in-character letters | Existing mail read rules apply |
| Upcoming dates | Travel, returning scouts, scheduled completions and reminders | The date passes or the scheduled item changes |

Count distinct events needing action for the active role and character. A new event or new activity can show an unread dot independently of the action count. Opening an event clears its unread indicator without satisfying a pending roll. Keep letters, reviews and event replies out of each other's counters. Preserve existing mail history.

## 2. DM Home

![DM Home with horizontal navigation, events, decisions and upcoming dates](mockups/01-dm-home.png)

- Put the campaign name, DM Home heading, current date and **New event** above the dashboard.
- Give Events slightly more than half the width. Show **Needs your reply** first, followed by **Waiting on players**. Each row shows the event type, title, known location, latest relevant message and elapsed time. Select anywhere on a row to open that event. **View all** opens the complete Events list with search and history.
- Stack **Needs your decision** and **Upcoming dates** on the right. Review opens the specific request. Preserve reminder creation. Keep sections short with links to the full lists when needed. Use brief empty states.
- Below the dashboard, keep direct links to Campaign log, Private notes, Reveal discovery and Settlements & places.
- For narrow DM screens, stack Events, Decisions and Upcoming dates. Keep New event and the navigation menu reachable. This mobile DM arrangement is a suggested adaptation.

### Administration menu

| Campaign | World management | System |
| --- | --- | --- |
| Campaign log | Settlements & places | Backend status |
| Private notes | Routes & crossings | Device saves |
| NPC directory | Reveal discovery | Campaign settings and name |
| Announcements | Financial oversight | Administrative history |
| Scheduled mail | Campaign Bot | |

The quick links and menu entries open the same destinations. Keep letter composition in Inbox and player wallet management in Players. Retain existing tools and permissions when moving them.

## 3. Run an event

![DM conversation beside dice and outcome controls](mockups/02-dm-event.png)

**New event** opens a short form for title, type, participating characters, optional location and opening message. Reuse the same event page for encounters started from World. Preserve existing chat IDs, participants and history when upgrading the current special event chats. Redirect old links where possible.

Keep the conversation and reply field on the left. Let the DM speak as narrator or an NPC. Offer recent and local NPCs plus name search across the directory. Show the selected identity beside the composer. Keep **Pause** and **End event** distinct. Pausing preserves the scene for resumption. Confirm ending, clear outstanding requests and retain the transcript in History.

Use the right column for **Tools**, **Participants**, **Notes** and **History**. Keep notes private to the DM. On smaller screens allow the controls to expand in place without losing a drafted reply.

- **Roll** uses an expression and explicit visibility. Default DM rolls to private. Only share rolls marked for participants.
- **Request player roll** selects a character, purpose and expression. Show that character one action in the thread. Record the dice, modifier and total once. Return the event to the DM for adjudication. A roll alone never determines the narrative or applies an award.
- **Outcomes** opens a relevant form in the controls column. Include Give money, Give item, Grant land, Adjust HP, Give business and Reveal location. Keep the conversation visible. Reuse existing services and validation. Where a system is missing, flag the dependency and avoid creating a false success message.

### Example award

![DM award form for two characters receiving 50 gp each](mockups/03-give-money.png)

Captain Voss promises 50 gp apiece. Select Rowan and Mira, choose DM award, enter 50 gp per character and choose On person. Preview **100 gp total** and **5 lb per character** at ten coins per pound. The button reads **Award 100 gp**. Allow an optional participant-facing receipt.

Apply each award once and link each ledger entry to its event. Distinguish a DM award from a transfer that debits an existing treasury. Validate permissions, funds, destinations and carrying limits before committing. If a wagon is offered, include existing cargo and enforce its 15,000-coin limit. Keep the award and its ledger entries consistent across failures and retries. Record who applied the outcome, when and to whom. Keep private balances and DM notes out of public receipts.

## 4. Player Events

![Desktop character event list and selected encounter](mockups/04-player-events.png)

Use a searchable list on the left and the selected scene on the right. Scope Active and History to the selected character. Group active scenes into **Your turn** and **Waiting**. Distinguish a requested reply from a requested roll. Switching characters refreshes the list, badge and open thread together. Never carry a reply draft into another character's conversation.

![Mobile list and full-screen event conversation](mockups/05-player-mobile.png)

On mobile, tapping a row opens a full-screen thread. Back restores the previous filter and scroll position. Keep the reply field above the keyboard and the current request within easy reach. Show only relevant actions. In a tavern scene the player can reply freely. In the ambush the DM has requested an attack roll, so Rowan sees **Roll 1d20 + 2**. Once submitted, replace the button with the recorded result and waiting state.

Enforce campaign, participant, character and visibility checks on the server, including direct links and live updates. Never send DM controls, secret rolls, private notes or undiscovered map details to player clients.

## 5. Acceptance checks

1. At 1366 × 768, verify the main DM queues and New event are immediately visible. At 390 px and 320 px wide, verify usable navigation, no horizontal page scrolling and a reachable composer.
2. Open an existing chat from DM Home and Events. Confirm both routes show the same transcript. Check a legacy link and verify no duplicate events.
3. Give Rowan two pending events, one unread letter and a sheet review. Verify independent counts. Reading mail and opening an event leave the outstanding roll intact.
4. Request a roll from Rowan. Verify Mira cannot submit it. Double-tap, refresh and reconnect. Confirm a single roll and a DM follow-up, with no automatic resolution.
5. Apply the illustrated award. Confirm two 50 gp credits and 5 lb added per character. Retry without duplicating entries. Check cancellation, invalid destinations and insufficient funds.
6. Switch characters and try an unrelated event URL. Check that private information stays inaccessible. End the scene and verify participant history and cleared badges.
7. Confirm the administration destinations, World travel, Wallet ledger and Inbox remain functional. Report any missing integrations and tests that could not run.
