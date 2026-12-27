# 04.2 · Character database and API

[Step 04](../step-04.md) · [Pre-migration findings](characters.md) · [First Edition rulings](first-edition.md)

For current class editing, sequential careers, map restrictions and DM decisions, see [04.6](character-rules.md). Local migration 0026 adds the exception history. The sections below describe the original sheet foundation.

## Try the local version

Open [the isolated app](http://127.0.0.1:5174/) with a [synthetic account](../../README.md). As a player, open **Characters → Add character**. Supply the name, class, level and six adjusted scores from paper. Use **Add class** up to twice for simultaneous careers. Strength 18 accepts an optional percentile, with 100 representing 00. Players register only for themselves.

Choose the header **pencil** for the running PC. The DM uses **Characters → Details → Name and portrait**. The existing identity form still has **Save Changes**. Below it, the sheet saves automatically after a short pause. **Save sheet** sends a pending edit immediately. Wait for **Saved sheet** and the new revision before clearing site data. Switch away and back, or reopen the app, to check the saved values.

For a conflict test, open the same character in separate player and DM profiles. Save a change in one while the other has an edit in progress. The older draft stays available alongside the newer campaign values. Keep the edits for review and save them against the new revision, or discard them. Reopen the original character after an interrupted save to reconcile the draft. Clearing browser data before confirmation can erase a device-only draft.

## Scope

- The sheet includes adjusted scores, optional exceptional Strength, race, alignment, current and maximum HP and recorded AC. Missing values remain absent. Zero AC, zero HP and negative current HP are distinct from blanks. An older character can keep using the wallet, territories and journal with a partial sheet.
- The current missing-field list uses the [proposed checklist](../step-04.md#proposed-completion-checklist). DM review and completeness are independent. An approval applies to the reviewed values only. It grants no rule exceptions. Map adventure enforcement belongs at the future participation boundary.
- These are storage checks. The score range of 1–25 and level range of 1–100 are input limits. Book eligibility, racial and class restrictions, calculated modifiers, XP awards and training have their own later steps. No adjustment is added to paper scores.
- Single-class identity edits preserve the existing manual class and level workflow. Simultaneous careers have separate ordered levels. The current identity form protects them against replacement by one class. A legacy composite or custom label stays intact pending explicit career confirmation. No rule infers XP, spent funds, a second profession or a domain class from it.

## Storage and consistency

[Migration 0024](../../worker/migrations/0024_character_sheets.sql) adds two tables and six triggers. Each character has an immutable sequence of basic sheet snapshots in `character_sheets`. The primary key pairs the character ID with the revision. `character_classes` keeps one row per slot at each revision. The slot belongs to its character and stays stable across changes. The current revision is the highest recorded value. Actor, role, operation, time, rules version and applicable command ID or review decision stay in the history.

The migration copies existing identity labels and valid levels into a first legacy revision, including retired characters. It leaves missing fields and XP unknown. The same behavior applies to fresh workbook fixtures. Repeating an import with existing IDs fails on the original uniqueness checks. Registration creates a new identity, triggers the original purse creation once and adds the first scored revision in one authorized D1 batch. There is no grant, collection, currency initialization or transfer in the sheet service.

The roster and bootstrap read only the identity summary and an indexed revision. Multiple classes also have an ordered `classLevels` list. The old numeric level represents the first entry for compatibility. The combined label is never silently converted to a single class for domain taxes. The independent `sync-revisions.sheet` value tells an open editor when to reload. Ordinary sheet edits leave the four existing resource counters and campaign clock alone.

## Version 1 operations

[Shared inputs](../../shared/apiTypes.ts) · [Validation](../../shared/characterSheet.ts) · [Worker](../../worker/characterSheets.ts) · [Permissions](../../worker/permissions.ts) · [Browser service](../../src/app/services/characterSheet.ts)

| Operation                 | Contract                                                                                                                                                                                                                                                              |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST `character.register` | Name, ordered array of one to three class labels and levels, six scores, optional percentile, own player ID if supplied and a creation ID. Returns the current identity and sheet revision. A matching retry uses the same ID and purse. A changed payload conflicts. |
| GET `sheet.read`          | Character ID and optional `basics` section. Returns the selected sheet, ordered careers, missing inputs, review status and revision. No hidden notes, actor information or unrelated campaign data.                                                                   |
| POST `sheet.update`       | Character ID, `basics` section, expected revision, command ID and changed fields. Omission preserves a value. Explicit null clears an optional value. Commands cannot set class, level, XP, review or overrides through a field patch.                                |
| POST `sheet.review`       | DM only. Requires the character ID, expected revision, command ID and an approval or request for correction. Produces a new revision with unchanged values. Further edits invalidate the review.                                                                      |
| POST `character.create`   | Replay of a successful pre-migration request only. Fresh creation asks the caller to reload.                                                                                                                                                                          |
| POST `character.update`   | Existing versioned identity operation. Writes the identity and corresponding sheet revision atomically. Preserves unrelated fields and separate progressions.                                                                                                         |

Owner or DM authorization is checked before access, inside writes and before releasing results. Registration uses the existing creation receipt. Edits and reviews use the campaign command receipts and `recovery.check`. An exact retry acknowledges the old revision. The browser checks current values with a fresh read before removing a draft. A competing append fails the shared revision key. Reused command IDs with changed inputs fail.

The browser stores pending fields by environment, account, character and section with the original revision. The editor checks its session before acting. A response cannot select another character. An older saved draft is reconciled on reopen. Demo mode has separate browser storage. Only the synthetic D1 profile exercises D1 transactions and recovery.

## Regression checks

- [Worker cases](../../worker/tests/d1.test.ts) cover concurrent registration, lost replies, reassignment, stale revisions, explicit clears, DM review, unsupported fields, failed transactions, older retries and character deactivation.
- [Browser tests](../../tests/characterSheets.test.tsx) cover mandatory scores, independent levels, validation, local draft ownership, immediate close and confirmed readback.
- [Migration and backup tests](../../scripts/d1-backup.test.mjs) verify an upgrade with active and retired records, repeated names, a composite label, funds and grants. The original verified snapshot restores into a separate database. The [verifier](../../scripts/d1-backup.mjs) checks the history, latest identity, ordered class slots, receipts and write protections.
- [Integration](../../scripts/integration/sheets.mjs) starts with 500 characters, adds a new character through the UI and checks two independent browser profiles, a held save response, a selection change, a restart, a clean sign-in and a full export and restore. The [mobile benchmark](performance.md) uses simulated mobile conditions.

## Local verification

All 241 frontend tests, 176 Worker tests, 13 backup tests, five local safeguards and six deployment guards passed. Both TypeScript checks and the formatting check passed. The production build loaded four startup scripts totaling 470,871 bytes, or 138,013 bytes compressed. Registration and the sheet editor load on demand.

The three-run simulated mobile benchmark recorded median cold wallet readiness of 893 ms for a player and 902 ms for the DM. Median player switching took 155 ms cold and 151 ms warm. The demo startup and interrupted-download checks passed.

With 500 initial characters, the separate integration run measured median wallet readiness of 812 ms for a player and 1,065 ms for the DM. The DM menu opened in 70 ms at the median, with one 186 ms sample. The first older sheet opened in 231 ms with a 365-byte response. The new sheet opened in 111 ms. A manual save including readback took 235 ms. Sheet timings are individual observations. The last restore checked 37 tables and 26,107 campaign records. Sheet history was checked separately from those campaign records.
