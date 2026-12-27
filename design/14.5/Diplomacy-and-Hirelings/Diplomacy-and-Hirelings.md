# Campaign Manager | Diplomacy and Hirelings

## Codex implementation brief

**Travel determines where the character is. The player decides what to do when they arrive.** Keep one general travel action. A player can also write to a known authority or send an eligible retainer while their own character stays elsewhere.

Build on the existing World, Wallet, Inbox, DM Home and Events plans. Keep the horizontal desktop navigation. Diplomacy belongs inside Inbox. Reuse the current character selection, discovery rules, travel system and database. The four full-page mockups show one example mission. The people, prices, travel times and geography are illustrative. Extract the ZIP with the image folder beside this document to view the illustrations inline.

## 1. World | Choose the destination

![Briarford selected with one Travel here action and three remote options](diplomacy/01-world.png)

Selecting a known settlement identifies its governing authority. In this example Rowan selects Briarford and sees the Council of Briarford. Keep the destination clearly distinct from Rowan's current position. Selecting it must never grant local access or reveal undiscovered places, occupants or services.

| Action from a distance | Behavior |
| --- | --- |
| Travel here | Open the existing travel controls. Carry over only the destination. |
| Send letter | Open a draft addressed to the council. Allow an optional proposal. |
| View diplomatic relations | Open Diplomacy filtered to this authority and the selected capacity. Show this shortcut when relevant records exist. |
| Dispatch an envoy | Open the mission form with recipient and capacity filled in. Show how many retainers qualify. |

The **As** selector offers only authorized capacities, such as Rowan personally, Lord of Larkspur Keep or a faction representative. Keep personal authority and treasury access distinct. An office can receive correspondence without revealing the name of its current holder.

### When Rowan reaches Briarford

Arrival makes normal local actions available. It never requests an audience, starts an Event or commits Rowan to a negotiation. Let Rowan visit services, move on or choose **Request audience** from the settlement. Do not add a separate diplomatic travel mode or ask for a purpose before departure.

An audience can concern a crime, an introduction, a dispute or an offer. Allow a short freeform request. Route it to the DM for a decision. If granted, open a linked Event for the conversation. The DM can defer or decline. Record any resulting formal proposal in Diplomacy. An envoy's presence never gives Rowan personal access.

## 2. Dispatch | Choose a representative

![Dispatch form with available retainers, authority and private negotiating instructions](diplomacy/02-dispatch.png)

World, Diplomacy and Hirelings should open the same form. Preserve whichever information the player already selected. Allow a map selection to return to the draft without losing instructions.

1. Choose a named retainer. Search by name and show role, availability and reasons for conflicts. In the example, Tessa is on patrol and cannot be selected.
2. Confirm whom the envoy represents, the recipient, mission type and authority.
3. Keep private instructions separate from any letter or terms delivered to the other party. Display the envoy's departure point, destination and estimated outbound time.
4. On dispatch, recheck eligibility and route. Reserve the retainer and start a single journey from their actual location. Canceling the draft leaves the roster unchanged.

| Authority | What the envoy may do |
| --- | --- |
| Messenger | Deliver the proposal and return with a response. |
| Negotiator | Discuss terms and bring them back for the principal's approval. |
| Plenipotentiary | Conclude an agreement within delegated authority. |

**Example.** Rowan sends Sir Edmund Hawke as a negotiator to obtain 100 sacks of grain monthly. The opening offer is 150 gp per month. Rowan privately sets a ceiling of 200 gp per month and a six-month limit. The council sees only the offer Edmund communicates. Even a deal within those limits requires Rowan's approval under this mandate.

Use existing travel and encounter rules. Keep the envoy unavailable for conflicting assignments through the return journey unless explicitly released. Let the DM resolve negotiations directly or open a linked Event. Freeform instructions inform adjudication. Do not automatically interpret prose as permission to spend money or transfer assets.

## 3. Inbox | Diplomacy

![Diplomacy showing Edmund's outbound mission alongside other proposals and agreements](diplomacy/03-diplomacy.png)

Keep **Letters / Diplomacy / Sent**. Use **Choose on map**, recent contacts and search by known person, place, title or faction to avoid long recipient lists. **New proposal** starts a draft. Allow the DM to represent NPCs and governing bodies through the same workflow.

| Section | What the player sees |
| --- | --- |
| Missions | Envoy, authority, journey stage, destination, private instructions and any linked Event |
| Proposals | Incoming and outgoing offers, counteroffers and whose response is due |
| Active agreements | Current terms, parties, duration and obligations |
| History | Completed missions and rejected, expired, ended or broken agreements |

The example progresses through **Outbound → Audience → Returning → Report**. Show the current leg separately from total mission duration. Allow delays, refusals and interruptions. An envoy's return and the acceptance of an agreement are separate outcomes.

### Agreement types

Offer trade agreement, non-aggression pact, military alliance, tribute, land grant, loan, mercenary contract and custom. Show relevant terms only. For trade, capture commodity, quantity, price, frequency, duration and delivery terms. Keep ordinary letters and freeform negotiations available without a contract.

Allow **Accept**, **Decline**, **Counteroffer** and **Reply** where authorized. Preserve previous versions and the capacity in which each party agreed. Keep political promises breakable. Record a reported breach and notify the parties. Leave consequences to the DM.

Reuse supported Wallet and territory operations for approved transactions. Track obligations separately from actual payments or deliveries. Do not create automatic shipments, recurring deductions or transfers solely because a proposal exists. Where automation is unavailable, record the terms for DM resolution.

## 4. Hirelings | Find people and their assignments

![Searchable roster with Edmund's current mission and links to Diplomacy and World](diplomacy/04-hirelings.png)

Replace the two vertically stacked sections with **Retainers** and **Fighting forces**. Preserve existing personnel, unit management, wages and editing features. Keep the add action relevant to the current tab. Remove the large routine confirmation banner. Surface save failures and stale data with a clear recovery action.

- Search retainers and filter by role or status. Keep name, role, location and availability visible together.
- Select an available retainer to see applicable actions, including Dispatch as envoy. Starting here preselects the person and lets the player choose the destination on the map.
- Select a busy retainer to see the assignment, travel stage, wages and home. **View mission** opens the same record in Diplomacy. **View on map** respects the player's knowledge of the journey.
- On phones, reuse the collapsible World panel. Let roster and mission rows open full-width details. Restore search, filters and scroll position on return.

## 5. Shared state and verification

Use a single mission record linked to the retainer, principal, recipient, journey, optional Event and proposal. Keep the mission and agreement lifecycles separate. Derive roster availability and Diplomacy progress from the same assignment. Enforce access rules on the server, including map results, direct links, notifications and private notes.

### Acceptance checks

- [ ] Selecting distant Briarford exposes one travel action. Traveling there and leaving without requesting an audience creates no diplomatic activity.
- [ ] Only a present character can request a personal audience. A granted request opens one Event. A declined request creates no agreement.
- [ ] Starting from the map preselects the council. Starting from Hirelings preselects Edmund. Switching to the map and back preserves the draft.
- [ ] A busy retainer cannot be dispatched, including from a stale second session. Retrying dispatch creates no duplicate journey.
- [ ] Edmund appears on the same outbound mission in both views. His return restores availability. His destination reveals no new local information to Rowan.
- [ ] The council cannot read Rowan's private ceiling. Edmund as negotiator cannot bind Rowan. A counteroffer preserves the original offer and creates no ledger entry.
- [ ] Existing letters, active events, fighting forces and travel actions remain accessible on desktop and mobile.
