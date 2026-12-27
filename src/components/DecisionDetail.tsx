import { useState, useEffect, useRef } from "react";
import type { DmDecision } from "../../shared/decisions";
import type { CharacterSheet } from "../../shared/characterSheet";
import { assessCharacter } from "../../shared/characterRules";
import { readCharacterSheet } from "../google-sheets-api";
import { captureSession, checkCharacter } from "../app/services/campaign";
import { reviewSheet } from "../app/services/characterSheet";
import { errorMessage } from "../app/errors";
import { ReviewPanel } from "./SheetReview";
import { deferredViews } from "./deferredViews";

const Training = deferredViews(
  "training",
  () => import("./TrainingPanel"),
).view((m) => m.TrainingPanel);
type Props = {
  item:
    | Exclude<
        DmDecision,
        {
          kind:
            | "ruling"
            | "land"
            | "chat"
            | "scout"
            | "exploration"
            | "encounter"
            | "audience";
        }
      >
    | { kind: "record"; characterId: string };
  disabled: boolean;
  done: (message: string) => void;
};

export function DecisionDetail({ item, disabled, done }: Props) {
  const { characterId } = item;
  const [sheet, set] = useState<CharacterSheet>();
  const [error, fail] = useState("");
  const lock = useRef(false);
  const live = useRef(true);
  const [saving, wait] = useState(false);
  const [attempt, retry] = useState(0);
  const [message, tell] = useState("");
  const [reviewOpen, reviewing] = useState(false);
  function refresh(result = "") {
    set(undefined);
    fail("");
    tell(result);
    reviewing(false);
    retry((n) => n + 1);
  }
  useEffect(() => {
    const session = captureSession();
    let active = true;
    live.current = true;
    void readCharacterSheet(characterId, true)
      .then((record) => {
        if (active && session.current()) {
          checkCharacter(characterId, record);
          set(record);
        }
      })
      .catch((e) => {
        if (active && session.current())
          fail(errorMessage(e, "Could not check the saved character."));
      });
    return () => {
      active = false;
      live.current = false;
    };
  }, [characterId, attempt]);
  if (!sheet)
    return error ? (
      <p role="alert">
        {error}{" "}
        <button type="button" onClick={() => refresh()}>
          Check again
        </button>
      </p>
    ) : (
      <p role="status">Checking saved sheet…</p>
    );
  const issues = assessCharacter(
    sheet.fields,
    sheet.classes,
    sheet.exceptions,
  ).pending;
  const record = item.kind === "record";
  const review = item.kind === "review" || item.kind === "correction";
  const correction = sheet.reviewMessage?.decision === "correction";
  return (
    <div className="decision-detail">
      {message && (
        <p className="decision-saved" role="status">
          {message}
        </p>
      )}
      <p>
        {sheet.classes
          .map(
            (c) =>
              c.label +
              " " +
              (c.level ?? "—") +
              " · " +
              (c.xp === null
                ? "XP unrecorded"
                : c.xp.toLocaleString("en-US") + " XP"),
          )
          .join(" / ")}
      </p>
      {!!issues.length && (
        <div className="decision-issues">
          <strong>Book rules to check on the sheet</strong>
          <ul>
            {issues.map((i) => (
              <li key={i.id}>{i.message}</li>
            ))}
          </ul>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {item.kind === "correction" && (
        <p>
          The player can keep editing. Mark this reviewed if the correction is
          no longer needed.
        </p>
      )}
      {item.kind === "review" && correction && (
        <p>
          Compare the new changes with your last request before deciding whether
          it has been addressed.
        </p>
      )}
      {(review || record) && (
        <ReviewPanel
          sheet={sheet}
          dm
          direct={review}
          onToggle={reviewing}
          editing={false}
          disabled={
            saving ||
            disabled ||
            (item.kind === "correction" &&
              (!correction ||
                item.revision !== sheet.reviewMessage!.reviewedRevision + 1))
          }
          noticeThrough={item.kind === "review" ? item.through : undefined}
          save={async (decision, details) => {
            if (lock.current || disabled) return false;
            const session = captureSession();
            lock.current = true;
            wait(true);
            fail("");
            try {
              await reviewSheet(sheet, decision, details);
              session.check();
              if (live.current)
                (record ? refresh : done)(
                  (decision === "approved"
                    ? "Changes reviewed for "
                    : "Correction requested for ") +
                    sheet.name +
                    ".",
                );
              return true;
            } catch (e) {
              if (live.current && session.current())
                fail(
                  errorMessage(e, "Check the saved review before retrying."),
                );
              return false;
            } finally {
              lock.current = false;
              wait(false);
            }
          }}
        />
      )}
      {!review && (
        <div hidden={reviewOpen}>
          <Training
            sheet={sheet}
            dm
            disabled={disabled || saving || reviewOpen}
            focus={
              item.kind === "training"
                ? { kind: "course", id: item.courseId, pendingOnly: true }
                : undefined
            }
            reload={() => refresh()}
            saved={(kind) => {
              if (record) refresh("Saved changes for " + sheet.name + ".");
              else if (kind === "waive")
                refresh(
                  "Balance waived. The training request still needs a decision.",
                );
              else
                done(
                  (kind === "approve"
                    ? "Training approved for "
                    : "Training declined for ") +
                    sheet.name +
                    ".",
                );
            }}
          />
        </div>
      )}
    </div>
  );
}
