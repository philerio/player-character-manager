import { useState } from "react";
import { sceneLimits, type RefereeNotes } from "../../shared/adventure";
import type { ChatPage } from "../../shared/dialogue";
import { postSheetAction } from "../google-sheets-api";
import { errorMessage } from "../app/errors";

export function AdventureNotes({
  thread,
  preparation,
  saved,
  closed,
}: {
  thread: string;
  preparation: ChatPage["preparation"];
  saved: RefereeNotes;
  closed: boolean;
}) {
  const [draft, edit] = useState<RefereeNotes>();
  const [confirmed, confirm] = useState<RefereeNotes>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // A chat refresh can arrive before a save returns. Never reset text being edited.
  const latest =
    confirmed && confirmed.version > saved.version ? confirmed : saved;
  const changed = draft && draft.version !== latest.version;
  async function save() {
    if (!draft || changed || closed || busy) return;
    setBusy(true);
    setError("");
    try {
      confirm(
        await postSheetAction("adventure.notes", {
          thread,
          expectedVersion: draft.version,
          notes: draft.notes,
        }),
      );
      edit(undefined);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="chat-bio adventure-notes">
      <summary>
        Private notes{draft ? " · unsaved" : ""}
        <strong>{closed ? "View" : "Edit"}</strong>
      </summary>
      <div>
        {preparation?.location && (
          <p>
            <b>Location</b> · {preparation.location}
          </p>
        )}
        {preparation?.cue && (
          <p>
            <b>When to begin</b> · {preparation.cue}
          </p>
        )}
        {preparation?.notes && <p>{preparation.notes}</p>}
        <textarea
          aria-label="Private adventure notes"
          placeholder="Only you can see these notes"
          maxLength={sceneLimits.notes}
          rows={3}
          readOnly={closed || busy}
          value={draft?.notes ?? latest.notes}
          onChange={(e) => {
            setError("");
            edit({
              version: draft?.version ?? latest.version,
              notes: e.target.value,
            });
          }}
        />
        {changed ? (
          <p role="alert">
            Saved elsewhere. Copy your edits before using the saved version.
          </p>
        ) : (
          error && <p role="alert">{error}</p>
        )}
        {draft && (
          <div className="chat-controls">
            <button
              type="button"
              className="chat-link"
              disabled={busy}
              onClick={() => {
                edit(undefined);
                setError("");
              }}
            >
              {changed ? "Use saved notes" : "Cancel"}
            </button>
            {!closed && !changed && (
              <button
                type="button"
                className="chat-send"
                disabled={busy}
                onClick={save}
              >
                {busy ? "Saving…" : "Save notes"}
              </button>
            )}
          </div>
        )}
      </div>
    </details>
  );
}
