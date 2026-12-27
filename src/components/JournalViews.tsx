import { BookOpen, Pencil, Plus, Send, Trash2, X } from "lucide-react";
import { FormEvent, useEffect, useState, useRef } from "react";
import { type SheetJournalEntry } from "../google-sheets-api";

import "./JournalViews.css";
export type OpenNote = {
  title: string;
  tags: string;
  notes: string;
  updatedAt?: string;
};
export function JournalView({
  hasDraft,
  characterName,
  discordEnabled,
  entries,
  onAdd,
  onEdit,
  onSend,
}: {
  hasDraft?: (id?: string) => boolean;
  characterName: string;
  discordEnabled: boolean;
  entries: SheetJournalEntry[];
  onAdd: () => void;
  onEdit: (entry: SheetJournalEntry) => void;
  onSend: (entry: SheetJournalEntry) => Promise<void>;
}) {
  const [expandedEntries, setExpandedEntries] = useState<Set<string>>(
    new Set(),
  );
  const [sendingEntryId, setSendingEntryId] = useState("");
  const [sentEntryId, setSentEntryId] = useState("");
  const [sendError, setSendError] = useState("");
  const [confirmEntry, setConfirmEntry] = useState<SheetJournalEntry | null>(
    null,
  );

  useEffect(() => {
    setExpandedEntries(new Set());
  }, [characterName]);

  useEffect(() => {
    if (!confirmEntry) return;

    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !sendingEntryId) setConfirmEntry(null);
    };

    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [confirmEntry, sendingEntryId]);

  return (
    <section className="journal-page">
      <div className="page-title">
        <div>
          <p className="eyebrow">Player notes</p>
          <h1>Campaign Journal</h1>
          <p>Notes recorded for {characterName || "this character"}.</p>
        </div>
        <div className="page-title-actions">
          <button className="primary-action" onClick={onAdd}>
            {hasDraft?.() ? (
              <>
                <Pencil size={18} /> Resume entry
              </>
            ) : (
              <>
                <Plus size={19} /> Add Entry
              </>
            )}
          </button>
        </div>
      </div>
      {entries.length ? (
        <div className="journal-grid">
          {entries.map((entry) => {
            const tags = entry.category
              .split(",")
              .map((tag) => tag.trim())
              .filter(Boolean);
            const isLong = entry.notes.length > 240;
            const expanded = expandedEntries.has(entry.entryId);
            return (
              <article
                className="ornamental-card journal-entry"
                key={entry.entryId}
              >
                <div className="journal-entry-heading">
                  <div className="entry-tags">
                    {tags.map((tag) => (
                      <span className="entry-tag" key={tag}>
                        {tag}
                      </span>
                    ))}
                  </div>
                  <button
                    className="journal-edit-button"
                    aria-label={`Edit ${entry.title}`}
                    onClick={() => onEdit(entry)}
                  >
                    {hasDraft?.(entry.entryId) && "Resume edit "}
                    <Pencil size={16} />
                  </button>
                </div>
                <h2>{entry.title}</h2>
                {entry.syncPending && (
                  <p className="data-refresh-note">
                    Awaiting campaign confirmation
                  </p>
                )}
                <p
                  className={
                    expanded ? "journal-note expanded" : "journal-note"
                  }
                >
                  {expanded || !isLong
                    ? entry.notes
                    : `${entry.notes.slice(0, 240).trimEnd()}…`}
                </p>
                {isLong && (
                  <button
                    className="text-button"
                    onClick={() =>
                      setExpandedEntries((current) => {
                        const next = new Set(current);
                        if (next.has(entry.entryId)) next.delete(entry.entryId);
                        else next.add(entry.entryId);
                        return next;
                      })
                    }
                  >
                    {expanded ? "Show less ↑" : "Read note →"}
                  </button>
                )}
                {discordEnabled && (
                  <button
                    className="journal-discord-button"
                    aria-label={`Send ${entry.title} to Discord character thread`}
                    title="Send to Discord"
                    disabled={Boolean(sendingEntryId)}
                    onClick={() => setConfirmEntry(entry)}
                  >
                    <Send size={16} />
                    <span className="sr-only">
                      {sentEntryId === entry.entryId
                        ? "Sent"
                        : "Send to Discord"}
                    </span>
                  </button>
                )}
              </article>
            );
          })}
        </div>
      ) : (
        <div className="ornamental-card empty-journal">
          <BookOpen size={34} />
          <h2>No journal entries yet</h2>
          <p>
            {hasDraft?.()
              ? "Your first entry is still a draft."
              : "Add the first note for " +
                (characterName || "this character") +
                "."}
          </p>
        </div>
      )}
      {sendError && (
        <p className="form-error journal-send-error" role="alert">
          {sendError}
        </p>
      )}
      {confirmEntry && (
        <div
          className="modal-backdrop discord-confirm-backdrop"
          role="presentation"
          onClick={(event) => {
            if (event.target === event.currentTarget && !sendingEntryId)
              setConfirmEntry(null);
          }}
        >
          <section
            className="modal-card discord-confirm-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="discord-confirm-title"
          >
            <button
              className="discord-confirm-close"
              type="button"
              aria-label="Close send confirmation"
              disabled={Boolean(sendingEntryId)}
              onClick={() => setConfirmEntry(null)}
            >
              <X size={20} />
            </button>
            <h2 id="discord-confirm-title">
              Send to Discord character thread?
            </h2>
            <div className="discord-confirm-actions">
              <button
                className="secondary-action"
                type="button"
                disabled={Boolean(sendingEntryId)}
                onClick={() => setConfirmEntry(null)}
              >
                Cancel
              </button>
              <button
                className="primary-action"
                type="button"
                disabled={Boolean(sendingEntryId)}
                onClick={async () => {
                  const entry = confirmEntry;
                  setSendingEntryId(entry.entryId);
                  setSentEntryId("");
                  setSendError("");
                  try {
                    await onSend(entry);
                    setSentEntryId(entry.entryId);
                    setConfirmEntry(null);
                  } catch (caught) {
                    setSendError(
                      caught instanceof Error
                        ? caught.message
                        : "Could not send the note to Discord.",
                    );
                  } finally {
                    setSendingEntryId("");
                  }
                }}
              >
                {sendingEntryId ? "Sending…" : "Send"}
              </button>
            </div>
          </section>
        </div>
      )}
    </section>
  );
}

export function JournalEntryModal({
  draft,
  remember,
  entry,
  onClose,
  onSave,
  onDelete,
}: {
  draft?: OpenNote;
  remember?: (note?: OpenNote) => void;
  entry: SheetJournalEntry | null;
  onClose: () => void;
  onSave: (input: {
    title: string;
    tags: string[];
    notes: string;
  }) => Promise<void>;
  onDelete?: () => Promise<void>;
}) {
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");

  const dialog = useRef<HTMLDialogElement>(null);
  const [initial] = useState(draft);
  const [changed, mark] = useState(!!draft);
  const stale = !!initial && initial.updatedAt !== entry?.updatedAt;
  useEffect(() => {
    const node = dialog.current!;
    node.showModal?.();
    node.querySelector("input")?.focus();
    return () => node.close?.();
  }, []);
  function update(form: HTMLFormElement) {
    const data = new FormData(form);
    const note = {
      title: String(data.get("title") || ""),
      tags: String(data.get("tags") || ""),
      notes: String(data.get("notes") || ""),
      updatedAt: initial?.updatedAt ?? entry?.updatedAt,
    };
    const dirty =
      note.title !== (entry?.title ?? "") ||
      note.tags !== (entry?.category ?? "") ||
      note.notes !== (entry?.notes ?? "");
    mark(dirty);
    remember?.(dirty ? note : undefined);
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || deleting || stale) return;
    const data = new FormData(event.currentTarget);
    const tags = String(data.get("tags") || "")
      .split(",")
      .map((tag) => tag.trim())
      .filter(Boolean)
      .slice(0, 12);
    setSaving(true);
    setError("");
    try {
      await onSave({
        title: String(data.get("title") || "").trim(),
        tags,
        notes: String(data.get("notes") || "").trim(),
      });
      remember?.();
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Could not save the journal entry.",
      );
      setSaving(false);
    }
  }

  async function remove() {
    if (
      !onDelete ||
      !window.confirm(`Delete “${entry?.title}”? This cannot be undone.`)
    )
      return;
    setDeleting(true);
    setError("");
    try {
      await onDelete();
      remember?.();
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Could not delete the journal entry.",
      );
      setDeleting(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      className="modal journal-modal"
      aria-labelledby="journal-entry-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!saving && !deleting) onClose();
      }}
    >
      <button
        type="button"
        disabled={saving || deleting}
        className="modal-close"
        aria-label="Close"
        onClick={onClose}
      >
        <X />
      </button>
      <p className="eyebrow">Campaign journal</p>
      <h2 id="journal-entry-title">{entry ? "Edit Note" : "Add Note"}</h2>
      <form onSubmit={submit} onInput={(e) => update(e.currentTarget)}>
        <label>
          Title
          <input
            name="title"
            defaultValue={initial?.title ?? entry?.title ?? ""}
            autoFocus
            required
            maxLength={160}
          />
        </label>
        <label>
          Tags
          <input
            name="tags"
            defaultValue={initial?.tags ?? entry?.category ?? ""}
            placeholder="NPC, Location, Quest"
            maxLength={240}
          />
          <small>Separate multiple tags with commas.</small>
        </label>
        <label>
          Note
          <textarea
            name="notes"
            defaultValue={initial?.notes ?? entry?.notes ?? ""}
            required
            maxLength={12000}
            rows={9}
          />
        </label>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        {stale ? (
          <p role="alert">
            This note changed since you began editing. Copy your text before
            discarding the draft to see the latest entry.
          </p>
        ) : (
          changed &&
          remember && (
            <small>
              Closing keeps this draft until you sign out or reload.
            </small>
          )
        )}
        <div className="journal-modal-actions">
          <button
            className="primary-action"
            type="submit"
            disabled={saving || deleting || stale}
          >
            {saving ? "Saving…" : entry ? "Save Changes" : "Add Note"}
          </button>
          {changed && remember && (
            <button
              className="text-button"
              type="button"
              disabled={saving || deleting}
              onClick={() => {
                if (window.confirm("Discard these unsaved changes?")) {
                  remember();
                  onClose();
                }
              }}
            >
              Discard draft
            </button>
          )}
          {onDelete && !stale && (
            <button
              className="edit-delete-button"
              type="button"
              aria-label="Delete note"
              title="Delete note"
              onClick={() => void remove()}
              disabled={saving || deleting}
            >
              <Trash2 size={18} />
            </button>
          )}
        </div>
      </form>
    </dialog>
  );
}
