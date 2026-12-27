import { useEffect, useRef, useState } from "react";
import { ChevronRight, ScrollText } from "lucide-react";
import type { MapHolding } from "../../shared/presence";
import { postSheetAction } from "../google-sheets-api";
import type { PresenceModel } from "./WorldPresence";
import type { AtlasHex } from "../app/worldAtlas";
import "./HexGrant.css";

function HoldingLinks({
  holdings,
  inspect,
}: {
  holdings: MapHolding[];
  inspect: (id: string) => void;
}) {
  return (
    <>
      {holdings.map((t) => (
        <div key={t.territoryId} className="holding-status">
          <b>
            {t.name} · {t.owner}
            {t.held ? " · On hold" : ""}
          </b>
          <button
            type="button"
            className="atlas-open"
            onClick={() => inspect(t.territoryId)}
          >
            Holding record <ChevronRight size={16} />
          </button>
          <small>
            To transfer land, use Raids &amp; control → Change control.
          </small>
        </div>
      ))}
    </>
  );
}

export function HexGrant({
  hexId,
  estates,
  inspect,
  start,
}: {
  hexId: string;
  estates: MapHolding[];
  inspect: (id: string) => void;
  start: (hexId: string) => void;
}) {
  const existing = estates.filter((h) => h.hexId === hexId);
  return existing.length ? (
    <HoldingLinks holdings={existing} inspect={inspect} />
  ) : (
    <button
      type="button"
      className="grant-hex"
      aria-haspopup="dialog"
      onClick={() => start(hexId)}
    >
      <ScrollText size={16} /> Grant {hexId.split("/").at(-1)} to a character
    </button>
  );
}

export function GrantDialog({
  model,
  initial,
  hexes,
  estates,
  close,
  inspect,
  done,
}: {
  model: PresenceModel;
  initial: string;
  hexes: AtlasHex[];
  estates: MapHolding[];
  close: () => void;
  inspect: (id: string) => void;
  done: (id: string) => void;
}) {
  const [hexId, chooseHex] = useState(initial);
  const code = hexes.find((h) => h.hexId === hexId)?.id;
  const existing = estates.filter((h) => h.hexId === hexId);
  const occupied = existing.length > 0;
  const ref = useRef<HTMLDialogElement>(null);
  const [name, rename] = useState("");
  const [characterId, select] = useState("");
  const [review, setReview] = useState<{
    name: string;
    characterId: string;
    owner: string;
    commandId: string;
  }>();
  const [busy, setBusy] = useState(false);
  const [issue, fail] = useState("");
  const people = model.pcs
    .map((pc) => ({
      id: pc.characterId,
      label: pc.name + " · " + model.owners.get(pc.playerId),
    }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const owner = people.find((p) => p.id === characterId)?.label;
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  async function grant() {
    if (!review || busy || occupied || !code) return;
    setBusy(true);
    fail("");
    try {
      const r = await postSheetAction("world.grantHex", {
        characterId: review.characterId,
        commandId: review.commandId,
        name: review.name,
        hexId,
      });
      done(r.territoryId);
    } catch (e) {
      fail(
        e instanceof Error
          ? e.message
          : "Check the holding record before trying again.",
      );
      setBusy(false);
    }
  }
  return (
    <dialog
      ref={ref}
      className="hex-grant"
      aria-labelledby="hex-grant-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <h2 id="hex-grant-title">
        {review ? "Confirm grant" : "Grant land"}
        {code && " · " + code}
      </h2>
      <p>Whole regional hex · All 61 subhexes</p>
      {!review && (
        <label>
          Damocles hex
          <select
            name="hex"
            value={hexId}
            onChange={(e) => {
              chooseHex(e.target.value);
              fail("");
            }}
          >
            <option value="">Choose a hex</option>
            {hexes.map((h) => (
              <option key={h.hexId} value={h.hexId}>
                {h.id}
                {h.name && " · " + h.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {occupied ? (
        <>
          <p>{code} already has a holding.</p>
          <HoldingLinks holdings={existing} inspect={inspect} />
        </>
      ) : review ? (
        <>
          <p>
            Grant <strong>{review.name}</strong> to{" "}
            <strong>{review.owner}</strong>?
          </p>
          <p>
            The new holding starts with an empty treasury. This preserves the
            map and leaves discoveries unchanged.
          </p>
        </>
      ) : (
        <>
          <label>
            Player character
            <select
              name="recipient"
              value={characterId}
              onChange={(e) => select(e.target.value)}
            >
              <option value="">Choose a character</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
          {!people.length && <p>No active player characters available.</p>}
          <label>
            Holding name
            <input
              maxLength={100}
              value={name}
              onChange={(e) => rename(e.target.value)}
            />
          </label>
        </>
      )}
      {issue && <p role="alert">{issue}</p>}
      <div>
        <button type="button" disabled={busy} onClick={close}>
          Cancel
        </button>
        {occupied ? null : review ? (
          <>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setReview(undefined);
                fail("");
              }}
            >
              Edit
            </button>
            <button
              type="button"
              className="primary-action"
              disabled={busy}
              onClick={() => void grant()}
            >
              {busy ? "Granting…" : "Confirm grant"}
            </button>
          </>
        ) : (
          <button
            type="button"
            className="primary-action"
            disabled={!code || !owner || !name.trim()}
            onClick={() =>
              owner &&
              setReview({
                characterId,
                name: name.trim(),
                owner,
                commandId: crypto.randomUUID(),
              })
            }
          >
            Review grant
          </button>
        )}
      </div>
    </dialog>
  );
}
