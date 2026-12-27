import { useEffect, useState } from "react";
import { AtlasViewport, centered, type Camera } from "./AtlasViewport";
import { loadWorldAtlas } from "../google-sheets-api";
import { savedHexes, type AtlasHex } from "../app/worldAtlas";
import type { Registry } from "../../shared/diplomacy";
import "./WorldView.css";
import "./DiplomaticMap.css";

// This is the public regional atlas. Picking a destination never opens World
// or issues a presence, exploration or travel command.
export function DiplomaticMap({
  code,
  book,
  choose,
}: {
  code?: string;
  book?: Registry;
  choose?: (id: string) => void;
}) {
  const [items, set] = useState<AtlasHex[]>();
  const [selected, pick] = useState(code);
  const [view, move] = useState<Camera>(() => centered("region"));
  const [error, fail] = useState(false);
  useEffect(() => {
    let live = true;
    loadWorldAtlas()
      .then(savedHexes)
      .then((hexes) => {
        if (!live) return;
        set(hexes);
        const h = hexes.find((x) => x.id === code);
        if (h) move({ x: h.x, y: h.y, zoom: 5 });
      })
      .catch(() => {
        if (live) fail(true);
      });
    return () => {
      live = false;
    };
  }, [code]);
  if (!items)
    return (
      <p role="status">
        {error
          ? "Map unavailable. Try again from the record."
          : "Opening regional map…"}
      </p>
    );
  const hex = items.find((x) => x.id === selected);
  const options =
    book?.factions.filter((f) => f.hex && f.hex === selected) ?? [];
  return (
    <div className="diplomatic-map">
      <AtlasViewport
        map="region"
        hexes={items}
        view={view}
        update={move}
        selected={hex}
        openRegion={() => {}}
        inspect={(h) => {
          pick(h.id);
          move((v) => ({ x: h.x, y: h.y, zoom: Math.max(4, v.zoom) }));
        }}
      />
      {hex ? (
        <p>
          <strong>{hex.name || "Hex " + hex.id}</strong>
          {hex.name && " · " + hex.id}
        </p>
      ) : (
        <p>Select a destination in Damocles.</p>
      )}
      {choose &&
        hex &&
        (options.length ? (
          options.map((f) => (
            <button key={f.id} type="button" onClick={() => choose(f.id)}>
              Choose {f.name}
            </button>
          ))
        ) : (
          <span>No known faction here.</span>
        ))}
    </div>
  );
}
