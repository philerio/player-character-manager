# 06.2 · GM command center architecture

[Step 06](../step-06.md) · [Administrative audit](administrative-audit.md) · [Save recovery](recovery.md)

## Try it locally

Use **Quick Login as DM** in the [local app](http://127.0.0.1:5174/). The local D1 app opens **DM Home** for the DM. The separate offline demo keeps its existing navigation.

- **Needs your decision** opens the [unified queue](decisions.md), with direct actions for reviews, training, events and formal NPC replies. [Upcoming dates](upcoming-dates.md) lists deadlines, deliveries and personal reminders independently of the decision count. Opening the list leaves timers unchanged.
- **Find a character** accepts part of a character name, player name or class. Pick a result and choose **Details** or **Character Sheet**. Inspection leaves the wallet closed and preserves hidden scouting results, unread mail and pending approvals. Use **DM Home** to return.
- **Players and wallets** opens existing player management. The top envelope still opens personal mail, NPC correspondence and announcements. **Backend status** checks the server without selecting a character. Campaign name editing is available on phones and desktops.
- **Device saves** checks for earlier work on this browser under the current login. A receipt check verifies a pending operation. **Resume** opens **Data and saves** for the named character without opening a wallet. The usual automatic saves may resume. Older DM edits held for review still require approval. Device recovery cannot see unsent changes on a different computer.

**Characters** now groups PCs by player. Use **Details** for a read-only overview or **Character Sheet** to inspect a saved sheet. Details provides explicit tools for the named record. Use **Back to details** to return from a tool or **DM Home** to leave the record. See [06.4](character-access.md) for the current navigation. See [character information and rulings](rulings.md) for the current workflow. Signing back in or reloading starts on DM Home. Player selection is unchanged.

## Service boundaries

[Session verification](../../src/App.tsx) precedes loading saved data. [Startup](../../src/app/useAppController.ts) uses the verified account to skip DM working-copy restoration, including a remembered ID without a detailed cache and recovery through a roster read. [Leaving a PC](../../src/app/useSession.ts) clears the active ID, cached view and character state in memory. The device keeps drafts under their original actor and target. Rechecking the roster still invalidates access after a role change or loss of ownership.

The [account query](../../worker/index.ts) returns the campaign name with the DM's own account so no character bootstrap is needed. It adds no table or new API action. [Command center services](../../src/app/services/commandCenter.ts) project the currently authorized roster into explicit actor, owner and character IDs. They provide local search, training summaries and date ordering without requesting individual sheets. Missing availability is identified separately. Display names are for search. All actions use IDs and retain their original server checks.

[DM Home](../../src/components/CommandCenter.tsx) follows the account refresh clock, offers manual refresh and reuses the existing review panel. Closing the home page unmounts its refresh listeners. An unavailable roster is labeled. [06.3](decisions.md) groups changes to a character and reconciles decisions across the inbox and home independently of the unread count.

[Deferred views](../../src/components/deferredViews.tsx) load the command center, wallet, journal, backend report, draft review and other detailed tools when used. Keep the existing startup limits. Count DM landing separately from an explicit wallet opening when comparing performance with [06.1](administrative-audit.md).

## Verification

Run the client and Worker suites, then build and run [the size check](../../scripts/performance/budget.mjs). The [campaign integration suite](../../scripts/integration/check.mjs) includes [DM checks](../../scripts/integration/command-center.mjs) for sign-in, a narrow phone, desktop, backend status, device checks, search, direct preview, explicit record access, return and reload with a previous selection. Use isolated synthetic data. Keep the live app, external notifications and Campaign Bot disconnected.

### Local results for 06.2

The client suite passed 377 tests and the Worker suite passed 256. The integration run used 100 players and 500 characters. Inspecting a sheet from DM Home took one click on a visible result and issued no finance or gameplay writes. Backend status also opened in one click. The roster fit at 320 and 1,280 pixels wide. Backup and restore covered 26,107 synthetic records across 61 tables.

The [phone benchmark](../../scripts/performance/measure.mjs) measured three runs per case in an emulated browser. These medians measure time to a usable screen on the smaller benchmark campaign. A DM opening a PC's wallet later is a separate action.

| Screen        | First visit | Repeat visit | First visit JavaScript transferred |
| ------------- | ----------: | -----------: | ---------------------------------: |
| DM Home       |      962 ms |       544 ms |                      139,350 bytes |
| Player wallet |    1,026 ms |       668 ms |                      143,814 bytes |

Both repeat visits used cached JavaScript. The existing size and median interaction limits passed. Physical phones remain untested.
