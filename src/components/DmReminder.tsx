import { useRef, useState } from "react";
import type { Reminder, ReminderChange } from "../../shared/upcomingDates";
import { captureSession } from "../app/services/campaign";
import { errorMessage } from "../app/errors";
import { postSheetAction } from "../google-sheets-api";
import { deliveryTime, localMinute, deliveryLabel } from "./MailSchedule";

export function DmReminder({
  item,
  close,
  disabled,
}: {
  item?: Reminder;
  close: (message?: string) => void;
  disabled: boolean;
}) {
  const [id] = useState(() => item?.id ?? crypto.randomUUID());
  const [editing, edit] = useState(!item);
  const [title, setTitle] = useState(item?.title ?? "");
  const [note, setNote] = useState(item?.note ?? "");
  const [time, setTime] = useState(() => localMinute(item?.dueMs));
  const [busy, wait] = useState(false);
  const [error, warn] = useState("");
  const pending = useRef<{ key: string; commandId: string }>(undefined);
  const lock = useRef(false);
  async function save(done: boolean) {
    if (lock.current || disabled) return;
    const dueMs = deliveryTime(time);
    if (!done && (!title.trim() || !dueMs)) {
      warn("Give the reminder a title and a valid date and time.");
      return;
    }
    const key = JSON.stringify([title, note, dueMs, done]);
    if (pending.current?.key !== key)
      pending.current = { key, commandId: crypto.randomUUID() };
    const request: ReminderChange = {
      id,
      expectedVersion: item?.version ?? 0,
      commandId: pending.current.commandId,
      ...(done
        ? { operation: "done" }
        : {
            operation: "save",
            title: title.trim(),
            note: note.trim(),
            dueMs: dueMs!,
          }),
    };
    const session = captureSession();
    lock.current = true;
    wait(true);
    warn("");
    try {
      await postSheetAction("dates.reminder", request);
      if (session.current())
        close(done ? "Reminder marked done." : "Private reminder saved.");
    } catch (e) {
      if (session.current())
        warn(errorMessage(e, "Unable to save your reminder."));
    } finally {
      lock.current = false;
      wait(false);
    }
  }
  return (
    <div className="date-focus">
      <button
        type="button"
        className="dm-text"
        disabled={busy}
        onClick={() => close()}
      >
        ‹ Upcoming dates
      </button>
      <h3>
        {editing
          ? item
            ? "Edit private reminder"
            : "New private reminder"
          : item?.title}
      </h3>
      <p className="dm-meta">Only you can see this. No message will be sent.</p>
      {editing ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save(false);
          }}
        >
          <label>
            Reminder
            <input
              name="reminderTitle"
              required
              maxLength={160}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              disabled={busy}
            />
          </label>
          <label>
            Date and time
            <input
              type="datetime-local"
              name="reminderTime"
              required
              value={time}
              onChange={(e) => setTime(e.target.value)}
              disabled={busy}
            />
          </label>
          <small>
            {deliveryTime(time)
              ? deliveryLabel(deliveryTime(time)!)
              : "Choose a valid local time."}
          </small>
          <label>
            Note (optional)
            <textarea
              name="reminderNote"
              rows={3}
              maxLength={2000}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              disabled={busy}
            />
          </label>
          <button
            type="submit"
            className="secondary-action"
            disabled={disabled || busy}
          >
            {busy ? "Saving…" : "Save reminder"}
          </button>
        </form>
      ) : (
        item && (
          <>
            <p>{deliveryLabel(item.dueMs)}</p>
            {item.note && <p className="date-note">{item.note}</p>}
            <div className="decision-tools">
              <button
                type="button"
                disabled={disabled || busy}
                className="secondary-action"
                onClick={() => void save(true)}
              >
                Mark done
              </button>
              <button
                type="button"
                disabled={disabled || busy}
                className="dm-text"
                onClick={() => edit(true)}
              >
                Edit reminder
              </button>
            </div>
          </>
        )
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
