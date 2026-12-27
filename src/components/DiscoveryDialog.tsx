import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { addresses } from "../../shared/mapEditor";
import type { WorldFact } from "../../shared/knowledge";
import { revealChoices } from "../../shared/disclosures";
import { siteLabel } from "../../shared/knowledge";
import { loadWorldAtlas, postSheetAction } from "../google-sheets-api";
import { savedHexes, type AtlasHex } from "../app/worldAtlas";
import { useWorldPresence, type WorldContext } from "./WorldPresence";
import { RevealForm } from "./RevealDiscovery";
import "./PlaceDirectory.css";
import "./WorldKnowledge.css";

export default function DiscoveryDialog({
  controller,
  close,
}: {
  controller: WorldContext;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [hexes, setHexes] = useState<AtlasHex[]>();
  const [code, setCode] = useState("");
  const [address, pick] = useState<{ hex: AtlasHex; facts: WorldFact[] }>();
  const [at, select] = useState("");
  const [message, tell] = useState("");
  const [busy, wait] = useState(false);
  const [error, warn] = useState("");
  const m = useWorldPresence(controller, hexes);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    let active = true;
    loadWorldAtlas()
      .then(savedHexes)
      .then((h) => {
        if (active) setHexes(h);
      })
      .catch(() => {
        if (active) warn("The atlas could not be opened. Close and try again.");
      });
    return () => {
      active = false;
      el.close();
    };
  }, []);
  async function openHex() {
    const hex = hexes?.find((h) => h.id === code.trim().toUpperCase());
    if (!hex?.hexId) {
      warn("Choose a regional hex from the atlas.");
      return;
    }
    wait(true);
    warn("");
    tell("");
    try {
      const r = await postSheetAction("world.local", { hexId: hex.hexId });
      if (r.role !== "dm" || r.hexId !== hex.hexId)
        throw Error("Check DM access.");
      pick({ hex, facts: r.facts });
      select("");
    } catch {
      warn("Could not load published details. Try again.");
    } finally {
      wait(false);
    }
  }
  const facts = new Map(address?.facts.map((f) => [f.place.cellKey, f]));
  function dismiss() {
    if (!dialog.current?.querySelector("fieldset:disabled")) close();
  }
  return createPortal(
    <dialog
      ref={dialog}
      aria-labelledby="reveal-title"
      className="place-directory discovery-dialog"
      onCancel={(e) => {
        e.preventDefault();
        dismiss();
      }}
    >
      <header>
        <div>
          <small>DM · WORLD</small>
          <h2 id="reveal-title">Reveal discovery</h2>
        </div>
        <button onClick={dismiss}>Close</button>
      </header>
      {message && <p role="status">{message}</p>}
      {!address ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void openHex();
          }}
        >
          <label>
            Regional hex
            <input
              list="reveal-hexes"
              placeholder="e.g. M4"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
            />
          </label>
          <datalist id="reveal-hexes">
            {hexes?.map((h) => (
              <option key={h.id} value={h.id}>
                {h.name}
              </option>
            ))}
          </datalist>
          <button className="place-primary" disabled={!hexes || busy}>
            {busy ? "Opening…" : "Open hex"}
          </button>
        </form>
      ) : !at ? (
        <>
          <div className="where-head">
            <strong>{address.hex.id} · Published details</strong>
            <button
              onClick={() => {
                pick(undefined);
                tell("");
              }}
            >
              Change hex
            </button>
          </div>
          {address.facts.some((f) => f.place.cellKey && f.terrain) ? (
            <button
              type="button"
              className="place-primary"
              onClick={() => select("area")}
            >
              Reveal map area
            </button>
          ) : (
            <p role="status">
              No published terrain. To lift fog, open World → {address.hex.id} →
              Edit map → Review &amp; publish, then return here. Text alone adds
              a note.
            </p>
          )}
          <label>
            Choose a subhex or place
            <select
              value={at}
              onChange={(e) => {
                select(e.target.value);
                tell("");
              }}
            >
              <option value="">Choose…</option>
              <option value="region">Regional rumor · no subhex</option>
              {addresses.map((k) => {
                const f = facts.get(k);
                const labels = revealChoices(k, f).sites.map(siteLabel);
                return (
                  <option key={k} value={k}>
                    {[
                      k,
                      ...labels,
                      ...(!labels.length && f?.terrain ? [f.terrain] : []),
                    ].join(" · ")}
                  </option>
                );
              })}
            </select>
          </label>
          <p>
            For a regional rumor, write the report without a precise location.
            To share a published place, choose its subhex.
          </p>
        </>
      ) : (
        <RevealForm
          hex={address.hex}
          at={at === "region" || at === "area" ? "" : at}
          areaFacts={at === "area" ? address.facts : undefined}
          model={m}
          fact={facts.get(at)}
          close={() => select("")}
          reload={(msg) => {
            tell(msg);
            select("");
            pick(undefined);
          }}
        />
      )}
      {error && <p role="alert">{error}</p>}
    </dialog>,
    document.body,
  );
}
