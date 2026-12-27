# 06 · GM command center

## 06.1 · Administrative audit complete locally

The [audit](architecture/administrative-audit.md) maps the current controls, server permissions, click counts and regression checks. A DM can inspect a sheet without selecting the PC. Selecting one opens a wallet and can persist through reload. The [Step 05 inbox](step-05.md) and existing controls are unchanged.

## 06.2 · GM command center architecture complete locally

The [command center](architecture/command-center.md) opens as the DM on fresh sign-in and reload. Use **DM Home** for sheet activity, training requests, upcoming dates, character search, server checks and device saves. Selecting a character for the older tools remains an explicit action. The shield returns to DM Home. Player startup is unchanged. The header transition remains planned for 06.4.

## 06.2a and 06.2b · DM character information and rulings

[Character information and rulings](architecture/rulings.md) bring forward the basic information screen from 06.4 and the first event workflow from 06.8. The DM roster groups characters by player, with separate Details and Character Sheet actions. DM Home places Rulings queue beside Administration. Manual events and NPC decisions support private drafts, outcome review, in-app notifications and player-confirmed payments. The [Chronicle UI standard](../design/Chronicle-UI.md) is saved for the broader redesign.

## 06.3 · Unified decision queue complete locally

[Needs your decision](architecture/decisions.md) now includes the event and ruling tools that previously occupied their own box. It lists outstanding reviews, courses and rulings in age order. The original inbox message keeps its read and archive flags. **Find a character** highlights a search result without running the PC. **Upcoming dates** and **Administration** complete DM Home.

## 06.3a · Scheduled events complete locally

[Scheduled events](architecture/rulings.md#063a--scheduled-events) brings the first event calendar controls forward from 06.8 and 06.9. The DM can schedule a single character's outcome or question, repeat it at a chosen interval, and manage deliveries from **Upcoming dates**. Every missed occurrence is delivered separately, including any payment request. Broader event consequences and additional deadline sources remain in 06.8 and 06.9.

## 06.4 · Character access and navigation complete locally

[Character access](architecture/character-access.md) keeps registration and selection in the player roster. The header identifies the running PC or Dungeon Master. The DM can inspect a PC and reach record tools from Details. DM Home remains available from those tools. Players still have access to refresh, save feedback and recovery.

## 06.5 · Character reviews and advancement complete locally

[Reviews and advancement](architecture/reviews-advancement.md) connects grouped edits, correction follow-ups, XP and level adjustments, training decisions and bill waivers. Player Management also handles archives, restoration, reassignment and permanent removal. DM-owned characters are hidden from the PC roster.

## 06.6 · Financial oversight complete locally

[Financial oversight](architecture/financial-oversight.md) groups each character’s purse, owned treasuries, requests and obligations. The DM can search all accounts from Administration or open one character’s finances. Direct adjustments require a player-visible reason and confirmation.

## 06.7 · NPC correspondence and announcements complete locally

[DM correspondence](architecture/dm-correspondence.md) connects DM Home to unanswered DM and NPC letters, addressed letters from character search, NPC contacts, announcements and scheduled mail. **No reply needed** clears the current request. A new letter brings it back. Reading, archiving and formal rulings stay independent.

## 06.8 · Event resolution complete locally

[Event resolution](architecture/event-resolution.md) lets the DM resolve an event for several characters at once, with separate outcomes, optional bills and individually reviewed HP or XP changes. Scheduled deliveries can include outcomes and bills. Scouting reports appear in **Needs your decision** and can be closed privately.

## 06.9 · Upcoming events and deadlines complete locally

[Upcoming dates](architecture/upcoming-dates.md) brings scheduled events, training, adventures, timed conditions, scouting, orders and the DM’s own scheduled correspondence together on DM Home. The DM can filter for due or blocked items and add private reminders. All financial dates stay in Financial Oversight.

## 06.10 · Campaign log, private notes and administrative history complete locally

Open [Campaign log](architecture/campaign-log.md) under **DM Home → Administration**. Each resolved event creates one draft for all DMs to review. Edit each character’s outcome independently, or record something that happened at the table. **Private notes** belong to the author. **Administrative history** shows recorded actions, including scouting follow-ups closed privately.

## 06.11 · Campaign Bot event feed and delegated review permissions complete locally

Open [Campaign Bot](architecture/campaign-bot.md) under **DM Home → Administration**. One switch grants access to the last approved versions of campaign entries and to routine sheet notification reviews. Use the preview with access off. DM-only decisions and all player permissions are unchanged. The real bot stays disconnected.

## 06.12 · Command Center integration and performance testing complete locally

The [integration report](architecture/command-center-integration.md) covers a 500-character campaign, competing rulings and approvals, phone reconnects, private records and replay after restoring a backup. Run `npm.cmd run test:command-center` to repeat the DM checks.

**Next is Step 07 · Grok Bot integration.** Plan how Campaign Bot will sync approved events and handle routine sheet reviews, leave exceptions with the DM and recover from interruptions. The local fork remains disconnected.

## Campaign decisions

- The DM lands in the command center after login. The DM works as the DM, without taking over a player's character. Players create their own PCs. Remove the DM's PC creation workflow and keep NPC creation and portrayal available. Preserve existing records.
- Use **Characters** for player creation and selection. Retire the character-name dropdown for everyone once the other functions have a home. Opening a sheet leaves the player's running character, journal, hirelings, territories and drafts alone.
- Give the DM a character information screen with access to the saved sheet and administrative actions. The DM can adjust XP, levels, equipment, finances, conditions and other character details. Record who made each override, what changed, when and why. Use the existing rules and transaction histories for the actual changes.
- The DM can create an event manually, assign affected characters, determine consequences and decide what each participant learns.
- Keep a chronological campaign log of significant events for the DM. The DM intends to have Grok Bot retain those events in its own database for campaign context.
- Support private DM notes attached to PCs, NPCs, territories and events. Preserve the privacy of player correspondence.

## Proposed workflow

On the DM home screen, lead with **Needs your decision**. Show the oldest outstanding items and upcoming deadlines. Offer direct access to a PC by character or player name. Keep ordinary mail in the inbox. An unread notice and an unresolved decision have separate lifecycles. A decision handled on either screen should clear from the other.

**PC overview** is a working name. Show player, class and levels, HP, AC, location if known, availability, conditions, XP, training, open requests and a financial summary. Open the full sheet, relevant ledger or related records on demand. Start in inspection mode. A change should identify the affected character and the DM as the actor. Viewing a PC must never run collections, reveal a scouting result, switch a player's selection or expose their private letters.

For example, a training request opens with the student's current XP, class, eligibility and unpaid training balance. The DM can check the sheet, choose the completion day, set the fee and destination, and confirm. Use the existing training and billing commands. The player receives the result through the inbox. A retry must not issue a second bill.

### Navigation transition

The [header](../src/components/AppShell.tsx) previously held refresh, save status, error recovery and DM diagnostics. The 06.4 checks cover the replacement paths on desktop and phone layouts.

| Previous function                                                      | Current destination                                              |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Player selection, creation and roster refresh                          | Characters                                                       |
| Current identity, portrait, loading and save problems                  | Compact player header with a direct route to the affected record |
| Manual refresh and recovery of a character's edits                     | Character information and existing save feedback                 |
| DM's grouped list of PCs                                               | Searchable PC overview, also reachable directly from a request   |
| Backend status and diagnostics                                         | Command center administration                                    |
| DM access to wallet, journal, hireling, territory and mission controls | Appropriate record viewed as DM, with explicit actions           |

[06.4](architecture/character-access.md) retired the dropdown and checked the replacement controls on phone and desktop. Both registration routes enforce player ownership. The header pencil opens the running character's profile. Existing PC and NPC records remain intact. Count clicks to start an action separately from confirmation.

### Campaign history and bot access

Keep the campaign log, administrative history and private notes distinct. For example, a rescue can produce a single campaign entry, a separate record of each financial or character adjustment and a private note about the captor's motives. Only information the DM chooses to disclose belongs in player messages.

The local feed gives each approved campaign event a stable ID and revision so the bot can catch up after downtime without duplicating events. Keep private notes, player correspondence and administrative details out of the bot feed. Step 07 covers the actual Campaign Bot connection and database handoff. The campaign must remain usable while the bot is offline.

## Proposed sequence

| Step  | Purpose                                                                                                                                  |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| 06.1  | Audit administrative actions, access checks, dependencies on a selected PC, navigation, tests and current click counts.                  |
| 06.2  | Establish the DM landing screen and shared services. Load detailed tools on demand.                                                      |
| 06.3  | Gather existing decisions into one queue with direct access to the underlying records.                                                   |
| 06.4  | Build the PC overview, preserve player creation and selection, and replace the header dropdown once all essential actions are reachable. |
| 06.5  | Integrate grouped sheet reviews, corrections, advancement and training.                                                                  |
| 06.6  | Bring wallet and treasury oversight, obligations and explained adjustments into the DM workflow.                                         |
| 06.7  | Connect NPC correspondence, pending replies and announcements while keeping player letters private.                                      |
| 06.8  | Create, assign and resolve manual or system events. Preview consequences and prevent duplicate effects.                                  |
| 06.9  | Show upcoming events and deadlines. Defer travel and campaign time rules to Step 09.                                                     |
| 06.10 | Implement the campaign log, private notes and administrative history.                                                                    |
| 06.11 | Prepare the event feed and delegated review permissions for Step 07 using synthetic examples only.                                       |
| 06.12 | Test permissions, conflicting rulings, retries, recovery, usability and campaign-scale performance.                                      |

Keep **Complete Mission** available pending the movement design. Retain the existing permissions for player wallet deposits and the separate rules for training decisions. Preserve [the existing review policy](architecture/sheet-review.md) for routine edits and exceptions.
