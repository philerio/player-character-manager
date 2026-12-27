# 03 · Application architecture and API

The [03.1 architecture and data dependency audit](architecture/overview.md) maps the current [API](architecture/api.md), [database](architecture/database.md), [browser state](architecture/browser.md) and [source dependencies](architecture/modules.md). It includes the proposed sequence for 03.2–03.9.

Review the [functions marked for retirement](architecture/retirement.md) during the relevant roadmap steps. The list distinguishes unused functions from active features that still need a replacement or migration check.

## 03.2 · Shared application services

The [service guide](architecture/services.md) covers the journal, hirelings, fighting forces and territories. The existing screens use these services to read data, stage drafts and send changes. The guide lists recovery behavior, tests and remaining dependencies. The [API contracts](architecture/contracts.md) define the boundary between these services and the database API.

## 03.3 · API contracts

Keep the same action names and response fields available to existing callers. Version new requests, distinguish queries from commands and check the target, version and retry identity before treating a change as confirmed. See the [contract guide](architecture/contracts.md) for wallet behavior, compatibility and tests.

## 03.4 · Permissions and access control

The [permission guide](architecture/permissions.md) explains what players, treasury delegates, DMs, site administrators, referees and guests can do. It covers changing access during a save, filtering earlier replies, reopening a saved session and downloading only authorized working copies. Players can still fund their own wallets. The DM can still review wallets and make documented adjustments.

## 03.5 · Persistence and recovery

The [recovery guide](architecture/recovery.md) explains what survives a reload or clearing browser data, how to check an interrupted save and how to review conflicting drafts. The local restore rehearsal uses an independent synthetic database.

## 03.6 · Automatic saves

[Automatic saves](architecture/automatic-saves.md) cover journals, hirelings, fighting forces, territory edits and orders for both players and DMs. A DM can edit another player's character without a separate push. Older unpublished DM edits stay on hold until reviewed.

## 03.7 · Server time and background jobs

[Server time and jobs](architecture/server-time.md) cover scouting, custom orders, field development and month-end population checks. The local launcher runs the Worker with the browser closed. Overdue work catches up after restart. The DM keeps Complete Mission. Wallet collection still requires owner activity.

## 03.8 · Administration and diagnostics

The DM's [Backend status panel](architecture/administration.md) checks the full schema, due jobs, unresolved failures, campaign write times, local drafts and backup readiness. Confirmation checks never replay an original command. Download an anonymous summary for troubleshooting and keep private working copies separate.

## 03.8a · Performance optimization and code splitting

Aim for a usable character and wallet in under 2–3 seconds on a reasonable mobile connection, character switches under one second and menus and forms that feel immediate. Use 100 ms as a working check for visual feedback. Saves should continue during play, normal history pages should stay responsive as ledgers grow, and inactive systems should use minimal processing and network traffic. Repeat the checks in 03.9 and throughout Steps 04–15.

The [benchmark and results](architecture/performance.md) cover the signed-in wallet, character switching, transaction history, the journal, maps, DM tools and recovery from an interrupted download. Keep heavy tools separate from the initial wallet.

## 03.9 · Integration testing

The [integration test and results](architecture/integration.md) cover two independent browser profiles, a 500-character synthetic campaign, automatic saves, conflicting edits, interrupted connections, server restarts, financial integrity, overdue orders and backup recovery. Repeat the mobile simulation as new systems are added. Physical phone testing remains open.

## Interface and save workflow

Use simple controls to exercise the real services during development. Defer the navigation redesign. The former Google Sheets push controls were removed in 03.6 after checking draft recovery, conflicting edits and intentional map reveals. See the [removal checks](architecture/overview.md#retiring-the-old-push-safely).

During the UI redesign, compare the number of clicks needed to start common actions in the current and proposed interfaces. Record the role, usual starting screen and first point where the user can act, such as entering a transfer amount or editing a journal entry. Count any remaining steps to confirm or finish separately.

## Database as the source of campaign state

Extend the database wallet's persistence model to the rest of the successor app. This work belongs in Step 03 alongside shared services, permissions and administrative tools.

- Inventory browser drafts, local scouting timers, pending changes and synchronization metadata for journals, hirelings, fighting forces, territories, maps and missions. Reconcile existing drafts before removing their storage paths. Preserve edits and surface conflicting versions for review.
- Save gameplay changes through authenticated, versioned API commands with safe retries. Make the database authoritative for confirmed state and support recovery of unfinished work. Remove the need for players to push or synchronize campaign data manually.
- Persist deadlines and progress on the server. Compute elapsed time from authoritative timestamps and make completion idempotent across refreshes, reconnects and concurrent clients. No gameplay outcome should depend on an open tab.
- Keep session credentials, transient UI preferences and disposable caches separate from campaign records. Make pending, failed and confirmed saves distinguishable. Never present a browser-only change as a confirmed save.

Verify with synthetic data on independent browser profiles, clearing site data, restarting services, disconnecting during writes and racing simultaneous edits. Verify backups and restore before removing legacy recovery mechanisms. Preserve the isolated fork and avoid adding navigation for each subsystem.

## Open question for Steps 08 and 09

Keep the DM's [Complete Mission](../src/components/TerritoryViews.tsx) control available for now. Its [current rule](../worker/gameRules.ts) resolves an active scouting mission early. Moving timers to the server in 03.7 leaves the future of that control open.

When planning world maps and campaign time, consider whether scouts, armies and player characters should share movement rules. If travel can pause for an encounter, reaching a hex and completing an objective may be separate events. Decide then what the DM should be able to advance or resolve.
