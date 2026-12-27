import { useEffect, useState, useRef } from "react";
import { AdventureAwards } from "./AdventureAwards";
import {
  type AdventureConclusion,
  awardCoins,
  endingDate,
  type AdventureDesk,
  type AdventureTotals,
} from "../../shared/adventure";
import {
  civilDayMs,
  ordinalDay,
  type CalendarSnapshot,
} from "../../shared/worldClock";
import { loadWorldCalendar, postSheetAction } from "../google-sheets-api";
import { errorMessage } from "../app/errors";

export function AdventureFinish({
  adventure,
  cancel,
  done,
  lock,
  busy,
}: {
  adventure: AdventureDesk["active"][number];
  cancel: () => void;
  done: () => void;
  lock: (value: boolean) => void;
  busy: boolean;
}) {
  const { thread, characterId, title, name, openedMs } = adventure;
  const [context, setContext] = useState<{
    clock: CalendarSnapshot;
    revision: number;
    today: string;
  }>();
  const [error, fail] = useState("");
  const [review, setReview] = useState<{
    id: string;
    review: string;
    summary: AdventureConclusion;
  }>();
  const [totals, update] = useState<AdventureTotals>({
    date: "",
    ending: "",
    xp: 0,
    coins: { pp: 0, gp: 0, sp: 0, cp: 0 },
    treasure: "",
  });
  const sending = useRef(false);
  useEffect(() => {
    let live = true;
    Promise.all([
      loadWorldCalendar(),
      postSheetAction("chat.read", { thread, characterId }),
    ])
      .then(([clock, page]) => {
        if (!live) return;
        if ("unchanged" in page || page.kind === "end") {
          done();
          return;
        }
        const { today: t, calendar } = clock;
        const today = new Date(
          ordinalDay(calendar, t.year, t.month, t.day) * civilDayMs,
        )
          .toISOString()
          .slice(0, 10);
        update((v) => ({ ...v, date: today }));
        setContext({ clock, revision: page.revision, today });
      })
      .catch((e) => {
        if (live) fail(errorMessage(e));
      });
    return () => {
      live = false;
    };
  }, [thread, characterId]);
  const when =
    context && endingDate(context.clock.calendar, openedMs, totals.date);
  async function submit() {
    if (!context || !when || busy || sending.current) return;
    fail("");

    sending.current = true;
    lock(true);
    try {
      const request = {
        thread,
        characterId,
        expectedRevision: context.revision,
        totals,
      };
      if (!review) {
        const preview = await postSheetAction("adventure.preview", request);
        setReview({
          id: crypto.randomUUID(),
          review: preview.review,
          summary: preview.summary,
        });
        return;
      }
      await postSheetAction("adventure.finish", {
        ...request,
        commandId: review.id,
        review: review.review,
      });
      done();
    } catch (e) {
      fail(
        errorMessage(
          e,
          "Could not confirm the ending. Check the adventure before retrying.",
        ),
      );
    } finally {
      sending.current = false;
      lock(false);
    }
  }
  return (
    <form
      className="scene-layout adventure-end-confirm"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className="scene-scroll" key={review?.id ?? "edit"}>
        <h3>{title}</h3>
        <p>{name}</p>
        {!context ? (
          !error && <p>Loading adventure…</p>
        ) : (
          <>
            {review ? (
              <b>{when?.label}</b>
            ) : (
              <label>
                End date
                <input
                  type="date"
                  required
                  value={totals.date}
                  onChange={(e) => update({ ...totals, date: e.target.value })}
                />
              </label>
            )}
            <p className="ending-time">
              {when ? (
                <>
                  {!review && when.label + " · "}
                  {when.days === 0
                    ? "Same day"
                    : when.days +
                      " " +
                      (when.days === 1 ? "day" : "days") +
                      " elapsed"}
                  {totals.date > context.today
                    ? " · Orders unlock on this date."
                    : ""}
                </>
              ) : (
                "Choose the opening day or a later date."
              )}
            </p>
            {review ? (
              <div className="ending-review">
                {totals.ending.trim() && <p>{totals.ending}</p>}
                <AdventureAwards summary={review.summary} />
                <p>Each player chooses where their character returns.</p>
              </div>
            ) : (
              <>
                <label>
                  Ending (optional)
                  <textarea
                    value={totals.ending}
                    maxLength={1200}
                    rows={3}
                    onChange={(e) =>
                      update({ ...totals, ending: e.target.value })
                    }
                  />
                </label>
                <h4>Party awards</h4>
                <div className="ending-totals">
                  {(["xp", ...awardCoins] as const).map((k) => (
                    <label key={k}>
                      {k.toUpperCase()}
                      <input
                        type="number"
                        min={0}
                        max={999999999}
                        step={1}
                        inputMode="numeric"
                        placeholder="0"
                        value={(k === "xp" ? totals.xp : totals.coins[k]) || ""}
                        onChange={(e) => {
                          const n = Number(e.target.value);
                          update(
                            k === "xp"
                              ? { ...totals, xp: n }
                              : {
                                  ...totals,
                                  coins: { ...totals.coins, [k]: n },
                                },
                          );
                        }}
                      />
                    </label>
                  ))}
                </div>
                <label>
                  Other treasure
                  <textarea
                    rows={2}
                    maxLength={1200}
                    value={totals.treasure}
                    onChange={(e) =>
                      update({ ...totals, treasure: e.target.value })
                    }
                  />
                </label>
              </>
            )}
          </>
        )}
      </div>
      <footer>
        {error ? (
          <small role="alert">{error}</small>
        ) : (
          <small>
            Only XP is applied automatically. Everyone sees the totals.
          </small>
        )}
        <button
          type="button"
          className="secondary-action"
          disabled={busy}
          onClick={() => {
            if (review) {
              setReview(undefined);
              fail("");
            } else cancel();
          }}
        >
          {review ? "Edit" : "Cancel"}
        </button>
        <button className="scene-start" type="submit" disabled={busy || !when}>
          {busy ? "Saving…" : review ? "Confirm end" : "Review ending"}
        </button>
      </footer>
    </form>
  );
}
