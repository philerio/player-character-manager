# 09.12 · Scouting

## Send a party

**World** requires the selected PC to be physically present to open a local map. Choose a subhex and **Scout this subhex**. Include the PC, available squads in groups of ten, or both. The expedition starts at the PC’s recorded subhex, falling back to 4.4 for a regional position or a printed site without a subhex. The expedition returns there without writing a movement, clearing intervening fog or moving a PC who sent troops alone.

**Territories** remains the way to send troops to controlled land from elsewhere. The order reaches the holding immediately and costs no postage. Troops march from 4.4 and return to 4.4. Control, roster availability and other commitments are checked when issuing the order.

## Clock and reservations

- Each step between subhex centers is three miles. Use the public regional terrain grade for the whole trip, including a destination in fog. Local secrets, paths and bridges cannot influence the timing. A region marked as open water cannot launch a foot patrol.
- Use the slowest walker’s daily rate. Count a participating PC’s current gear, carried coins and conditions, each squad’s armor and the existing large-force penalty. Recheck the roster, current visit and participating PC’s sheet and load through dispatch. An uninitialized purse can be checked by opening Wallet.
- March from 8 am to 5 pm Eastern. At the target the server rolls 1d3 campaign days of searching, fixed at dispatch. The search ends at the same local hour on the later date, including across clock changes. Resume marching home during travel hours. A search in the starting cell has no travel time.
- A participating PC and all assigned troops are committed from dispatch through return. World orders can be recalled before return for immediate release without a discovery. A DM can resolve or close a World order early. **Upcoming dates** lists World and territory returns. World shows the expected return to the player. The territory player view retains the private roll and deadline policy and shows the phase and distance.

## Reports and recovery

The scheduler checks up to twelve due World orders per pass. A successful transaction releases commitments, saves a dated **Surveyed** memory for that PC and delivers one Inbox notice. It uses the published revision as of search completion. The projection includes terrain, fields, eligible sites, broad signs of inhabitants and public local routes and crossings. It excludes counts, exact dungeon identities, private sites, hidden connections, exit destinations, activity, notes and unpublished drafts.

When the searched subhex contains a dungeon, or the map cannot supply a complete report, the scouts are released and **DM Home → Needs your decision → Scouting reports** holds the review. A dungeon in a secondary site also triggers review. The player sees that the scouts returned. No discovery, symbol, search result or Inbox report is created until the DM sends one.

Review starts with the ordinary findings from the published revision at the end of the search. A later publication cannot fill an earlier gap. Choose **Withhold discovery** (the default), **Show only ruins** or **Reveal dungeon** for each dungeon. For a private dungeon, **Reveal as DM** is an explicit manual reveal. Check the other findings, edit the optional note and inspect the Inbox preview. **Send scouting report** shares only those details. **Close without discovery** sends nothing. Outside a patrol, the DM can still reveal an individual site directly on the local map.

The worker checks the original order and current ownership in the same transaction as the notice and report. An interrupted delivery can be retried. A repeated command, second worker or late recall cannot create another discovery. Leaving a local map keeps the normal presence checks and dated memory rules.

Successful territory patrols on a linked map use the same dungeon exception. A held patrol skips the ordinary result card so opening that card cannot bypass the review. Its authorized findings arrive through the individual discovery report. Other patrols keep the existing result opening and referee follow-up rules. Existing deadlines, opened reports and outstanding manual World orders remain unchanged. For an unlinked legacy map with a valid subhex, assume normal ground. Private coordinates outside the 61-cell grid keep the old search-only clock.

## Local verification

Migration `0069_scouting.sql` adds indexes for returns and reviews and updates the territory snapshot trigger. Apply it with the matching UI and Worker. The backup verifier checks both generations of the trigger and catches inconsistent timers or lost PC commitments.

Run `npm run d1:test -- -t "09[.]12"`, `npm run d1:backup:test`, then `npm run build` and `node scripts/integration/world-scouting.mjs`. The browser scenario advances only synthetic orders in a disposable campaign. The existing `world-editor.mjs` flow covers personal dispatch and early DM resolution.
