# 08.14 · Work visuals, integration and performance

## Finding work

Open a controlled holding from **World → Open property** or **Territories → Open property**. Use the work site count above the map to move through occupied sites. **Layers → Land projects** hides the markers. The selected subhex still has its orders and crew controls.

- The icon identifies the work. The ring shows the progress the DM recorded. Only one selected active tool moves. Reduced motion, pausing and hiding the layer stop it. Animation never advances a project.
- A count indicates several projects in one subhex. Select it to see their individual progress. An hourglass marks a request, pause bars mark suspended work and a check marks a project awaiting confirmation. The DM still confirms completion at 100%.
- Logs mark a confirmed partial clearing. Completing the whole parcel changes the underlying ground while preserving unrelated features. See [land projects](land-projects.md) and [route endpoints](routes.md#stopping-at-a-border).

## Access and storage

The local map requires presence for players. For a controlling character away from the property, property management shows dated geography and authorized work. The DM can inspect work directly. Other visitors cannot see the owner's activity. The worker checks the active character's control and project revisions before releasing the response. The local overlay receives only subhex, project kind, status, percentage and area. It excludes free text, rolls, survey odds and scouting deadlines.

The UI and worker use existing land records from migration 0059. Stop settings are optional fields in map revisions and dated sightings. Old maps do not need reimporting. Back up before reverting. Use the previous UI and worker with a matching pre-change copy of the local database if new stop settings have been saved. Preserve the newer records separately.

## Reproduce the checks

Run `npm.cmd run build` and `node scripts/integration/world-work.mjs --screens`. This creates a disposable campaign, uploads a fictional 61-row Inhabitants workbook through the DM editor and checks the rendered ends of every segment. In the example, a road crosses from 0.5 to 4.4 and a river goes from 7.2 to 6.8. It checks the three automatic extensions, both property entrances, return from the local map, touch, zoom, reduced motion, pause, resume, reconnect, character switching, revocation and a retried confirmation. Screenshots stay in `.wrangler/world-work/` as `phone.png`, `desktop.png` and `zoom.png`.

Run `node scripts/integration/world-routes.mjs --screens` to test a stopped river and an explicit road exit at the same address, including draft, publication, discovery and restore. Unit tests exercise 156 neighboring pairs in both directions and all 24 border cells. The broader `npm.cmd run test:world` includes both scripts.

## Local measurements

Chromium ran with fourfold CPU slowdown, 80 ms latency and 5 Mbps download. On opening the populated property from World at 390 px, the time through image decoding and two animation frames fell from 6.04 s to 3.23 s. Four 432 px terrain previews total 344 KB compared with 1.93 MB for those original sheets. At close zoom the map retains the previews until the originals load.

| Width    | Subhex selections | Median | 95th percentile |
| -------- | ----------------: | -----: | --------------: |
| 390 px   |                61 |  34 ms |           43 ms |
| 1,366 px |                61 |  30 ms |           42 ms |

Each selection is timed from changing the coordinate control through the second animation frame. The test allows 4 s to open and 200 ms at the 95th percentile for selection. These are simulated viewports on one computer. Physical iPhone and Android checks remain open.
