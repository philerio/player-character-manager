import {
  schedulerHealth,
  type BackendStatus,
} from "../../shared/backendStatus";

// Build a fresh, anonymous summary. Never spread a response, a character
// record, an error, or a browser draft into a shareable report.
export function statusReport(status: BackendStatus) {
  const { schema, diagnostics, notifications, storage } = status;
  const jobs = diagnostics?.jobs,
    checks = diagnostics?.recovery;
  return {
    checkedAt: new Date(status.checkedAt).toISOString(),
    schema: {
      ready: schema.ready,
      objects: schema.requiredObjects,
      missing: schema.missing.length,
      changed: schema.changed?.length,
      pending: schema.pendingMigrations.length,
      unexpected: schema.unknownMigrations,
      historyPresent: schema.appliedMigrations !== null,
    },
    scheduler: schedulerHealth(status),
    jobs: jobs && {
      retrying: jobs.retrying,
      conflicts: jobs.conflicts,
      invalidDeadlines: jobs.invalidDeadlines,
      scoutingDue: jobs.scoutingDue,
      ordersDue: jobs.ordersDue,
      projectsDue: jobs.projectsDue,
      populationDue: jobs.populationDue,
    },
    checks: checks && {
      foreignKeys: checks.foreignKeys,
      incompleteFiles: checks.incompleteFiles,
      accountMismatches: checks.accountMismatches,
      openGuards: checks.openGuards,
    },
    outbox: notifications && {
      pending: notifications.pending,
      failed: notifications.failed,
      blocked: notifications.blocked,
    },
    uploads: storage && {
      files: storage.files,
      encodedBytes: storage.encodedBytes,
      limitBytes: storage.limitBytes,
    },
  };
}
export function downloadStatusReport(status: BackendStatus) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(statusReport(status), null, 2)], {
      type: "application/json",
    }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = "campaign-health.json";
  link.click();
  URL.revokeObjectURL(url);
}
