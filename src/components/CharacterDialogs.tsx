import { Trash2, UserRound, X } from "lucide-react";
import { type FormEvent, useRef, useState } from "react";
import type { SheetCharacter } from "../google-sheets-api";
import { CHARACTER_CLASSES } from "../app/core";
import { apiBackend, isDemoMode } from "../app/runtime";
import { CharacterSheetEditor } from "./CharacterSheetEditor";
export function EditCharacterModal({
  isDm,
  character,
  onClose,
  onSave,
  onDelete,
  onPortraitUpload,
  onPortraitDelete,
}: {
  character: SheetCharacter;
  onClose: () => void;
  onSave: (input: {
    characterId?: string;
    expectedVersion?: number;
    name: string;
    className: string;
    level: number;
  }) => Promise<void>;
  onDelete: () => void;
  onPortraitUpload: (file: File) => Promise<void>;
  onPortraitDelete: () => Promise<void>;
  isDm?: boolean;
}) {
  const initialCharacter = useRef(character).current;
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [uploadingPortrait, setUploadingPortrait] = useState(false);
  const [deletingPortrait, setDeletingPortrait] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setSaving(true);
    setError("");
    try {
      await onSave({
        characterId: initialCharacter.characterId,
        expectedVersion: initialCharacter.version,
        name: String(data.get("name") || "").trim(),
        className: initialCharacter.classLevels
          ? initialCharacter.class
          : String(data.get("className") || "").trim(),
        level: initialCharacter.classLevels
          ? initialCharacter.level
          : Number(data.get("level")),
      });
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Could not update the character.",
      );
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={onClose}>
      <section
        className="modal character-modal ornamental-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="edit-character-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <button className="modal-close" aria-label="Close" onClick={onClose}>
          <X />
        </button>
        <p className="eyebrow">Character details</p>
        <h2 id="edit-character-title">Edit Character</h2>
        <form onSubmit={submit}>
          <div className="portrait-editor">
            <div
              className={
                character.portraitUrl
                  ? "portrait-preview has-image"
                  : "portrait-preview"
              }
            >
              {character.portraitUrl ? (
                <img
                  src={character.portraitUrl}
                  alt={`${character.name} portrait`}
                />
              ) : (
                <UserRound size={34} />
              )}
            </div>
            <div className="portrait-editor-actions">
              <label className="portrait-upload-button">
                {uploadingPortrait
                  ? "Uploading…"
                  : character.portraitUrl
                    ? "Replace portrait"
                    : "Upload portrait"}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  disabled={uploadingPortrait}
                  onChange={async (event) => {
                    const file = event.currentTarget.files?.[0];
                    if (!file) return;
                    setUploadingPortrait(true);
                    setError("");
                    try {
                      await onPortraitUpload(file);
                    } catch (caught) {
                      setError(
                        caught instanceof Error
                          ? caught.message
                          : "Could not upload the portrait.",
                      );
                    } finally {
                      setUploadingPortrait(false);
                      event.currentTarget.value = "";
                    }
                  }}
                />
              </label>
              {character.portraitUrl && (
                <button
                  className="portrait-delete-button"
                  type="button"
                  disabled={uploadingPortrait || deletingPortrait}
                  onClick={async () => {
                    if (
                      !window.confirm(
                        "Delete this character portrait? The sword marker will be restored.",
                      )
                    )
                      return;
                    setDeletingPortrait(true);
                    setError("");
                    try {
                      await onPortraitDelete();
                    } catch (caught) {
                      setError(
                        caught instanceof Error
                          ? caught.message
                          : "Could not delete the portrait.",
                      );
                    } finally {
                      setDeletingPortrait(false);
                    }
                  }}
                >
                  <Trash2 size={16} />
                  {deletingPortrait ? "Deleting…" : "Delete portrait"}
                </button>
              )}
            </div>
            <small>PNG, JPG, WebP, or GIF · maximum 5 MB</small>
          </div>
          <label>
            Character name
            <input
              name="name"
              defaultValue={initialCharacter.name}
              autoFocus
              required
              maxLength={120}
            />
          </label>
          {initialCharacter.classLevels ? (
            <p>
              {initialCharacter.class} · Levels{" "}
              {initialCharacter.classLevels.join(" / ")}
            </p>
          ) : (
            <div className="character-fields">
              <label>
                Class
                <select
                  name="className"
                  defaultValue={initialCharacter.class}
                  required
                >
                  {!CHARACTER_CLASSES.some(
                    (c) => c === initialCharacter.class,
                  ) && (
                    <option value={initialCharacter.class}>
                      {initialCharacter.class}
                    </option>
                  )}
                  {CHARACTER_CLASSES.map((className) => (
                    <option value={className} key={className}>
                      {className}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Level
                <input
                  name="level"
                  type="number"
                  min="1"
                  max="100"
                  defaultValue={initialCharacter.level}
                  required
                />
              </label>
            </div>
          )}
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <div className="edit-character-actions">
            <button className="primary-action" type="submit" disabled={saving}>
              {saving ? "Saving…" : "Save Changes"}
            </button>
            <button
              className="edit-delete-button"
              type="button"
              aria-label={`Remove ${character.name}`}
              title={`Remove ${character.name}`}
              onClick={onDelete}
            >
              <Trash2 size={18} />
            </button>
          </div>
        </form>
        {isDm !== undefined && (apiBackend === "d1" || isDemoMode) && (
          <CharacterSheetEditor character={character} isDm={isDm} />
        )}
      </section>
    </div>
  );
}

export function DeleteCharacterModal({
  character,
  onClose,
  onDelete,
}: {
  character: SheetCharacter;
  onClose: () => void;
  onDelete: (input?: {
    characterId: string;
    expectedVersion?: number;
  }) => Promise<void>;
}) {
  const initialCharacter = useRef(character).current;
  const [confirmation, setConfirmation] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");
  const matches = confirmation.trim() === initialCharacter.name;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!matches) return;
    setDeleting(true);
    setError("");
    try {
      await onDelete({
        characterId: initialCharacter.characterId,
        expectedVersion: initialCharacter.version,
      });
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Could not delete the character.",
      );
      setDeleting(false);
    }
  }

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={onClose}>
      <section
        className="modal delete-character-modal ornamental-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-character-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <button className="modal-close" aria-label="Close" onClick={onClose}>
          <X />
        </button>
        <p className="eyebrow">Permanent deletion</p>
        <h2 id="delete-character-title">Remove {initialCharacter.name}?</h2>
        <p className="modal-intro">
          {isDemoMode
            ? "This deletes the character and their demo records from this browser."
            : "This removes the character from the active roster. Their campaign records remain in the database. You cannot undo removal here."}
        </p>
        <form onSubmit={submit}>
          <label>
            Type <strong>{initialCharacter.name}</strong> to confirm
            <input
              value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)}
              autoFocus
              autoComplete="off"
            />
          </label>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <div className="delete-actions">
            <button
              type="button"
              className="secondary-action"
              onClick={onClose}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="danger-action"
              disabled={!matches || deleting}
            >
              <Trash2 size={17} />
              {deleting ? "Removing…" : "Remove character"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
