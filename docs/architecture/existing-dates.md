# 09.14 · Existing dates and projects

[Transportation and campaign time](../step-09.md) · [Campaign clock](campaign-clock.md) · [Upcoming dates](upcoming-dates.md)

## Using the dates

**Command Center → Upcoming dates** shows the campaign date beside the real Eastern deadline. Select **Characters** for training, adventures and the next change to a condition. Select **Land projects** for timed work. Select **Events** to check the next delivery of a one-time or recurring event. The shared holiday calendar stays public. Private reminders and scheduled correspondence retain their author restrictions. Financial deadlines stay in Financial Oversight.

The character roster, training controls, condition details and land work show the same deadlines. The header supplies one public calendar to the screen. When it is unavailable, the real Eastern date still works without guessing an in-world date.

| Activity                                        | What happens at the deadline                                                                                                                                                |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Training                                        | The existing job applies the approved level and releases the commitment together. A failed update keeps the course open for retry. The original bill remains independent.   |
| Timed condition                                 | The effect applies from its saved start up to, but excluding, its end. The next boundary appears on DM Home until the effect expires or is ended.                           |
| Dated adventure                                 | The scheduler releases the ordinary commitment automatically. Other restrictions, including a future tabletop date, remain in force. Undated commitments stay open.         |
| World scouting                                  | Only the scouting return process may release a `scout:` commitment. It saves the proper report or review request. Recall still follows its own rule.                        |
| Timed map project                               | The deadline leaves Upcoming dates when the crew becomes free. One item appears in **Needs your decision**. Only DM confirmation applies consequences and sends the result. |
| Earlier field expansion or farmland development | The saved four- or eight-month project finishes through the original territory job. Overdue work can use the existing priority slot.                                        |
| Scheduled event                                 | Each occurrence keeps its identity and delivers once, including any separate bill. Catch-up continues in bounded passes.                                                    |

## Time and recovery

- The campaign uses **America/New_York**. New training approvals for a future date use the start of that Eastern day. Choosing today authorizes completion on the next check. Active training displays the stored instant even when it was approved under an older calendar.
- New dated troop orders use Eastern midnight. A legacy order with only a start date uses its original campaign zone (formerly UTC by default) and records the resolved start on the scheduler pass. A supplied start or end instant always wins.
- Worker-days and troop order days still mean 24 elapsed hours, including fractional work. Paused and manual work has no invented due date. A new field expansion or farmland project keeps its Eastern time of day, using the last day of the target month when necessary.
- New scheduled events in the DM editor use Eastern time. Existing series retain their saved time zone, including during rescheduling. The editor rejects a skipped spring minute. A new ambiguous autumn minute uses the earlier instant. Leaving a saved minute unchanged preserves the original occurrence, including the later repeated hour. The event engine keeps its existing recurrence rules.
- The scheduler handles up to 100 due adventure returns per pass under its current lease. It records the expected return instant as the effective release, including after downtime. An earlier release is never overwritten. Availability updates on the next server check and refresh. Adventure creation and play-by-post remain part of Step 13.
- Reads never run the jobs. Existing clocks for leases, receipts and sessions, saved events, historical notes, posted payments and past deadlines are preserved. The local UI and Worker work together on schema 0071. No migration, calendar reset or external connection is required.

## Checks

Run the Worker and client suites. The disposable browser checks in `scripts/integration/decisions.mjs` and `scripts/integration/world-land.mjs` cover the DM workflow, changing device zone, phone layout, separate project confirmation and recovery from a backup.
