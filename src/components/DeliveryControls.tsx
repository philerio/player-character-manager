import { useEffect, useRef, useState } from "react";
import {
  repeatLabel,
  type UpcomingEvent,
  type EventChange,
  type ScheduledContent,
} from "../../shared/eventTiming";
import { publishedText } from "../../shared/rulings";
import { Fee } from "./Rulings";
import { captureSession } from "../app/services/campaign";
import { errorMessage } from "../app/errors";
import { postSheetAction } from "../google-sheets-api";
import { useDeadline } from "../app/deadlines";
import { campaignNow } from "../app/campaignClock";
import {
  DeliveryPreview,
  TimingFields,
  timeFields,
  planTime,
} from "./EventTiming";

export function DeliveryControls({
  event,
  close,
}: {
  event: UpcomingEvent;
  close: (message?: string) => void;
}) {
  const [detail, show] = useState<UpcomingEvent>();
  const deliveryLabel = useDeadline();
  const [mode, choose] = useState<EventChange["operation"]>();
  const [content, revise] = useState<ScheduledContent>();
  const [review, check] = useState(false);
  const [problem, report] = useState("");
  const [form, edit] = useState(() =>
    timeFields({ ...event.timing, firstMs: event.dueMs }),
  );
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  const lock = useRef(false);
  useEffect(() => {
    let active = true;
    const session = captureSession();
    void postSheetAction("events.list", { id: event.id }).then(
      (d) => {
        if (!active || !session.current()) return;
        const record = d.events[0];
        if (!record || record.version !== event.version)
          fail("This delivery has changed. Return to Upcoming dates.");
        else show(record);
      },
      (e) => {
        if (active && session.current()) fail(errorMessage(e));
      },
    );
    return () => {
      active = false;
    };
  }, [event.id, event.version]);
  const timing = planTime(form);
  const valid = timing && timing.firstMs > campaignNow();
  const repeating = !!event.timing.repeat;
  async function confirm() {
    if (!detail || !mode || lock.current) return;
    const base = { id: detail.id, expectedVersion: detail.version };
    let change: EventChange;
    if (mode === "edit") {
      if (!content || !review) return;
      change = {
        ...base,
        operation: mode,
        content,
        commandId: crypto.randomUUID(),
      };
    } else if (mode === "reschedule") {
      if (!valid || !timing) return;
      change = { ...base, operation: mode, timing };
    } else change = { ...base, operation: mode };
    const session = captureSession();
    lock.current = true;
    wait(true);
    try {
      await postSheetAction("events.change", change);
      if (!session.current()) return;
      close(
        mode === "edit"
          ? "Event updated. Delivery dates are unchanged."
          : mode === "now"
            ? "Event sent."
            : mode === "cancel"
              ? "Future delivery canceled."
              : "Schedule updated.",
      );
      window.dispatchEvent(new Event("pcm-decisions-changed"));
    } catch (e) {
      if (session.current())
        report(errorMessage(e, "Check Upcoming dates before trying again."));
    } finally {
      lock.current = false;
      wait(false);
    }
  }
  return (
    <div className="date-controls">
      <button className="dm-text" disabled={busy} onClick={() => close()}>
        ‹ Upcoming dates
      </button>
      <h3>{event.title}</h3>
      <p>
        {deliveryLabel(event.dueMs)} · {repeatLabel(event.timing)}
      </p>
      {error ? (
        <p role="alert">{error}</p>
      ) : !detail ? (
        <p role="status">Checking schedule…</p>
      ) : (
        <>
          {detail.blocked && (
            <p role="alert">
              Delivery blocked. Check the DM, character and purse ownership.
              Cancel this schedule before replacing it.
            </p>
          )}
          {problem && <p role="alert">{problem}</p>}
          {mode === "edit" && content ? (
            <fieldset disabled={busy} className="date-focus scheduled-content">
              <legend>{review ? "Review delivery" : "Edit event"}</legend>
              <p>
                {repeating
                  ? "Applies to every remaining delivery. Past messages and bills stay as sent."
                  : "The delivery date stays the same."}
              </p>
              {review ? (
                <h4>{content.title}</h4>
              ) : (
                <label>
                  Title
                  <input
                    value={content.title}
                    maxLength={240}
                    onChange={(e) =>
                      revise({ ...content, title: e.target.value })
                    }
                  />
                </label>
              )}
              {content.outcomes.map((p, i) => {
                const update = (changes: Partial<typeof p>) =>
                  revise({
                    ...content,
                    outcomes: content.outcomes.map((o, j) =>
                      j === i ? { ...o, ...changes } : o,
                    ),
                  });
                return (
                  <div key={p.characterId}>
                    {content.outcomes.length > 1 && (
                      <strong>
                        {i
                          ? detail.preview?.others?.[i - 1]?.name
                          : "Primary recipient"}
                      </strong>
                    )}
                    {review ? (
                      <p className="date-outcome">
                        {publishedText(p.outcome, p.fee)}
                      </p>
                    ) : (
                      <>
                        <label>
                          {content.choices ? "Question" : "Outcome"}
                          <textarea
                            rows={4}
                            maxLength={4000}
                            value={p.outcome}
                            onChange={(e) =>
                              update({ outcome: e.target.value })
                            }
                          />
                        </label>
                        {!content.choices && (
                          <Fee
                            fee={p.fee}
                            characterId={p.characterId}
                            change={(fee) => update({ fee })}
                          />
                        )}
                      </>
                    )}
                  </div>
                );
              })}
              {content.choices &&
                (review ? (
                  <ol>
                    {content.choices.map((c) => (
                      <li key={c}>{c}</li>
                    ))}
                  </ol>
                ) : (
                  <>
                    {content.choices.map((v, i) => (
                      <div className="decision-tools" key={i}>
                        <label>
                          Choice {i + 1}
                          <input
                            maxLength={120}
                            value={v}
                            onChange={(e) =>
                              revise({
                                ...content,
                                choices: content.choices!.map((c, j) =>
                                  i === j ? e.target.value : c,
                                ),
                              })
                            }
                          />
                        </label>
                        {content.choices!.length > 2 && (
                          <button
                            className="dm-text"
                            aria-label={"Remove choice " + (i + 1)}
                            onClick={() =>
                              revise({
                                ...content,
                                choices: content.choices!.filter(
                                  (_, j) => j !== i,
                                ),
                              })
                            }
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    ))}
                    {content.choices.length < 6 && (
                      <button
                        className="dm-text"
                        onClick={() =>
                          revise({
                            ...content,
                            choices: [...content.choices!, ""],
                          })
                        }
                      >
                        + Choice
                      </button>
                    )}
                  </>
                ))}
              <div className="decision-tools">
                <button
                  className="secondary-action"
                  onClick={() => {
                    report("");
                    if (review) check(false);
                    else choose(undefined);
                  }}
                >
                  {review ? "Back to edit" : "Discard edits"}
                </button>
                <button
                  className="secondary-action"
                  onClick={() => {
                    report("");
                    if (review) return void confirm();
                    const choices = content.choices?.map((c) => c.trim());
                    if (
                      !content.title.trim() ||
                      content.outcomes.some(
                        (p) =>
                          !p.outcome.trim() ||
                          (p.fee &&
                            (!p.fee.payee ||
                              !Object.values(p.fee.coins).some(
                                (n) => Number.isSafeInteger(n) && n > 0,
                              ))),
                      )
                    )
                      return report(
                        "Check the title, messages and any payment amounts and recipients.",
                      );
                    if (
                      choices &&
                      (choices.includes("") ||
                        new Set(choices.map((c) => c.toLowerCase())).size !==
                          choices.length)
                    )
                      return report(
                        "Enter a different answer for each choice.",
                      );
                    revise({ ...content, choices });
                    check(true);
                  }}
                >
                  {busy ? "Saving…" : review ? "Save event" : "Review changes"}
                </button>
              </div>
            </fieldset>
          ) : (
            <>
              {detail.preview?.others?.length && (
                <strong>Primary recipient</strong>
              )}
              <p className="date-outcome">{detail.preview?.body}</p>
              {detail.preview?.others?.map((p, i) => (
                <div key={i}>
                  <strong>{p.name}</strong>
                  <p className="date-outcome">{p.body}</p>
                </div>
              ))}
              {detail.preview?.choices && (
                <ol>
                  {detail.preview.choices.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ol>
              )}
              {mode ? (
                <fieldset disabled={busy}>
                  {mode === "reschedule" ? (
                    <>
                      <p>
                        Replace future dates using the schedule’s saved time
                        zone. Earlier deliveries are unchanged.
                      </p>
                      <TimingFields value={form} change={edit} />
                      {valid && timing ? (
                        <DeliveryPreview timing={timing} fee={false} />
                      ) : (
                        <p role="alert">
                          Check the first delivery, interval and optional end
                          date.
                        </p>
                      )}
                    </>
                  ) : (
                    <p>
                      {mode === "now"
                        ? repeating
                          ? "Send the next occurrence now and keep the following dates?"
                          : "Send this event now?"
                        : repeating
                          ? "Cancel all remaining occurrences? Any bills already sent remain due."
                          : "Cancel this delivery?"}
                    </p>
                  )}
                  <div className="decision-tools">
                    <button
                      className="secondary-action"
                      onClick={() => choose(undefined)}
                    >
                      Go back
                    </button>
                    <button
                      className="secondary-action"
                      disabled={mode === "reschedule" && !valid}
                      onClick={() => void confirm()}
                    >
                      {busy
                        ? "Saving…"
                        : mode === "now"
                          ? "Confirm send"
                          : mode === "cancel"
                            ? "Confirm cancellation"
                            : "Save schedule"}
                    </button>
                  </div>
                </fieldset>
              ) : (
                <div className="decision-tools">
                  {!detail.blocked && (
                    <>
                      {detail.dueMs > campaignNow() ? (
                        <>
                          {detail.preview?.content && (
                            <button
                              className="secondary-action"
                              onClick={() => {
                                report("");
                                check(false);
                                revise(detail.preview!.content);
                                choose("edit");
                              }}
                            >
                              Edit content
                            </button>
                          )}
                          <button
                            className="secondary-action"
                            onClick={() => choose("reschedule")}
                          >
                            Change schedule
                          </button>
                        </>
                      ) : (
                        <p>
                          Delivery is due. You can change future dates once
                          delivery catches up.
                        </p>
                      )}
                      <button
                        className="secondary-action"
                        onClick={() => choose("now")}
                      >
                        Send now
                      </button>
                    </>
                  )}
                  <button className="dm-text" onClick={() => choose("cancel")}>
                    {repeating ? "Cancel series" : "Cancel delivery"}
                  </button>
                </div>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
