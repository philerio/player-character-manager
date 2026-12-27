import type { BackendStatus } from "../shared/backendStatus";
import { FILE_STORAGE_BUDGET } from "./fileStorage";
import {
  schemaReadiness,
  jobDiagnostics,
  saveDiagnostics,
  recoveryDiagnostics,
  safeDate,
} from "./diagnostics";
export { expectedMigrations } from "./diagnostics";
export async function backendStatus(db: D1Database): Promise<BackendStatus> {
  const result: BackendStatus = {
    ok: true,
    checkedAt: new Date().toISOString(),
    schema: await schemaReadiness(db),
    diagnostics: null,
    scheduler: null,
    notifications: null,
    storage: null,
    activeCharacters: null,
  };
  if (!result.schema.ready) return result;
  const { scheduler, activeCharacters, jobs } = await jobDiagnostics(
    db,
    result.checkedAt,
  );
  result.scheduler = scheduler;
  result.activeCharacters = activeCharacters;
  result.diagnostics = {
    jobs,
    saves: await saveDiagnostics(db),
    recovery: await recoveryDiagnostics(db),
  };
  const notices = await db
    .prepare(
      "SELECT status,count(*) AS n,min(created_at) AS oldest FROM notification_outbox WHERE status IN('pending','failed','blocked') GROUP BY status",
    )
    .all<{ status: string; n: number; oldest: string }>();
  result.notifications = {
    pending: 0,
    failed: 0,
    blocked: 0,
    oldestPendingAt: null,
  };
  for (const row of notices.results) {
    result.notifications[row.status as "pending" | "failed" | "blocked"] =
      row.n;
    if (row.status === "pending")
      result.notifications.oldestPendingAt = safeDate(row.oldest);
  }
  const storage = await db
    .prepare(
      "SELECT COALESCE(sum(encoded_length),0) AS encodedBytes,count(*) AS files FROM media_files WHERE storage='d1'",
    )
    .first<{ encodedBytes: number; files: number }>();
  result.storage = { ...storage!, limitBytes: FILE_STORAGE_BUDGET };
  return result;
}
