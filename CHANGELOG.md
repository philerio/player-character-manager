# Version history

Changes are listed newest first. Dates show when changes were prepared in this
repository; they do not confirm a production deployment. Numbered history starts
at **v1.2.0**. Earlier work was not individually versioned.

## Version numbering

Versions follow **major.database.update**, matching the version shown in the app:

- **Major**: a large app or UI overhaul, such as `1.2.2` → `2.0.0`.
- **Database**: a database release or significant database change, such as
  `1.2.2` → `1.3.0`. This is not the count of D1 migration files.
- **Update**: bug fixes and enhancements, such as `1.2.1` → `1.2.2`.

`package.json` is the version source for the UI. The top-level version and root
package version in `package-lock.json` must match it. Documentation-only changes
can be recorded under **Unreleased** without changing the displayed app version.

## Unreleased

## v1.7.0 — 2026-12-15

### Club games and attendance

- Store club games, capacity, member sign-ups, and attendance in D1. Referees and administrators can manage games, add members or named guests, and correct attendance; sign-ups default to attended.
- Support reusable, revocable guest keys with optional expiration, bound to one guest on first use. Administrators can correct a guest's name, and referees and administrators can remove mistaken sign-ups.
- Return guest key identifiers and hints only to schedule managers for attendance reporting; full keys remain private. Schedule signup dates use Eastern time.
- Store an optional last name in profile data without clearing it when older clients omit the field. Existing accounts require no migration for this field.
- Requires the updated API and database migrations 0012–0014. Existing campaign data and the legacy schedule remain unchanged; old games are not imported automatically.
- Document the existing requirement for a clean committed checkout when publishing to Cloudflare.

**Validation:** D1 tests (86), D1 TypeScript checks, formatting, four backup tests, and six deployment guard tests passed.

## v1.6.0 — 2026-12-10

### Site user roles and setup keys

- Add site administrator, club membership role, and independent referee management for existing active accounts.
- Add administrator-managed, hashed, single-use expiring member setup keys with retained status and a separate permanent deletion action. Existing configured shared setup keys remain supported.
- Requires database migrations 0010 and 0011 and the updated API. Existing users default to player, and existing campaign DMs receive the independent referee assignment. Campaign roles and data are preserved.

**Validation:** D1 tests (75), D1 TypeScript checks, and formatting checks passed.

## v1.5.2 — 2026-12-09

### Member profile updates

- Add an authenticated profile update for display name and login email, requiring the current password. Existing sessions and player data remain compatible; no database migration is required. The API must be deployed for website profile editing.

**Validation:** D1 tests (72), D1 TypeScript checks, and formatting checks passed.

## v1.5.1 — 2026-12-09

### Delete club documents

- Allow site administrators to delete club documents and their stored parts.
  Member and campaign permissions remain unchanged; no migration is needed.

**Validation:** Formatting and API TypeScript checks, all 71 API tests, four
backup tests, and a Worker deployment dry run passed.

## v1.5.0 — 2026-12-09

### Larger club documents

- Support PDF documents up to 5 MiB using chunked storage, while keeping existing
  documents readable and retaining the 32 MiB total encoded storage limit.
- Database migration 0009 is required; existing player and campaign data remain compatible.

**Validation:** API TypeScript and formatting checks, all 70 API tests, four
backup tests, the local D1 migrations, and a Worker deployment dry run passed.

## v1.4.0 — 2026-12-03

### Member-only club documents

- Add private PDF document storage with member-only reads and site-admin-only
  uploads. Limit PDFs to 1 MiB and total encoded document storage to 32 MiB.
- Requires database migration 0008. Existing game data and permissions are
  unchanged.

**Validation:** Formatting, API TypeScript checks, all 67 API tests, and all
three backup tooling tests passed.

## v1.3.2 — 2026-12-03

### Allow the society website to access the API

- Add the society website origin to the API allowlist, preserving existing
  player manager and local development origins.
- No database migration or import is required. Deploy the API for the change
  to take effect; the player manager UI does not need deployment.

**Validation:** All 66 API tests, API and frontend TypeScript checks, and
repository formatting checks passed. No Cloudflare deployment was performed.

## v1.3.1 — 2026-12-03

### Validate website administration access

- Return the site administrator flag for the authenticated account at login and
  provide a session validation action for the website.
- Add a server-side administrator access check independent of the DM/player
  campaign role; changes to the flag take effect on the next request.
- No user accounts are promoted and no user-management actions are added.
- Stabilize existing demo-wallet tests by fixing their date, so later recurring
  wages do not change the expected starting balance.

**Deployment:** API revision `d2fe31d` was deployed to the society Cloudflare
account on 2026-12-03. Migration 0007 had already been applied. No UI deployment
or workbook import was required.

**Validation:** All 66 D1 tests passed, including independent site-admin and
DM permissions, session validation, and immediate revocation checks. Worker and
frontend TypeScript checks, repository formatting checks, and all 167 frontend
tests passed. The Wrangler API dry run passed; no separate staging deployment
was performed. After deployment, the health endpoint responded successfully and
the administrator check rejected a request without a session.

## v1.3.0 — 2026-12-03

### Prepare website administrator accounts

- Add a site administrator flag independently of existing DM/player campaign roles.
  Existing and new accounts default to non-administrator; no account is promoted.
- This schema change alone does not enable administration or grant API permissions.
  Server-side authorization and administrator management still need implementation.

**Deployment:** Migration 0007 was applied to the society D1 database on
2026-12-03 after a verified backup and local restored-backup rehearsal. No
workbook import was required. No API or UI behavior changes are included, and
no API or UI deployment was performed.

**Validation:** All 65 D1 tests passed, including migration coverage for existing
and new accounts, role independence, and the allowed flag values. Worker and
frontend TypeScript checks and repository formatting checks passed. Wrangler
also applied all migrations to an isolated local D1 database. A verified live
backup was restored in memory and migration 0007 passed integrity and role
preservation checks against that copy. After migration, the live database reported
no pending migrations and no accounts with administrator access.

## v1.2.4 — 2026-10-30

### Stop repeated checks for pending DM drafts

- Do not start the 2.5-second automatic-save timer for a DM viewing another
  player's character. Those drafts remain local until an explicit Push to Sheet.
- Keep ordinary background reads, explicit DM pushes, and automatic saves for
  player-owned and DM-owned characters. Wallet storage and backups are unchanged.

### Stable dropdown status during background work

- Hide dropdown loading bars, changing refresh labels, and busy announcements for
  routine background reads and automatic saves. Pending, offline, storage-failure,
  and error feedback remain available; refresh stays disabled while work is active.
- Keep progress for initial loading and explicitly requested refreshes or pushes.
  Automatic saves also stay quiet beside the character name.
- At the user's request, these related refresh fixes share v1.2.4. Desktop and
  mobile version labels continue reading that version from package.json.

**Deployment:** Rebuild/deploy the UI from a clean committed checkout. No API
update, database migration, or workbook import is required. The DM timer fix in
commit fac000c was deployed on 2026-10-30; the dropdown changes are prepared locally
and have not yet been deployed.

**Validation:** All 167 frontend tests passed, including DM draft scheduling,
explicit pushes, automatic saves, slow background refresh, manual refresh, pending,
offline, and error feedback coverage. TypeScript checks, production build, and
formatting checks passed. Build reports a chunk-size advisory; no lint script is
configured.

## v1.2.3 — 2026-10-28

### Quiet automatic refresh

- Routine automatic campaign checks no longer show Updating/progress beside the
  character name or change the header to Refreshing campaign.
- Initial loading, manual refreshes, saves, errors, and detailed dropdown progress
  remain visible. Automatic checks and data synchronization continue unchanged.
- Desktop and mobile version labels now read v1.2.3 from the package version.

**Deployment:** Rebuild/deploy the UI from a clean committed checkout. No API
update, database migration, or workbook import is required. Prepared locally;
not confirmed deployed.

**Validation:** All 164 frontend tests passed, including quiet automatic refresh
and visible manual refresh coverage. TypeScript checks, production build, and
formatting checks passed. Build reports a chunk-size advisory; no lint script is
configured.

## v1.2.2 — 2026-10-19

### Sign-in and password recovery

- Removed the player-name dropdown from D1 sign-in. Players now enter only their
  email and password, without waiting for a player list to load.
- Changed D1 password recovery to identify the account by email.
- Kept display-name entry during registration and the existing name selector for
  the legacy Google Sheets backend.
- Normalize email capitalization and surrounding whitespace while preserving
  passwords exactly as entered. Added email autofill support.
- Prevent duplicate submissions while a request is running and keep recovery
  questions tied to the email used to request them.
- Check that an email-only login response belongs to the requested email before
  saving its session.
- Retained support for older login/recovery requests containing a player ID.
  Login throttling uses the same account bucket across old and new requests.

**Deployment:** API first, then rebuild/deploy the UI. No database migration or
workbook import required; existing accounts and passwords remain valid.

**Validation:** 163 frontend tests, 64 API tests, frontend and Worker type checks,
production build, and formatting checks passed.

## v1.2.1 — 2026-10-19

### Version visibility on mobile

- Display the app version beneath the character name in the mobile header, where
  the sidebar is hidden.
- Use the same version source for mobile and desktop.

**Deployment:** Rebuild/deploy the UI. No API or database update required.

**Validation:** Production build passed.

## v1.2.0 — 2026-10-19

### First displayed version

- Established `v1.2.0` as the numbered baseline for the current D1 app.
- Display the version beneath the campaign name in the desktop sidebar.
- Read the displayed version from `package.json` and document the numbering
  scheme.

### Territory sync fixes included in this baseline

These fixes were prepared immediately before numbered releases were introduced:

- Treat saved Develop Land results as confirmed campaign data rather than queue
  them again as unsaved field edits.
- Preserve both returned hex updates and any newer local edits.
- Acknowledge territory revisions after successful saves and explicit campaign
  refreshes so the next edit does not trigger a false conflict.
- Describe conflicts as campaign updates instead of attributing every change to
  the DM.
- Add **Download working copy** and **Load campaign copy** beside territory
  conflicts. Replacing pending edits requires confirmation; failed or cancelled
  refreshes keep the local draft.

**Deployment:** Rebuild/deploy the UI. These changes require no additional D1
migration or workbook import.

**Validation:** Territory sync fixes passed 157 frontend tests and type checks.
The production build, including the initial version label, passed.

## Maintaining this history

For each app update, add an entry containing the version, date, user-visible
changes, relevant data or compatibility effects, deployment requirements, and
checks actually completed. Keep new entries above older versions. Move any
applicable Unreleased notes into the numbered entry when preparing that version.

Do not guess older version numbers, test results, deployment dates, or deployment
status. Record confirmed deployments separately when that information is known.
