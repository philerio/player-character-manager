import { useEffect, useState } from "react";
import type { CharacterSheet, Review } from "../../shared/characterSheet";
import type {
  Inbox,
  ReviewDetails,
  ReviewEvent,
} from "../../shared/sheetReviews";
import { postSheetAction } from "../google-sheets-api";
import { isDemoMode } from "../app/runtime";
import { errorMessage } from "../app/errors";
import "./SheetReview.css";

const reasons = {
  routine: "Awaiting review",
  rule: "Book rule needs a ruling",
  training: "Training decision",
  correction: "Open correction",
  bot: "Flagged by Campaign Bot",
};
function Activity({
  item,
  open,
}: {
  item: ReviewEvent;
  open?: (id: string) => void;
}) {
  const status =
    item.state === "automatic"
      ? "Cleared by Campaign Bot"
      : item.state === "reviewed"
        ? "Reviewed by DM"
        : reasons[item.reason];
  return (
    <li>
      <div>
        {open && (
          <strong>
            {item.name} · {item.owner}
          </strong>
        )}
        <p>
          {item.area === "sheet"
            ? "Sheet"
            : item.area === "magic"
              ? "Spells"
              : item.area === "gear"
                ? "Equipment"
                : item.area === "progress"
                  ? "Training"
                  : "Conditions"}{" "}
          · {item.summary}
        </p>
        <small className={item.state === "flagged" ? "review-flag" : ""}>
          {status} · {new Date(item.at).toLocaleString()}
        </small>
      </div>
      {open && (
        <button type="button" onClick={() => open(item.characterId)}>
          Open sheet
        </button>
      )}
    </li>
  );
}
export function ReviewInbox({ open }: { open: (id: string) => void }) {
  if (isDemoMode) return null;
  return <Queue open={open} />;
}
function Queue({ open }: { open: (id: string) => void }) {
  const [expanded, show] = useState(false);
  const [history, all] = useState(false);
  const [pages, turn] = useState<number[]>([]);
  const [data, set] = useState<Inbox>();
  const [error, fail] = useState("");
  const [refresh, reload] = useState(0);
  const before = pages.at(-1);
  useEffect(() => {
    let live = true,
      reading = false;
    async function read() {
      if (document.hidden || reading) return;
      reading = true;
      try {
        const result = await postSheetAction("sheet.inbox", {
          history,
          ...(before ? { before } : {}),
        });
        if (live) {
          set(result);
          fail("");
        }
      } catch (e) {
        if (live) fail(errorMessage(e));
      } finally {
        reading = false;
      }
    }
    void read();
    const timer = setInterval(read, 5000);
    document.addEventListener("visibilitychange", read);
    window.addEventListener("focus", read);
    window.addEventListener("sheet-reviewed", read);
    return () => {
      live = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", read);
      window.removeEventListener("focus", read);
      window.removeEventListener("sheet-reviewed", read);
    };
  }, [before, history, refresh]);
  return (
    <section
      className="sheet-review review-inbox"
      aria-label="DM sheet activity"
    >
      <button
        type="button"
        className="review-toggle"
        aria-expanded={expanded}
        onClick={() => show(!expanded)}
      >
        <span aria-live="polite">
          Sheet changes{data ? " · " + data.pending + " to review" : ""}
        </span>
        <span>{expanded ? "Hide" : "View"}</span>
      </button>
      {data?.latest && !expanded && (
        <small aria-live="polite">
          Latest · {data.latest.name} · {data.latest.area} ·{" "}
          {data.latest.state === "automatic"
            ? "Cleared by Campaign Bot"
            : data.latest.state === "reviewed"
              ? "Reviewed by DM"
              : reasons[data.latest.reason]}{" "}
          · {new Date(data.latest.at).toLocaleString()}
        </small>
      )}
      {error && (
        <p role="alert">
          {error}{" "}
          <button type="button" onClick={() => reload((v) => v + 1)}>
            Retry
          </button>
        </p>
      )}
      {expanded && data && (
        <>
          <div className="review-actions">
            <button
              type="button"
              onClick={() => {
                turn([]);
                all(!history);
              }}
            >
              {history ? "Show pending" : "Show all activity"}
            </button>
            <small>
              {data.connected
                ? "Campaign Bot API enabled"
                : "Campaign Bot API off · manual review available"}
            </small>
          </div>
          {history && <strong>All player activity</strong>}
          {data.events.length ? (
            <ul>
              {data.events.map((item) => (
                <Activity key={item.id} item={item} open={open} />
              ))}
            </ul>
          ) : (
            <p>
              {before
                ? "No older entries."
                : history
                  ? "No activity yet."
                  : "No changes awaiting review."}
            </p>
          )}
          <div className="review-actions">
            {before && (
              <button type="button" onClick={() => turn(pages.slice(0, -1))}>
                Newer
              </button>
            )}
            {data.more && (
              <button
                type="button"
                onClick={() => turn([...pages, data.events.at(-1)!.id])}
              >
                Older
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
type Props = {
  sheet: CharacterSheet;
  noticeThrough?: number;
  direct?: boolean;
  onToggle?: (open: boolean) => void;
  dm: boolean;
  editing: boolean;
  disabled: boolean;
  save: (
    decision: Review,
    details: ReviewDetails,
  ) => Promise<boolean | undefined>;
};
export function ReviewPanel({
  sheet,
  dm,
  editing,
  disabled,
  save,
  noticeThrough,
  direct,
  onToggle,
}: Props) {
  const last = sheet.reviewMessage;
  const [open, show] = useState(!!direct);
  const [page, set] = useState<Inbox>();
  const [events, record] = useState<ReviewEvent[]>([]);
  const [error, fail] = useState("");
  const [busy, wait] = useState(false);
  const [feedback, write] = useState("");
  const [privateNote, note] = useState("");
  const [decision, choose] = useState<Review>("approved");
  useEffect(() => {
    if (direct && dm && !isDemoMode) void read();
  }, [direct, dm]);
  if (isDemoMode || (!dm && !last)) return null;
  const read = async (older = false) => {
    wait(true);
    fail("");
    try {
      const result = await postSheetAction("sheet.inbox", {
        characterId: sheet.characterId,
        ...(older ? { before: events.at(-1)!.id } : {}),
      });
      if (
        noticeThrough !== undefined &&
        (result.through !== noticeThrough || !result.pending)
      ) {
        set(undefined);
        record([]);
        fail(
          direct
            ? "The review changed. Reopen the decision to check the latest changes."
            : "The review changed. Refresh this notice before continuing.",
        );
        return;
      }
      if (
        result.sheetRevision !== sheet.revision ||
        (older && page?.through !== result.through)
      ) {
        set(undefined);
        record([]);
        fail(
          "Activity changed. Refresh the sheet and review the latest entries.",
        );
        return;
      }
      set(result);
      record(older ? [...events, ...result.events] : result.events);
    } catch (e) {
      set(undefined);
      fail(errorMessage(e));
    } finally {
      wait(false);
    }
  };
  const submit = async () => {
    if (!page || disabled || busy || error) return;
    const ok = await save(decision, {
      through: page.through,
      feedback: decision === "correction" ? feedback.trim() : "",
      privateNote: privateNote.trim(),
    });
    if (ok) window.dispatchEvent(new Event("sheet-reviewed"));
    else {
      set(undefined);
      fail("Review was not confirmed. Refresh before trying again.");
    }
  };
  return (
    <section className="sheet-review review-panel" aria-label="DM review">
      {last && (
        <>
          <strong>
            {last.decision === "correction"
              ? "DM requested a correction"
              : sheet.review === "approved"
                ? "Reviewed by DM"
                : "Previous DM review"}
          </strong>
          {last.feedback && <p>{last.feedback}</p>}
          {dm && last.privateNote && (
            <p>
              <b>DM only</b> · {last.privateNote}
            </p>
          )}
          {last.decision === "correction" && !dm && (
            <small>
              You can keep editing. The DM will see your saved changes.
            </small>
          )}
        </>
      )}
      {dm && !editing && (
        <>
          {!direct && (
            <button
              type="button"
              className="review-toggle"
              aria-expanded={open}
              onClick={() => {
                show(!open);
                onToggle?.(!open);
                if (!open) void read();
              }}
            >
              {open ? "Close review" : "Review changes"}
            </button>
          )}
          {open && (
            <>
              {error && <p role="alert">{error}</p>}
              <div className="review-actions">
                <strong>Saved sheet</strong>
                <button
                  type="button"
                  disabled={busy || disabled}
                  onClick={() => void read()}
                >
                  Refresh activity
                </button>
              </div>
              {busy && <p role="status">Checking changes…</p>}
              {page && (
                <>
                  {!!events.length && (
                    <p>
                      <strong>
                        {events.length} of {page.pending} outstanding changes
                      </strong>
                    </p>
                  )}
                  <ul>
                    {events.map((e) => (
                      <Activity key={e.id} item={e} />
                    ))}
                  </ul>
                  {!events.length && <p>No outstanding player changes.</p>}
                  {page.more && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void read(true)}
                    >
                      Show older changes
                    </button>
                  )}
                  <fieldset disabled={busy || disabled || page.more}>
                    <label>
                      Review action
                      <select
                        name="reviewDecision"
                        value={decision}
                        onChange={(e) => choose(e.target.value as Review)}
                      >
                        <option value="approved">Mark reviewed</option>
                        <option value="correction">Request correction</option>
                      </select>
                    </label>
                    {decision === "correction" && (
                      <label>
                        Message to player (required)
                        <textarea
                          name="reviewFeedback"
                          maxLength={500}
                          value={feedback}
                          onChange={(e) => write(e.target.value)}
                        />
                      </label>
                    )}
                    <label>
                      Private DM note
                      <textarea
                        name="reviewPrivate"
                        maxLength={1000}
                        value={privateNote}
                        onChange={(e) => note(e.target.value)}
                      />
                    </label>
                    <small>
                      These changes are already in effect. Players can keep
                      editing. Rule exceptions and training need separate
                      decisions.
                    </small>
                    <button
                      type="button"
                      disabled={decision === "correction" && !feedback.trim()}
                      onClick={() => void submit()}
                    >
                      {decision === "approved"
                        ? "Mark reviewed"
                        : "Request correction"}
                    </button>
                  </fieldset>
                  {page.more && (
                    <small>Read the remaining changes before deciding.</small>
                  )}
                </>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
