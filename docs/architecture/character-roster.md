# 04.3 · Character roster and availability

[Step 04](../step-04.md) · [Sheet storage and edits](character-sheets.md) · [Local setup](../../README.md)

## Try it locally

1. Sign in to [the local app](http://127.0.0.1:5174/) with a test account. A fresh player sign-in starts on the roster. DM accounts open [DM Home](command-center.md). If a character is already active, choose **Characters** directly above **Wallet** on desktop or to its left on a phone.
2. Choose **Character Sheet** to [read the saved record](character-registration.md). Choose **Edit Sheet** inside the sheet to make changes and **Done** to return to the saved view. The current character stays selected while you look at another record.
3. Choose **Select Character** to run that character and use their wallet. Reopen the app in the same browser with a valid login to resume. Signing out clears the choice. Removing a selected character returns to the roster without choosing a replacement.
4. As DM, choose **Characters** and search by player, character or class. **Details** opens the overview and tools for that PC. **Character Sheet** opens the sheet independently. Only the first 24 matches appear initially. **Show more characters** expands the list. Players see only their own characters. A player with no characters can choose **Add character**.

**Characters** keeps the desktop sidebar and mobile navigation visible. Until a character is selected the character tabs are disabled. With a character running, jump directly from the roster to any available tab. Browsing another sheet preserves the running character's journal, hirelings and territories. **Return to** or selecting the previous tab restores the prior view, including an expanded journal entry and the scroll position. **Select Character** on a different character switches to that character's wallet.

The **Characters** position is a working layout for testing. Opening the roster takes one action from the wallet and switching takes one more. The character name still opens the existing quick switcher. Full navigation and click counts remain part of the later UI review.

## Who can see what

The [Worker](../../worker/availability.ts) restricts roster queries to active characters belonging to the signed-in player. The DM can see every active character. The server checks the individual ID and ownership again for sheet edits, reads and availability. Treasury access does not add a character to anyone's roster. Sharing an exact payment code still allows the payer to confirm a recipient name. Existing payment history can identify the other party.

A verified session can remember the last selection on that device. A stored ID cannot grant access. Opening the roster on a fresh sign-in or previewing a sheet does not call the wallet opening operation or run another character's background work. An already active character continues its normal saves. Registering a new character selects it.

## What the status means

The current [proposed checklist](../step-04.md#proposed-completion-checklist) uses the saved name, class and level for each career, all six adjusted scores, race, alignment, current and maximum HP and AC. Zero counts as a value for current HP or AC. Gear, portrait, XP and DM review are independent. Validating readiness to act at zero HP belongs to later gameplay rules.

| Roster status            | Meaning                                                                          |
| ------------------------ | -------------------------------------------------------------------------------- |
| Sheet incomplete         | The card names the character and lists each missing field.                       |
| In training              | An approved training session occupies the whole character.                       |
| On an adventure          | A second adventure cannot start until the current one ends.                      |
| Rule check needed        | Resolve the [specific restrictions](character-rules.md) or get a DM exception.   |
| Ready for map adventures | All required entries are saved, checks resolved and no active commitment exists. |
| Status unavailable       | Refresh the roster to retry verification.                                        |

Missing fields remain visible during a commitment. These restrictions apply to entering a map adventure. They leave sheet editing, wallet and journal access available and reserve access to future messages. Existing territory screens and scouting orders keep their current behavior.

## Server contract

`GET character.availability` reads one authorized character. It returns the character ID, name, sheet revision, compact availability, missing labels, blockers and per-activity access. The [shared policy](../../shared/availability.ts) uses the same required fields as the sheet. The Worker checks the latest rule inputs, missing fields and active commitment in one query. The roster gets a rule flag without details. It omits score values, training source IDs and adventure details. The roster refreshes after a confirmed edit, on focus and every 30 seconds while visible.

[Migration 0025](../../worker/migrations/0025_character_commitments.sql) adds exclusive commitments and preserves releases. An active commitment prevents deletion. A past due date alone never releases a character. Existing characters start with no commitment. Migration 0024 and earlier backups remain readable.

Future adventure entry commands must include the statement returned by awaiting `mapAdventureGuard` in the same authorized database batch as the participation write, then remove that transaction guard inside the batch. A previous read cannot authorize entry after a new commitment or an incomplete save. An existing adventure's own actions need to verify its specific commitment. Training approval, completion and cancellation will own training commitments in 04.10. No generic player override, training workflow or map adventure entry screen ships in 04.3.

## Verification

- `npm.cmd run d1:test` checks ownership, missing fields, zero values, independent DM reviews, unchanged financial records, stale decisions and exclusive commitments.
- `npm.cmd test` checks session scoping, removal, invalid selections and response validation.
- `npm.cmd run d1:backup:test` checks restoration and missing database protections.
- `npm.cmd run test:integration` uses two disposable browser profiles, a 500-character campaign and an isolated database. It exercises preview, selection, search, editing, interruption and recovery. Training and adventure examples are synthetic fixtures only.

## Navigation regression checks

The first roster layout replaced the app shell and hid navigation. The sidebar and mobile tabs now stay in the app shell. The integration test opens another character's sheet from Journal, Hirelings and Territories, returns through navigation and compares the visible records and scroll position. It also checks that an expanded journal entry stays open and no wallet is opened during previews.

In a rapid switch test an older browser save replaced 500 freshly loaded journal entries with an empty list on the device. Database rows remained intact. The save now verifies that the same character and snapshot are still active before writing. The persistence test replays a delayed save after all three tabs receive new values.

The follow-up passed 245 frontend tests, TypeScript, formatting, the build budget and simulated mobile performance checks. Three rapid switch cycles retained all 500 journal entries, 150 hirelings and two territories for the test character. The DM's mobile navigation fit one row at 320, 360 and 390 pixels wide. Desktop checks covered widths from 768 to 1,250 pixels.

## Initial 04.3 local results

All 244 frontend tests, 179 Worker tests, 14 backup tests, five local safeguards and six deployment guards passed. The build, both TypeScript checks and formatting passed. Four startup scripts totaled 473,341 bytes, or 138,599 bytes compressed. The roster and editor load on demand.

The large campaign run verified that a player could preview a second character without activating it, then explicitly select it and resume it on reopening. The DM could search by owner and distinguish ready, training and adventure states. The restore check covered 38 tables and 26,107 campaign records.

The three-run phone simulation measured median cold wallet readiness of 848 ms for the player and 820 ms for the DM with a previously selected character. Switching characters took 148 ms cold and 150 ms warm. In the 500-character campaign the median player switch took 149 ms and the DM character menu opened in 78 ms. These are local measurements under simulated conditions.
