import { useContext, useState, useEffect, useRef } from "react";
import type { CharacterSheet } from "../../shared/characterSheet";
import {
  advance,
  explainedChange,
  numberText as fmt,
  progressRows,
  type ProgressBook,
  type ProgressChange,
  type Bill,
  type Course,
} from "../../shared/progression";
import { postSheetAction } from "../google-sheets-api";
import { captureSession, checkCharacter } from "../app/services/campaign";
import { errorMessage } from "../app/errors";
import { History } from "./ObligationDetails";
import { expenseId, expenseName } from "../../shared/progression";
import "./TrainingPanel.css";
import { useDeadline, CalendarContext } from "../app/deadlines";
import { calendarDay } from "../../shared/worldClock";
type Command = Exclude<ProgressChange, { kind: "complete" }>;
type Send = (change: Command) => Promise<boolean>;
type View = {
  sheet: CharacterSheet;
  dm: boolean;
  disabled: boolean;
  reload?: () => void;
  saved?: (kind: Command["kind"]) => void;
  focus?:
    | { kind: "xp" }
    | { kind: "course"; id: string; billId?: string; pendingOnly?: boolean };
};
type AmountCommand = Extract<Command, { amount: number }>;
export function TrainingPanel({
  sheet,
  dm,
  disabled,
  reload,
  focus,
  saved,
}: View) {
  const { characterId, sheetRevision } = {
    characterId: sheet.characterId,
    sheetRevision: sheet.revision,
  };
  const [book, set] = useState<ProgressBook>();
  const [error, fail] = useState("");
  const [busy, wait] = useState(true);
  const [generation, refresh] = useState(0);
  const token = useRef(0);
  const pending = useRef<{ id: string; key: string } | undefined>(undefined);
  const writing = useRef(false);
  useEffect(() => {
    const access = captureSession();
    const key = ++token.current;
    wait(true);
    fail("");
    void postSheetAction("progress.read", { characterId })
      .then((result) => {
        if (key !== token.current) return;
        access.check();
        checkCharacter(characterId, result);
        set(result);
      })
      .catch((e) => {
        if (key === token.current)
          fail(errorMessage(e, "Cannot read experience."));
      })
      .finally(() => {
        if (key === token.current) wait(false);
      });
    return () => {
      token.current++;
    };
  }, [characterId, generation]);
  const send: Send = async (change) => {
    if (
      writing.current ||
      busy ||
      disabled ||
      !book ||
      book.sheetRevision !== sheetRevision
    )
      return false;
    const access = captureSession(),
      epoch = token.current;
    const payload = {
      characterId,
      sheetRevision,
      expectedRevision: book.revision,
      change,
    };
    const key = JSON.stringify(payload);
    if (pending.current?.key !== key)
      pending.current = { key, id: crypto.randomUUID() };
    writing.current = true;
    wait(true);
    fail("");
    try {
      const result = await postSheetAction("progress.change", {
        ...payload,
        commandId: pending.current.id,
      });
      if (token.current !== epoch) return false;
      access.check();
      checkCharacter(characterId, result);
      pending.current = undefined;
      set(result);
      if (dm) window.dispatchEvent(new Event("pcm-decisions-changed"));
      if (saved) saved(change.kind);
      else reload?.();
      return true;
    } catch (e) {
      if (token.current === epoch)
        fail(errorMessage(e, "Refresh and check the record before retrying."));
      return false;
    } finally {
      writing.current = false;
      if (token.current === epoch) wait(false);
    }
  };
  return (
    <div className="xp-tools">
      {error && <p role="alert">{error}</p>}
      {busy && !book && <p role="status">Checking experience…</p>}
      {book && book.sheetRevision === sheetRevision && (
        <fieldset disabled={busy || disabled}>
          <ProgressControls
            key={book.revision + "-" + generation}
            focus={focus}
            sheet={sheet}
            book={book}
            dm={dm}
            send={send}
          />
        </fieldset>
      )}
      {book && book.sheetRevision !== sheetRevision && (
        <p role="status">
          The sheet changed. Check the saved level before continuing.
        </p>
      )}
      {!focus && (
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            refresh((n) => n + 1);
            reload?.();
          }}
        >
          Refresh XP and bills
        </button>
      )}
    </div>
  );
}
function ProgressControls({
  focus,
  sheet,
  dm,
  send,
  book,
}: {
  sheet: CharacterSheet;
  dm: boolean;
  send: Send;
  book: ProgressBook;
  focus?: View["focus"];
}) {
  const [editor, choose] = useState<AmountCommand>();
  const [permit, ask] = useState<number>();
  const [permissionReason, explain] = useState("");
  const rows = progressRows(sheet, book.state);
  const active = book.state.requests.find((r) => r.day);
  const deadline = useDeadline();
  const end = book.trainingDueAt
    ? deadline(Date.parse(book.trainingDueAt))
    : active?.day;
  const due = book.bills.filter((b) => b.due > 0);
  const missing = rows.filter(
    (r) => !r.prior && (r.min === null || r.xp === null),
  );
  if (focus?.kind === "course") {
    const row = rows.find((r) => r.request?.id === focus.id);
    const bill =
      dm && focus.billId
        ? book.bills.find((b) => b.id === focus.billId && b.course === focus.id)
        : undefined;
    const blocked = !!active || !!due.length || !row?.eligible;
    if (focus.pendingOnly && (!row?.request || row.request.day))
      return (
        <p role="status">
          This training request is no longer pending. Return to the queue for
          the latest decisions.
        </p>
      );
    return (
      <>
        {dm && row?.request && !row.request.day && (
          <p className="training-status">
            {row.xp === null ? "XP unknown" : fmt(row.xp) + " XP"} ·{" "}
            {row.eligible ? "Eligible" : "Not eligible"}
            {active && " · Training due " + end}
            {" · Unpaid training fees " +
              fmt(due.reduce((n, b) => n + b.due, 0)) +
              " gp"}
          </p>
        )}
        {dm && blocked && row?.request && !row.request.day && (
          <p>
            Approval requires an eligible class, no active training and no
            unpaid training balance.
          </p>
        )}
        {row?.request && (
          <CourseControls
            {...{ sheet, book, dm, send, blocked }}
            course={row.request}
          />
        )}
        {dm &&
          focus.pendingOnly &&
          due.map((b) => (
            <TrainingBill
              key={b.id}
              bill={b}
              dm={dm}
              send={send}
              characterId={sheet.characterId}
            />
          ))}
        {bill && (
          <TrainingBill
            {...{ bill, dm, send }}
            characterId={sheet.characterId}
          />
        )}
        {!row && !bill && (
          <p>Training changed. Refresh this notice to see the outcome.</p>
        )}
      </>
    );
  }
  if (focus?.kind === "xp") {
    const capped = rows.filter((r) => r.capped && !r.prior);
    return (
      <>
        {capped.length ? (
          capped.map((r) => (
            <div className="xp-line" key={r.slot}>
              <strong>
                {r.label} · Level {r.level} · {fmt(r.xp!)} XP
              </strong>
              {r.request ? (
                <span>
                  {r.request.day
                    ? "Training in progress"
                    : "Awaiting DM approval"}
                </span>
              ) : !r.eligible ? (
                <span>Review eligibility on the character sheet.</span>
              ) : active ? (
                <span>
                  Finish the current course before requesting another.
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => void send({ kind: "request", slot: r.slot })}
                >
                  Request training{capped.length > 1 ? " · " + r.label : ""}
                </button>
              )}
            </div>
          ))
        ) : (
          <p>No class currently needs training.</p>
        )}
      </>
    );
  }
  return (
    <>
      {book.history[0] && (
        <p className="xp-latest" role="status">
          {book.history[0].message}
        </p>
      )}
      {active && (
        <p>
          <strong>In training. Completion due {end}.</strong> Unavailable for
          play. XP and level changes resume after completion or cancellation.
        </p>
      )}
      {!!due.length && (
        <p>
          <b>{fmt(due.reduce((n, b) => n + b.due, 0))} gp outstanding.</b>{" "}
          Before another course can start, pay in Wallet under Payment requests
          &amp; obligations or have the DM cancel the balance.
        </p>
      )}
      {rows.map((r) => (
        <div className="xp-class" key={r.slot}>
          <div className="xp-line">
            <strong>
              {r.label} · Level {r.level ?? "unknown"}
            </strong>
            <b>{r.xp === null ? "XP unknown" : fmt(r.xp) + " XP"}</b>
          </div>
          {r.min === null ? (
            <p>
              Confirm the class and level in Edit Sheet to use a printed
              progression.
            </p>
          ) : (
            <>
              {r.xp !== null && r.cap !== null && (
                <progress
                  aria-label={r.label + " XP progress"}
                  max={r.cap - r.min}
                  value={Math.max(0, Math.min(r.cap, r.xp) - r.min)}
                />
              )}
              <p>
                Minimum {fmt(r.min)} XP
                {r.cap !== null
                  ? " · Next level " + fmt(r.cap) + " XP"
                  : " · Final level"}
              </p>
              {r.prior && (
                <p>
                  Earlier profession. Only the current class receives awards.
                </p>
              )}
              {r.restricted && (
                <div>
                  {r.problem?.message} This share of XP will be lost.{" "}
                  {dm &&
                    !r.prior &&
                    (permit === r.slot ? (
                      <div className="xp-form">
                        <p>
                          Allow {r.label} level {r.level! + 1} for {sheet.name}?
                          This permits advancement without granting the level or
                          starting training.
                        </p>
                        <DmReason value={permissionReason} onChange={explain} />
                        <button type="button" onClick={() => ask(undefined)}>
                          Back
                        </button>
                        <button
                          type="button"
                          disabled={!permissionReason.trim()}
                          onClick={() =>
                            void send({
                              kind: "permit",
                              slot: r.slot,
                              dmReason: permissionReason.trim(),
                            })
                          }
                        >
                          Confirm exception
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          ask(r.slot);
                          explain("");
                        }}
                      >
                        Allow next level
                      </button>
                    ))}
                </div>
              )}
              {r.mismatch && (
                <p role="alert">
                  {r.locked
                    ? "Training cap retained. Restore level " +
                      r.locked +
                      " before training."
                    : "XP is below this level’s minimum. Check the level against the paper sheet."}
                </p>
              )}
              {r.capped && !r.mismatch && (
                <p>
                  <strong>XP cap reached.</strong> Extra {r.label} XP is lost
                  until training is complete.
                </p>
              )}
              <div className="xp-line">
                {r.xp === null ? (
                  <button
                    type="button"
                    disabled={!!active}
                    onClick={() =>
                      choose({ kind: "start", amount: r.min!, slot: r.slot })
                    }
                  >
                    Set starting XP
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={!!active || r.xp === 0}
                      onClick={() =>
                        choose({ kind: "remove", amount: 0, slot: r.slot })
                      }
                    >
                      Remove XP
                    </button>
                    <button
                      type="button"
                      disabled={!!active}
                      onClick={() =>
                        choose({
                          kind: "adjust",
                          amount: r.level!,
                          slot: r.slot,
                        })
                      }
                    >
                      Adjust level
                    </button>
                    {r.eligible && !r.request && (
                      <button
                        className="magic-primary"
                        type="button"
                        disabled={!!active}
                        onClick={() =>
                          void send({ kind: "request", slot: r.slot })
                        }
                      >
                        Request training
                      </button>
                    )}
                  </>
                )}
              </div>
              {editor && "slot" in editor && editor.slot === r.slot && (
                <XpEditor
                  key={editor.kind}
                  dm={dm}
                  {...{ sheet, book, send, editor }}
                  close={() => choose(undefined)}
                />
              )}
              {r.request && (
                <CourseControls
                  sheet={sheet}
                  course={r.request}
                  book={book}
                  dm={dm}
                  send={send}
                  blocked={!!active || !!due.length || !r.eligible}
                />
              )}
            </>
          )}
        </div>
      ))}
      {!active && missing.length > 0 && (
        <p>
          Check the class and starting XP for{" "}
          {missing.map((m) => m.label).join(", ")} before adding XP.
        </p>
      )}
      <button
        type="button"
        className="magic-primary"
        disabled={!!active || !!missing.length}
        onClick={() => choose({ kind: "award", amount: 0 })}
      >
        Add XP
      </button>
      {editor?.kind === "award" && (
        <XpEditor
          dm={dm}
          {...{ sheet, book, send, editor }}
          close={() => choose(undefined)}
        />
      )}
      {book.bills.map((b) => (
        <TrainingBill
          key={b.id + "-" + b.revision}
          bill={b}
          characterId={sheet.characterId}
          dm={dm}
          send={send}
        />
      ))}
      {book.history.length > 0 && (
        <details>
          <summary>Recent changes</summary>
          <ol>
            {book.history.map((h, i) => (
              <li key={i}>
                {h.message}
                {dm && h.dmReason && <small>DM only · {h.dmReason}</small>}
                <small>
                  {h.actor === "dm"
                    ? "DM"
                    : h.actor === "scheduler"
                      ? "Server"
                      : "Player"}{" "}
                  · {new Date(h.at).toLocaleString()}
                </small>
              </li>
            ))}
          </ol>
        </details>
      )}
    </>
  );
}
function DmReason({
  value,
  onChange,
}: {
  value: string;
  onChange: (reason: string) => void;
}) {
  return (
    <label>
      Private DM reason
      <input
        maxLength={300}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}
function XpEditor({
  dm,
  sheet,
  book,
  send,
  editor,
  close,
}: {
  sheet: CharacterSheet;
  book: ProgressBook;
  send: Send;
  editor: AmountCommand;
  dm: boolean;
  close: () => void;
}) {
  const [raw, set] = useState(editor.amount ? String(editor.amount) : "");
  const [reason, explain] = useState("");
  const change = { ...editor, amount: Number(raw) };
  const title = {
    start: "Starting XP",
    award: "XP earned",
    remove: "XP to remove",
    adjust: "Corrected level",
  }[editor.kind];
  let preview = "",
    error = "";
  if (raw)
    try {
      const result = advance(
        sheet,
        book.state,
        change,
        { id: "preview", role: dm ? "dm" : "player" },
        "preview",
      );
      preview = result.message;
      if (
        editor.kind === "adjust" &&
        progressRows({ ...sheet, classes: result.classes }, result.state).some(
          (r) => r.mismatch,
        )
      )
        preview +=
          " The recorded level and XP will disagree. Existing training caps remain.";
    } catch (e) {
      error = errorMessage(e, "Check the amount.");
    }
  return (
    <div className="xp-form">
      <label>
        {title}
        <input
          type="number"
          step="1"
          min={editor.kind === "start" ? 0 : 1}
          value={raw}
          onChange={(e) => set(e.target.value)}
        />
      </label>
      {editor.kind === "start" && (
        <small>
          Copy the current total from paper. Once XP is saved, use Adjust level
          for corrections. Check the class list first.
        </small>
      )}
      {editor.kind === "adjust" && (
        <small>
          For corrections only. This keeps XP and issues no training bill.
        </small>
      )}
      <p aria-live="polite">{error || preview}</p>
      {dm && <DmReason value={reason} onChange={explain} />}
      <div className="xp-line">
        <button type="button" onClick={close}>
          Back
        </button>
        <button
          type="button"
          className="magic-primary"
          disabled={!preview || (dm && !reason.trim())}
          onClick={() =>
            void send(
              dm && explainedChange(change.kind)
                ? { ...change, dmReason: reason.trim() }
                : change,
            )
          }
        >
          Confirm {editor.kind === "adjust" ? "level" : "XP"}
        </button>
      </div>
    </div>
  );
}
function CourseControls({
  sheet,
  course,
  book,
  dm,
  send,
  blocked,
}: {
  sheet: CharacterSheet;
  course: Course;
  book: ProgressBook;
  dm: boolean;
  send: Send;
  blocked: boolean;
}) {
  const [mode, set] = useState<"view" | "cancel" | "approve" | "decline">(
    "view",
  );
  const [day, date] = useState(""),
    [fee, price] = useState(""),
    [payee, party] = useState(""),
    [reason, note] = useState("");
  const calendar = useContext(CalendarContext);
  const gameDay = calendar && calendarDay(calendar, day)?.label;
  const { slot, id, level } = course;
  const label = sheet.classes[slot - 1].label;
  const bill = book.bills.find((b) => b.course === id);
  if (course.day)
    return mode === "cancel" ? (
      <div className="xp-form" role="alert">
        <b>
          Cancel {sheet.name}’s training for {label} level {level + 1}?
        </b>
        <p>
          {bill?.paid
            ? fmt(bill.paid) + " gp already paid is nonrefundable."
            : "Nothing has been paid. Training payments are nonrefundable."}{" "}
          {bill?.due
            ? "You will still owe " +
              fmt(bill.due) +
              " gp. Another course cannot start until payment or a DM waiver."
            : bill?.waived
              ? "The canceled bill stays canceled."
              : "Nothing remains due."}
        </p>
        <p>
          {sheet.name} stays at level {level} with the same XP. No more {label}{" "}
          XP until training is completed.
        </p>
        {dm && <DmReason value={reason} onChange={note} />}
        <div className="xp-line">
          <button type="button" onClick={() => set("view")}>
            Keep training
          </button>
          <button
            type="button"
            disabled={dm && !reason.trim()}
            onClick={() =>
              void send({
                kind: "cancel",
                ...(dm ? { dmReason: reason.trim() } : {}),
                id,
                billRevision: bill?.revision ?? 0,
              })
            }
          >
            Confirm cancellation
          </button>
        </div>
      </div>
    ) : (
      <button type="button" onClick={() => set("cancel")}>
        Cancel training
      </button>
    );
  return (
    <div className="xp-form">
      <b>
        Awaiting DM approval · {label} {level} → {level + 1}
      </b>
      {course.trainer && <span>{course.trainer}</span>}
      {dm && mode === "view" && (
        <div className="xp-line">
          <button
            type="button"
            disabled={blocked}
            onClick={() => set("approve")}
          >
            Review training
          </button>
          <button type="button" onClick={() => set("decline")}>
            Decline
          </button>
        </div>
      )}
      {mode === "approve" && (
        <>
          <label>
            Completion day ({book.zone})
            <input
              type="date"
              value={day}
              min={book.today}
              onChange={(e) => date(e.target.value)}
            />
            {gameDay && (
              <small>
                {gameDay} ·{" "}
                {day === book.today ? "Next server check" : "Midnight ET"}
              </small>
            )}
          </label>
          <label>
            Training fee (gp)
            <input
              type="number"
              step="1"
              min="0"
              value={fee}
              onChange={(e) => price(e.target.value)}
            />
          </label>
          {Number(fee) > 0 && (
            <label>
              Payment destination
              <select value={payee} onChange={(e) => party(e.target.value)}>
                <option value="">Choose where fees go</option>
                <option value={expenseId}>{expenseName}</option>
                <optgroup label="Character purses">
                  {book.payees.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} · {p.id.slice(-6)}
                    </option>
                  ))}
                </optgroup>
              </select>
            </label>
          )}
          {Number(fee) > 0 && (
            <small>
              {!book.purse ? "Open the student’s wallet first. " : ""}For a PC
              trainer, open their wallet once and refresh this list. Remove from
              play deducts payments without crediting anyone.
            </small>
          )}
          {day && fee && (
            <p className="training-preview" aria-live="polite">
              <strong>
                {sheet.name} · {label} {level} → {level + 1}
              </strong>
              <br />
              Completion {day} ({book.zone}) ·{" "}
              {Number(fee) === 0
                ? "Free training"
                : fmt(Number(fee)) +
                  " gp · " +
                  (payee === expenseId
                    ? expenseName
                    : book.payees.find((p) => p.id === payee)?.name ||
                      "Select destination")}
            </p>
          )}
          <small>
            Training begins immediately. Payment is separate. Today completes on
            the next server check.
          </small>
          <button
            type="button"
            className="magic-primary"
            disabled={
              blocked ||
              !day ||
              day < book.today ||
              !fee ||
              !Number.isSafeInteger(Number(fee)) ||
              Number(fee) < 0 ||
              (Number(fee) > 0 && (!payee || !book.purse))
            }
            onClick={() =>
              void send({
                kind: "approve",
                id,
                day,
                fee: Number(fee),
                payee: Number(fee) ? payee : "",
              })
            }
          >
            {Number(fee) === 0 && fee
              ? "Approve free training"
              : "Approve and send bill"}
          </button>
        </>
      )}
      {mode === "decline" && (
        <>
          <label>
            Reason
            <input
              value={reason}
              maxLength={300}
              onChange={(e) => note(e.target.value)}
            />
          </label>
          <button
            type="button"
            disabled={!reason.trim()}
            onClick={() => void send({ kind: "decline", id, reason })}
          >
            Confirm decline
          </button>
        </>
      )}
      {mode !== "view" && (
        <button type="button" onClick={() => set("view")}>
          Back
        </button>
      )}
    </div>
  );
}
function TrainingBill({
  bill,
  dm,
  send,
  characterId,
}: {
  bill: Bill;
  dm: boolean;
  send: Send;
  characterId: string;
}) {
  const [confirm, set] = useState(false),
    [reason, note] = useState("");
  return (
    <div className="xp-class">
      <strong>
        {bill.description} · {bill.party}
      </strong>
      <p>
        Fee {fmt(bill.fee)} gp · Paid {fmt(bill.paid)} gp · Due {fmt(bill.due)}{" "}
        gp {bill.waived ? " · Waived " + fmt(bill.waived) + " gp" : ""}
      </p>
      {bill.scheduled && <p>Payment scheduled for {bill.scheduled} UTC.</p>}
      <History
        id={bill.id}
        requests={{
          history: (obligationId, page) =>
            postSheetAction("finance.obligations", {
              characterId,
              obligationId,
              page,
            }),
        }}
      />
      {!!bill.due &&
        dm &&
        (confirm ? (
          <div className="xp-form">
            <p>
              Waive {fmt(bill.due)} gp? Training and previous payments stay
              unchanged.
            </p>
            <label>
              Reason
              <input
                placeholder="Task for trainer"
                value={reason}
                maxLength={300}
                onChange={(e) => note(e.target.value)}
              />
            </label>
            <button type="button" onClick={() => set(false)}>
              Keep bill
            </button>
            <button
              type="button"
              disabled={!reason.trim()}
              onClick={() =>
                void send({
                  kind: "waive",
                  id: bill.id,
                  billRevision: bill.revision,
                  reason,
                })
              }
            >
              Confirm waiver
            </button>
          </div>
        ) : (
          <button type="button" onClick={() => set(true)}>
            Cancel training bill
          </button>
        ))}
    </div>
  );
}
