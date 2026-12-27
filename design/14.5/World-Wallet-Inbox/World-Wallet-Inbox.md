# Campaign Manager • World, Wallet and Inbox

## Implementation brief for Codex

Implement the approved player World and Wallet redesigns and the Inbox overhaul in the existing app. Preserve campaign data, permissions, rules, map assets and existing transaction history. Inspect the current routes, database services and tests before changing them. Use the same active character and authoritative state in both screens. DM Home is still under design review. Keep DM changes limited to correspondence. Territory management is outside this redesign.

The screenshots below are design references. The behavior described here takes precedence over sample geography, labels, dates, rates and balances. Use real campaign data. Suggested implementation details and tests below clarify how to make the flows reliable.

## Shared layout

- Retain the warm ivory background, walnut navigation, burgundy actions, serif headings, readable controls and thin separators. Reserve illustrations for the map and physical currency.
- Desktop uses horizontal player navigation. Mobile keeps World, Characters, Wallet, Territories and More in the bottom bar. Preserve access to Journal, Hirelings, chats, inbox and account controls. Show the active character once.
- Prioritize one-tap actions, legible labels, touch targets of roughly 44 px and visible keyboard focus. Keep the bottom bar clear of the device safe area and the keyboard clear of form fields. Avoid stacked dialogs.

## World

![World on mobile, at a keep and choosing a destination](mockups/world-mobile.png)

**The current location belongs to the character. The selected destination is a preview.** Keep these states separate. A map tap never moves the character, starts travel or unlocks local information.

### At the current hex

- Keep the map visible and interactive. Retain map-level navigation, search, zoom, fit, locate and land highlighting. Use the existing discovery and presence rules for each character.
- Show location name, regional hex and subhex, terrain, known features, and Open local map when eligible. Keep survey history secondary. Show only applicable actions such as Enter keep, Explore surroundings, Make camp, Forage or Other action. Reuse existing mechanics and DM requests.
- Show **Here with you** only when there is someone eligible to interact with. Show **Join party** beside an eligible character in the same hex, respecting visibility, consent and party rules. Show **Add soldiers** when the character controls this hex and has an available local fighting force. Allow selection from eligible units and recheck availability before committing. Keep existing party management reachable when grouped.
- Omit empty party sections and permanent Travel Party, Plan route and Transport controls. Keep property management, orders and treasury administration in Territories.

### Selecting another hex

1. Highlight the destination separately from the character. Preview the known route and keep the endpoints visible. Show only permitted information about remote locations. Never expose undiscovered sites or characters.
2. Offer route and transport choices directly in the travel preview, with origin, destination, distance and estimated duration or arrival. Show companions only when applicable. Recalculate using the existing movement rules, accessible mounts and wagons, cargo and party composition. Explain unavailable routes.
3. Only **Start journey** commits travel. If the route or party is no longer valid, refresh the preview and explain why. During travel keep progress, next waypoint, arrival estimate and Pause or Resume accessible in a compact status area. Respect existing encounter interruptions and local-access restrictions.
4. On arrival clear the route preview, update the character position and refresh the available local actions. On character change clear the previous character's selection and recheck access.

### Mobile and desktop behavior

Use **one collapsible bottom sheet** above mobile navigation. Its default content is the occupied hex. A destination tap temporarily replaces that content with trip planning. Drag down or tap the handle to collapse to a one-line summary. Tap or drag up to expand. Preserve the route draft and map position while collapsed. Close or Back cancels the preview and restores local actions. Keep the map pannable, with scrolling confined to long sheet content. Avoid accidental map taps during drags.

On desktop keep the right panel anchored to the occupied hex. Present trip planning in a compact map popover. Keep essential actions and map controls in the viewport. Do not stack long survey records beneath them.

![Desktop at Larkspur Keep](mockups/world-local.png)

![Desktop destination preview](mockups/world-travel.png)

## Wallet

![Mobile wallet with Transfer closed and open](mockups/wallet-mobile.png)

Show the character's **On person** purse first. Retain four equally sized physical coin icons in PP, GP, SP, CP order with counts, total coins and carried weight. Keep stored money, wagons and shared funds out of the purse total.

- **Add funds** records denomination counts and an optional description such as “My share of the ruined abbey loot.” Default to the purse. Allow another eligible destination where supported. Players divide loot at the table. Omit Split loot.
- **Record expense** records a manual expenditure with its source, amount and description. Keep both primary actions easy to use on phones. Remove shopping from Wallet.
- **Transfer** expands inline, closed by default. Show the source, defaulting to On person. Allow changing the source and reversing direction where permitted. Group accessible wagons and named personal storage separately from territory and faction treasuries. Preserve supported character transfers. Distinguish accounts by ID, owner, type and location even if names match.
- Show balances by denomination. Selecting a destination opens amount entry in place. Preview source and destination balances, coin weight and remaining capacity before confirmation. Reject invalid quantities, insufficient funds, inaccessible accounts, identical endpoints and overloads without partial changes.
- On mobile show recent ledger entries below the closed transfer row. Expanding Transfer pushes the ledger down. On desktop keep the ledger beside the purse.

![Desktop wallet with Transfer expanded](mockups/wallet-desktop.png)

### Weight and capacity

Count actual coins across denominations, including change. Ten coins weigh one pound. Each wagon carries at most **15,000 coins (1,500 lb)**. Check the wagon's remaining payload against existing cargo and avoid counting coin weight twice. Only purse coins count toward the character's personal coin burden. Loading money into a wagon moves that weight to the wagon.

Example assuming no other cargo: moving 400 gp from a 495 gp purse into a wagon carrying 8,000 sp leaves 95 gp (9.5 lb) on the character. The wagon holds 8,400 coins (840 lb), leaving room for 6,600 more. Never silently exchange denominations to make a load fit.

### World purchases and ledger

Purchases begin at services in **World**. Reuse Wallet's payment logic. Show total and eligible payment sources, defaulting to the purse. Validate merchant access, price, stock, permissions, funds and load at confirmation. Apply payment and change, inventory or service fulfillment, stock changes where applicable, updated weight and the ledger entry as one atomic operation. Guard against duplicate submissions and retries. A failure must leave all affected records unchanged. Refresh both screens after success.

Keep the full searchable ledger, account filtering, recurring expenses, obligations, history and existing import/export tools accessible. Record character, affected accounts, denomination changes, description, campaign and real timestamps, and origin. Link World expenses to merchant, location and receipt. Show income with a green plus, expenses with a red minus and transfers as neutral linked movements with both endpoints. Preserve a balance trail per account without double-counting transfers as income or expenses.

## Inbox and correspondence

### Scope boundary

The approved change covers the correspondence workspace, including the DM reply and sender selection flow. Keep the existing DM Home layout, navigation and decision queue intact. The sidebar, Events page and administrative reorganization visible in these references are exploratory. Do not implement them from this brief. The current header envelope can open the new page directly.

### Reading mail

![Correspondence inbox](mockups/inbox.png)

- Replace the mailbox modal with a full page for in-character letters. Show Inbox, Drafts, Sent, Scheduled and Archive with a prominent Write letter action. Keep the envelope shortcut and count only unread incoming letters accessible to the signed-in user.
- Keep the message list and reader side by side on desktop. Show sender, recipient, subject and date. Support search by name or subject, recipient filtering, unread filtering and thread history. Link replies by thread ID so unrelated letters with the same title stay separate.
- Opening a letter marks it read. Keep Mark unread, Archive and Needs reply available. Reading does not resolve a follow-up. A list refresh or unselected preview should never clear unread mail.
- On phones, show the list first, then the selected thread. Back restores filters and scroll position. Use the full width for composing.
- Exclude reviews, system notices, announcements and live chats from correspondence and unread counts. Keep each accessible through its existing workflow. Sheet reviews remain in the existing DM decision queue. Preserve historical records and provide another direct entry point before removing any sole access path. Keep NPC directory administration outside the inbox. Leave broader decisions about DM Home and Events for later.

### Replying and changing identity

![Reply with original letter and private notes](mockups/reply.png)

Default the DM sender to the original NPC or office recipient when authorized. For Rowan's letter to Captain Voss, the primary action is **Reply as Captain Voss**. Address Rowan automatically. Show the selected name, role, location and Change sender. Use the identity block in the later selector mockups in place of the early From dropdown.

Display the original message and relevant DM-only notes alongside the desktop draft. Keep private notes completely separate from sent content and player API responses. Support autosave, immediate send and scheduled delivery using campaign time. Preserve existing delivery rules. Clearly show who will send and receive the letter before dispatch.

![Contextual sender suggestions](mockups/senders.png)

![Live search across senders](mockups/search.png)

- Change sender temporarily replaces the context panel with an inline picker. On phones use a full-width selector with a clear return to the draft.
- Offer Suggested, Recent, Favorites and All. Rank suggestions by conversation, settlement and prior interactions. Search all permitted identities by partial name, office, title, occupation, settlement or faction. Show role and location to disambiguate matches. Use existing campaign records and stable IDs. Keep selection efficient with 100+ NPCs.
- Support tapping a result, arrow keys, Enter to select and Escape to cancel. Selection restores context and updates the sender and private notes. Preserve the recipient, subject, body and schedule. Update only an auto-generated signature. Flag possible stale manual signatures for review.
- Allow authorized DMs to create a minimal NPC from the picker without losing the draft. Keep full directory management separate. Support office identities where available. If an identity is missing or no longer permitted, require a valid selection before sending.
- Enforce role, campaign, recipient and sender permissions on the server. Players can only send as their authorized characters. Preserve existing messages, delivery states and review records. Prevent duplicate deliveries on retries.

### Correspondence checks

- [ ] Two sheet reviews plus one unread letter produce one unread envelope item. Both reviews remain actionable from the existing DM Home.
- [ ] Reply to Rowan as Captain Voss without opening the picker. Search for “warden” across 100+ identities, cancel, then change sender. Verify the draft survives, notes update and private content stays private.
- [ ] Test read, unread, Needs reply, archive, scheduled delivery and mobile navigation. Confirm a player cannot impersonate an NPC or access another player's letters.
- [ ] Verify the DM dashboard structure, active chats and administrative tools remain accessible and unchanged in scope.

## World and Wallet verification checklist

- [ ] On a phone, test an empty hex, another eligible player, and a controlled hex with soldiers. Verify the party section disappears when no longer relevant.
- [ ] Pan the map with the sheet collapsed. Select a remote destination, change transport, collapse, expand and cancel. Confirm the draft survives collapse, and cancel leaves the character in place.
- [ ] Test travel, pause, resume, arrival and remote access restrictions. On desktop the local panel stays put during planning.
- [ ] Record a named loot share and manual expense. Reload and reconcile purse, weights and ledger. Check private and shared balances remain distinct.
- [ ] Test the 400 gp transfer above, an exactly full wagon, one coin over, and an unauthorized treasury withdrawal. Verify rejected transfers write nothing.
- [ ] Buy provisions in World. Confirm exactly one deduction and expense, correct change, inventory and weight. Test insufficient funds, repeat submission and a failed inventory write.
- [ ] Check a compact phone and desktop at normal browser zoom. Report the changes, tests run and any remaining gaps.

## Additional asset

![Capital city](city-capital.png)

The transparent 192 × 192 capital sprite uses the existing landmark canvas. Keep the capital visually distinct from ordinary large cities. This asset is supplied separately from the UI changes.
