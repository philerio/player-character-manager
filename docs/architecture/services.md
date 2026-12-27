# 03.2 · Shared application services

[Step 03](../step-03.md) · [Original architecture audit](overview.md) · [API inventory](api.md) · [Draft formats and recovery](browser.md)

The existing screens and background refresh now use the same campaign services. A new screen can list records, stage edits and save them without reimplementing the synchronization rules. The services have no React imports. They use the existing browser storage adapter for drafts and the existing API client for authenticated calls. The Worker still decides what the actor may see or change.

## What to call

| Resource                                                             | Read                                | Stage local changes                                                                   | Send pending changes        |
| -------------------------------------------------------------------- | ----------------------------------- | ------------------------------------------------------------------------------------- | --------------------------- |
| [Journal](../../src/app/services/journal.ts)                         | `journalService.load(id)`           | `saveDraft(character, entries, input, editing?)` or `removeDraft(id, entries, entry)` | `journalService.sync(id)`   |
| [Hirelings and fighting forces](../../src/app/services/retainers.ts) | `retainerService.load(id)`          | `saveDraft(id, roster, input, editing?)` or `removeDraft(id, roster, row)`            | `retainerService.sync(id)`  |
| [Territories and orders](../../src/app/services/territories.ts)      | `territoryService.load(id, fresh?)` | [stage(id, visible, changes, operation)](../../src/app/services/territoryDrafts.ts)   | `territoryService.sync(id)` |

- A read returns campaign state. Drafts are separate. Supply the character being edited and the currently visible collection when staging a change. Use the returned draft for immediate feedback. An existing draft takes precedence over stale rendered data.
- A sync can finish while a newer edit is still pending. Use [hasPendingChanges](../../src/app/services/resources.ts) and the result of the operation before indicating confirmation. A failed request can have committed. Keep uncertain changes for reconciliation and preserve conflicts for review.
- [Territory creation, updates, file imports and deletion](../../src/app/services/territoryRecords.ts) are direct commands. Uploads follow the record save in separate requests. Check the saved territory before retrying a failed upload.
- [Background refresh](../../src/app/useBackgroundSync.ts) requests a specific resource. The returned patch contains only that resource, even if the API also returned a roster or additional data. The UI still decides when to refresh, prompt, show progress or close a form.
- [Automatic saves](automatic-saves.md) use the same roster merge for both roles and preserve other clients' additions. [Draft review](recovery.md) checks both copies for intervening edits before clearing a working copy.

## Save and recovery rules

[Shared safeguards](../../src/app/services/campaign.ts) limit simultaneous writes to one per draft account, character and resource in this page. A session change stops further work under the old identity. [React bindings](../../src/app/useResourceSync.ts) check the character and selection generation before showing results, including after switching away and back. Cross-device concurrency still relies on the server's version, ownership and command checks.

Journal creates retain their operation ID. Edits made during a request are kept and attached to the confirmed entry ID. Updates and deletes check the baseline before sending. A lost creation response can be reconciled from the next campaign read. A conflict preserves the working copy.

New hirelings and forces retain the client creation ID in the existing D1 record and mutation column. The browser remembers the submitted row while waiting for confirmation. If the reply is lost, the next save can match the server row and apply newer edits without creating another hireling. Older records without a matching ID may still require review. No migration or automatic backfill runs.

Territory changes preserve operation order, hex versions and local mission identifiers. A DM reveal stays pending until a fresh campaign read confirms the flag. Custom mission creations now retain their client ID so the next read can identify the submitted order. Unresolved creations are available for review.

## Verification

The local 03.2 run passed 192 frontend tests, 136 Worker tests, three isolation tests and 11 backup tests. Both TypeScript checks, formatting and the local build passed. A static import check found no React or screen dependencies in the seven service modules. The running loopback app, service modules and API returned HTTP 200.

- [Direct service tests](../../tests/campaignServices.test.ts) exercise changes without rendering React, including a duplicate save, lost confirmations, account changes, conflicting edits and mismatched responses.
- [Hook recovery](../../tests/d1Recovery.test.tsx), [reliability](../../tests/reliability.test.tsx), [selection changes](../../tests/staleResponses.test.tsx) and [territory sharing](../../tests/territorySharing.test.tsx) exercise the screen integration.
- The [03.2 Worker integration test](../../worker/tests/d1.test.ts) uses independent simulated player and DM storage, the real client transport and Worker dispatcher and an in-memory SQLite database with the D1 migrations. It drops successful replies, checks row counts, attempts duplicate and unauthorized operations, and verifies that a player's pending notes survive a conflicting DM edit.

## Still open

03.6 retired the manual push controls. Existing endpoints, draft keys and Complete Mission remain available. [Server time and jobs](server-time.md) now manage confirmed orders. The [retirement checks](retirement.md) still apply to further changes.

The 03.2 build reported a 580.43 kB minified main JavaScript bundle (161.02 kB gzip), above Vite's 500 kB warning threshold. [Step 03.8a](performance.md) covers measurement, performance optimization and code splitting before integration testing.
