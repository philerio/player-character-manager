import {
  composeDiscovery,
  discoveryNotice,
  scoutFindings,
} from "../shared/disclosures";
import type { LocalOrder } from "../shared/knowledge";
import { scoutSnapshot } from "./localScouting";
import { searchFactId, searchDate, dungeonHere } from "./scoutReview";
import type { WorldCalendar } from "../shared/worldClock";
import { commandHash } from "./game";
import { noticeStatements } from "./mail";
import type { Row } from "./ruleContext";
import { readWorldCalendar } from "./worldCalendar";

type Returning = LocalOrder & { trip: NonNullable<LocalOrder["trip"]> };

// Hold the whole survey for review if any site at the searched address
// is a dungeon. Do not even send a ruins marker before the DM decides.
function snapshot(row: Row, order: Returning) {
  const fact = scoutSnapshot(row, order);
  if (!fact?.terrain) return;
  const { cellKey } = order;
  if (row.dungeon) return;
  const report = composeDiscovery(
    scoutFindings(cellKey, fact),
    cellKey,
    fact,
    () => undefined,
    true,
  );
  if (report?.description && report.description.length <= 500) return report;
}

async function settle(db: D1Database, row: Row, calendar: WorldCalendar) {
  const order = JSON.parse(row.data) as Returning;
  const { characterId: pc, id, hexId, cellKey, trip } = order;
  const report = row.player_id && snapshot(row, order);
  const guard = crypto.randomUUID();
  const stamp = new Date(trip.due).toISOString();
  const date = searchDate(calendar, trip.searched);
  const batch = [
    db
      .prepare(
        `INSERT INTO transaction_guards(id,valid) VALUES(?,EXISTS(
 SELECT 1 FROM records r LEFT JOIN notice_owners o ON o.character_id=r.character_id
 WHERE r.kind='map-scout' AND r.id=? AND r.data=? AND r.character_id=? AND o.player_id IS ?))`,
      )
      .bind(guard, id, row.data, pc, row.player_id),
    db
      .prepare(
        "UPDATE records SET data=json_set(data,'$.status',?,'$.searchDate',?),updated_at=? WHERE kind='map-scout' AND id=?",
      )
      .bind(report ? "reported" : "review", date, stamp, id),
    db
      .prepare(
        "UPDATE character_commitments SET released_at=? WHERE character_id=? AND kind='adventure' AND source_id=? AND released_at IS NULL",
      )
      .bind(stamp, pc, "scout:" + id),
  ];
  if (report) {
    const threadId = crypto.randomUUID();
    const commandId = "scout:" + id;
    batch.push(
      db
        .prepare(
          `INSERT INTO geo_sight_memory(character_id,hex_id,cell_key,actor_id,command_id,request_hash,report,source,campaign_date,art,disclosure,zone,saved_ms)
 VALUES(?,?,?,?,?,?,?,'Scouting',?,?,?,?,?)`,
        )
        .bind(
          pc,
          hexId,
          cellKey,
          row.player_id,
          commandId,
          await commandHash({ id, report }),
          report.description,
          date,
          JSON.stringify(report.art),
          JSON.stringify(report.disclosure),
          calendar.zone,
          trip.searched,
        ),
      ...(await noticeStatements(db, {
        ...discoveryNotice(
          "Surveyed",
          row.code,
          cellKey,
          report.description,
          "Scouting",
          date,
        ),
        threadId,
        commandId: "discovery:" + threadId,
        source: { kind: "map.discovery", id: threadId, revision: 1 },
        recipient: {
          voice: "character",
          characterId: pc,
          playerId: row.player_id,
        },
      })),
    );
  }
  batch.push(
    db.prepare("DELETE FROM transaction_guards WHERE id=?").bind(guard),
  );
  await db.batch(batch);
}

export async function returnScouts(db: D1Database, now: number) {
  const { results } = await db
    .prepare(
      `SELECT r.id,r.data,h.code,o.player_id,f.id factId,f.terrain,f.landmark,f.drawing,f.discovery,${dungeonHere} dungeon FROM records r
 LEFT JOIN geo_sight_facts f ON f.id=${searchFactId}
 JOIN geo_hexes h ON h.id=r.hex_key LEFT JOIN notice_owners o ON o.character_id=r.character_id
 WHERE r.kind='map-scout' AND json_extract(r.data,'$.status')='active'
 AND json_extract(r.data,'$.trip.due')<=?
 ORDER BY json_extract(r.data,'$.trip.due'),r.id LIMIT 12`,
    )
    .bind(now)
    .all<Row>();
  if (!results.length) return 0;
  const { calendar } = await readWorldCalendar(db);
  let failures = 0;
  for (const row of results) {
    try {
      await settle(db, row, calendar);
    } catch {
      // A concurrent DM decision already closed the mission. If the exact
      // order is still outstanding, retry the entire transaction next tick.
      if (
        await db
          .prepare(
            "SELECT 1 FROM records WHERE kind='map-scout' AND id=? AND data=?",
          )
          .bind(row.id, row.data)
          .first()
      )
        failures++;
    }
  }
  return failures;
}
