# 06.2a and 06.2b · Character information and rulings

## Inspecting a character

From **DM Home → Characters**, search for a player, class or character. Results are grouped by player ID. **Details** and **Character Sheet** each take one click. Details lists the owner, class levels and recorded XP, effective HP and AC, conditions, wallet denominations, open payment count, territory names, known hexes and populations, hirelings and fighting forces. The roster shows the first territory plus a count. Factions opens [Diplomacy](../step-12.md) filtered to that character. A dash means the value is missing.

The DM-only `character.overview` query reads up to 24 visible characters per request. It uses the saved character sheet, server time and current effects. It never initializes a ledger. An untouched purse without older records can show zero. An unopened purse with older records has an unknown balance until initialized. No data from a private journal, letter, scouting mission, territory webhook or condition note belongs on the cards.

**Manage records** opens the existing tools for the named character. This is an explicit administrative action that may resume device drafts. Wallet and territory tools can initialize a ledger. Opening the wallet as DM skips automatic collections. **DM Home** stays available in both the sidebar and phone navigation. **Back to details** returns to the same record. See [06.4](character-access.md) for identity, portrait and save checks.

## Resolving a matter

1. Use **DM Home → Needs your decision**. Create a **New event** for one character, or send an NPC or DM letter with decision options from the inbox. [06.3](decisions.md) combines pending rulings and other decisions. **Waiting on players** and **Published rulings** open the event history.
2. **Waiting** shows delivered questions awaiting a decision. Scheduled, canceled and withdrawn questions and ordinary private conversations are excluded. A player's submitted choice moves the matter into **Needs ruling**, independently of read and archive flags. Each DM sees their own events and decisions.
3. Save the title, location, situation, private notes, proposed outcome and optional fee with **Save draft**. A saved draft is private to the issuing DM. The situation and location on a manual event are for the DM. Include any player-facing context in the outcome. Save before navigating away.
4. Choose **Review ruling** to see the recipient, subject, player-facing text and payment terms. **Confirm and notify** records the ruling and queues one in-app notice. The event moves to **Resolved**, even when a payment remains due. It does not automatically change HP, XP or other gameplay records.
5. A player opens the notice and chooses **Pay → Review payment → Confirm payment**. Only the affected character's personal purse or an owned territory treasury with access enabled is eligible. A delegated grant does not count as ownership. The player pays the full amount in the requested denomination. A shortage leaves the bill and balances unchanged. A payment is either transferred to the DM-designated character purse or removed from play. No money moves when the ruling is published.

If either purse is unopened, **Initialize purse** asks for confirmation before creating the ledger without collections. Save, preview and publish remain separate actions. The first version supports a single character, one denomination and one receiving purse or removal per ruling. Multi-party events and other automatic effects remain for 06.8.

## 06.3a · Scheduled events

In **Needs your decision**, choose **New event**, select one character and choose an outcome or a question with two to six distinct answers. An outcome can include a payment request. Select **Schedule delivery**, enter a future date and time, and choose one delivery or an interval in days, weeks, months or years. Review the player-facing text, date, interval and any fee before confirming. A blank end date keeps a series running until canceled. The last day entered is included.

**Upcoming dates** shows one next date per series. **Send now** releases just that occurrence. **Change schedule** replaces the remaining dates from the new first delivery in the device's time zone. Let due deliveries finish before changing dates. Canceling a delivery or series stops outstanding deliveries and leaves sent questions, outcomes and bills intact. A blocked event requires the DM to check ownership, cancel and replace it.

These are real-world dates. The [calendar calculation](../../shared/eventTiming.ts) keeps the original local clock and named time zone through daylight saving changes. A missing hour moves forward by the gap and a repeated hour uses its earlier instant. A short month uses its last day, then returns to the original day when possible. A February 29 anniversary returns to February 29 in leap years.

[Migration 0041](../../worker/migrations/0041_event_schedules.sql) pins a private ruling revision to the schedule. [Delivery](../../worker/eventSchedules.ts) checks the original DM, recipient, owner and any receiving purse again. Each occurrence records its schedule version and unique reference in the same transaction that creates a question thread or publishes an outcome, queues any notice, issues any bill and advances the schedule. Concurrent checks cannot post the same occurrence twice. Private notes stay with the DM.

The existing server job processes up to twelve due occurrences per run. An inbox or count refresh can process four more. Checks resume from the oldest due date until caught up, even beyond the end date. Each question appears separately under **Waiting on players** and moves to **Needs your decision** on a formal answer. Each bill requires its own player payment using the affected character's funds. Scheduling or delivery never withdraws coins.

Run `node scripts/integration/decisions.mjs` after building for scheduling, rescheduling, early release, cancellation and restoration of an outstanding event. The Worker tests exercise overdue payments, competing checks, blocked recipients and multi-run recovery.

## Integrity and verification

[Migration 0040](../../worker/migrations/0040_rulings.sql) adds immutable revisions and the active queue. [Rulings](../../worker/rulings.ts) checks the DM, active recipient, original owner, expected revision and NPC decision. The final record, optional bill and notice are written in one transaction. Repeating an identical command returns its existing receipt. A conflicting ruling must be refreshed. The notice contains only the title, outcome and optional payment instructions. The existing [payment handler](../../worker/obligations.ts) checks exact funds, source revision, owner, amount and payment status. The database verifies the debit and any receiving entry together.

Run `node scripts/integration/rulings.mjs` after building to exercise the roster, five screen widths, NPC response, draft after login, publication, player payment, insufficient funds and backup restoration in a disposable campaign. The local fork has no external alert delivery or bot connection. Use the [Chronicle UI baseline](../../design/Chronicle-UI.md) for the later redesign. The current shell retains its existing navigation.
