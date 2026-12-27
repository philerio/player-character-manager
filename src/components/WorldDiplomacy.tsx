import { useState } from "react";
import { Flag, Handshake, MessagesSquare } from "lucide-react";
import { openDiplomacy } from "./openDiplomacy";
import { useRepresentatives, currentTerms } from "./useRepresentatives";
import type { Launch, Registry } from "../../shared/diplomacy";
import "./WorldDiplomacy.css";

export function WorldDiplomacy({ pc, hex }: { pc: string; hex: string }) {
  const { book, failed, refresh } = useRepresentatives(pc);

  if (!book)
    return failed ? <button onClick={refresh}>Retry diplomacy</button> : null;
  return <Authority key={hex} book={book} pc={pc} hex={hex} />;
}
function Authority({
  book,
  pc,
  hex,
}: {
  book: Registry;
  pc: string;
  hex: string;
}) {
  const [acting, act] = useState("self");
  const [choice, select] = useState("");
  const groups = book.factions.filter((g) => g.hex === hex);
  const f = groups.find((g) => g.id === choice) ?? groups[0];
  if (!f) return null;
  const as = book.capacities.find((x) => x.id === acting) ?? book.capacities[0];
  const launch: Launch = {
    hex,
    characterId: pc,
    capacity: as?.id,
    faction: f?.id,
  };
  const eligible = book.envoys.filter((e) => !e.busy).length;
  const linked =
    f &&
    (book.missions.some(
      (m) =>
        m.faction === f.id &&
        m.capacity === as?.id &&
        (m.back === undefined || m.back > book.now),
    ) ||
      currentTerms(book, f.id, as?.id).length > 0);
  return (
    <section className="local-authority">
      <h3>Diplomacy</h3>
      {groups.length > 1 ? (
        <label>
          To
          <select value={f.id} onChange={(e) => select(e.target.value)}>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <strong>{f.name}</strong>
      )}
      {book.capacities.length > 1 && (
        <label>
          As
          <select value={as?.id} onChange={(e) => act(e.target.value)}>
            {book.capacities.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {linked && (
        <button
          onClick={() => openDiplomacy({ ...launch, action: "relations" })}
        >
          <Handshake />
          View diplomatic relations
        </button>
      )}
      {f && book.present.includes(hex) && (
        <button onClick={() => openDiplomacy({ ...launch, action: "visit" })}>
          <MessagesSquare />
          Request audience
        </button>
      )}
      {f && (
        <button onClick={() => openDiplomacy({ ...launch, action: "envoy" })}>
          <Flag />
          Dispatch an envoy <small>{eligible} available</small>
        </button>
      )}
    </section>
  );
}
