# 06.4 · Character access and navigation

[Step 06](../step-06.md) · [DM Home](command-center.md) · [Character roster](character-roster.md) · [Recovery](administration.md)

## Players

Open **Characters** to register a PC, switch characters or review a sheet. Opening the roster keeps the previous tab and its work in place. **Character Sheet** opens that PC's sheet. **Select Character** changes the running PC and opens their wallet. Closing and reopening the app restores the player's last choice when access is still valid.

The header shows the running character. The pencil opens their name and portrait. An existing portrait opens at full size. For a different character, open their sheet from the roster. **Refresh roster** checks the character list. **Refresh now** checks the running character's data. Review any pending edits before clearing browser data.

## Dungeon Master

Sign in to the [local app](http://127.0.0.1:5174/) as the DM. On **DM Home**, type a character name, player or class in **Find a character**. Choose a match to highlight it. For the full roster, use **Characters**. PCs are grouped by player. Each summary includes HP, AC, purse, territory and a [diplomacy](../step-12.md) shortcut for that character.

- **Character Sheet** opens the sheet directly. **Details** adds financial information, territories, hirelings and forces. Simply inspecting the record leaves an unopened purse alone.
- Under **Manage records**, choose **Name and portrait**, **Wallet tools**, **Journal**, **Hirelings**, **Territories** or **Data and saves**. Wallet and territory tools can initialize a purse. The record header identifies the PC and owner. **Back to details** returns to that PC. **DM Home** returns to the command center.
- Under **Administration**, expand **Backend status** for campaign health. Use **Device saves → Resume** to review outstanding work on this device. Resume opens the affected PC's **Data and saves**. For record-specific checks, expand **Backend status and device saves** there. A failed permission or schema check keeps recovery controls closed.

## Clicks to start an action

Counts start on another player tab or on DM Home, with the desired record visible when the roster opens. They exclude typing, scrolling and confirmation.

| Task                                               | Path                                                        | Clicks |
| -------------------------------------------------- | ----------------------------------------------------------- | -----: |
| Player edits running PC's identity                 | Header pencil                                               |      1 |
| Player switches, adds a PC or checks current saves | Characters → Select Character, Add character or Refresh now |      2 |
| Either role opens a sheet                          | Characters → Character Sheet                                |      2 |
| DM inspects a PC                                   | Characters → Details                                        |      2 |
| DM opens a record tool                             | Characters → Details → tool                                 |      3 |
| DM checks campaign health                          | Administration → Backend status                             |      1 |
| DM resumes a device save                           | Administration → Device saves → Resume                      |      2 |
| DM returns from a record tool                      | DM Home                                                     |      1 |

## Access and recovery

The [Worker](../../worker/permissions.ts) checks the authenticated player on both registration paths. A DM cannot register a PC. A player may register only for their own account. Existing records and NPC tools are unchanged. Confirmed character removal deactivates the record and retains its history. No database migration is required.

[Session controls](../../src/app/useSession.ts) keep a DM tool's target separate from player selection. The older tools use the current record ID while open. The app keeps the DM as the actor, leaves the inbox in DM mode and skips saving that target as a running PC. Reloading a DM session starts at DM Home. Device drafts stay with the original account and record.

## Local verification

- After a build, run `node scripts/integration/character-access.mjs` to check a disposable DM session at widths of 320 and 1,280 pixels. It exercises profile cancellation, recovery, record tools, return navigation, horizontal fit and the absence of a remembered DM character.
- The [large campaign checks](../../scripts/integration/check.mjs) used 100 players and 500 PCs. Opening the DM roster took 618 ms in the recorded run. The median player switch took 149 ms. The run covered private access, competing edits, recovery after restart and a backup and restore of 64 tables.
- In the separate [phone simulation](../../scripts/performance/measure.mjs), median cold landing times were 1,047 ms for the player and 942 ms for the DM. Warm medians were 565 ms and 454 ms. Physical phone performance may vary.
- If a feature fails to load during development, check **Backend status** when available. The local server waits for file writes to settle before rebuilding modules. A device waking during development can still need a reload. Check unsaved work first.

**06.5 · Character reviews and advancement** brings grouped sheet edits, correction feedback, XP, level changes and training into the DM workflow. Sheet review, course approval and billing remain separate decisions.
