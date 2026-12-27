import { useState } from "react";
import { useDeadline } from "../app/deadlines";
import {
  categories,
  canEnd,
  canSet,
  effectText,
  phase,
  targets,
  targetLabel,
  changeCondition,
  type Adjustment,
  type Condition,
  type ConditionBook,
  type ConditionChange,
  type EffectInput,
  type Target,
} from "../../shared/conditions";
import "./ConditionPanel.css";

type Save = (change: ConditionChange) => Promise<boolean>;
type Props = {
  book: ConditionBook;
  dm: boolean;
  save: Save;
  refresh: () => Promise<boolean>;
  disabled: boolean;
};
export function ConditionPanel({ book, dm, save, disabled, refresh }: Props) {
  const local = useDeadline();
  const [open, show] = useState(false);
  const [confirm, ask] = useState("");
  const [message, tell] = useState("");
  const current = book.entries
    .filter((c) => ["Active", "Scheduled"].includes(phase(c, book.now)))
    .sort((a, b) => a.start - b.start);
  const closed = book.entries
    .filter((c) => !current.includes(c))
    .sort((a, b) => (b.ended ?? b.until ?? 0) - (a.ended ?? a.until ?? 0));
  function entry(c: Condition) {
    const state = phase(c, book.now);
    const live = state === "Active" || state === "Scheduled";
    const end =
      state === "Scheduled" ? "Cancel scheduled condition" : "End condition";
    return (
      <div className="condition-entry" key={c.id}>
        <div className="condition-row">
          <strong>{c.name}</strong>
          <span>
            {state} · {c.category}
          </span>
        </div>
        <p>
          {c.source} · Recorded by {c.by === "dm" ? "DM" : "player"}
        </p>
        {c.scope && (
          <p>
            <b>Only {c.scope}.</b> Apply manually when relevant.
          </p>
        )}
        {c.adjustments.length > 0 && (
          <p>{c.adjustments.map(effectText).join(" · ")}</p>
        )}
        {c.blocks && <p>Blocks map adventures while active.</p>}
        {c.notes && <p>{c.notes}</p>}
        {dm && c.privateNote && (
          <p>
            <b>DM only</b> · {c.privateNote}
          </p>
        )}
        <small>
          {state === "Canceled" ? "Scheduled for " : "From "}
          {local(c.start)}
          {c.ended !== null
            ? " · " +
              state +
              " by " +
              (c.endedBy === "dm" ? "DM" : "player") +
              " " +
              local(c.ended)
            : c.until !== null
              ? " · Until " + local(c.until)
              : " · Until ended manually"}
        </small>
        {live &&
          (canEnd(c, dm) ? (
            confirm === c.id ? (
              <div role="group" aria-label="Confirm ending">
                <p>
                  {end} for {c.name}? The saved sheet stays intact.
                </p>
                <button type="button" onClick={() => ask("")}>
                  Keep condition
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    if (await save({ kind: "end", id: c.id })) {
                      ask("");
                      tell(
                        c.name +
                          (state === "Scheduled" ? " canceled." : " ended."),
                      );
                    }
                  }}
                >
                  Confirm {state === "Scheduled" ? "cancellation" : "end"}
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  ask(c.id);
                  tell("");
                }}
              >
                {end}
              </button>
            )
          ) : (
            <small>Only the DM can end this condition.</small>
          ))}
      </div>
    );
  }
  return (
    <fieldset className="conditions-panel" disabled={disabled}>
      <div className="condition-row">
        {!open && (
          <button
            className="magic-primary"
            type="button"
            onClick={() => {
              tell("");
              show(true);
              ask("");
            }}
          >
            Add condition
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            tell("");
            void refresh();
          }}
        >
          Refresh conditions
        </button>
      </div>
      {message && <p role="status">{message}</p>}
      {open && (
        <Editor
          book={book}
          dm={dm}
          save={async (change) => {
            const ok = await save(change);
            if (ok) {
              show(false);
              tell("Condition saved.");
            }
            return ok;
          }}
          close={() => show(false)}
        />
      )}
      {!current.length && !open && <p>No active or scheduled conditions.</p>}
      {current.map(entry)}
      {!!closed.length && (
        <details>
          <summary>Recent history · {closed.length}</summary>
          {closed.map(entry)}
        </details>
      )}
      <small>
        Times follow the Eastern campaign clock. Durations use elapsed time.
      </small>
    </fieldset>
  );
}
const empty: EffectInput = {
  name: "",
  category: "Injury",
  source: "",
  notes: "",
  blocks: false,
  combine: false,
  adjustments: [],
  scope: "",
  delay: 0,
  duration: null,
};
function Editor({
  book,
  dm,
  save,
  close,
}: {
  book: ConditionBook;
  dm: boolean;
  save: Save;
  close: () => void;
}) {
  const [draft, set] = useState(empty);
  const [reviewed, review] = useState(book.revision);
  const changed = reviewed !== book.revision;
  const [dur, setDur] = useState(""),
    [unit, units] = useState(1);
  const [delay, later] = useState("");
  const change = {
    ...draft,
    kind: "add" as const,
    delay: Number(delay),
    duration: dur === "" ? null : Number(dur) * unit,
  };
  const update = (p: Partial<EffectInput>) => set({ ...draft, ...p });
  function edit(i: number, adjustment: Partial<Adjustment>) {
    update({
      adjustments: draft.adjustments.map((a, j) =>
        i !== j ? a : { ...a, ...adjustment },
      ),
    });
  }
  let error = "";
  try {
    changeCondition(
      book.entries,
      change,
      dm ? "dm" : "player",
      "preview",
      book.now,
    );
  } catch (e) {
    error = e instanceof Error ? e.message : "Check the values.";
  }
  const latest = targets.find((t) =>
    draft.adjustments.every((a) => a.target !== t),
  );
  return (
    <div className="condition-form">
      <div className="condition-grid">
        <label>
          Condition name
          <input
            name="effectName"
            value={draft.name}
            maxLength={80}
            placeholder="Sprained wrist"
            onChange={(e) => update({ name: e.target.value })}
          />
        </label>
        <label>
          Category
          <select
            name="effectCategory"
            value={draft.category}
            onChange={(e) =>
              update({ category: e.target.value as EffectInput["category"] })
            }
          >
            {categories.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
      </div>
      <label>
        Source (visible to player)
        <input
          name="effectSource"
          placeholder="Fall, spell, item or DM ruling"
          value={draft.source}
          maxLength={120}
          onChange={(e) => update({ source: e.target.value })}
        />
      </label>
      <label>
        Public notes (optional)
        <textarea
          name="effectNotes"
          maxLength={500}
          value={draft.notes}
          placeholder="Ends after treatment, next rest or another event"
          onChange={(e) => update({ notes: e.target.value })}
        />
      </label>
      <div className="condition-grid">
        <label>
          Start in minutes
          <input
            type="number"
            name="effectDelay"
            min={0}
            step={1}
            placeholder="Now"
            value={delay}
            onChange={(e) => later(e.target.value)}
          />
        </label>
        <label>
          Duration
          <input
            type="number"
            name="effectDuration"
            min={1}
            step={1}
            placeholder="Until ended"
            value={dur}
            onChange={(e) => setDur(e.target.value)}
          />
        </label>
        {dur && (
          <label>
            Time unit
            <select
              name="effectUnit"
              value={unit}
              onChange={(e) => units(Number(e.target.value))}
            >
              <option value={1}>Minutes</option>
              <option value={60}>Hours</option>
              <option value={1440}>Days</option>
            </select>
          </label>
        )}
      </div>
      <small>
        Timers use real time. Leave duration blank to end by hand, including
        effects measured in combat rounds.
      </small>
      <label>
        Applies only when (optional)
        <input
          name="effectScope"
          maxLength={160}
          placeholder="For example, fighting undead"
          value={draft.scope}
          onChange={(e) => update({ scope: e.target.value })}
        />
      </label>
      {draft.scope.trim() && (
        <p>This reminder will not change automatic totals.</p>
      )}
      <strong>Adjustments (optional)</strong>
      {draft.adjustments.map((a, i) => (
        <div className="effect-edit" key={i}>
          <label>
            Statistic
            <select
              name={"effectTarget" + i}
              value={a.target}
              onChange={(e) => {
                const target = e.target.value as Target;
                edit(i, { target, mode: canSet(target) ? a.mode : "add" });
              }}
            >
              {targets.map((t) => (
                <option key={t} value={t}>
                  {targetLabel(t)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Change
            <select
              name={"effectMode" + i}
              value={a.mode}
              onChange={(e) =>
                edit(i, { mode: e.target.value as "add" | "set" })
              }
            >
              <option value="add">Adjust by</option>
              {canSet(a.target) && <option value="set">Set to</option>}
            </select>
          </label>
          <label>
            Value
            <input
              type="number"
              step={1}
              name={"effectValue" + i}
              value={Number.isNaN(a.value) ? "" : a.value}
              onChange={(e) => edit(i, { value: e.target.valueAsNumber })}
            />
          </label>
          <button
            type="button"
            onClick={() =>
              update({
                adjustments: draft.adjustments.filter((_, j) => i !== j),
              })
            }
          >
            Remove
          </button>
        </div>
      ))}
      {latest && (
        <button
          type="button"
          onClick={() =>
            update({
              adjustments: [
                ...draft.adjustments,
                { target: latest, mode: "add", value: 1 },
              ],
            })
          }
        >
          Add adjustment
        </button>
      )}
      {!!draft.adjustments.length && (
        <>
          <small>
            Lower AC improves protection. Positive attack and save bonuses
            improve rolls. Enter only changes missing from the paper values.
          </small>
          {!draft.scope.trim() && (
            <label className="condition-check">
              <input
                type="checkbox"
                checked={draft.combine}
                onChange={(e) => update({ combine: e.target.checked })}
              />
              Combine overlapping adjustments
            </label>
          )}
        </>
      )}
      {dm && (
        <>
          <label className="condition-check">
            <input
              type="checkbox"
              name="effectBlock"
              checked={draft.blocks}
              onChange={(e) => update({ blocks: e.target.checked })}
            />
            Block map adventures while active
          </label>
          <label>
            DM ruling (private)
            <textarea
              name="effectPrivate"
              maxLength={500}
              value={draft.privateNote ?? ""}
              onChange={(e) => update({ privateNote: e.target.value })}
            />
          </label>
        </>
      )}
      {error && draft.name.trim() && draft.source.trim() && (
        <p role="alert">{error}</p>
      )}
      {changed && (
        <div>
          <p role="alert">
            Conditions changed. Check the entries below for a duplicate or a
            conflict before continuing.
          </p>
          <button
            type="button"
            onClick={() => {
              update({ combine: false });
              review(book.revision);
            }}
          >
            I reviewed the changes
          </button>
        </div>
      )}
      <div className="condition-row">
        <button type="button" onClick={close}>
          Cancel
        </button>
        <button
          type="button"
          className="magic-primary"
          disabled={changed || !!error}
          onClick={() => void save(change)}
        >
          {change.delay > 0 ? "Schedule condition" : "Apply condition"}
        </button>
      </div>
    </div>
  );
}
