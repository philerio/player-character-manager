# 09.16 · Travel integration, recovery and performance

[Step 09](../step-09.md) · [Acceptance cases](transportation-audit.md#6-verification-and-release-criteria) · [DM oversight](travel-oversight.md)

Step 09 is complete in the local fork. Existing travel times, passenger limits, party rules and discovery permissions still apply. No migration or reset is required.

## When the server comes back

Travel keeps its booked arrival time. The server checks missed watches, overnights and arrivals. A large backlog can take several passes to clear. If a check is due, wait for the next pass and reopen the journey in **Command Center → Upcoming dates → Travel**. A DM preview now rejects the overdue check that would have prevented saving the edit.

- The scheduler looks up due entries in `geo_walk_due` and `travel_watch_due` separately, takes the earlier deadline for each trip and reads full plans for a page of 24 active travelers. A party finishes the pass together even if it crosses the page boundary.
- A failed full page saves its place in `jobs.travel.cursor`. The next pass starts after that position and wraps around. This gives other PCs a turn even if the same trip keeps failing. An interrupted job can retry using the committed journey revision, watch and overnight records.
- A pass still handles up to 90 overnights and 360 watch times per trip. Longer journeys can take several passes. Arrival, movement history and the notification event commit together. A late job records the booked time. Waiting stops still need the player to continue.
- Lodging remains a record of inn or camp. Step 10 will set costs. Retrying catch-up does not change the purse or consume supplies.

## Verification

Run `npm run test:travel` from the local fork. It builds the app, checks startup and caching, runs focused Worker and client tests, and runs the travel scenarios. For an existing build, `npm run test:travel-flows` runs the integration scripts alone. The scripts use temporary databases, fictional records, isolated browser profiles and simulated assistant requests. They do not change the development campaign or the computer clock.

| Case                                                | Result                                                                                                                                                                                                                      |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Two sessions start the same trip                    | One departure. A stale pause fails. The original departure and DM edit replay after restart from fresh sessions. Another player cannot read the location.                                                                   |
| Interrupted journey via Stonebridge                 | Reopened a verified 124-table export partway through catch-up. Two competing jobs and further restarts preserved saved nights, one stop, one arrival notice, the onward route and balances. A clean browser could continue. |
| Spring clock change                                 | Continuous and delayed processing both gave 2.5 miles after 75 minutes in forest, nine correct Eastern sunsets and the same scheduled arrival.                                                                              |
| Two PCs compete for the last coin of wagon capacity | One transfer committed. Retry, nested gear transfer, revoked access, exact coin balances and restore passed.                                                                                                                |
| Calendar, availability and travel                   | Tested leap day, future tabletop placement, sheet editing, blocked actions, switching PCs, local and regional paths, permission changes, groups, troop allocation, water travel and map access.                             |
| Delayed work                                        | Tested courier charges and delivery, scheduled events, timed projects, adventure returns, scouting reports and encounter deadlines. Private checks and chat do not delay the trip.                                          |

## Local measurements

The scale test used 100 players, 500 characters, 501 territories and 9,983 legacy hex records. It added 4,970 historical journeys and 498 active walks with identical deadlines. This is a stress case with a repeated regional route. The test advanced the clock to 180 days past arrival and suppressed random encounter hits. Separate encounter tests exercise successful rolls and chat.

| Travel measurement                         |                                                           Result |
| ------------------------------------------ | ---------------------------------------------------------------: |
| Idle trip query with 498 active trips      |                                  6,963 rows read before, 4 after |
| Idle trip query after catch-up             |                                  5,469 rows read before, 4 after |
| Passes to complete 498 trips               |                                              63 before, 21 after |
| Travel processing in 21 consecutive passes |             30.4 s total, 1.59 s at the 95th percentile per pass |
| Regional route preview, 10 requests        |                       64 ms median, 93 ms at the 95th percentile |
| Upcoming dates, 42 pages                   | 98 ms median, 102 ms at the 95th percentile, 5,787 bytes maximum |

The recovery test first failed all 24 commits on one page and restarted. The next page advanced before the failed page retried. All 498 travelers arrived once, with no outstanding reservations or watches. The processing measurement excludes the deliberate failure, restart, unrelated campaign jobs and the local scheduler’s ten-second waits. A running campaign will take longer to drain that backlog.

In throttled Chromium, the first local World view opened in 1,759 ms. Populated M4 opened in 3,220 ms. The target was 4,000 ms. Selecting each of the 61 cells took 42 ms at the 95th percentile on both 390 px and 1,366 px layouts, within the 200 ms budget. The tests covered touch, wheel, keyboard, switching, reconnecting and revoked access. Physical iPhone and Android measurements and hosted performance remain unverified.

## Startup

The build’s four startup scripts totaled 124,695 bytes compressed. The browser also downloads role-specific code. DM Home initially transferred 145,056 bytes of JavaScript, just above the 145,000-byte budget. Grouping the small DM controls and shared navigation icons brought that below budget. Detailed views still load on demand.

| Screen | Cold median | Cold JavaScript transfer | Cached median | Cached JavaScript transfer |
| ------ | ----------: | -----------------------: | ------------: | -------------------------: |
| Player |    1,004 ms |            142,789 bytes |        562 ms |                    0 bytes |
| DM     |      933 ms |            144,379 bytes |        463 ms |                    0 bytes |

These medians cover three runs per role and cache state. The DM screen has 621 bytes of headroom. Rerun the browser measurement when adding Step 10 controls.

In a separate 500-character test (`node scripts/integration/command-center-scale.mjs`), DM Home displayed in 1,228 ms. The decision queue and upcoming dates populated in 1,484 ms. Searching for the last synthetic character took 14 ms. These are medians over three cold visits.
