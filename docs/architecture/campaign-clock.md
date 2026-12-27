# 09.2 · Campaign clock and calendar

[Step 09 plan](../step-09.md) · [Transportation audit](transportation-audit.md)

## Using the calendar

Sign in as a player or DM. Select the date beneath the character name, **Choose character** or **Dungeon Master**. Opening the calendar preserves the current screen and character.

- Select a day for its real date, moon phase, observances and next holidays. **Today** returns to the current campaign day.
- Use the arrows to change months or enter a real date. **All holidays** lists the year with short descriptions. Its arrows change years. Select a holiday to open the corresponding day.
- On small phones the header shows just the month and day. The calendar shows the year and Eastern time. Dots mark holidays in the compact grid.

Browsing dates does not change the clock, move characters or issue orders.

## One shared day

At midnight in New York on January 1, 2026 the calendar reads **Turdas, Dawnlight 1, 2E 131**. One Eastern civil day is one campaign day. Low Morning is February and includes a 29th in every real leap year. January 1 starts the next campaign year. The displayed weekday follows the real weekday using the campaign's names.

The server supplies the instant. The header uses the existing server time estimate between requests, updates each minute and resynchronizes on return to the app or reconnection. An estimate is marked when the connection fails. A fresh load with no calendar offers retry. The database stores the rule, so no daily job, saved tick count or device cache is needed to catch up.

Use `shared/worldClock.ts` to translate an instant to the campaign clock. Use `ordinalDay` for civil day arithmetic and `startOfWorldDay` for the corresponding Eastern midnight. The UTC date used to number days is independent of the instant when an Eastern day starts. Adjacent midnights can be 23 or 25 hours apart. An autumn hour can occur twice, so retain the original instant for ordering events.

## Public observances

Migration `0062_world_calendar.sql` adds the versioned `world.calendar` setting. It includes the month and weekday names, era, date anchor, eight-day moon cycle and 14 public holiday rules. The moon uses the observed new moon on Low Night 2, 2E 131 as its reference.

The supplied export provided six years of occurrences. Nine holidays stay on a fixed month and day. Five follow a numbered weekday in a month. Recalculate those weekdays every year, including after leap day. The export’s repeating 365-day offset would otherwise move holidays a day early. St. Elysia’s Bounty spans two days based on the description even though the export marks its opening day. Remembrance Day is marked for Winterfell.

Only holidays, including the three harvest holidays, have been transcribed. The source file, personal reminders, birthdays, unrelated events and raw event descriptions stay out of the app. The calendar is independent of scheduled events and of the DM’s private reminders.

## Access and continuity

`GET world.calendar` requires a session and works before PC selection. The Worker returns only the public calendar fields, the server instant in milliseconds and the current campaign date and minute. Missing or unreadable settings make the calendar unavailable without blocking the rest of the app. The existing authorized assistant lookup for `dates` includes the same calendar under `world` on the first page. No new grant or external connection is required or enabled locally.

[Existing dates and projects](existing-dates.md) uses the calendar zone for new campaign dates. Earlier deadlines, saved recurrence zones, technical settings, session expiry and audit timestamps stay intact. The local UI and Worker use the calendar introduced by migration 0062.

## Verification

- `npm run d1:test -- -t "09[.]2"` exercises Eastern midnight, both daylight-saving changes, the leap day and century rule, annual rollover, the lunar cycle, holiday recurrence, permissions, privacy and invalid settings.
- After `npm run build`, run `node scripts/integration/world-calendar.mjs` against a disposable local campaign. It checks both roles, different device time zones, retry, date selection, holidays, narrow layouts and opening the equipment catalog on demand.
- Run `node scripts/performance/budget.mjs` and `node scripts/performance/measure.mjs dist 3` to check startup and wallet performance.

The local three-run check measured median cold loads of 1,164 ms for the player and 1,010 ms for the DM. Initial JavaScript transfers were 141,720 and 143,112 bytes respectively, under the existing 145,000-byte limit. Warm loads transferred no JavaScript. These are synthetic browser measurements on the development machine. Phone layouts were checked at emulated widths of 320 and 390 pixels.

## Next in 09.3

Record tabletop destinations immediately. Store arrival, note and release date separately for each PC. A future release should prevent new orders until campaign time catches up while preserving other commitments. Players should be able to switch among their PC’s owned regional hexes from **Territories** and manage them remotely, independent of World location. The [property roadmap](../roadmap.md#08-and-10--manage-property-from-the-map) covers that interface.
