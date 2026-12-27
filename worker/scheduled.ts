import { advanceShipments } from "./shipmentClock";
import { returnScouts } from "./scoutReturns";
import { developments, returnAdventurers } from "./projectDates";
import { commitGame, loadGameContext } from "./game";
import { runGameRules } from "./gameRules";
import { deliverNotifications } from "./notifications";
import type { Row } from "./ruleContext";
import { populationBoundary, checkpointCensuses } from "./census";
import { checkpointFood } from "./holding";
export { populationBoundary } from "./census";
import { jobLeaseSeconds } from "../shared/jobTiming";
import { completeDueTraining } from "./progression";
import { directorySource, type DirectoryBinding } from "./npcSheets";
import { syncDueNpcs } from "./npcDirectory";
import { releaseDueMail } from "./mailDispatch";
import { releaseDueEvents } from "./eventSchedules";
import { settleEnterprises } from "./business";
import { publishNotices } from "./campaignNotices";
import { advanceBedrest } from "./bedrest";
import { advanceWalks } from "./walks";
import { monitorBot } from "./botSync";
import type { BotBinding } from "./botConnection";

const activeCharacter = `SELECT c.id,p.id AS player_id,p.role,p.data,s.value AS population_month, f.value AS previous_failure
  FROM characters c JOIN players p ON p.id=c.player_id
  LEFT JOIN settings s ON s.key='jobs.population.' || c.id
  LEFT JOIN settings f ON f.key='jobs.failure.' || c.id`;

// Keep one guaranteed rotation slot for population, projects, legacy orders
// and failed characters. One extra owner with a due order may run ahead of
// the cursor. A broken order must not monopolize the extra slot.
async function scheduledCharacters(
  db: D1Database,
  cursor: string,
  now: string,
) {
  const regular = await db
    .prepare(
      `${activeCharacter} WHERE c.active=1 AND p.active=1 ORDER BY c.id<=?,c.id LIMIT 1`,
    )
    .bind(cursor)
    .first<Row>();
  if (!regular) return { next: "", characters: [] };
  const urgent = await db
    .prepare(
      `WITH development AS (${developments}), orders AS (
    SELECT character_id,
      CASE
        WHEN NOT json_valid(data) THEN NULL
        WHEN json_extract(data,'$.status')='active'
          OR (kind='scouting' AND json_extract(data,'$.status') IS NULL)
          THEN json_extract(data,'$.completesAt')
        WHEN kind='custom' AND coalesce(json_extract(data,'$.status'),'scheduled')='scheduled'
          THEN coalesce(nullif(json_extract(data,'$.startsAt'),''),json_extract(data,'$.completesAt'))
      END AS deadline
    FROM records WHERE kind IN ('scouting','custom') AND character_id<>?1
    UNION ALL SELECT character_id,deadline FROM development WHERE character_id<>?1
  )
  ${activeCharacter} JOIN orders o ON o.character_id=c.id
  WHERE c.active=1 AND p.active=1 AND f.key IS NULL
    AND julianday(o.deadline)<=julianday(?)
  ORDER BY julianday(o.deadline),c.id LIMIT 1`,
    )
    .bind(regular.id, now)
    .first<Row>();
  return {
    next: regular.id,
    characters: urgent ? [regular, urgent] : [regular],
  };
}

/** A crashed runner loses its lease after two minutes. */
export async function runScheduled(
  db: D1Database,
  testSender?: typeof fetch,
  directory?: DirectoryBinding & BotBinding,
) {
  const now = new Date();
  const startedAt = now.toISOString();
  const runId = crypto.randomUUID();
  const claim = await db
    .prepare(
      `INSERT INTO settings(key,value) VALUES('backend.scheduler',json_object('runId',?,'lastStartedAt',?,'lastFinishedAt',NULL,'lastSucceededAt',NULL,'outcome','running','failureCount',0,'lastFailureCharacterId',NULL,'lastFailureCategory',NULL))
      ON CONFLICT(key) DO UPDATE SET value=CASE WHEN json_type(CASE WHEN json_valid(value) THEN value END)='object'
        THEN json_set(value,'$.runId',?,'$.lastStartedAt',?,'$.outcome','running') ELSE excluded.value END
      WHERE CASE WHEN json_valid(value) THEN json_extract(value,'$.outcome') IS NOT 'running'
         OR COALESCE(json_extract(value,'$.lastStartedAt'),'')<=?
         OR json_extract(value,'$.lastStartedAt')>? ELSE 1 END`,
    )
    .bind(
      runId,
      startedAt,
      runId,
      startedAt,
      new Date(now.getTime() - jobLeaseSeconds * 1000).toISOString(),
      startedAt,
    )
    .run();
  if (!claim.meta.changes) return;
  let failureCount = 0,
    failedCharacter: string | null = null,
    category: string | null = null;
  let fatal = false;
  try {
    await releaseDueMail(db);
    await releaseDueEvents(db);
    failureCount += await completeDueTraining(db, runId, now);
    if (failureCount) category = "training";
    await returnAdventurers(db, runId, now.getTime());
    failureCount += await advanceBedrest(db, now.getTime());
    const walkFailures = await advanceWalks(db, now.getTime());
    const shipments = new Set<string>();
    const tradeFailures = await advanceShipments(db, now.getTime(), shipments);
    const scoutFailures = await returnScouts(db, now.getTime());
    const businessFailures = await settleEnterprises(db, now);
    if (walkFailures || scoutFailures || tradeFailures || businessFailures) {
      failureCount +=
        walkFailures + scoutFailures + tradeFailures + businessFailures;
      category = "processing_error";
    }
    const cursor = await db
      .prepare("SELECT value FROM settings WHERE key='jobCursor'")
      .first<{ value: string }>();
    const { next, characters } = await scheduledCharacters(
      db,
      cursor?.value || "",
      startedAt,
    );
    for (const row of characters) {
      try {
        const player = {
          ...JSON.parse(row.data),
          playerId: row.player_id,
          ownerId: row.player_id,
          role: row.role,
        };
        const { context, clock } = await loadGameContext(
          db,
          player,
          row.id,
          true,
        );
        const before = JSON.parse(JSON.stringify(context.sheets));
        const { through } = populationBoundary(now, context.timeZone);
        runGameRules(context, "scheduled", {
          characterId: row.id,
          authPlayer: player,
          heldTerritories: (
            await db
              .prepare(
                "SELECT territory_id FROM geo_paused_holdings WHERE character_id=?",
              )
              .bind(row.id)
              .all<{ territory_id: string }>()
          ).results.map((r) => r.territory_id),
        });
        // Never close the month ahead of a dated delivery waiting for
        // the next batch of shipments.
        const ready = !shipments.has(row.id);
        const extra =
          ready && (!row.population_month || row.population_month < through)
            ? [
                ...(await checkpointCensuses(
                  db,
                  row.id,
                  now,
                  through,
                  row.population_month,
                )),
                db
                  .prepare(
                    `INSERT INTO settings(key,value) VALUES(?,?)
           ON CONFLICT(key) DO UPDATE SET value=excluded.value WHERE settings.value < excluded.value`,
                  )
                  .bind("jobs.population." + row.id, through),
              ]
            : [];
        if (ready) {
          const food = await checkpointFood(db, row.id, now.getTime());
          if (food) extra.push(food);
        }
        if (row.previous_failure)
          extra.push(
            db
              .prepare("DELETE FROM settings WHERE key=?")
              .bind("jobs.failure." + row.id),
          );
        await commitGame(
          db,
          context,
          before,
          clock,
          row.id,
          player,
          undefined,
          extra,
          runId,
        );
      } catch (error) {
        failureCount++;
        failedCharacter = row.id;
        category =
          error instanceof Error && error.message.includes("changed")
            ? "conflict"
            : "processing_error";
        // Keep failures visible across other characters' successes. A
        // replaced runner cannot re-open a failure that has already cleared.
        await db
          .prepare(
            `INSERT INTO settings(key,value) SELECT ?,? WHERE EXISTS(
          SELECT 1 FROM settings WHERE key='backend.scheduler' AND json_extract(value,'$.runId')=?
        ) ON CONFLICT(key) DO UPDATE SET value=excluded.value`,
          )
          .bind("jobs.failure." + row.id, category, runId)
          .run();
        // Sanitized category only. A conflict is retried on the next cursor pass.
        console.error(
          JSON.stringify({
            event: "campaign_scheduled_failed",
            category,
          }),
        );
      }
    }
    await publishNotices(db);
    try {
      await syncDueNpcs(db, directory ? directorySource(directory) : undefined);
    } catch {
      failureCount++;
      category = "processing_error";
      console.error(JSON.stringify({ event: "npc_refresh_failed" }));
    }
    await db
      .prepare(
        "INSERT INTO settings(key,value) SELECT 'jobCursor',? WHERE EXISTS(SELECT 1 FROM settings WHERE key='backend.scheduler' AND json_extract(value,'$.runId')=?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      )
      .bind(next, runId)
      .run();
    await deliverNotifications(db, testSender, undefined, 2);
    if (directory) {
      try {
        await monitorBot(db, directory);
      } catch {
        // A bot outage must never interrupt mail, orders or other DM work.
        failureCount++;
        category = "processing_error";
        console.error(JSON.stringify({ event: "bot_sync_check_failed" }));
      }
    }
    // D1 cascades deletion to file parts. Bound each cleanup to one retired file.
    await db
      .prepare(
        "DELETE FROM media_files WHERE id IN(SELECT id FROM media_files WHERE active=0 AND storage='d1' LIMIT 1)",
      )
      .run();
    await db
      .prepare(
        "DELETE FROM auth_challenges WHERE rowid IN(SELECT rowid FROM auth_challenges WHERE expires_at<=? LIMIT 100)",
      )
      .bind(new Date().toISOString())
      .run();
  } catch (error) {
    fatal = true;
    failureCount++;
    category = "processing_error";
    throw error;
  } finally {
    const finishedAt = new Date().toISOString();
    await db
      .prepare(
        "UPDATE settings SET value=json_set(value,'$.lastFinishedAt',?,'$.lastSucceededAt',CASE WHEN ?=0 THEN ? ELSE json_extract(value,'$.lastSucceededAt') END,'$.outcome',?,'$.failureCount',?,'$.lastFailureCharacterId',?,'$.lastFailureCategory',?) WHERE key='backend.scheduler' AND json_extract(value,'$.runId')=?",
      )
      .bind(
        finishedAt,
        failureCount,
        finishedAt,
        fatal ? "failed" : failureCount ? "partial" : "ok",
        failureCount,
        failedCharacter,
        category,
        runId,
      )
      .run();
  }
}
