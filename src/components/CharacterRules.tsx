import { useId } from "react";
import { thiefSkills } from "../../shared/thiefSkills";
import { CHARACTER_CLASSES } from "../../shared/characterClasses";
import {
  classAbilities,
  racialAbilities,
} from "../../shared/characterAbilities";
import {
  sequential,
  type Career,
  type CareerPlan,
  type RuleDecision,
  type SheetPatch,
} from "../../shared/characterSheet";
import type { assessCharacter } from "../../shared/characterRules";
import "./CharacterRules.css";

type Check = ReturnType<typeof assessCharacter>;
export function CareerFields({
  classes,
  onPlan,
  disabled,
  protectedCount = 0,
}: {
  protectedCount?: number;
  classes: Career[];
  onPlan: (plan: CareerPlan) => void;
  disabled: boolean;
}) {
  const choices = useId();
  const rows = classes.map((c) => ({ label: c.label, level: c.level ?? 0 }));
  const stages = sequential(classes);
  function change(next: typeof rows, sequence = stages) {
    onPlan({ sequential: next.length > 1 && sequence, classes: next });
  }
  return (
    <fieldset className="career-fields" disabled={disabled}>
      <legend>Classes and levels</legend>
      <datalist id={choices}>
        {CHARACTER_CLASSES.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>
      {rows.map((c, i) => (
        <div className="career-row" key={i}>
          <label>
            {stages
              ? i === rows.length - 1
                ? "Current class"
                : "Previous class " + (i + 1)
              : "Class " + (i + 1)}
            <input
              name={"career" + i}
              disabled={i < protectedCount}
              list={choices}
              maxLength={80}
              value={c.label}
              onChange={(e) =>
                change(
                  rows.map((r, j) =>
                    i === j ? { ...r, label: e.target.value } : r,
                  ),
                )
              }
            />
          </label>
          <label>
            Level
            <input
              aria-label={"Class " + (i + 1) + " level"}
              type="number"
              min={1}
              max={100}
              name={"careerLevel" + i}
              disabled={i < protectedCount}
              value={c.level || ""}
              onChange={(e) =>
                change(
                  rows.map((r, j) =>
                    i === j ? { ...r, level: Number(e.target.value) } : r,
                  ),
                )
              }
            />
          </label>
          {rows.length > 1 && i >= protectedCount && (
            <button
              type="button"
              aria-label={"Remove class " + (i + 1)}
              onClick={() => change(rows.filter((_, j) => i !== j))}
            >
              Remove
            </button>
          )}
        </div>
      ))}
      {rows.length > 1 && (
        <>
          <label>
            Career progression
            <select
              name="progression"
              disabled={!!protectedCount}
              value={stages ? "sequential" : "simultaneous"}
              onChange={(e) => change(rows, e.target.value === "sequential")}
            >
              <option value="simultaneous">Simultaneous · multiclass</option>
              <option value="sequential">
                Sequential · change of profession
              </option>
            </select>
          </label>
          <p className="record-hint">
            {stages
              ? "Enter classes in order, earliest first. Keep earlier levels as recorded."
              : "These classes advance together. Enter the level for each one."}
          </p>
        </>
      )}
      {rows.length < 3 && (!protectedCount || rows.length === 1 || stages) && (
        <button
          type="button"
          onClick={() =>
            change(
              [...rows, { label: "", level: 1 }],
              protectedCount > 0 || stages,
            )
          }
        >
          {protectedCount ? "Add later profession" : "Add class"}
        </button>
      )}
    </fieldset>
  );
}

export function RuleChecks({
  rules,
  decide,
}: {
  rules: Check;
  decide?: (choice: RuleDecision) => void;
}) {
  if (!rules.issues.length) return null;
  return (
    <section className="sheet-rules" aria-label="Character rule checks">
      <h4>{rules.pending.length ? "Rule check needed" : "DM exceptions"}</h4>
      {rules.pending.length > 0 && (
        <p className="record-hint">
          You can save this sheet. Correct the highlighted rules or ask the DM
          for an exception before a map adventure.
        </p>
      )}
      {rules.issues.map((issue) => (
        <div
          key={issue.id}
          className={issue.approved ? "rule-approved" : "rule-open"}
        >
          <p>
            {issue.message} <small>PHB {issue.page}</small>
          </p>
          {issue.approved && <strong>DM exception approved</strong>}
          {decide && (
            <button
              type="button"
              onClick={() => decide({ id: issue.id, grant: !issue.approved })}
            >
              {issue.approved ? "Revoke exception" : "Approve exception"}
            </button>
          )}
        </div>
      ))}
    </section>
  );
}

export function SpecialAbilities({
  rules,
  classes,
  fields,
}: {
  rules: Check;
  classes: Career[];
  fields: SheetPatch;
}) {
  const { race, branch, progress } = rules;
  return (
    <section className="sheet-traits">
      <h4>Race and class abilities</h4>
      {rules.pending.length > 0 && (
        <p className="record-hint">
          Preview only until the outstanding rule checks are resolved.
        </p>
      )}
      <div className="trait-grid">
        {race ? (
          <div>
            <h5>
              {branch ? branch + " " : ""}
              {race} <small>PHB 15–18</small>
            </h5>
            {racialAbilities(race, fields.constitution, branch).map((f) => (
              <p key={f}>{f}</p>
            ))}
          </div>
        ) : (
          <p className="record-hint">
            Enter a standard race to see racial abilities and level limits.
          </p>
        )}
        {progress.map(({ name, level, limit, earlier, active, atLimit }, i) => (
          <div key={i}>
            <h5>
              {classes[i].label || "Class"}
              {level != null ? " · " + level : ""}{" "}
              <small>PHB {name === "Bard" ? "117–119" : "19–33"}</small>
            </h5>
            <p className="trait-limit">
              {earlier
                ? "Previous class · "
                : rules.sequence
                  ? "Current class · "
                  : ""}
              {limit === undefined
                ? "Limit pending"
                : limit === null
                  ? "No level limit"
                  : level != null && level > limit
                    ? "Above level limit " + limit
                    : atLimit
                      ? "At level limit " + limit
                      : "Level limit " + limit}
            </p>
            {!active ? (
              <p>
                Earlier abilities return when{" "}
                {classes.at(-1)?.label || "the new class"} exceeds level{" "}
                {level ?? "of the previous class"}. Until then, retain recorded
                HP.
              </p>
            ) : (
              <>
                {classAbilities(name, level).map((f) => (
                  <p key={f}>{f}</p>
                ))}
                <Skills
                  skills={thiefSkills(name, level, race, fields.dexterity)}
                />
              </>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

function Skills({ skills }: { skills: ReturnType<typeof thiefSkills> }) {
  if (!skills) return null;
  if (!skills.rows)
    return (
      <p>
        Thief skill level {skills.effective} exceeds the printed table. Ask the
        DM.
      </p>
    );
  const delta = (n?: number) => (n == null ? "?" : n > 0 ? "+" + n : String(n));
  return (
    <>
      <table className="thief-skills">
        <caption>Thief skills · level {skills.effective} (PHB 28)</caption>
        <thead>
          <tr>
            <th scope="col">Skill</th>
            <th scope="col">Base</th>
            <th scope="col">Race</th>
            <th scope="col">DEX</th>
            <th scope="col">Total</th>
          </tr>
        </thead>
        <tbody>
          {skills.rows.map((r) => (
            <tr key={r.label}>
              <th scope="row">{r.label}</th>
              <td>{r.base}</td>
              <td>{delta(r.ancestry)}</td>
              <td>{delta(r.ability)}</td>
              <td>{r.total == null ? "—" : r.total + "%"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="record-hint">
        {skills.rows.some((r) => r.total == null)
          ? "Check race and Dexterity to resolve missing adjustments. "
          : ""}
        The DM applies circumstances and rolls privately.
      </p>
    </>
  );
}
