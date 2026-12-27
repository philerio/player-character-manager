import { useRef, useState } from "react";
import { Check, X } from "lucide-react";
import type { CharacterSheet, SheetFields } from "../../shared/characterSheet";
import { saveCurrentHp } from "../app/services/characterSheet";
import { errorMessage } from "../app/errors";
import "./CurrentHp.css";

export function CurrentHp({
  sheet,
  values,
  editable,
}: {
  sheet: CharacterSheet;
  values: SheetFields;
  editable: boolean;
}) {
  const [edit, setEdit] = useState<{ revision: number; text: string }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  const display = (values.currentHp ?? "—") + " / " + (values.maximumHp ?? "—");
  const base = sheet.fields;
  const adjusted =
    base.currentHp !== values.currentHp || base.maximumHp !== values.maximumHp;
  function close() {
    setEdit(undefined);
    setError("");
    requestAnimationFrame(() =>
      trigger.current?.focus({ preventScroll: true }),
    );
  }
  if (!editable) return <strong>{display}</strong>;
  if (!edit)
    return (
      <button
        type="button"
        className="hp-value"
        ref={trigger}
        aria-label={"Edit current HP, " + display}
        onClick={() =>
          setEdit({
            revision: sheet.revision,
            text: String(base.currentHp ?? ""),
          })
        }
      >
        {display}
      </button>
    );
  const stale = edit.revision !== sheet.revision;
  return (
    <form
      className="hp-edit"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          if (!busy) close();
        }
      }}
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy || stale) return;
        if (!/^-?\d+$/.test(edit.text.trim())) {
          setError("Enter a whole number.");
          return;
        }
        setBusy(true);
        try {
          await saveCurrentHp(sheet, Number(edit.text));
          close();
        } catch (e) {
          setError(errorMessage(e, "Could not save HP."));
        } finally {
          setBusy(false);
        }
      }}
    >
      {adjusted && <small>Editing base HP. With effects, {display}.</small>}
      <input
        type="text"
        inputMode="numeric"
        autoFocus
        onFocus={(e) => e.target.select()}
        aria-label={adjusted ? "Base current HP" : "Current HP"}
        value={edit.text}
        disabled={busy || stale}
        onChange={(e) => {
          setEdit({ ...edit, text: e.target.value });
          setError("");
        }}
      />
      <span className="hp-limit">/ {base.maximumHp ?? "—"}</span>
      <button type="submit" disabled={busy || stale} aria-label="Save HP">
        <Check size={18} aria-hidden />
      </button>
      <button
        type="button"
        disabled={busy}
        aria-label="Cancel HP edit"
        onClick={close}
      >
        <X size={18} aria-hidden />
      </button>
      {(stale || error) && (
        <small role="alert">
          {stale
            ? "Sheet changed. Current HP is " +
              display +
              ". Cancel and check before editing again."
            : error}
        </small>
      )}
    </form>
  );
}
