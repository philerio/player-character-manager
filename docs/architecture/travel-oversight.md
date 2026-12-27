# 09.15 · DM oversight

[Transportation and campaign time](../step-09.md) · [Upcoming dates](upcoming-dates.md) · [PC journeys](pc-journeys.md)

## At the table

In **Command Center → Upcoming dates**, choose **Travel**. A party has one entry while it travels together. A PC who splits off gets a separate entry. Open the entry to check the travelers, route, progress, destination, next stop, arrival and any voyage weather. All arrival inputs use Eastern time. Future tabletop placements show when orders unlock. The list omits private session notes.

- **Edit journey** lets you change just the arrival time or enter a destination and optional pass-through points in order. Use regional codes such as N5 and I5, local subhexes such as 4.5, or connected ports on a voyage. Regional travel can favor the Kingsroad. Review the resulting path, travelers and exact arrival before saving.
- The arrival stays at the displayed time unless you change it. Progress scales over the remaining marching hours. A wholly after-hours interval uses elapsed time. A paused journey has no scheduled arrival. **Edit and resume** requires a new date, a valid traveling party and explicit confirmation.
- A routing change preserves completed steps and applies the fraction of the current step already traveled to the revised step. Keeping the same stop preserves the onward plan. Changing its destination replaces that stop and clears the proposed continuation. The preview warns about this.
- **Correct location** opens tabletop placement for an individual. A correction ends their trip immediately, even if their orders remain locked until a later date. Older departures without a timetable stay visible for this correction. **Due or blocked** includes pauses, missing dates, inconsistent party timing, overdue checks and pending arrivals.

Leaving a timed entry alone requires no ruling. The scheduler handles arrival and notifications at the deadline, or catches up after downtime. Private encounter decisions remain in their own queue and never stop the clock. Financial deadlines stay in Financial Oversight.

## Editing an event

Choose **Events → a scheduled event → Edit content** before delivery. The author can change the title, question and choices, or individual outcomes and optional bills. The author, audience and kind of event stay fixed. **Review changes** shows the proposed messages and payments. **Save event** updates the next and all subsequent deliveries. **Change schedule** remains separate.

The editor never sends a message, issues a bill, collects money or changes HP or XP. Existing messages, replies and bills keep their original contents. A due occurrence must finish before another edit can be made. A blocked event can be canceled and replaced.

## Records and recovery

- Local migrations 0072 and 0073 keep original movements and add an immutable history of trip edits. The effective destination is used for the PC’s in-transit display, arrival validation and settlement access after arrival. The reservation stays open until actual arrival or tabletop placement. The original departure, previous nights, checks, party assignments, cargo, booking, weather roll and occupied seats survive an edit.
- The DM-only `dates.travel.preview` and `dates.travel` calls use the same planner. The server rechecks the trip, live members, revisions, route, deadline and preview signature. One transaction updates the party and the next travel checks. A command receipt handles retries. Local paths use the selected traveler's known ground. Existing land trips without a pace snapshot use a 12-inch walker or a conservative wagon profile for route selection. Their arrival remains explicit.
- `events.change` with `operation: "edit"` uses the existing ruling and payment checks. A private revision and the versioned schedule pointer advance together. The series keeps its start, zone, current index, next delivery and remaining repeat pattern. Old deliveries retain their own independent records.
- **Administrative history → Travel** shows journey starts, edits, arrivals and corrections. **Events** records content edits. Backup verification checks the revision chain, original shared plans, effective endpoints and movement history, including older schemas.
