# 03.5 · Persistence and recovery

[Step 03](../step-03.md) · [Permissions](permissions.md) · [API contracts](contracts.md) · [Browser storage audit](browser.md)

## What survives

| State                                         | On reopening the app                                                                                                            | After clearing site data or using a fresh browser profile                                                   |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Confirmed campaign records                    | The app verifies access and reads the database.                                                                                 | Sign in to the same local campaign to retrieve the records you can still access.                            |
| Journal, hireling, force and territory drafts | The app looks for the signed-in account and character's working copy, even if its cached campaign view is missing.              | Only edits already recorded by the server can be fetched.                                                   |
| Interrupted commands                          | The original device can check eligible requests using a stored reference. The reply may have been lost after a successful save. | Local references are gone. Inspect the current ledger or campaign records before entering the action again. |
| Scouting                                      | Confirmed missions have server IDs. Only an unmatched legacy timer or an unsent draft still needs local recovery.               | The database still has confirmed missions. Confirmed missions keep running. Unsent orders are gone.         |

An open form may still contain text that has never been saved as a draft. If device storage fails, keep the tab open and download the working copy before closing it. Stay on the same browser profile, UI port and local API while recovering drafts.

## Recovering a change

1. Reconnect and open the affected character. If the app shows **Waiting for confirmation**, choose **Check save**. This asks whether the database recorded the exact request. It cannot repeat the transaction, collect a payment, launch a mission or send a notification.
2. If confirmed, refresh to see the current result. A missing confirmation is inconclusive. Check the ledger or mission list before trying again. A new submission can create a second transaction.
3. For pending journal, hireling, force or territory edits, open that section and choose **Review changes**. Compare **On this device** with **In the campaign**. **Keep working copy** closes the comparison and leaves the draft available. **Download working copy** saves a private JSON file for manual recovery. It can contain sensitive campaign text. There is no automatic import.
4. **Use campaign copy** replaces that section's pending device edits with the campaign data. Both copies are checked again before discarding the draft. Compare again if either changed. This choice cannot undo a request already recorded by the server.
5. **Retry original save** appears only for eligible interrupted creations of journal entries, hirelings, forces or custom missions. It sends the original submission under its original ID. Later edits can remain pending. A financial transaction never uses this button.

## Implementation boundaries

- [Reconciliation](../../src/app/services/recovery.ts) reads fresh records and acknowledges matching operations in order. Unrelated journal and roster additions are preserved. DM edits preserve independent roster additions. Conflicting edits stay available for [review](../../src/app/services/review.ts). Unreadable or mismatched drafts block replacement.
- [Retry references](../../src/app/d1Commands.ts) for D1 commands contain the actor, character, operation, start time, command ID and a one-way request fingerprint. The request body and session credentials are excluded. Older ID-only references can still support identical retries. Separate character creations retain separate IDs.
- The authenticated POST query [`recovery.check`](../../worker/recovery.ts) takes `characterId`, `originalAction`, `reference` and `requestHash`. It checks current access and matches the signed-in actor against the command receipt or the appropriate financial event. It echoes the query fields and a `confirmed` boolean. It does not return the earlier response. A missing match can mean changed access, a changed request, missing history or a request still in progress.
- [Scouting timers](../../src/app/territoryStorage.ts) use the account, character and role. Only eligible entries from the current session's older timer key can be carried forward. A shared hex alone cannot identify a patrol. Custom missions retain their client ID in the existing record format. Historical missions with no ID may require review.
- Local testing keeps external delivery disabled. Since 03.7, custom orders can be tested without a Discord thread. [03.8 administration](administration.md) adds DM diagnostics and a scoped check for pending saves.
- This work uses the existing D1 schema through 0023. See [03.6 automatic saves](automatic-saves.md) for older DM drafts awaiting review. [Server timing and jobs](server-time.md) no longer depend on browser timers. The DM's **Complete Mission** control remains available.

## Repeat the local restore rehearsal

From the development directory, run the following against disposable test data.

```sh
npm test -- tests/persistence.test.tsx
npm run d1:test -- -t "03[.]5"
npm run d1:backup:test
```

The [browser tests](../../tests/persistence.test.tsx) cover missing caches, competing edits, stale review choices, damaged drafts, session changes and lost replies. The [Worker tests](../../worker/tests/d1.test.ts) check transfers, obligations and treasury permissions. They also drop successful replies for a deposit, a scouting order and a custom mission, verify the receipts without additional writes and export a synthetic database.

The rehearsal verifies the export, applies the generated restore SQL to a new SQLite file, closes and reopens it, checks integrity and foreign keys, and signs in with empty browser storage. It checks the balance, transaction count, journal, force, patrol, custom mission, receipt and player visibility. Retrying the custom order returns the existing mission. The temporary files are removed afterward. This exercise leaves the active local campaign untouched and creates no scheduled backup.
