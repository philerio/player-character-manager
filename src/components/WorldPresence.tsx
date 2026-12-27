import { waterPoint } from "./Fleet";
import {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { MapPin, RefreshCw } from "lucide-react";
import { localPosition } from "../../shared/geography";
import {
  samePlace,
  validLocation,
  type Place,
  type LocationRecord,
  type LocationChange,
} from "../../shared/presence";
import type { useAppController } from "../app/useAppController";
import { postSheetAction } from "../google-sheets-api";
import type { AtlasHex } from "../app/worldAtlas";
import { isDemoMode } from "../app/runtime";

import type { KnownSite } from "../../shared/disclosures";
import { campaignNow } from "../app/campaignClock";
import { deferredViews } from "./deferredViews";
import { WalkingPace } from "./WalkingPace";
import type { WalkCommand } from "../../shared/journey";
import { TripProgress } from "./TripProgress";
const Session = deferredViews(
  "tabletop session",
  () => import("./TabletopSession"),
).view(
  (m) => m.TabletopSession,
  (p) => p.close(),
);
export type WorldContext = Pick<
  ReturnType<typeof useAppController>,
  | "currentPlayer"
  | "permissions"
  | "characters"
  | "characterPlayers"
  | "selectedCharacter"
  | "selectCharacter"
>;

function describe(place: Place, hex: AtlasHex) {
  if (place.siteId) return hex.name + " (" + hex.id + ")";
  return "Hex " + hex.id + (place.cellKey ? " · Subhex " + place.cellKey : "");
}

export function useWorldPresence(c: WorldContext, hexes?: AtlasHex[] | null) {
  const dm = c.permissions.isDm && c.currentPlayer?.role === "dm";
  const [inspect, choose] = useState("");
  const owners = useMemo(
    () =>
      new Map(
        c.characterPlayers
          .filter((p) => p.role === "player" && p.active)
          .map((p) => [p.playerId, p.displayName]),
      ),
    [c.characterPlayers],
  );
  const pcs = useMemo(
    () => (dm ? c.characters.filter((pc) => owners.has(pc.playerId)) : []),
    [dm, c.characters, owners],
  );
  const pc = useMemo(
    () =>
      dm ? pcs.find((p) => p.characterId === inspect) : c.selectedCharacter,
    [dm, pcs, inspect, c.selectedCharacter],
  );
  const id = pc?.characterId;
  const scope = JSON.stringify([
    c.currentPlayer?.playerId,
    pc?.playerId,
    id,
    dm,
  ]);
  const [result, setResult] = useState<{
    scope: string;
    record?: LocationRecord;
    error?: string;
  }>();
  const [saving, setSaving] = useState(false);
  const sequence = useRef(0);
  const writing = useRef(false);
  // Start the player's location read alongside the atlas. Neither can
  // authorize a map until the record matches the loaded geography.
  const enabled = dm ? !!hexes : hexes !== null;
  const refresh = useCallback(
    async (warning?: string) => {
      if (
        !id ||
        !enabled ||
        isDemoMode ||
        writing.current ||
        document.hidden ||
        !navigator.onLine
      )
        return;
      const token = ++sequence.current;
      try {
        const record = await postSheetAction("world.location", {
          characterId: id,
        });
        if (!validLocation(record, id)) throw Error("Invalid location");
        if (token === sequence.current)
          setResult({ scope, record, error: warning });
      } catch {
        if (token === sequence.current)
          setResult({
            scope,
            error:
              warning || "Couldn’t verify this location. Refresh to try again.",
          });
      }
    },
    [scope, id, enabled],
  );
  useEffect(() => {
    setResult(undefined);
    writing.current = false;
    setSaving(false);
    if (!id || !enabled || isDemoMode) return;
    function check() {
      if (document.hidden || !navigator.onLine) {
        if (!writing.current) sequence.current++;
        setResult(
          navigator.onLine
            ? undefined
            : { scope, error: "Offline. Reconnect to check this location." },
        );
      } else void refresh();
    }
    const hide = () => {
      if (!writing.current) sequence.current++;
      setResult(undefined);
    };
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) check();
    };
    check();
    const timer = setInterval(check, 30000);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    window.addEventListener("pcm-travel-changed", check);
    window.addEventListener("online", check);
    window.addEventListener("offline", check);
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", restore);
    return () => {
      sequence.current++;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("focus", check);
      window.removeEventListener("pcm-travel-changed", check);
      window.removeEventListener("online", check);
      window.removeEventListener("offline", check);
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", restore);
    };
  }, [refresh, id, enabled, scope]);
  const active = result?.scope === scope && hexes ? result : undefined;
  const candidate =
    active?.record?.current ?? active?.record?.destination ?? undefined;
  const at =
    candidate &&
    (waterPoint(candidate.hexId) ??
      hexes?.find(
        (h) =>
          h.hexId === candidate.hexId &&
          (!candidate.siteId || candidate.siteId === h.siteId),
      ));
  const unknown = !!candidate && !at;
  const record = unknown ? undefined : active?.record;
  async function save(
    operation: LocationChange["operation"] | WalkCommand,
    target?: Place,
    knownSite?: string,
  ) {
    if (!record || !id || writing.current) return;
    writing.current = true;
    setSaving(true);
    const token = ++sequence.current;
    let warning: string | undefined;
    try {
      if (typeof operation === "object") {
        const ack = await postSheetAction("world.walk", operation);
        if (ack.characterId !== id)
          throw Error("Check the journey before retrying.");
        if (
          operation.operation === "start" &&
          operation.boarding &&
          !operation.boarding.boat
        )
          window.dispatchEvent(
            new CustomEvent("pcm-wallet-changed", { detail: id }),
          );
      } else {
        const ack = await postSheetAction("world.move", {
          knownSite,
          characterId: id,
          operation,
          expectedVersion: record.version,
          ...(target ? { target } : {}),
        });
        if (ack.characterId !== id || ack.version !== record.version + 1)
          throw Error("Unconfirmed location. Check the current position.");
      }
    } catch (error) {
      warning =
        error instanceof Error
          ? error.message
          : "Check the location before retrying.";
    }
    if (token !== sequence.current) return;
    writing.current = false;
    setSaving(false);
    setResult(
      navigator.onLine
        ? undefined
        : {
            scope,
            error:
              "Offline. Reconnect to confirm the location before retrying.",
          },
    );
    await refresh(warning);
    return !warning;
  }
  const place = record?.current ?? record?.destination ?? undefined;
  return {
    hexes,
    dm,
    owners,
    pcs,
    pc,
    choose,
    scope,
    record,
    place,
    at,
    saving,
    refresh,
    save,
    error: unknown
      ? "Couldn’t match this location to the map. Refresh to try again."
      : active?.error,
  };
}
export type PresenceModel = ReturnType<typeof useWorldPresence>;
export const PortContext = createContext<PresenceModel | null>(null);
type Model = PresenceModel;

function CharacterSearch({ model: m }: { model: Model }) {
  const [term, search] = useState("");
  const query = term.trim().toLowerCase();
  const matches = query
    ? m.pcs
        .filter((p) =>
          [p.name, m.owners.get(p.playerId)].some((s) =>
            s?.toLowerCase().includes(query),
          ),
        )
        .slice(0, 6)
    : [];
  return (
    <>
      <label htmlFor="location-character">Find a player character</label>
      <input
        id="location-character"
        type="search"
        autoComplete="off"
        placeholder="Character or player name"
        value={term}
        onChange={(e) => search(e.target.value)}
      />
      {query && !matches.length && <p role="status">No matching characters.</p>}
      {matches.map((p) => (
        <button
          className="atlas-result"
          key={p.characterId}
          onClick={() => m.choose(p.characterId)}
        >
          <strong>{p.name}</strong>
          <small>{m.owners.get(p.playerId)}</small>
        </button>
      ))}
    </>
  );
}

function Destination({
  model: m,
  hex,
  site,
  preview,
}: {
  model: Model;
  hex?: AtlasHex;
  site?: KnownSite;
  preview: (target: Place, knownSite?: string) => void;
}) {
  const here =
    m.record?.current?.hexId === hex?.hexId ? m.record?.current : undefined;
  const [precision, setPrecision] = useState(
    site?.cellKey
      ? "cell"
      : here?.siteId || (!m.dm && !here && hex?.siteId)
        ? "site"
        : here?.cellKey
          ? "cell"
          : "hex",
  );
  const [cell, changeCell] = useState(site?.cellKey ?? here?.cellKey ?? "");
  const [confirm, review] = useState<LocationChange["operation"]>();
  const r = m.record!;
  const travelling = r.state === "travelling";
  const available = !r.blockers.length;
  const canChoose =
    !!hex?.hexId && (m.dm || (!travelling && available && r.current));
  const key = cell.trim();
  const target: Place | undefined = hex?.hexId
    ? {
        hexId: hex.hexId,
        ...(precision === "site"
          ? { siteId: hex.siteId }
          : precision === "cell"
            ? { cellKey: key }
            : {}),
      }
    : undefined;
  const valid =
    !!target &&
    (precision !== "cell" || !!localPosition(key)) &&
    (precision !== "site" || !!hex?.siteId);
  const same = valid && r.current && samePlace(r.current, target);
  const knownSite =
    site?.cellKey && target?.cellKey === site.cellKey ? site.label : undefined;
  const label =
    target && hex
      ? [knownSite, describe(target, hex)].filter(Boolean).join(" · ")
      : "";
  if (confirm) {
    const arriving = confirm === "arrive";
    const destination = arriving ? describe(r.destination!, m.at!) : label;
    return (
      <div className="where-review">
        <p>
          {confirm === "depart"
            ? "Depart for "
            : arriving
              ? "Confirm arrival at "
              : "Place " + m.pc!.name + " at "}
          <strong>{destination}</strong>?
        </p>
        {confirm === "depart" && (
          <p>You’ll be in transit until arrival is recorded.</p>
        )}
        {confirm === "place" && travelling && (
          <p>This ends the current trip.</p>
        )}
        <button
          className="atlas-open"
          disabled={m.saving}
          onClick={() =>
            m.save(
              confirm,
              arriving ? undefined : target,
              confirm === "depart" ? knownSite : undefined,
            )
          }
        >
          {m.saving
            ? "Saving…"
            : confirm === "place"
              ? "Confirm placement"
              : arriving
                ? "Confirm arrival"
                : "Confirm departure"}
        </button>
        <button disabled={m.saving} onClick={() => review(undefined)}>
          Cancel
        </button>
      </div>
    );
  }
  return (
    <>
      {travelling && available && !r.walk && (
        <button className="atlas-open" onClick={() => review("arrive")}>
          Record arrival
        </button>
      )}
      {r.state === "unplaced" && !m.dm ? (
        <p>Ask the DM to set your starting location.</p>
      ) : null}
      {!available && (
        <details open={!m.dm}>
          <summary>Travel unavailable</summary>
          {r.blockers.map((b) => (
            <p key={b}>{b}</p>
          ))}
        </details>
      )}
      {canChoose && hex ? (
        <div className="where-target">
          {knownSite && (
            <p>
              <strong>{knownSite}</strong> · {site?.level} · {site?.date}
              <br />
              Plan a walk to the remembered location.
            </p>
          )}
          <label>
            Position in {hex.id}
            <select
              value={precision}
              onChange={(e) => setPrecision(e.target.value)}
            >
              {(m.dm || !hex.siteId || here) && (
                <option value="hex">
                  {m.dm || here ? "Regional hex only" : "Incoming edge"}
                </option>
              )}
              {hex.siteId && <option value="site">Inside {hex.name}</option>}
              <option value="cell">Three-mile subhex</option>
            </select>
          </label>
          {precision === "cell" && (
            <label>
              Subhex (column.row)
              <input
                aria-label="Subhex"
                value={cell}
                placeholder="e.g. 4.4"
                maxLength={7}
                onChange={(e) => changeCell(e.target.value)}
              />
            </label>
          )}
          {precision === "cell" && key && !valid && (
            <p role="alert">Use a printed cell such as 0.4, 4.4 or 8.4.</p>
          )}
          {same ? (
            <p>Already here.</p>
          ) : (
            <>
              {m.dm && !(r.tabletop && r.tabletop.until > campaignNow()) && (
                <button
                  className="atlas-open"
                  disabled={!valid}
                  onClick={() => review("place")}
                >
                  {r.state === "unplaced" ? "Place here" : "Correct location"}
                </button>
              )}
              {r.current &&
                (!r.party?.size || r.party.leading) &&
                available &&
                target &&
                r.current.hexId !== target.hexId && (
                  <button
                    className="route-trigger"
                    disabled={!valid}
                    onClick={() => preview(target, knownSite)}
                  >
                    Plan route
                  </button>
                )}
              {m.dm &&
                r.current &&
                available &&
                !r.party?.size &&
                !r.party?.soldiers && (
                  <button
                    className={m.dm ? "where-secondary" : "atlas-open"}
                    disabled={!valid}
                    onClick={() => review("depart")}
                  >
                    Depart for {hex.id}
                  </button>
                )}
            </>
          )}
        </div>
      ) : !hex && (m.dm || (r.current && available)) ? (
        <p>
          Select a hex on the map or search above to{" "}
          {m.dm ? "set a location." : "choose a destination."}
        </p>
      ) : null}
    </>
  );
}

export function WorldPresence({
  model: m,
  selected,
  site,
  focus,
  preview,
  onward,
}: {
  model: Model;
  selected?: AtlasHex;
  site?: KnownSite;
  focus: (hex: AtlasHex) => void;
  onward?: () => void;
  preview: (target: Place, knownSite?: string) => void;
}) {
  const { record, pc } = m;
  const [session, edit] = useState(false);
  const [receipt, notify] = useState("");
  return (
    <section className="world-presence" aria-label="Character location">
      <div className="where-head">
        <h2>Character location</h2>
        {pc && (
          <button
            aria-label="Refresh location"
            disabled={m.saving}
            onClick={() => m.refresh()}
          >
            <RefreshCw size={16} />
          </button>
        )}
      </div>
      {m.dm && (
        <>
          <button
            className="where-secondary"
            disabled={m.saving}
            onClick={() => {
              notify("");
              edit(true);
            }}
          >
            Record tabletop session
          </button>
          {session && (
            <Session
              model={m}
              selected={selected}
              close={() => edit(false)}
              saved={(id, count) => {
                edit(false);
                notify(
                  count === 1
                    ? "Placement saved."
                    : count + " placements saved.",
                );
                if (id === pc?.characterId) void m.refresh();
                else m.choose(id);
              }}
            />
          )}
          {receipt && <p role="status">{receipt}</p>}
        </>
      )}
      {!pc ? (
        m.dm ? (
          <CharacterSearch model={m} />
        ) : (
          <p>Select a character in Characters to see their location.</p>
        )
      ) : (
        <>
          <div className="where-actor">
            <strong>
              {pc.name}
              {m.dm && <small>{m.owners.get(pc.playerId)}</small>}
            </strong>
            {m.dm && (
              <button disabled={m.saving} onClick={() => m.choose("")}>
                Change
              </button>
            )}
          </div>
          {m.error && <p role="alert">{m.error}</p>}
          {record ? (
            <>
              <div className="where-current" aria-live="polite">
                {m.place && m.at ? (
                  <>
                    <span>
                      {record.state === "travelling"
                        ? "In transit to"
                        : "Currently at"}
                    </span>
                    <button onClick={() => focus(m.at!)}>
                      <MapPin size={17} />
                      {describe(m.place, m.at)}
                    </button>
                  </>
                ) : (
                  <span>Location not set</span>
                )}
              </div>
              {record.walk?.state === "arrived" && (
                <TripProgress model={m} onward={onward} />
              )}
              {record.journey && !record.walk && (
                <p>
                  Departed from {record.journey.origin.hexId.split("/").at(-1)}
                  {record.journey.origin.cellKey &&
                    " · " + record.journey.origin.cellKey}
                </p>
              )}
              {record.tabletop && (
                <div className="where-session">
                  <p>Tabletop arrival · {record.tabletop.arrived}</p>
                  <p>
                    Available from {record.tabletop.label} (
                    {record.tabletop.available}, midnight Eastern).
                  </p>
                  {m.dm && record.tabletop.note && (
                    <details>
                      <summary>Your private note</summary>
                      <p style={{ whiteSpace: "pre-wrap" }}>
                        {record.tabletop.note}
                      </p>
                    </details>
                  )}
                </div>
              )}
              <WalkingPace
                key={m.scope}
                characterId={pc.characterId}
                version={record.version}
                hexId={selected?.hexId}
                available={!record.blockers.length}
              />
              <Destination
                preview={preview}
                key={JSON.stringify([
                  m.scope,
                  record.version,
                  record.tabletop?.revision,
                  selected?.hexId,
                  site,
                  record.blockers,
                ])}
                model={m}
                hex={selected}
                site={site}
              />
            </>
          ) : (
            !m.error && <p role="status">Checking location…</p>
          )}
        </>
      )}
    </section>
  );
}
