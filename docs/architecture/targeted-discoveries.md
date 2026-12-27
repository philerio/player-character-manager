# 08.10 · Targeted discoveries and notifications

## Sharing at the table

Open **DM Home → Reveal discovery**. Enter the regional hex and choose its subhex or a published place. Choose **Regional rumor** when no exact position is known. In **World**, select a local cell and choose **Reveal discovery** to start at that position. The two paths open the same form. The private directory, unpublished symbols, DM notes and live activity stay out of the report.

1. Pick a level. Select the characters who actually learned the information. Search by character or player, and check the names and owners under **Recipients**. Each new reveal starts with nobody selected. Resolving an existing scouting order addresses its originating character.
2. Choose individual sites, terrain, inhabitants, fields, route segments, crossings and exits as appropriate. **Scouted at the table** starts at Surveyed with ordinary routes checked. A DM can change the level and the checked details. Secrets and exit destinations require deliberate selection. See [route discovery](routes.md).
3. Check the campaign date and the exact Inbox subject and body. Anything typed into the description is player-facing. Each PC receives an individual, unread copy. No other recipients appear in it. Opening a report leaves it unread until **Mark read**. In-app banners follow Scouting preferences. This fork never sends external alerts.

| Level    | What the PC learns                                                                                                                                          | Named travel |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| Rumored  | The region's printed hex and only the selected place labels and authored text. No subhex, map art, routes or occupants. Leave coordinates out of free text. | No           |
| Located  | A precise position and the selected facts, with a dated local marker for a selected site.                                                                   | No           |
| Visited  | The selected facts and a remembered destination for each selected site.                                                                                     | Yes          |
| Surveyed | A detailed report with the same travel permission. The DM still controls every field.                                                                       | Yes          |

A reveal records knowledge without moving anyone. For a private historical entry without a notice, use **Manage details → Record report**. Reports from earlier versions stay as recorded.

## Revealing several subhexes

In **World**, open the local map and choose **Reveal map area**. From **DM Home → Reveal discovery**, open the regional hex first. If the terrain is still a draft, use **World → Edit map → Review & publish → Publish** for that hex. Publishing supplies the map for discoveries. A text report alone leaves unknown terrain fogged.

1. Use **Choose subhexes** to select individual cells or **Select all 61** for a complete published map. Deselect exceptions. Only cells with published terrain are eligible.
2. Pick Located, Visited or Surveyed and the recipients. Terrain is included. Optionally share fields, ordinary routes and crossings or landmarks, including hidden sites. DM-only sites, inhabitants, secret routes and exit destinations stay out. Dungeons appear as ruins. Use single-cell reveals for more detail.
3. Check the date and every line of the preview. Send once. Each character gets one Inbox report and a separate dated memory for each selected cell. Earlier reports remain intact. A changed map or roster requires a fresh preview.

## Finding the way back

With the intended PC active, type part of a revealed place name or its regional hex into **Find in Damocles**. The search uses only that PC’s approved labels and the printed atlas. It shows up to 12 discovery matches. Narrow the search for more specific results. A later rumor leaves earlier travel knowledge intact. Current changes to the map do not update the report.

Choosing a Visited or Surveyed result fills in **Character location** with the remembered subhex. Review the destination before confirming departure. The server checks the PC’s own report and existing travel restrictions. Generic travel to a regional hex or a printed subhex remains available. A named destination gives no route knowledge. Ask the DM about the way there. Step 09 handles route selection and journey times.

Away from the hex, the regional view and the Inbox retain the dated facts. The local map requires current presence, even for a landowner or a previous visitor. Changing PCs clears the selected discovery. Public map symbols keep their own visibility rules.

## Storage, checks and recovery

- [Migration 0057](../../worker/migrations/0057_targeted_discoveries.sql) adds an optional level and site labels to dated memory and indexes reports by PC. It leaves earlier sightings unchanged. A rumor stores neither a cell key nor art.
- [The form](../../src/components/RevealDiscovery.tsx) and [the Worker](../../worker/disclosures.ts) use [one projection](../../shared/disclosures.ts) of the published revision. The Worker checks the selection, preview, names and owners. A stale map or changed roster requires a fresh review. The memory writes, notices and any scout release commit together. Retrying the same command returns its receipt.
- Run `npm.cmd run test:world` for map checks and ten browser scenarios. After building, `node scripts/integration/world-discoveries.mjs --screens` captures the phone preview and destination in `.wrangler/world-discoveries/`. The [browser test](../../scripts/integration/world-discoveries.mjs) uses fictional characters and a disposable database. [Worker tests](../../worker/tests/knowledgeChecks.ts) include a failed last delivery and a safe retry.
- Before upgrading an older fork, verify a private local backup, then run `npm.cmd run d1:migrate:local`. Keep the matching Worker, UI, manifest and backup verifier together. For rollback, stop writes and preserve a fresh backup before restoring the verified pre-0057 backup and earlier build into a separate local copy. Reconcile any later deliveries before switching copies.
