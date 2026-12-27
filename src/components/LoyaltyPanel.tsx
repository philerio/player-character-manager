import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X, Dices } from "lucide-react";
import {
  loadRetainerData,
  postSheetAction,
  type SheetRetainer,
} from "../google-sheets-api";
import {
  assessLoyalty,
  rollCheck,
  serviceNames,
  type LoyaltyRecord,
} from "../../shared/loyalty";
import "./LoyaltyPanel.css";

const signed = (n?: number) =>
  n === undefined ? "—" : n > 0 ? "+" + n : String(n);

export default function LoyaltyPanel({
  characterId,
  retainerId,
  close,
}: {
  characterId: string;
  retainerId?: string;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [roster, setRoster] = useState<SheetRetainer[]>();
  const [selected, select] = useState(retainerId);
  const [error, setError] = useState(false);
  const [saving, busy] = useState(false);
  const [dirty, mark] = useState(false);

  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  useEffect(() => {
    if (retainerId) return;
    let active = true;
    void loadRetainerData(characterId, true).then(
      (data) => {
        if (!active) return;
        setRoster(data.retainers);
        select(data.retainers[0]?.retainerId);
      },
      () => {
        if (active) setError(true);
      },
    );
    return () => {
      active = false;
    };
  }, [characterId, retainerId]);

  function canLeave() {
    return (
      !saving &&
      (!dirty ||
        window.confirm("Discard unsaved changes to this private record?"))
    );
  }
  function dismiss() {
    if (canLeave()) close();
  }
  return createPortal(
    <dialog
      className="loyalty-panel"
      ref={dialog}
      aria-label="Private loyalty and morale"
      onCancel={(e) => {
        e.preventDefault();
        dismiss();
      }}
    >
      <header>
        <span>DM only · Loyalty &amp; morale</span>
        <button
          type="button"
          aria-label="Close loyalty"
          disabled={saving}
          onClick={dismiss}
        >
          <X size={19} />
        </button>
      </header>
      <div className="loyalty-content">
        {roster && roster.length > 1 && (
          <label>
            Hireling or force
            <select
              value={selected}
              disabled={saving}
              onChange={(e) => {
                if (canLeave()) {
                  mark(false);
                  select(e.target.value);
                }
              }}
            >
              {roster.map((row) => (
                <option value={row.retainerId} key={row.retainerId}>
                  {row.name} · {row.role || row.type}
                </option>
              ))}
            </select>
          </label>
        )}
        {selected ? (
          <PrivateCheck
            key={selected}
            characterId={characterId}
            retainerId={selected}
            saving={saving}
            busy={busy}
            dirty={dirty}
            mark={mark}
          />
        ) : error ? (
          <p role="alert">Couldn’t load the roster. Reopen to try again.</p>
        ) : roster ? (
          <p>No active hirelings or forces for this character.</p>
        ) : (
          <p role="status">Reading roster…</p>
        )}
      </div>
    </dialog>,
    document.body,
  );
}

function PrivateCheck({
  characterId,
  retainerId,
  saving,
  busy,
  dirty,
  mark,
}: {
  characterId: string;
  retainerId: string;
  saving: boolean;
  busy: (value: boolean) => void;
  dirty: boolean;
  mark: (value: boolean) => void;
}) {
  const [record, setRecord] = useState<LoyaltyRecord>();
  const [mode, setMode] = useState("Loyalty");
  const [modifier, adjust] = useState("0");
  const [result, show] = useState<ReturnType<typeof rollCheck>>();
  const [failed, fail] = useState(false);
  const [message, notify] = useState("");
  useEffect(() => {
    let active = true;
    void postSheetAction("loyalty.read", { characterId, retainerId }).then(
      (data) => {
        if (active) setRecord(data);
      },
      () => {
        if (active) fail(true);
      },
    );
    return () => {
      active = false;
    };
  }, [characterId, retainerId]);
  if (failed)
    return (
      <p role="alert">
        This private record couldn’t be opened. Check the roster and try again.
      </p>
    );
  if (!record) return <p role="status">Reading private record…</p>;

  const {
    profile,
    kind,
    character,
    name,
    charisma,
    charismaAdjustment,
    hired,
    today,
  } = record;
  const valid =
    modifier !== "" &&
    Number.isInteger(+modifier) &&
    Math.abs(+modifier) <= 100;
  const { service, tenure, target } = assessLoyalty(
    record,
    profile,
    valid ? +modifier : 0,
  );
  const start = profile.since || hired;
  async function save(data: FormData) {
    if (saving) return;
    busy(true);
    notify("");
    try {
      const saved = await postSheetAction("loyalty.save", {
        characterId,
        retainerId,
        expectedVersion: profile.version,
        base: Number(data.get("base")),
        since: String(data.get("since")),
        note: String(data.get("note")),
      });
      setRecord(saved);
      mark(false);
      show(undefined);
      notify("Private record saved.");
    } catch {
      notify(
        "Couldn’t confirm this save. Copy any edits and reopen to check for changes.",
      );
    } finally {
      busy(false);
    }
  }
  return (
    <>
      <h2>{name}</h2>
      <p>
        {serviceNames[kind]} · Serving {character}
      </p>
      {profile.note && <blockquote>{profile.note}</blockquote>}
      <div className="loyalty-switch">
        {["Loyalty", "Morale"].map((label) => (
          <button
            type="button"
            key={label}
            aria-pressed={mode === label}
            onClick={() => {
              setMode(label);
              show(undefined);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <p>
        {mode === "Loyalty"
          ? "Will they follow this order?"
          : "Will they hold their ground under pressure?"}
      </p>
      <dl>
        <div>
          <dt>Base</dt>
          <dd>{profile.base}</dd>
        </div>
        <div>
          <dt>Charisma{charisma != null ? " · " + charisma : " unknown"}</dt>
          <dd>{signed(charismaAdjustment)}</dd>
        </div>
        <div>
          <dt>
            {start && tenure !== undefined
              ? "Service since " + start
              : "Service date unknown"}
          </dt>
          <dd>{signed(tenure)}</dd>
        </div>
        <div>
          <dt>{serviceNames[kind]}</dt>
          <dd>{signed(service)}</dd>
        </div>
      </dl>
      <label className="loyalty-adjust">
        Circumstances
        <input
          type="number"
          value={modifier}
          min="-100"
          max="100"
          step="1"
          onChange={(e) => {
            adjust(e.target.value);
            show(undefined);
          }}
        />
      </label>
      <small>
        {valid
          ? "For this check only. Consider danger, treatment or missed pay."
          : "Enter a whole number from −100 to +100."}
      </small>
      <div className="loyalty-roll">
        <strong>Target {valid ? target + "%" : "—"}</strong>
        <button
          type="button"
          disabled={!valid || saving || dirty}
          onClick={() => show(rollCheck(target))}
        >
          <Dices size={18} />
          Roll d100
        </button>
      </div>
      <div role="status" className="loyalty-result">
        {dirty ? (
          "Save or undo the edits below before rolling."
        ) : result ? (
          <strong>
            {mode} · {result.roll} against {result.target} ·{" "}
            {result.passed ? "Pass" : "Fail"}
          </strong>
        ) : (
          "Optional roll. Only you see it. You decide the outcome."
        )}
      </div>
      <details>
        <summary>Private notes &amp; adjustments</summary>
        <form
          key={profile.version}
          onChange={() => {
            mark(true);
            notify("");
            show(undefined);
          }}
          onSubmit={(e) => {
            e.preventDefault();
            void save(new FormData(e.currentTarget));
          }}
        >
          <fieldset disabled={saving}>
            <label>
              Base loyalty (0–100)
              <input
                name="base"
                type="number"
                required
                min="0"
                max="100"
                step="1"
                defaultValue={profile.base}
              />
            </label>
            <label>
              Service start override
              <input
                type="date"
                name="since"
                min="1000-01-01"
                max={today}
                defaultValue={profile.since}
              />
            </label>
            <small>
              Leave blank to use{" "}
              {hired ? "the hire date · " + hired : "no service adjustment"}.
            </small>
            <label>
              Conduct notes
              <textarea
                name="note"
                rows={3}
                maxLength={2000}
                placeholder="Promises, treatment, reasons to stand by the lord…"
                defaultValue={profile.note}
              />
            </label>
            <div>
              <button type="submit" disabled={!dirty}>
                Save private record
              </button>
              <button
                type="reset"
                disabled={!dirty}
                onClick={() => {
                  mark(false);
                  notify("");
                }}
              >
                Undo edits
              </button>
            </div>
          </fieldset>
        </form>
        {message && <p role="status">{message}</p>}
      </details>
    </>
  );
}
