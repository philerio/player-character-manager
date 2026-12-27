# 06.9 · Upcoming events and deadlines

## DM Home

**Upcoming dates** starts with the three earliest dates. Use **Show more dates** to expand the list. Longer lists have earlier and later pages. Choose a category to look for a particular activity. **Due or blocked** finds dates awaiting confirmation, overdue reminders and blocked events even when their scheduled time is still in the future.

| Category            | What appears                                                                            | What opens                                                               |
| ------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Events              | Your next scheduled question or outcome, with one row per series or group               | Preview, edit content, reschedule, send now or cancel                    |
| Travel              | Party or individual trips, pauses, travel issues and tabletop unlocks                   | [Edit the journey or correct a location](travel-oversight.md)            |
| Characters          | Training completion, adventure return and the next start or expiry of a timed condition | Review and advancement for training, the character sheet for other dates |
| Scouting and orders | Active scouting returns and the next start or completion of custom orders               | The assignment, territory, dates and a shortcut to character details     |
| Land projects       | Timed map work, field expansions and farmland development                               | The expected date, location and whether DM confirmation will be needed   |
| Scheduled mail      | Letters and announcements you scheduled, including NPC correspondence                   | The exact message in the Scheduled folder                                |
| Private reminders   | Your unfinished reminders                                                               | The note and controls to edit, postpone or mark it done                  |

The DM can inspect these records without selecting a PC. The dates list omits message bodies, scouting results and condition notes. It excludes other authors’ scheduled letters, including future mail addressed to the DM. Bills, payment schedules and financial due dates stay in [Financial Oversight](financial-oversight.md). A scheduled ruling with an optional bill appears once as an event.

## Personal follow-ups

Choose **+ Reminder**, enter a title, local date and time, and optionally a note. Check the time zone shown before saving. A reminder belongs to the DM login that created it. Other DMs and players cannot access it in the app. It stays on the list after its due time until you mark it done or move it to a new time. Editing a past-due reminder requires a new future time. Completion removes it from the active list and retains its history in the database. Reminders never generate player mail, bot requests or phone alerts.

## Timing and recovery

The Worker supplies a common time for the page. Dates display in Eastern time with the corresponding in-world date. The panel refreshes with the account clock, on return to the app and on relevant changes. Use **Refresh** for an immediate check. Returning from an open detail checks the list again.

Reading a date never runs a job. The scheduler releases ordinary dated adventures automatically. Scouting waits for its report. Timed map projects leave the list at the review deadline and move to **Needs your decision**. A condition uses its saved time interval. Records without a known date have no estimated deadline. See [existing dates and projects](existing-dates.md).

## Implementation and checks

- The DM-only `dates.list` action reads a bounded page from the existing sources. The cursor includes the timestamp and a stable key so simultaneous deadlines stay distinct. The due count covers the entire list.
- `dates.reminder` writes one immutable revision with a command ID, owner and expected version. Exact retries reuse the receipt. A stale edit or an attempt to change a completed reminder fails without overwriting the saved record.
- Local migration `0045_dm_reminders.sql` adds reminder history and the active view. The backup verifier checks the reminder schema and revision chain when present. Earlier exports remain readable.
- Regression coverage includes the 06.9 Worker tests, the DM workflow in `scripts/integration/decisions.mjs`, and the restart and scouting checks in `scripts/integration/check.mjs`. Use only the synthetic local setup.
