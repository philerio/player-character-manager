import { useEffect, useRef, useState } from "react";
import type { ShopVisit } from "../../shared/provisioner";
import type { CharacterSheet } from "../../shared/characterSheet";
import {
  numberText,
  progressRows,
  type ProgressBook,
} from "../../shared/progression";
import { postSheetAction, readCharacterSheet } from "../google-sheets-api";
import { errorMessage } from "../app/errors";
import { captureSession, checkCharacter } from "../app/services/campaign";

export function Trainer({
  visit,
  label,
  lock,
}: {
  visit: ShopVisit;
  label: string;
  lock: (value: boolean) => void;
}) {
  const { characterId, ...at } = visit;
  const [student, show] = useState<{
    sheet: CharacterSheet;
    book: ProgressBook;
  }>();
  const [attempt, reload] = useState(0);
  const [problem, fail] = useState("");
  const [sent, report] = useState("");
  const [busy, wait] = useState(false);
  const command = useRef<{ slot: number; id: string } | undefined>(undefined);
  const writing = useRef(false);
  useEffect(() => {
    let live = true;
    const access = captureSession();
    show(undefined);
    fail("");
    command.current = undefined;
    void Promise.all([
      readCharacterSheet(characterId, true),
      postSheetAction("progress.read", { characterId }),
    ])
      .then(([sheet, book]) => {
        if (!live) return;
        access.check();
        checkCharacter(characterId, sheet);
        checkCharacter(characterId, book);
        if (book.sheetRevision !== sheet.revision)
          throw Error("Experience changed. Refresh to see the latest levels.");
        show({ sheet, book });
      })
      .catch((error) => {
        if (live) fail(errorMessage(error));
      });
    return () => {
      live = false;
    };
  }, [characterId, attempt]);
  async function request(slot: number, profession: string) {
    if (!student || writing.current) return;
    const access = captureSession();
    writing.current = true;
    lock(true);
    wait(true);
    fail("");
    report("");
    if (command.current?.slot !== slot)
      command.current = { slot, id: crypto.randomUUID() };
    try {
      const book = await postSheetAction("progress.change", {
        characterId,
        commandId: command.current.id,
        expectedRevision: student.book.revision,
        sheetRevision: student.sheet.revision,
        change: { kind: "request", slot, trainer: { ...at, label } },
      });
      access.check();
      checkCharacter(characterId, book);
      if (book.sheetRevision !== student.sheet.revision)
        throw Error("Your sheet changed. Refresh to check training.");
      show({ ...student, book });
      command.current = undefined;
      report(
        profession + " training requested. Check Manage XP for the decision.",
      );
      window.dispatchEvent(new Event("pcm-decisions-changed"));
    } catch (error) {
      fail(errorMessage(error));
    } finally {
      writing.current = false;
      lock(false);
      wait(false);
    }
  }
  const active = student?.book.state.requests.some((r) => r.day);
  return (
    <section className="hospitality trainer">
      <h2>Level training</h2>
      <p>{label}</p>
      {sent && (
        <p role="status" className="service-receipt">
          {sent}
        </p>
      )}
      {problem ? (
        <p role="alert">
          {problem}{" "}
          <button disabled={busy} onClick={() => reload((n) => n + 1)}>
            Refresh training
          </button>
        </p>
      ) : (
        !student && <p role="status">Checking experience…</p>
      )}
      {student && (
        <>
          <p>
            The DM sets the fee and completion date. You stay available until
            approval.
          </p>
          {student.book.bills.some((b) => b.due > 0) && (
            <p>
              Pay outstanding training bills in Wallet before a new course can
              begin.
            </p>
          )}
          {progressRows(student.sheet, student.book.state).map((r) => (
            <section key={r.slot}>
              <h3>
                {r.label} · Level {r.level ?? "unknown"}
              </h3>
              {r.xp !== null && r.cap !== null && (
                <p>
                  {numberText(r.xp)} / {numberText(r.cap)} XP
                </p>
              )}
              {r.request ? (
                <p>
                  {r.request.day
                    ? "Training until " + r.request.day
                    : "Awaiting DM approval"}
                  {r.request.trainer && " · " + r.request.trainer}
                </p>
              ) : active ? (
                <p>Finish the current course first.</p>
              ) : r.eligible ? (
                <button
                  className="service-buy"
                  disabled={busy || !!problem}
                  onClick={() => void request(r.slot, r.label)}
                >
                  Request training · {r.label} level {r.level! + 1}
                </button>
              ) : (
                <p>
                  {r.prior
                    ? "An earlier profession cannot advance."
                    : r.mismatch || r.min === null || r.xp === null
                      ? "Check your class, level and starting XP in Character Sheet → Manage XP."
                      : r.cap === null
                        ? "No higher level is listed."
                        : r.restricted
                          ? "Ask the DM to review this class limit."
                          : numberText(r.cap - r.xp) + " more XP needed."}
                </p>
              )}
            </section>
          ))}
          {!student.sheet.classes.length && (
            <p>Add your class to the character sheet first.</p>
          )}
        </>
      )}
    </section>
  );
}
