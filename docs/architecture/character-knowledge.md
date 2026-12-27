# 08.4 · Character knowledge and visibility

[Step 08](../step-08.md) · [Presence](character-presence.md) · [Migration 0051](../../worker/migrations/0051_character_knowledge.sql) · [API](../../worker/knowledge.ts) · [Player view](../../src/components/WorldKnowledge.tsx) · [DM controls](../../src/components/RefereeDetails.tsx)

## Testing in World

- Find a regional hex and open **Manage details** as DM. **Add local detail** stores the current description for one printed subhex or settlement. The default is **DM only**. An observable position has a description that can be remembered and a separate optional live activity. Keep current activity out of the description. One current detail per position is supported at this stage.
- A precise arrival or DM placement records knowledge of the published ground at that subhex. The local viewer uses the terrain at the visit, or the first publication while the PC is there if the map was empty. It does not copy private descriptions, inhabitants, routes, hidden landmarks or later edits into that memory. On a completed local walk, the intermediate subhexes also supply ground as of the recorded arrival. Use only the final route for that PC. Previews, replaced walks, uncompleted trips and regional paths grant no intermediate terrain. Earlier visits are read from movement history. A regional arrival alone leaves unknown ground fogged.
- A PC automatically sees the observable detail only at the precise destination after arrival. A settlement and its surrounding hex are distinct. There is no adjacent-cell reveal. Discovering other subhexes takes scouting or exploration time in later steps.
- For a PC placed only in a regional hex, select them under **Character location**. Use **Show to** on the individual observable details they should see. **Stop showing** ends live visibility and retains what they saw. The choice follows observable changes at that position until withdrawn or the PC leaves. A new placement or return starts a fresh visit.
- Use **Record report** to enter an account for one PC with a source and campaign date. It can describe a whole hex, a cell or a printed settlement. It never gives physical access, starts live updates or sends a message. The DM writes the report separately so it cannot accidentally copy hidden information. Use [Reveal discovery](targeted-discoveries.md) to select recipients, preview the dated report and deliver individual Inbox notices.

| Information        | Available to a player                                                                    | While away                                            |
| ------------------ | ---------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Common cartography | Printed Damocles geography, including all 40 labels                                      | Same map                                              |
| Observation        | Observable description and current activity at the destination or a DM-selected position | Last description, source and date only                |
| Report             | The selected character’s dated account, independent of the current world                 | Same account                                          |
| Hidden fact        | No automatic disclosure                                                                  | Unchanged memories, with no hint of a hidden revision |

For example, if a character leaves a standing forest and a work crew later clears it, the PC still remembers the forest. A new report can describe a clearing without disclosing the crew’s activity. On a later visit the character can observe the actual clearing. No work orders or travel timers are simulated here.

## Storage and API

Migration 0051 creates append-only world versions, visit-scoped choices and character memories. Observation triggers record an exact fact version on arrival, when the DM shows a detail, and when an observable fact changes for someone present. A report and a firsthand observation can coexist for each address. **Last known** shows the latest of each kind. Observation dates use the server timestamp and campaign time zone saved at observation. DM report dates allow in-world text. Browsing and refreshing never advance time or write sightings.

- `world.knowledge` returns only a PC’s own regional accounts, without exact keys, current facts, activity, internal revision IDs or undiscovered counts. The DM may inspect an authorized active PC.
- `world.local` checks session, role, ownership, the parent and the precise visit. The server checks the visit, world revision, visibility choices and character knowledge again before releasing restricted data. DMs may inspect a hex without choosing a PC. Where the DM requests manual controls for a PC the visit must still have regional precision.
- `world.fact` writes one new version at a valid position. `world.visibility` checks the chosen fact, latest visibility revision, DM authority and regional placement together. Stale changes cannot overwrite a newer revision. `world.report` checks the active PC and uses the existing command receipt and recovery protocol.
- The World tab discards restricted data on character switch, travel, hiding the page, offline status or failed checks. Read the selected hex only. While visible, refresh present player details every five seconds, and regional accounts and the open DM view every 30 seconds. Recheck on reconnect and focus. Remote changes can take one refresh interval to appear. No restricted geography is saved in browser storage. The printed atlas still works independently.
- The common map, legacy territory tools and Campaign Bot permissions are unchanged. Local drawing, new site discovery, actual scouting and work orders are separate steps. The DM-only design preview is an offline illustration. Its embedded references must never be distributed as a player asset.

## Checks and recovery

The local 08.4 checks passed for 391 frontend tests, 355 Worker tests, 18 backup checks and five isolation checks. The three browser flows also passed. Across three startup runs, the median cold landing took 1,018 ms for a player and 995 ms for a DM. The initial JavaScript transfer was 144,872 and 144,916 bytes respectively. The upper limit is 145,000 bytes. Keep the local viewer and [artwork](map-art.md) out of the startup path.

Run `npm.cmd run test:world` for the build, cost limits, all three map browser flows and the related Worker and territory tests. The knowledge checks cover two PCs on one login, racing revocation, hidden data, stale decisions, exact settlement arrival, DM reports, loss of access, offline recovery and a restore of the temporary database. Run `npm.cmd run d1:backup:test` for damaged records and `npm.cmd run test:local` for the schema and isolation checks.

Back up local D1 before applying `npm.cmd run d1:migrate:local`. No private import or historical sighting is inferred. To roll back the code, use the previous UI and Worker together and leave the new records intact. For a database rollback, stop local services and restore the verified pre-upgrade copy to separate storage first. Reconcile later movements, facts and other changes before replacing the working database. Never reseed the working copy.
