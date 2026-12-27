import { useState, useRef } from "react";
import type { ChatPage } from "../../shared/dialogue";
import type { SharedHex } from "../../shared/geography";
import { loadWorldAtlas, postSheetAction } from "../google-sheets-api";
import { errorMessage } from "../app/errors";
import { adventureChanged } from "./openAdventure";
import { AdventureAwards } from "./AdventureAwards";

function ReturnLocation({
  thread,
  characterId,
  name,
  chosen,
}: {
  thread: string;
  characterId: string;
  name: string;
  chosen: (s: string) => void;
}) {
  const [places, show] = useState<SharedHex[]>();
  const [text, edit] = useState("");
  const pending = useRef<{ hexId: string | null; id: string } | undefined>(
    undefined,
  );
  const [busy, lock] = useState(false);
  const [error, fail] = useState("");
  const search = text.trim().toLowerCase();
  const destination = places?.find(
    (p) =>
      p.code.toLowerCase() === search || p.caption?.toLowerCase() === search,
  );
  async function start() {
    lock(true);
    fail("");
    try {
      show((await loadWorldAtlas()).hexes);
    } catch (e) {
      fail(errorMessage(e));
    } finally {
      lock(false);
    }
  }
  async function choose(hexId: string | null) {
    if (busy) return;
    lock(true);
    fail("");
    try {
      if (pending.current?.hexId !== hexId)
        pending.current = { hexId, id: crypto.randomUUID() };
      const saved = await postSheetAction("adventure.return", {
        thread,
        characterId,
        hexId,
        commandId: pending.current.id,
      });
      chosen(saved.destination);
      adventureChanged();
    } catch (e) {
      fail(errorMessage(e));
    } finally {
      lock(false);
    }
  }
  return (
    <div className="adventure-return">
      {!places ? (
        <button type="button" disabled={busy} onClick={start}>
          Choose where {name} returns
        </button>
      ) : (
        <>
          <label>
            Return to Damocles
            <input
              list="adventure-places"
              placeholder="Settlement or regional hex"
              autoComplete="off"
              value={text}
              disabled={busy}
              onChange={(e) => edit(e.target.value)}
            />
          </label>
          <datalist id="adventure-places">
            {places.map((p) => (
              <option key={p.hexId} value={p.caption ?? p.code}>
                {p.caption ? p.code : ""}
              </option>
            ))}
          </datalist>
          <small>
            Choose once for {name}. Traveling first gives up this choice.
          </small>
          <div className="chat-controls">
            <button
              type="button"
              disabled={busy}
              onClick={() => show(undefined)}
            >
              Cancel
            </button>
            <button type="button" disabled={busy} onClick={() => choose(null)}>
              Stay here
            </button>
            <button
              type="button"
              disabled={busy || !destination}
              onClick={() => choose(destination!.hexId)}
              className="chat-send"
            >
              Return{destination ? " · " + destination.code : ""}
            </button>
          </div>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

export function AdventureAfter({
  data,
  pc,
  refresh,
}: {
  data: ChatPage;
  pc: { name: string; id: string } | undefined;
  refresh: () => void;
}) {
  const { thread, conclusion: s, revision, returnOptions } = data;
  const [drafts, edit] = useState<Record<string, string>>({});
  const [returns, save] = useState<Record<string, string>>({});
  const [busy, lock] = useState(false);
  const [error, fail] = useState("");
  const pending = useRef<{ key: string; id: string } | undefined>(undefined);
  if (!s || !thread) return null;
  const characterId = pc?.id ?? data.characterId;
  const body = drafts[characterId] ?? "";
  const destination = returns[characterId];
  return (
    <div className="adventure-after">
      <details>
        <summary>Party awards · {s.label}</summary>
        <div>
          <small>
            {s.days === 0
              ? "Same day"
              : s.days + " " + (s.days === 1 ? "day" : "days") + " elapsed"}
          </small>
          <AdventureAwards summary={s} />
        </div>
      </details>
      {pc &&
        (destination ? (
          <p>
            {pc.name} · {destination}
          </p>
        ) : (
          returnOptions?.includes(pc.id) && (
            <ReturnLocation
              key={pc.id}
              thread={thread}
              name={pc.name}
              characterId={pc.id}
              chosen={(v) => save((r) => ({ ...r, [pc.id]: v }))}
            />
          )
        ))}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!body.trim() || busy) return;
          lock(true);
          fail("");
          const key = JSON.stringify([characterId, body, revision]);
          if (pending.current?.key !== key)
            pending.current = { key, id: crypto.randomUUID() };
          try {
            await postSheetAction("adventure.discuss", {
              thread,
              characterId,
              body,
              expectedRevision: revision,
              commandId: pending.current.id,
            });
            edit((prev) => ({ ...prev, [characterId]: "" }));
            pending.current = undefined;
          } catch (e) {
            fail(errorMessage(e));
          } finally {
            lock(false);
            refresh();
          }
        }}
      >
        <textarea
          rows={1}
          aria-label="Party discussion"
          placeholder="Discuss the split with the party…"
          maxLength={1200}
          value={body}
          disabled={busy}
          onChange={(e) => edit({ ...drafts, [characterId]: e.target.value })}
        />
        <button className="chat-send" disabled={busy || !body.trim()}>
          Send
        </button>
      </form>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
