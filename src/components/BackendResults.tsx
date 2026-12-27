import type { ReactNode } from "react";
import { downloadStatusReport } from "../app/statusReport";
import {
  schedulerHealth,
  type BackendStatus as Status,
} from "../../shared/backendStatus";
import { jobIntervalSeconds, jobLeaseSeconds } from "../../shared/jobTiming";

const time = (stamp: string | null) =>
  stamp ? new Date(stamp).toLocaleString() : "Not recorded";
const jobMessage = {
  unavailable:
    "The database needs attention before the scheduler can be checked.",
  unseen: "No run recorded. Start the local server and check again.",
  invalid: "The last run record is unreadable. Recheck after the next pass.",
  stalled: `Last run did not finish within ${jobLeaseSeconds} seconds. Check that the local server is running.`,
  late: "No recent completed run. Check the local server and refresh.",
  failed: "A job needs attention. Unresolved work retries on the next pass.",
  overdue: "Work has waited longer than a full pass. Recheck the local server.",
  running: "Running.",
  ok: "Last run completed.",
};
export function Results({
  status,
  busy,
  current,
  refresh,
  children,
}: {
  status: Status;
  busy: boolean;
  current: boolean;
  refresh: () => Promise<void>;
  children?: ReactNode;
}) {
  const {
    schema,
    scheduler,
    diagnostics,
    activeCharacters,
    notifications,
    storage,
  } = status;
  const health = schedulerHealth(status);
  const jobs = diagnostics?.jobs,
    saves = diagnostics?.saves,
    checks = diagnostics?.recovery;
  const warnings = checks && Object.values(checks).some((n) => n > 0);
  return (
    <>
      <div className="check-actions">
        <button
          type="button"
          className="secondary-action"
          disabled={busy}
          onClick={() => void refresh()}
        >
          {busy ? "Checking…" : "Refresh backend status"}
        </button>
        {current && (
          <button
            type="button"
            className="secondary-action"
            disabled={busy}
            onClick={() => downloadStatusReport(status)}
          >
            Download summary
          </button>
        )}
      </div>
      <p>Checked {time(status.checkedAt)}</p>
      <section>
        <h4>Database</h4>
        {schema.ready ? (
          <p>Schema checks passed.</p>
        ) : (
          <p className="attention">
            Database update or repair needed. Preserve the database and review
            the migration history before making changes.
          </p>
        )}
        {schema.requiredObjects !== undefined && (
          <p>
            Checked {schema.requiredObjects} definitions across{" "}
            {schema.migrationCount} migrations.
          </p>
        )}
        {schema.appliedMigrations === null && (
          <p>Migration history unavailable. Only the structure was checked.</p>
        )}
        {!!schema.pendingMigrations.length && (
          <p>Pending migrations · {schema.pendingMigrations.join(", ")}</p>
        )}
        {!!schema.unknownMigrations && (
          <p>
            Unrecognized or duplicate migration entries ·{" "}
            {schema.unknownMigrations}
          </p>
        )}
        {!!schema.missing.length && (
          <p>Missing · {schema.missing.join(", ")}</p>
        )}
        {!!schema.changed?.length && (
          <p>Changed definitions · {schema.changed.join(", ")}</p>
        )}
        {!schema.ready && <p>Job, save and recovery checks are unavailable.</p>}
      </section>
      {scheduler && (
        <section>
          <h4>Background jobs</h4>
          <p
            className={
              health === "ok" || health === "running" ? "" : "attention"
            }
          >
            {jobMessage[health]}
          </p>
          <dl>
            <dt>Last completed</dt>
            <dd>{time(scheduler.lastFinishedAt)}</dd>
            <dt>Last successful</dt>
            <dd>{time(scheduler.lastSucceededAt)}</dd>
            {jobs && (
              <>
                <dt>Characters retrying</dt>
                <dd>{jobs.retrying}</dd>
                <dt>Due patrols / orders</dt>
                <dd>
                  {jobs.scoutingDue} / {jobs.ordersDue}
                </dd>
                <dt>Due field projects</dt>
                <dd>{jobs.projectsDue}</dd>
                <dt>Month-end checks due</dt>
                <dd>{jobs.populationDue}</dd>
              </>
            )}
          </dl>
          {jobs?.oldestDueAt && (
            <p>Oldest deadline · {time(jobs.oldestDueAt)}</p>
          )}
          {!!jobs?.invalidDeadlines && (
            <p className="attention">
              {jobs.invalidDeadlines} invalid deadlines. Review the original
              orders and field projects.
            </p>
          )}
          {!!jobs?.retrying && (
            <p>
              {jobs.conflicts} conflicts and {jobs.retrying - jobs.conflicts}{" "}
              processing errors. Check again after a full pass.
            </p>
          )}
          {activeCharacters === 0 ? (
            <p>No eligible characters.</p>
          ) : (
            activeCharacters !== null && (
              <p>
                Local checks run about every {jobIntervalSeconds} seconds. A
                pass over {activeCharacters} active{" "}
                {activeCharacters === 1 ? "character" : "characters"} takes
                about {activeCharacters * jobIntervalSeconds} seconds.
              </p>
            )
          )}
        </section>
      )}
      {children}
      {saves && (
        <section>
          <h4>Latest campaign writes</h4>
          <p>
            These times cover all characters. Check individual saves on the
            device that sent them.
          </p>
          <dl>
            {(
              [
                ["journal", "Journal"],
                ["retainers", "Personnel"],
                ["territories", "Territories"],
                ["finance", "Accounts"],
                ["receipts", "Command receipt"],
              ] as const
            ).map(([key, label]) => (
              <div key={key} style={{ display: "contents" }}>
                <dt>{label}</dt>
                <dd>{time(saves[key])}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      {notifications && (
        <section>
          <h4>Local outbox</h4>
          <p>
            External delivery is disabled. {notifications.pending} queued ·{" "}
            {notifications.blocked} blocked · {notifications.failed} failed.
          </p>
          {notifications.oldestPendingAt && (
            <p>Oldest queued · {time(notifications.oldestPendingAt)}</p>
          )}
        </section>
      )}
      {storage && (
        <section>
          <h4>Upload storage</h4>
          <p>
            {(storage.encodedBytes / 1048576).toFixed(1)} of{" "}
            {(storage.limitBytes / 1048576).toFixed(0)} MiB · {storage.files}{" "}
            files
          </p>
          <progress
            aria-label="Upload storage used"
            value={storage.encodedBytes}
            max={storage.limitBytes}
          />
          {storage.encodedBytes >= storage.limitBytes * 0.8 && (
            <p className="attention">
              Upload storage is nearly full. Use smaller maps or remove unused
              portraits.
            </p>
          )}
        </section>
      )}
      {schema.ready && (
        <section>
          <h4>Backup readiness</h4>
          {checks &&
            (warnings ? (
              <>
                <p className="attention">
                  Investigate these warnings before relying on a new backup.
                </p>
                <dl>
                  <dt>Broken references</dt>
                  <dd>{checks.foreignKeys}</dd>
                  <dt>Incomplete uploads</dt>
                  <dd>{checks.incompleteFiles}</dd>
                  <dt>Account mismatches</dt>
                  <dd>{checks.accountMismatches}</dd>
                  <dt>Unfinished writes</dt>
                  <dd>{checks.openGuards}</dd>
                </dl>
              </>
            ) : (
              <p>
                No problems found in the reference, upload, account and write
                checks.
              </p>
            ))}
          <p>
            A verified backup still requires the local backup and restore tools.
            This check cannot confirm that a backup exists.
          </p>
        </section>
      )}
    </>
  );
}
