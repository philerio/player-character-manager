import type { MailSchedule } from "../shared/mail";
import { requireThreadPlayable } from "./timeLock";
import { ApiError } from "./errors";
import type { SessionAccess } from "./permissions";
import type { Row } from "./ruleContext";

// A single SQLite statement owns the clock and the transition. A cron run,
// refresh and author action may race, but only one can close a schedule.
const clock = "CAST(unixepoch('subsec')*1000 AS INTEGER)";
export const scheduleColumns = `s.state schedule_state, s.version schedule_version,
  (SELECT arrival FROM mail_postage WHERE message_id=s.message_id) earliest_ms,
  s.due_ms, s.changed_ms, CASE WHEN s.state='released' THEN
  (SELECT count(*) FROM mail_deliveries d WHERE d.message_id=m.id AND d.delivered_ms IS NOT NULL)
  END delivered_count`;
export function scheduleFor(row: Row): MailSchedule | undefined {
  if (!row.schedule_state) return;
  const base = {
    ...(row.earliest_ms ? { earliestMs: row.earliest_ms } : {}),
    version: row.schedule_version,
    dueMs: row.due_ms,
    changedMs: row.changed_ms,
  };
  return row.schedule_state === "released"
    ? { ...base, state: "released", deliveredCount: row.delivered_count }
    : { ...base, state: row.schedule_state };
}

export function releaseTime(ms: unknown) {
  if (
    typeof ms !== "number" ||
    !Number.isSafeInteger(ms) ||
    ms <= 0 ||
    ms > 253402300799999
  )
    throw new ApiError(400, "Choose a valid delivery date and time.");
  return ms;
}
export async function releaseDueMail(db: D1Database, refresh = false) {
  // Avoid a write transaction on ordinary inbox checks with no due mail.
  if (
    refresh &&
    !(await db
      .prepare(
        `SELECT 1 FROM mail_dispatch WHERE state='scheduled' AND due_ms<=${clock} LIMIT 1`,
      )
      .first())
  )
    return;
  await db
    .prepare(
      `UPDATE mail_dispatch SET state='released', changed_ms=${clock}, version=version+1
  WHERE state='scheduled' AND message_id IN (
    SELECT message_id FROM mail_dispatch WHERE state='scheduled' AND due_ms<=${clock}
    ORDER BY due_ms,message_id LIMIT 32)`,
    )
    .run();
}

export async function changeSchedule(
  access: SessionAccess,
  messageId: number,
  version: number,
  operation: unknown,
  releaseMs: unknown,
) {
  if (
    operation !== "cancel" &&
    operation !== "reschedule" &&
    operation !== "now"
  )
    throw new ApiError(400, "Choose a schedule action.");
  const due = operation === "reschedule" ? releaseTime(releaseMs) : null;
  if (due !== null && due <= Date.now())
    throw new ApiError(400, "Choose a future delivery time.");
  const next =
    operation === "cancel"
      ? "canceled"
      : operation === "now"
        ? "released"
        : "scheduled";
  if (access.player.role === "player") {
    const owned = await access.db
      .prepare("SELECT thread_id FROM mail_messages WHERE id=? AND author_id=?")
      .bind(messageId, access.player.id)
      .first<{ thread_id: string }>();
    if (owned) await requireThreadPlayable(access, owned.thread_id);
  }
  const updated = await access.first(
    access.db
      .prepare(
        `
    UPDATE mail_dispatch SET state=?, version=version+1,changed_ms=${clock},
      due_ms=CASE WHEN ?='released' THEN ${clock} ELSE coalesce(?,due_ms) END
    WHERE message_id=? AND version=? AND state='scheduled' AND (? IS NULL OR ?>${clock})
    AND (?='canceled' OR NOT EXISTS(SELECT 1 FROM mail_postage p WHERE p.message_id=mail_dispatch.message_id AND p.arrival>coalesce(?,${clock})))
    AND EXISTS(SELECT 1 FROM mail_messages m JOIN mail_active_members a ON a.thread_id=m.thread_id AND a.player_id=m.author_id
       WHERE m.id=mail_dispatch.message_id AND m.author_id=?)
    RETURNING version`,
      )
      .bind(
        next,
        next,
        due,
        messageId,
        version,
        due,
        due,
        next,
        due,
        access.player.id,
      ),
  );
  if (!updated)
    throw new ApiError(
      409,
      "Delivery has changed or is unavailable. Refresh to see its current status.",
    );
  return { messageId, version: updated.version };
}
