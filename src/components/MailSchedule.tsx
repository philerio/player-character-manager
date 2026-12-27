import { useRef, useState } from "react";
import type { MailSchedule, ScheduleChange } from "../../shared/mail";
import { postSheetAction } from "../google-sheets-api";
import { captureSession } from "../app/services/campaign";
import { errorMessage } from "../app/errors";
import { deliveryLabel } from "../../shared/upcomingDates";
export { deliveryLabel };

export function localMinute(ms = Date.now() + 3600000) {
  const d = new Date(ms);
  return new Date(ms - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
}
export function deliveryTime(value: string) {
  const ms = Date.parse(value);
  // Reject a skipped local hour at the spring clock change rather than
  // silently delivering at the browser's normalized time.
  return /^\d{4}-/.test(value) &&
    Number.isFinite(ms) &&
    localMinute(ms) === value
    ? ms
    : undefined;
}
export function DeliveryTime({
  value,
  change,
}: {
  value: string;
  change: (value: string) => void;
}) {
  const ms = deliveryTime(value);
  return (
    <div className="mail-due">
      <label>
        Delivery time
        <input
          name="deliveryTime"
          type="datetime-local"
          required
          value={value}
          onChange={(e) => change(e.target.value)}
        />
      </label>
      {ms === undefined || ms <= Date.now() ? (
        <small role="alert">Choose a valid future date and time.</small>
      ) : (
        <small>Local time · {deliveryLabel(ms)}</small>
      )}
    </div>
  );
}

export function SchedulePanel({
  schedule,
  messageId,
  total,
  refresh,
}: {
  schedule: MailSchedule;
  messageId: number;
  total: number;
  refresh: () => void;
}) {
  const [mode, pick] = useState<ScheduleChange["operation"]>();
  const [when, setWhen] = useState(() => localMinute(schedule.dueMs));
  const [busy, saving] = useState(false);
  const lock = useRef(false);
  const [error, fail] = useState("");
  const ms = deliveryTime(when);
  async function confirm() {
    if (!mode || lock.current) return;
    const base = { messageId, expectedVersion: schedule.version };
    let request: ScheduleChange;
    if (mode === "reschedule") {
      if (!ms || ms <= Date.now()) {
        fail("Choose a future delivery time.");
        return;
      }
      request = { ...base, operation: mode, releaseMs: ms };
    } else request = { ...base, operation: mode };
    lock.current = true;
    saving(true);
    fail("");
    const session = captureSession();
    try {
      await postSheetAction("mail.schedule", request);
      if (session.current()) pick(undefined);
    } catch (e) {
      if (session.current())
        fail(errorMessage(e, "Refresh the inbox to check delivery."));
    } finally {
      lock.current = false;
      if (session.current()) {
        saving(false);
        refresh();
      }
    }
  }
  if (schedule.state === "canceled")
    return <p className="mail-dispatch">Canceled · No delivery</p>;
  if (schedule.state === "released")
    return (
      <p className="mail-dispatch">
        {schedule.deliveredCount === 0
          ? "Undelivered · Sender or recipient unavailable"
          : (total === 1
              ? "Delivered"
              : "Delivered to " +
                schedule.deliveredCount +
                " of " +
                total +
                " players") +
            " · " +
            deliveryLabel(schedule.changedMs)}
      </p>
    );
  return (
    <section className="mail-dispatch" aria-label="Scheduled delivery">
      <strong>Scheduled for {deliveryLabel(schedule.dueMs)}</strong>
      {schedule.earliestMs && (
        <small>
          Courier arrives {deliveryLabel(schedule.earliestMs)}. Postage is paid
          at dispatch.
        </small>
      )}
      {!mode ? (
        <div className="npc-row">
          <button onClick={() => pick("reschedule")}>Change time</button>
          {(!schedule.earliestMs || schedule.earliestMs <= Date.now()) && (
            <button onClick={() => pick("now")}>Send now</button>
          )}
          <button onClick={() => pick("cancel")}>Cancel delivery</button>
        </div>
      ) : (
        <>
          {mode === "reschedule" ? (
            <DeliveryTime value={when} change={setWhen} />
          ) : (
            <span>
              {mode === "cancel"
                ? "Cancel this delivery? It will stay in Sent as canceled."
                : "Deliver this message immediately?"}
            </span>
          )}
          <div className="npc-row">
            <button
              disabled={busy}
              onClick={() => {
                pick(undefined);
                fail("");
                setWhen(localMinute(schedule.dueMs));
              }}
            >
              Go back
            </button>
            <button
              disabled={
                busy ||
                (mode === "reschedule" &&
                  (!ms ||
                    ms <= Date.now() ||
                    ms === schedule.dueMs ||
                    ms < (schedule.earliestMs ?? 0)))
              }
              onClick={confirm}
            >
              {busy
                ? "Saving…"
                : mode === "reschedule"
                  ? "Save time"
                  : mode === "cancel"
                    ? "Confirm cancellation"
                    : "Confirm send"}
            </button>
          </div>
        </>
      )}
      {error && <small role="alert">{error}</small>}
    </section>
  );
}
