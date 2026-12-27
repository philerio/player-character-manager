import { jobIntervalSeconds, jobLeaseSeconds } from "./jobTiming";

export type Diagnostics = {
  jobs: {
    invalidHeartbeat: boolean;
    retrying: number;
    conflicts: number;
    scoutingDue: number;
    ordersDue: number;
    projectsDue: number;
    populationDue: number;
    invalidDeadlines: number;
    oldestDueAt: string | null;
  };
  saves: {
    journal: string | null;
    retainers: string | null;
    territories: string | null;
    finance: string | null;
    receipts: string | null;
  };
  recovery: {
    foreignKeys: number;
    incompleteFiles: number;
    accountMismatches: number;
    openGuards: number;
  };
};
export type BackendStatus = {
  ok: true;
  checkedAt: string;
  schema: {
    ready: boolean;
    missing: string[];
    changed?: string[];
    requiredObjects?: number;
    migrationCount?: number;
    unknownMigrations?: number;
    appliedMigrations: string[] | null;
    pendingMigrations: string[];
  };
  scheduler: {
    lastStartedAt: string | null;
    lastFinishedAt: string | null;
    lastSucceededAt: string | null;
    outcome: "running" | "ok" | "partial" | "failed" | null;
    failureCount: number;
    lastFailureCharacterId: string | null;
    lastFailureCategory: string | null;
  } | null;
  notifications: {
    pending: number;
    failed: number;
    blocked: number;
    oldestPendingAt: string | null;
  } | null;
  storage: { encodedBytes: number; limitBytes: number; files: number } | null;
  activeCharacters: number | null;
  diagnostics?: Diagnostics | null;
};

// Use the server's observation time. A fresh success for another character
// must not mask an unresolved failure or a backlog older than a full pass.
export function schedulerHealth(status: BackendStatus) {
  const s = status.scheduler,
    jobs = status.diagnostics?.jobs;
  if (!s) return "unavailable";
  if (jobs?.invalidHeartbeat) return "invalid";
  const elapsed = (time: string | null) =>
    time ? (Date.parse(status.checkedAt) - Date.parse(time)) / 1000 : Infinity;
  if (s.outcome === "running" && elapsed(s.lastStartedAt) >= jobLeaseSeconds)
    return "stalled";
  if (!s.outcome) return "unseen";
  if (
    s.outcome === "failed" ||
    s.outcome === "partial" ||
    jobs?.retrying ||
    jobs?.invalidDeadlines
  )
    return "failed";
  if (
    jobs?.oldestDueAt &&
    elapsed(jobs.oldestDueAt) >
      jobIntervalSeconds * ((status.activeCharacters ?? 0) + 2)
  )
    return "overdue";
  if (s.outcome === "running") return "running";
  if (elapsed(s.lastFinishedAt) > jobIntervalSeconds * 3) return "late";
  return "ok";
}
export function isBackendStatus(input: unknown): input is BackendStatus {
  if (!input || typeof input !== "object") return false;
  const v = input as BackendStatus;
  const count = (n: unknown) =>
    typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
  const date = (s: unknown) =>
    typeof s === "string" && Number.isFinite(Date.parse(s));
  const nullableDate = (s: unknown) => s === null || date(s);
  const strings = (a: unknown) =>
    Array.isArray(a) && a.every((s) => typeof s === "string");
  const nullableText = (s: unknown) => s === null || typeof s === "string";
  if (
    v.ok !== true ||
    !date(v.checkedAt) ||
    !v.schema ||
    typeof v.schema.ready !== "boolean" ||
    !strings(v.schema.missing) ||
    !strings(v.schema.pendingMigrations) ||
    (v.schema.changed !== undefined && !strings(v.schema.changed)) ||
    [
      v.schema.requiredObjects,
      v.schema.migrationCount,
      v.schema.unknownMigrations,
    ].some((n) => n !== undefined && !count(n)) ||
    (v.schema.ready &&
      !!(
        v.schema.missing.length ||
        v.schema.changed?.length ||
        v.schema.pendingMigrations.length ||
        v.schema.unknownMigrations
      )) ||
    !(
      v.schema.appliedMigrations === null || strings(v.schema.appliedMigrations)
    )
  )
    return false;
  if (!v.schema.ready)
    return (
      v.scheduler === null &&
      v.notifications === null &&
      v.storage === null &&
      v.activeCharacters === null &&
      v.diagnostics == null
    );
  if (v.diagnostics !== undefined) {
    if (!v.diagnostics?.jobs || !v.diagnostics.saves || !v.diagnostics.recovery)
      return false;
    const { jobs: j, saves: a, recovery: r } = v.diagnostics;
    if (
      typeof j.invalidHeartbeat !== "boolean" ||
      ![
        j.retrying,
        j.conflicts,
        j.scoutingDue,
        j.ordersDue,
        j.projectsDue,
        j.populationDue,
        j.invalidDeadlines,
        r.foreignKeys,
        r.incompleteFiles,
        r.accountMismatches,
        r.openGuards,
      ].every(count) ||
      j.conflicts > j.retrying ||
      ![
        j.oldestDueAt,
        a.journal,
        a.retainers,
        a.territories,
        a.finance,
        a.receipts,
      ].every(nullableDate)
    )
      return false;
  }
  const s = v.scheduler,
    n = v.notifications,
    f = v.storage;
  return (
    !!s &&
    !!n &&
    !!f &&
    count(v.activeCharacters) &&
    nullableDate(s.lastStartedAt) &&
    nullableDate(s.lastFinishedAt) &&
    nullableDate(s.lastSucceededAt) &&
    [null, "running", "ok", "partial", "failed"].includes(s.outcome) &&
    count(s.failureCount) &&
    nullableText(s.lastFailureCharacterId) &&
    nullableText(s.lastFailureCategory) &&
    count(n.pending) &&
    count(n.failed) &&
    count(n.blocked) &&
    nullableDate(n.oldestPendingAt) &&
    count(f.encodedBytes) &&
    count(f.limitBytes) &&
    f.limitBytes > 0 &&
    count(f.files)
  );
}
