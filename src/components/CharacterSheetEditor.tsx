import { useEffect, useRef, useState } from "react";
import type { SheetCharacter } from "../google-sheets-api";
import {
  assessCharacter,
  alignments,
  raceOptions,
} from "../../shared/characterRules";
import { useId } from "react";
import {
  abilities,
  applyFields,
  planClasses,
  sequential,
  type CareerPlan,
  type RuleDecision,
  fieldNames,
  isSheetList,
  sheetListLimit,
  type CharacterSheet,
  type FieldKey,
  type Review,
  type SheetPatch,
} from "../../shared/characterSheet";
import { captureSession } from "../app/services/campaign";
import {
  confirmSheet,
  hpChanged,
  openSheet,
  reviewSheet,
  stageSheet,
  type SheetDraft,
} from "../app/services/characterSheet";
import { AppError, errorMessage } from "../app/errors";
import { Pencil } from "lucide-react";
import { CharacterSheetView, type SheetLinks } from "./CharacterSheetView";
import { ReviewPanel } from "./SheetReview";
import { isDemoMode } from "../app/runtime";
import type { ReviewDetails } from "../../shared/sheetReviews";

const examples = {
  weapons: "Longsword, shortbow, 20 arrows",
  armorAndShields: "Chain mail, small shield",
  carriedGear: "50 ft of rope, 6 torches",
  otherEquipment: "Spare helm at the inn",
  weaponProficiencies: "Longsword, shortbow",
  secondarySkills: "Carpenter",
};

export function CharacterSheetEditor({
  uploadPortrait,
  character,
  isDm,
  onSnapshot,
  startEditing = false,
  links,
}: {
  uploadPortrait?: (file: File, id: string) => Promise<void>;
  character: SheetCharacter;
  isDm: boolean;
  startEditing?: boolean;
  links?: SheetLinks;
  onSnapshot?: (sheet: CharacterSheet) => void;
}) {
  const id = character.characterId;
  const suggestions = useId();
  const [editing, setEditing] = useState(!onSnapshot || startEditing);
  const [sheet, setSheet] = useState<CharacterSheet>();
  const [draft, setDraft] = useState<SheetDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [draftError, setDraftError] = useState("");
  const [auto, setAuto] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [session] = useState(captureSession);
  const active = useRef(true);
  const section = useRef<HTMLElement>(null);
  const focusedMode = useRef<boolean | null>(null);
  const current = () => active.current && session.current();
  const revision = sheet?.revision ?? 0;
  const outdated = !!draft && draft.base !== revision;
  const latest = character.sheetRevision ?? 0;
  const reload = () => setRefresh((n) => n + 1);
  useEffect(() => {
    const refreshHp = (event: Event) => {
      if ((event as CustomEvent<string>).detail === id)
        setRefresh((n) => n + 1);
    };
    window.addEventListener(hpChanged, refreshHp);
    return () => window.removeEventListener(hpChanged, refreshHp);
  }, [id]);
  useEffect(() => {
    if (!sheet || !onSnapshot) return;
    if (focusedMode.current !== editing) {
      focusedMode.current = editing;
      const key =
        editing &&
        !outdated &&
        (Object.keys(fieldNames) as FieldKey[]).find((k) =>
          sheet.missing.includes(fieldNames[k]),
        );
      const first =
        key &&
        section.current?.querySelector<HTMLInputElement>(
          'input[name="' + key + '"]',
        );
      if (first && !first.disabled) first.focus();
      else {
        section.current?.focus({ preventScroll: true });
        section.current?.scrollIntoView?.({ block: "start" });
      }
    }
  }, [sheet, onSnapshot, editing, outdated]);
  useEffect(() => {
    if (sheet) onSnapshot?.(sheet);
  }, [sheet, onSnapshot]);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  useEffect(() => {
    if (saving || !session.current()) return;
    if (revision && latest <= revision && refresh === 0) return;
    let stale = false;
    void openSheet(id).then(
      (result) => {
        if (stale || !current()) return;
        setSheet(result.sheet);
        setDraft(result.draft);
        setDraftError(result.draftError ?? "");
        setError("");
        setRefresh(0);
        setAuto(false);
      },
      (e) => {
        if (!stale && current()) {
          setError(errorMessage(e));
          setAuto(false);
        }
      },
    );
    return () => {
      stale = true;
    };
  }, [id, latest, saving, revision, refresh]);
  const values = { ...sheet?.fields, ...draft?.changes };
  function change(key: FieldKey, value: string) {
    if (!editing || !sheet || !current() || outdated || saving || draftError)
      return;
    const changes: SheetPatch = { ...draft?.changes };
    const v =
      value === "" || (isSheetList(key) && !value.trim())
        ? null
        : key === "race" ||
            key === "alignment" ||
            key === "strengthProfile" ||
            isSheetList(key)
          ? value
          : key === "exceptionalStrength" && value === "00"
            ? 100
            : Number(value);
    if ((sheet.fields[key] ?? null) === v) delete changes[key];
    else Object.assign(changes, { [key]: v });
    if (key === "strength" && v !== 18) {
      if (sheet.fields.exceptionalStrength !== undefined)
        changes.exceptionalStrength = null;
      else delete changes.exceptionalStrength;
    }
    stage(changes, draft?.careers);
  }
  function stage(changes: SheetPatch, careers?: CareerPlan) {
    if (!editing || !sheet || !current() || outdated || saving || draftError)
      return;
    const next =
      Object.keys(changes).length || careers
        ? {
            characterId: id,
            base: revision,
            changes,
            ...(careers ? { careers } : {}),
          }
        : null;
    try {
      stageSheet(id, draft, next);
      setDraft(next);
      setAuto(!!next);
      setError("");
    } catch (e) {
      setAuto(false);
      setError(errorMessage(e));
    }
  }
  async function save(
    decision?: Review | RuleDecision,
    details?: ReviewDetails,
  ) {
    if (
      !sheet ||
      !current() ||
      saving ||
      outdated ||
      draftError ||
      (!draft && !decision)
    )
      return;
    setAuto(false);
    setSaving(true);
    setError("");
    try {
      const next = decision
        ? await reviewSheet(sheet, decision, details)
        : await confirmSheet(sheet, draft!);
      if (current()) {
        setSheet(next);
        setDraft(null);
        return true;
      } else if (session.current()) onSnapshot?.(next);
    } catch (e) {
      if (current()) {
        setError(errorMessage(e));
        if (e instanceof AppError && e.code === "conflict") reload();
      }
    } finally {
      if (current()) setSaving(false);
    }
  }
  let invalid = "";
  if (sheet && draft)
    try {
      applyFields(sheet.fields, draft.changes);
      if (draft.careers) planClasses(draft.careers, sheet.classes);
    } catch (e) {
      invalid = errorMessage(e);
    }
  useEffect(() => {
    if (!auto || invalid || outdated || saving || !draft || latest > revision)
      return;
    let started = false;
    const handle = setTimeout(() => {
      started = true;
      void save();
    }, 1200);
    return () => {
      clearTimeout(handle);
      // An ordinary close or character switch should not cancel a valid edit.
      // The service checks the original session, ID, revision and stored draft.
      if (!started && !active.current && sheet && session.current()) {
        void confirmSheet(sheet, draft)
          .then((saved) => {
            if (session.current()) onSnapshot?.(saved);
          })
          .catch(() => {
            /* Keep the durable draft for review on reopen. */
          });
      }
    };
  }, [auto, invalid, outdated, saving, draft, revision, latest]);
  function resolve(keep: boolean) {
    if (!current() || saving || !sheet || !draft) return;
    try {
      const next = keep ? { ...draft, base: revision } : null;
      stageSheet(id, draft, next);
      setDraft(next);
      setAuto(false);
      setError("");
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  async function done() {
    if (!current() || saving || invalid || outdated) return;
    if (draft && !(await save())) return;
    if (current()) setEditing(false);
  }
  const reviewPanel = sheet && (
    <ReviewPanel
      key={id + "-" + revision}
      sheet={sheet}
      dm={isDm}
      editing={!!onSnapshot && editing}
      disabled={!!draft || !!draftError || saving || latest > revision}
      save={save}
    />
  );
  const modeButton = editing ? (
    <button
      type="button"
      className="record-mode roster-primary"
      disabled={saving || !!invalid || outdated}
      onClick={() => void done()}
    >
      Done
    </button>
  ) : (
    <button
      type="button"
      className="record-mode roster-primary"
      aria-label="Edit Sheet"
      disabled={!!draftError}
      onClick={() => setEditing(true)}
    >
      <Pencil aria-hidden="true" size={16} />{" "}
      <span>
        Edit<span className="record-sr"> Sheet</span>
      </span>
    </button>
  );
  function field(k: FieldKey) {
    const text = k === "race" || k === "alignment";
    const record = !!onSnapshot;
    const percentile = record && k === "exceptionalStrength";
    const label = fieldNames[k];
    const paired =
      record &&
      (k === "currentHp" ||
        k === "maximumHp" ||
        percentile ||
        k === "strength");
    const common = {
      name: k,
      "aria-label": label,
      readOnly: saving,
      disabled: outdated || !!draftError,
    };
    const input =
      k === "strengthProfile" ? (
        <select
          name={k}
          aria-label={label}
          disabled={outdated || saving || !!draftError}
          value={values[k] ?? ""}
          onChange={(e) => change(k, e.target.value)}
        >
          <option value="">Choose if needed</option>
          <option>Male</option>
          <option>Female</option>
        </select>
      ) : isSheetList(k) ? (
        <textarea
          {...common}
          rows={3}
          maxLength={sheetListLimit}
          placeholder={"e.g. " + examples[k]}
          value={values[k] ?? ""}
          onChange={(e) => change(k, e.target.value)}
        />
      ) : (
        <input
          {...common}
          type={text || percentile ? "text" : "number"}
          list={text ? suggestions + k : undefined}
          maxLength={text ? 80 : percentile ? 3 : undefined}
          inputMode={percentile ? "numeric" : undefined}
          placeholder={record ? "—" : undefined}
          value={percentile && values[k] === 100 ? "00" : (values[k] ?? "")}
          onChange={(e) => {
            if (percentile && !/^\d{0,3}$/.test(e.target.value)) return;
            change(k, e.target.value);
          }}
        />
      );
    return (
      <label key={k} className={paired ? "paired-value" : undefined}>
        {!paired && label}
        {input}
        {text && (
          <datalist id={suggestions + k}>
            {(k === "race" ? raceOptions : alignments).map((v) => (
              <option key={v} value={v} />
            ))}
          </datalist>
        )}
      </label>
    );
  }
  return (
    <section
      ref={section}
      className={onSnapshot ? "sheet-body character-record" : "sheet-body"}
      tabIndex={-1}
      aria-label={
        onSnapshot ? character.name + " character sheet" : "Character sheet"
      }
    >
      {!onSnapshot && <h3>{character.name} · Character sheet</h3>}
      {(error || draftError) && (
        <p className="form-error" role="alert">
          {error || draftError}{" "}
          <button type="button" onClick={reload}>
            Reload sheet
          </button>
        </p>
      )}
      {!sheet && !error && <p role="status">Loading sheet…</p>}
      {sheet && (
        <>
          {!onSnapshot && (
            <>
              <p className="sheet-status">
                {sheet.classes
                  .map((c) => c.label + (c.level === null ? "" : " " + c.level))
                  .join(" / ")}
              </p>
              <p className="sheet-status">
                Use adjusted paper scores. Changes below save automatically.
              </p>
            </>
          )}
          {editing && outdated && draft && (
            <div role="alert">
              <p>
                {sheet.name} changed while you had a draft. Your entries are
                kept below.
              </p>
              <ul>
                {draft.careers && (
                  <li>
                    Classes in the campaign ·{" "}
                    {sheet.classes
                      .map((c) => c.label + " " + c.level)
                      .join(" / ")}
                    . Your draft ·{" "}
                    {draft.careers.classes
                      .map((c) => c.label + " " + c.level)
                      .join(" / ")}
                    .
                  </li>
                )}
                {(Object.keys(draft.changes) as FieldKey[]).map((k) => (
                  <li key={k}>
                    {fieldNames[k]} in the campaign:{" "}
                    {sheet.fields[k] ?? "blank"} · yours:{" "}
                    {draft.changes[k] ?? "blank"}
                  </li>
                ))}
              </ul>
              <div className="sheet-actions">
                <button type="button" onClick={() => resolve(true)}>
                  Keep my edits for review
                </button>
                <button type="button" onClick={() => resolve(false)}>
                  Discard my edits
                </button>
              </div>
            </div>
          )}
          {onSnapshot ? (
            <CharacterSheetView
              links={links}
              isDm={isDm}
              reload={reload}
              sheet={sheet}
              portrait={character.portraitUrl}
              uploadPortrait={uploadPortrait}
              field={editing ? field : undefined}
              preview={editing ? values : undefined}
              plan={editing ? draft?.careers : undefined}
              disabled={outdated || saving || !!draftError}
              onPlan={(plan) => {
                const original = {
                  sequential: sequential(sheet.classes),
                  classes: sheet.classes.map((c) => ({
                    label: c.label,
                    level: c.level ?? 0,
                  })),
                };
                stage(
                  draft?.changes ?? {},
                  JSON.stringify(plan) === JSON.stringify(original)
                    ? undefined
                    : plan,
                );
              }}
              decide={
                isDm && !draft && !draftError && !saving
                  ? (decision) => void save(decision)
                  : undefined
              }
              action={modeButton}
              review={reviewPanel}
            />
          ) : (
            <>
              {reviewPanel}
              <div className="sheet-grid">{abilities.map(field)}</div>
              {values.strength === 18 && (
                <>
                  {field("exceptionalStrength")}
                  <small>Optional. Enter 100 for 00.</small>
                </>
              )}
              <div className="sheet-grid">
                {field("race")}
                {field("alignment")}
                {field("heightInches")}
                {field("weightLb")}
              </div>
              <div className="sheet-grid">
                {field("currentHp")}
                {field("maximumHp")}
                {field("armorClass")}
              </div>
            </>
          )}
          {editing && invalid && (
            <p className="form-error" role="alert">
              {invalid}
            </p>
          )}
          <p
            role="status"
            className={
              onSnapshot && !editing && !saving ? "record-sr" : "sheet-status"
            }
          >
            {saving
              ? "Saving sheet…"
              : draft && editing
                ? "Draft on this device"
                : "Saved sheet"}
            {editing &&
              !isDm &&
              !isDemoMode &&
              " · Saved changes take effect immediately and notify the DM."}
          </p>
          {!editing && draft && (
            <p role="status">
              This device has pending changes. Choose Edit Sheet to review them.
            </p>
          )}
          {sheet.missing.length > 0 && (
            <p className="sheet-status">
              For map adventures, {sheet.name} needs {sheet.missing.join(", ")}.
            </p>
          )}
          {editing && (
            <div className="sheet-actions">
              {onSnapshot && modeButton}
              {draft && !outdated && (
                <>
                  {!onSnapshot && (
                    <button
                      type="button"
                      disabled={saving || !!invalid}
                      onClick={() => void save()}
                    >
                      Save sheet
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => resolve(false)}
                  >
                    Discard draft
                  </button>
                </>
              )}
              {isDemoMode && !onSnapshot && !draft && !draftError && isDm && (
                <>
                  <button
                    type="button"
                    disabled={
                      saving ||
                      sheet.review === "approved" ||
                      !!assessCharacter(
                        sheet.fields,
                        sheet.classes,
                        sheet.exceptions,
                      ).pending.length
                    }
                    onClick={() => void save("approved")}
                  >
                    Mark reviewed
                  </button>
                  <button
                    type="button"
                    disabled={saving || sheet.review === "correction"}
                    onClick={() => void save("correction")}
                  >
                    Request correction
                  </button>
                </>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
