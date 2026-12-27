# The Chronicle · UI baseline v1

Use this guide for the database-backed campaign manager. The revised mobile equipment screens define the visual direction. Use the earlier illustrated portfolio for the map artwork only. The two simplified desktop concepts illustrate layout. This guide takes precedence for behavior and typography.

## Design decisions

Give the most space to the information a player or referee needs to act. Use the campaign’s color palette and serif headings for character. Reserve illustration for cartography, an optional character portrait on the profile, and optional referee-supplied encounter artwork. Collapse empty image spaces entirely. Omit decorative banners, framing, item pictures, coin piles, repeated portraits and illustrated rows. Allow small functional icons with accessible labels. Keep everyday tasks usable with images disabled.

## Proposed implementation defaults

Map these values onto the project's shared theme. Use the existing components, routes, role permissions, campaign calendar, rules and database services. Mockup names, figures, actions and statuses are examples. Show only supported features. Track missing capabilities separately. Never infer costs, exchange rates, movement, deadlines or permission from a picture.

```css
:root {
  --paper: #fbf7ef;
  --ink: #241b16;
  --muted: #65574c;
  --walnut: #352217;
  --nav-active: #6b4933;
  --rule: #c9bbab;
  --control-border: #857463;
  --table-head: #eee6da;
  --action: #80172a;
  --green: #23582b;
  --selected: #e5efd9;
  --focus: #245b8c;
  --heading: Georgia, 'Times New Roman', serif;
  --body: system-ui, sans-serif;
}
```

Use white labels on walnut and burgundy. Use serif for the name and headings, sans serif for navigation, data, fields and buttons in both roles. Desktop title 32px, mobile 26px, sections 20px, body 16px, dense desktop tables 14–16px. Keep labels readable at 200% zoom. Align numbers right with tabular figures and units in headers where consistent. Use a 4px spacing scale, 16px mobile and 24px desktop margins, 1px rules and 4px control corners. Prefer flat sections to stacks of cards.

## Shared layout

- At 1024px and wider, use a 56px header, 208px sidebar and flexible content. Keep campaign, date and active character or referee identity visible. Put the page title and primary action above local tabs. Keep tabs in the same position across sibling views.
- At 768–1023px, collapse the sidebar to a labeled menu. Stack panels when columns would truncate essential data.
- Below 768px, use a compact header and persistent five-item player navigation. Give the referee a section menu and a direct route back to the queue. Reserve bottom space for navigation and device safe areas. Keep focused inputs visible above the keyboard.
- Use a green underline and bold text for the selected tab. On dark navigation use a lighter walnut background and bold white text. Make touch targets at least 44px. Keep focus visible, use semantic controls and label all fields. Pair color with text for every status.
- Use one burgundy primary action per task. Secondary actions use an outline or text. Put destructive actions away from frequent controls. Confirm irreversible actions with the affected record and consequence.
- On desktop, selecting a row opens details alongside the list when space allows. On phones, use a bottom sheet for quick actions and a full page for longer edits. Preserve search, sort, scroll and selection on return. Return focus to the initiating control.

## Player navigation

| Destination | First view | Next action |
| --- | --- | --- |
| Inbox | Decisions first, then reports and correspondence. Show date, subject and status. | Open the related event, order, letter or map location. |
| Character | Overview, Wallet, Inventory, Retainers, Relationships, Activities | Switch character from the header. Keep personal funds separate from domain funds. |
| World | Last permitted map position and scale | Select a hex, inspect known details and start an order. |
| Holdings | Domain selector, Overview, Territories, Economy, Military, Construction, Orders | Open a settlement, project, squad or order directly. |
| More | Calendar, Chronicle, contacts, correspondence, reference and settings | Resume a record or compose a letter. |

For characters with no holdings, show a concise empty state in the same navigation position. Avoid suggesting domain authority. Show settlement administration within settlement detail.

## Screen contracts

- **Inventory** shows current load and movement above All, Worn, Readied, Carried and Offloaded filters. Rows show item, quantity, status and weight. Open the row to change location or quantity. Recalculate with the existing encumbrance logic after save.
- **Catalogue** keeps search and category visible. Compare name, price and weight. Select an item, set quantity, see total cost and paying wallet before buying. Explain insufficient funds inline. Refresh wallet and inventory together after success.
- **Wallet** shows denomination balances, coin weight, Add funds, Record expense and a dated ledger with signed amounts. Display the selected character when entering a transaction.
- **Holdings** puts treasury, monthly net, population and troops on one line or a mobile 2×2 grid. Follow with territories, active orders and a compact ledger. Show deficits with period and units. Distinguish pending imports from received supplies.
- **Military** lists unit, headcount, location, assignment and upkeep. Open a squad to inspect officers, equipment and availability before issuing orders. **Construction** lists project, place, progress and blockers. Only show progress when tracked.
- **World** retains illustrated terrain and fog. Keep search, scale, zoom, recenter and layers accessible. Use one viewport for World, Region and Local. Preserve focus across scales. Show the selected hex, known road destinations and permitted actions in a side panel or mobile sheet. Target one tap to inspect and a second to begin travel or scouting. Confirm the unit, target and instructions before submitting. During scouting use an hourglass with accessible status and no player countdown.
- **Encounters** lead with the situation, then Fight, Flee, Negotiate or Other action. Allow explanatory text. After submission show Awaiting ruling. Only the referee resolves the encounter. Link the published outcome back to the relevant record.

## Referee workspace

Use Command Center, World, Characters, Domains, Economy, Forces, Events, Calendar, Chronicle and Administration. Reuse player table and form patterns with appropriate scope and permissions.

Command Center opens to Needs ruling. Waiting contains only items awaiting someone else. Label the mixed queue column “Matter”. Show the selected matter beside the queue with character, location, response, private notes, named audience and proposed effects. Save draft stays private. Review ruling previews recipients, visible text and changes. Confirm once to publish. Keep private notes out of player responses and history. On mobile open the matter full screen and return to the same queue position.

World editor separates terrain, cover, development, inhabitants, routes and secrets. Preview as player must use that player's permitted data. The Chronicle links rulings to affected records and distinguishes occurrence date from scheduled events.

## Verification before merging

1. Check the shell at 360, 390, 768, 1024 and 1440px. No page-level horizontal scrolling. Keep critical columns visible and move secondary fields into detail. Test keyboard navigation and long names.
2. Test empty, loading, failed and stale records. Preserve edits after failure, offer retry, prevent duplicate submissions and show success only after confirmation. Keep a missing value distinct from zero.
3. Buy an item, change its carried status and switch characters. Verify the correct balances and load after reload.
4. Inspect a fogged hex, send scouts and check the player view for hidden data or timing. Verify map position survives opening and closing detail.
5. Submit a negotiation, check queue filters, save a private draft and review the player preview. Confirm the outcome appears once for the intended audience and no private notes leak.
6. Reuse the shared shell and tables across the remaining screens. Preserve working flows during the overhaul. Validate each change against the current repository before treating it as implemented.
