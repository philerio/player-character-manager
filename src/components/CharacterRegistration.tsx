import { X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  abilities,
  fieldNames,
  registration,
  registrationName,
  type Scores,
} from "../../shared/characterSheet";
import {
  checkCharacterAvailability,
  type CharacterCreation,
  type SheetCharacter,
  type SheetPlayer,
} from "../google-sheets-api";
import { CHARACTER_CLASSES } from "../app/core";
import { AppError } from "../app/errors";
import "./CharacterRegistration.css";

function sameName(characters: SheetCharacter[], owner: string, name: string) {
  const key = registrationName(name);
  return key
    ? characters.filter(
        (c) => c.playerId === owner && registrationName(c.name) === key,
      )
    : [];
}
function signature(matches: SheetCharacter[]) {
  return JSON.stringify(matches.map((c) => c.characterId).sort());
}

export function CharacterModal({
  canClose,
  currentPlayer,
  characters = [],
  onPreview,
  refreshRoster,
  onClose,
  onSave,
}: {
  canClose: boolean;
  currentPlayer: SheetPlayer | null;
  characters?: SheetCharacter[];
  onPreview?: (id: string) => void;
  refreshRoster?: () => Promise<void>;
  onClose: () => void;
  onSave: (input: CharacterCreation) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [classes, setClasses] = useState(1);
  const [showPercentile, setShowPercentile] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(false);
  const matches = sameName(characters, currentPlayer?.playerId || "", name);
  const matchKey = signature(matches);
  if (currentPlayer?.role !== "player") return null;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const value = (key: string) => String(data.get(key) ?? "").trim();
    setError("");
    try {
      const owner = currentPlayer;
      const missing = new Map<string, string>();
      const name = value("name");
      if (!name) missing.set("name", "Character name");
      const careers = Array.from({ length: classes }, (_, i) => {
        const suffix = i ? String(i + 1) : "";
        const label = value("className" + suffix),
          level = value("level" + suffix);
        if (!label)
          missing.set("className" + suffix, ("Class " + suffix).trim());
        if (!level)
          missing.set("level" + suffix, ("Starting level " + suffix).trim());
        return { label, level: Number(level) };
      });
      for (const k of abilities) if (!value(k)) missing.set(k, fieldNames[k]);
      if (missing.size) {
        (
          form.elements.namedItem([...missing.keys()][0]) as HTMLElement
        )?.focus();
        throw Error(
          (name || "This character") +
            " needs " +
            [...missing.values()].join(", ") +
            ".",
        );
      }
      const scores = Object.fromEntries(
        abilities.map((k) => [k, Number(value(k))]),
      ) as Scores;
      const percentile = scores.strength === 18 && value("exceptionalStrength");
      if (percentile && !/^\d{1,2}$|^100$/.test(percentile))
        throw Error("Enter Exceptional Strength as 01–99 or 00.");
      const exceptionalStrength = percentile
        ? percentile === "00"
          ? 100
          : Number(percentile)
        : undefined;
      registration({ name, classes: careers, scores, exceptionalStrength });
      const existing = sameName(characters, owner?.playerId || "", name);
      if (existing.length && value("confirmMatches") !== signature(existing)) {
        (form.elements.namedItem("confirmMatches") as HTMLElement)?.focus();
        throw Error(
          "Review the existing sheet or confirm that you want a separate character.",
        );
      }
      pending.current = true;
      setSaving(true);
      await onSave({
        name,
        playerName: owner?.displayName || "",
        className: careers[0].label,
        level: careers[0].level,
        additionalClasses: careers.slice(1),
        scores,
        exceptionalStrength,
        ...(existing.length
          ? { confirmedSameNameIds: existing.map((c) => c.characterId) }
          : {}),
      });
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Could not create the character.",
      );
      if (caught instanceof AppError && caught.code === "conflict")
        await refreshRoster?.().catch(() => {});
      pending.current = false;
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <section
        className="modal character-modal ornamental-card registration-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="character-modal-title"
      >
        {canClose && (
          <button
            className="modal-close"
            aria-label="Close"
            disabled={saving}
            onClick={onClose}
          >
            <X />
          </button>
        )}
        <h2 id="character-modal-title">Create a Character</h2>
        <form onSubmit={submit} noValidate onInput={() => setError("")}>
          <fieldset disabled={saving}>
            <label>
              Character name
              <input
                autoFocus
                name="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoComplete="off"
                required
                maxLength={120}
              />
            </label>
            {matches.length > 0 && (
              <div className="registration-matches">
                <strong>
                  This player already has a character with that name.
                </strong>
                {matches.map((c) => (
                  <div key={c.characterId}>
                    {onPreview && (
                      <button
                        type="button"
                        onClick={() => onPreview(c.characterId)}
                      >
                        Review {c.name}’s sheet
                      </button>
                    )}
                    <span>
                      {c.class} · Level {c.classLevels?.join(" / ") || c.level}
                    </span>
                  </div>
                ))}
                <label>
                  <input
                    key={matchKey}
                    value={matchKey}
                    name="confirmMatches"
                    type="checkbox"
                  />
                  Create a separate character with this name
                </label>
              </div>
            )}
            {Array.from({ length: classes }, (_, index) => {
              const suffix = index ? String(index + 1) : "";
              return (
                <div className="character-fields" key={index}>
                  <label>
                    Class {suffix}
                    <select
                      name={"className" + suffix}
                      defaultValue=""
                      required
                    >
                      <option value="" disabled>
                        Select a class
                      </option>
                      {CHARACTER_CLASSES.map((c) => (
                        <option value={c} key={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Starting level {suffix}
                    <input
                      name={"level" + suffix}
                      type="number"
                      inputMode="numeric"
                      min="1"
                      max="100"
                      defaultValue="1"
                      required
                    />
                  </label>
                </div>
              );
            })}
            <div className="sheet-actions">
              {classes < 3 && (
                <button type="button" onClick={() => setClasses(classes + 1)}>
                  Add class
                </button>
              )}
              {classes > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    setClasses(classes - 1);
                    setError("");
                  }}
                >
                  Remove last class
                </button>
              )}
            </div>
            <div className="registration-scores">
              <strong>Ability scores</strong>
              <p>Copy the six adjusted scores from your paper sheet.</p>
            </div>
            <div className="sheet-grid">
              {abilities.map((k) => (
                <label key={k}>
                  {fieldNames[k]}
                  <input
                    type="number"
                    inputMode="numeric"
                    name={k}
                    min={1}
                    max={25}
                    required
                    onChange={
                      k === "strength"
                        ? (e) =>
                            setShowPercentile(Number(e.target.value) === 18)
                        : undefined
                    }
                  />
                </label>
              ))}
            </div>
            {showPercentile && (
              <label>
                Exceptional Strength if applicable (01–99 or 00)
                <input inputMode="numeric" name="exceptionalStrength" />
              </label>
            )}
          </fieldset>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <button className="primary-action" type="submit" disabled={saving}>
            {saving ? "Creating…" : "Create Character"}
          </button>
          <small>
            You can finish the sheet later. Map adventures require a complete
            sheet.
          </small>
        </form>
      </section>
    </div>
  );
}

export function RegistrationNotice({
  character,
  onContinue,
  onDismiss,
}: {
  character: SheetCharacter;
  onContinue: () => void;
  onDismiss: () => void;
}) {
  const [status, setStatus] = useState("Checking map adventure access…");
  useEffect(() => {
    let active = true;
    checkCharacterAvailability(character.characterId)
      .then(({ access }) => {
        if (active)
          setStatus(
            access.mapAdventure
              ? "Ready for map adventures."
              : "Map adventures · " + access.blockers.join(" "),
          );
      })
      .catch(() => {
        if (active) setStatus("Open the sheet to check map adventure access.");
      });
    return () => {
      active = false;
    };
  }, [character.characterId]);
  return (
    <section className="registration-success">
      <div role="status">
        <strong>{character.name} is registered.</strong>
        <p>{status}</p>
      </div>
      <button type="button" onClick={onContinue}>
        Continue sheet
      </button>
      <button
        type="button"
        aria-label="Dismiss registration notice"
        onClick={onDismiss}
      >
        <X size={18} />
      </button>
    </section>
  );
}
