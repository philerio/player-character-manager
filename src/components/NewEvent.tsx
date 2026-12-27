import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { MessagesSquare } from "lucide-react";
import type { ChatAddress } from "../../shared/dialogue";
import type { CommandTarget } from "../app/services/commandCenter";
import { postSheetAction } from "../google-sheets-api";
import { errorMessage } from "../app/errors";

export function NewEvent({
  rows,
  busy,
  lock,
  started,
  beforeLeave,
}: {
  rows: CommandTarget[];
  busy: boolean;
  lock: (busy: boolean) => void;
  started: (address: ChatAddress) => void;
  beforeLeave: RefObject<(() => boolean) | null>;
}) {
  const [characterId, select] = useState("");
  const [title, name] = useState("");
  const [body, write] = useState("");
  const [issue, fail] = useState("");
  const pending = useRef<{ key: string; commandId: string } | null>(null);
  const sending = useRef(false);
  const recipient = rows.find((row) => row.characterId === characterId);
  useLayoutEffect(() => {
    beforeLeave.current = () =>
      !sending.current &&
      (!(title.trim() || body.trim()) ||
        window.confirm("Discard this unsent event?"));
    return () => {
      beforeLeave.current = null;
    };
  }, [beforeLeave, title, body]);
  async function start() {
    if (busy || sending.current || !recipient || !title.trim()) return;
    const message = { characterId, title: title.trim(), body: body.trim() };
    const key = JSON.stringify(message);
    if (pending.current?.key !== key)
      pending.current = { key, commandId: crypto.randomUUID() };
    sending.current = true;
    lock(true);
    fail("");
    try {
      const result = await postSheetAction("chat.start", {
        ...message,
        commandId: pending.current.commandId,
      });
      started({ characterId: result.characterId, thread: result.thread });
    } catch (e) {
      fail(errorMessage(e));
    } finally {
      sending.current = false;
      lock(false);
    }
  }
  return (
    <form
      className="new-event-chat"
      onSubmit={(e) => {
        e.preventDefault();
        void start();
      }}
    >
      <h2>New event</h2>
      <p>
        Start a chat in the character’s Events tab. You can grant land or a
        business from the conversation.
      </p>
      <label>
        Player character
        <select
          name="character"
          required
          disabled={busy}
          value={characterId}
          onChange={(e) => select(e.target.value)}
        >
          <option value="">Choose a character</option>
          {rows.map((r) => (
            <option key={r.characterId} value={r.characterId}>
              {r.name} · {r.owner}
            </option>
          ))}
        </select>
      </label>
      {!rows.length && <p>No active player characters available.</p>}
      <label>
        Event title
        <input
          name="title"
          disabled={busy}
          value={title}
          maxLength={120}
          required
          onChange={(e) => name(e.target.value)}
        />
      </label>
      <label>
        Opening message (optional)
        <textarea
          name="body"
          disabled={busy}
          value={body}
          maxLength={2000}
          rows={4}
          onChange={(e) => write(e.target.value)}
        />
      </label>
      {issue && <p role="alert">{issue}</p>}
      <button
        type="submit"
        className="event-primary"
        disabled={busy || !recipient || !title.trim()}
      >
        <MessagesSquare size={17} /> {busy ? "Opening…" : "Start chat"}
      </button>
    </form>
  );
}
