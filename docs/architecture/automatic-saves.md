# 03.6 · Automatic saves

[Step 03](../step-03.md) · [Recovery](recovery.md) · [Permissions](permissions.md) · [Original removal checks](overview.md#retiring-the-old-push-safely)

## What players and DMs will see

Use the normal form or map action. A journal entry, hireling, fighting force, territory edit or order that enters the working copy is queued automatically. This also applies to a DM editing someone else's character. The app normally waits 2.5 seconds after the last edit before sending the changes. It can save sooner on refresh, reconnect or a character switch.

The form's **Save** button still finishes the edit. Typing in an open form alone does not submit it. Sending a journal entry, revealing a hex, deleting a record, giving an order or moving money still requires the corresponding action. The old **Push to Sheet** and **Push Territories to Sheet** controls are gone.

- **Waiting to save automatically** means the change still depends on this device. Keep the tab open until confirmation before switching devices. If interrupted, reopen the same browser profile and character. Clearing site data deletes unconfirmed drafts.
- **Earlier DM edits** were created when a separate push was expected. For another player's character, choose **Review changes** in the affected section. **Enable automatic saves for these edits** releases the reviewed queue, including any pending deletes and reveals. New edits to that same queue also wait. Keeping or downloading the working copy leaves it on hold. **Use campaign copy** discards the reviewed local edits.
- If a save fails, check the affected section. A journal conflict does not block independent roster changes. Use [the recovery controls](recovery.md) for conflicting copies or a lost reply. **Refresh now** remains available.
- An open, visible page checks for changes every 30 seconds. Returning to the page also checks when more than ten seconds have elapsed since its last check. Reconnecting triggers an immediate check. These are polling intervals, so two screens may disagree briefly.

## How it works

[Background synchronization](../../src/app/useBackgroundSync.ts) checks the selected character and current access. Each page remembers which resource revisions it has displayed, since another tab can update shared storage. D1 checks drafts against a fresh view on reopening, changed revisions and retries. A new edit restarts the delay. The [character switch handler](../../src/app/useSaveOnSwitch.ts) can finish queued work in the original session without applying the results to the new selection. It keeps pending work for review on failure.

The [direct journal and hex handlers](../../worker/index.ts) commit a change to the resource counter in the same guarded transaction as the record. A rejected update, duplicate journal creation or repeated reveal does not increment it. [Game commands](../../worker/game.ts) already publish the affected counters with their writes. Field and tithe submissions now carry the original values when available, so the Worker can reject a competing update even after the initial read. Journal timestamps, roster checks, hex versions and mission identities still apply.

The application no longer calls `tab.push`. Its DM-only API contract remains for older clients. Existing revision rows support automatic refresh. No database migration, import or remote service is needed. The database wallet keeps its separate command and recovery paths. See [server time and jobs](server-time.md) for deadlines after confirmation.

## Local verification

The [controller tests](../../tests/backgroundWorkflow.test.tsx) cover the delay, reconnection and DM edits. [D1 mode tests](../../tests/persistence.test.tsx) cover older drafts, two roles, isolated conflicts, character changes and a second browser tab accepting a revision. [Map tests](../../tests/territorySharing.test.tsx) exercise separate player and DM working copies. [Worker tests](../../worker/tests/d1.test.ts) check atomic updates, authorization, duplicate replies, stale writes, hidden data and a restart from a verified synthetic backup with an empty browser profile.

```sh
npm test -- tests/backgroundWorkflow.test.tsx tests/persistence.test.tsx tests/territorySharing.test.tsx
npm run d1:test -- -t "03[.][56]"
```
