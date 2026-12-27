import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { SharedHex } from "../../shared/geography";
import {
  addresses,
  validDraft,
  type MapDraft,
  type Workspace,
} from "../../shared/mapEditor";
import {
  arms,
  boundaries,
  grades,
  hasWater,
  legs,
  neighboring,
  opposite,
  reciprocal,
  routeTitle,
  stepFrom,
  trimNetwork,
  crossingKinds,
  emptyNetwork,
  networkProblem,
  setStop,
  type Route,
  type Exit,
  type Way,
  type Crossing,
  type Network,
} from "../../shared/routes";
import { loadWorldAtlas, postSheetAction } from "../google-sheets-api";
import { grid } from "../app/localGrid";
import { line } from "../app/mapPainting";
import type { RouteContext } from "./RouteButton";
import "./PlaceDirectory.css";
import "./RouteEditor.css";

type Props = RouteContext & { close: () => void };
const failure = (e: unknown) =>
  e instanceof Error ? e.message : "The map could not be opened.";
export default function RouteEditor(props: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [atlas, load] = useState<SharedHex[]>([]);
  const [code, enter] = useState("");
  const [hexId, choose] = useState(props.hexId);
  const [map, set] = useState(props.draft);
  const [base, initial] = useState(props.draft);
  const [workspace, read] = useState<Workspace>();
  const [saved, markSaved] = useState(false);
  const [error, warn] = useState("");
  const [busy, wait] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  useEffect(() => {
    let current = true;
    loadWorldAtlas()
      .then((data) => {
        if (current) load(data.hexes);
      })
      .catch((e) => {
        if (current) warn(failure(e));
      });
    return () => {
      current = false;
    };
  }, [attempt]);
  useEffect(() => {
    if (!hexId || props.draft) return;
    let current = true;
    postSheetAction("world.editor", { hexId })
      .then((w) => {
        if (!current) return;
        if (w.stale)
          throw Error(
            "The draft is out of date. Review it in Edit map before adding routes.",
          );
        read(w);
        const d = w.draft ?? w.published;
        initial(d);
        set(d);
      })
      .catch((e) => {
        if (current) warn(failure(e));
      });
    return () => {
      current = false;
    };
  }, [hexId, props.draft, attempt]);
  const here = atlas.find((h) => h.hexId === hexId);
  const dirty = map !== base;
  function close() {
    if (!busy && (!dirty || confirm("Discard these unsaved route changes?")))
      props.close();
  }
  async function save() {
    if (!map || !hexId || busy) return;
    if (!validDraft(map)) {
      warn(networkProblem(map) ?? "Check the size and details of this draft.");
      return;
    }
    if (props.apply) {
      props.apply(map);
      props.close();
      return;
    }
    if (!workspace) return;
    wait(true);
    warn("");
    try {
      await postSheetAction("world.editor.change", {
        operation: "save",
        hexId,
        expectedVersion: workspace.version,
        base: workspace.base,
        draft: map,
      });
      if (props.refresh) {
        props.close();
        props.refresh();
      } else {
        initial(map);
        markSaved(true);
        read({ ...workspace, version: workspace.version + 1 });
      }
    } catch (e) {
      warn(failure(e));
    } finally {
      wait(false);
    }
  }
  return createPortal(
    <dialog
      ref={dialog}
      className="place-directory route-editor"
      aria-labelledby="routes-heading"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <header>
        <div>
          <small>DM · PRIVATE DRAFT {here && " · " + here.code}</small>
          <h2 id="routes-heading">Routes & crossings</h2>
        </div>
        <button onClick={close} disabled={busy}>
          Close
        </button>
      </header>
      {!hexId && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const h = atlas.find((h) => h.code === code.trim().toUpperCase());
            if (h) {
              choose(h.hexId);
              warn("");
            } else warn("Choose a regional hex from the atlas.");
          }}
        >
          <label>
            Regional hex
            <input
              list="route-hexes"
              placeholder="e.g. F5"
              value={code}
              onChange={(e) => enter(e.target.value.toUpperCase())}
            />
          </label>
          <datalist id="route-hexes">
            {atlas.map((h) => (
              <option key={h.hexId} value={h.code}>
                {h.caption}
              </option>
            ))}
          </datalist>
          <button className="place-primary" disabled={!atlas.length}>
            Open routes
          </button>
        </form>
      )}
      {hexId && (!map || !here) && !error && <p>Opening map…</p>}
      {map && here && (
        <>
          <div className="route-scroll">
            <fieldset disabled={busy}>
              <NetworkForm
                map={map}
                initial={props.cellKey ?? "4.4"}
                atlas={atlas}
                here={here}
                incoming={props.incoming ?? workspace?.incoming ?? []}
                set={(d) => {
                  set(d);
                  warn("");
                }}
              />
            </fieldset>
          </div>
          <footer>
            {saved && !dirty ? (
              <p role="status">
                Draft saved. Publish from Edit map after review.
              </p>
            ) : (
              <p>
                Review and publish in Edit map. Players learn routes separately.
              </p>
            )}
            <button
              className="place-primary"
              disabled={!dirty || busy}
              onClick={save}
            >
              {props.apply ? "Apply to draft" : "Save route draft"}
            </button>
          </footer>
        </>
      )}
      {error && (
        <p role="alert">
          {error}{" "}
          {(!map || !here) && (
            <button
              onClick={() => {
                warn("");
                retry((n) => n + 1);
              }}
            >
              Retry
            </button>
          )}
        </p>
      )}
    </dialog>,
    document.body,
  );
}

function NetworkForm({
  map,
  set,
  atlas,
  here,
  initial,
  incoming,
}: {
  map: MapDraft;
  set: (d: MapDraft) => void;
  atlas: SharedHex[];
  here: SharedHex;
  initial: string;
  incoming: NonNullable<Workspace["incoming"]>;
}) {
  const [at, pick] = useState(initial);
  const [newKind, kind] = useState<Way>("Road");
  const [next, go] = useState("");
  const [routeId, select] = useState("");
  const n = map.network ?? emptyNetwork();
  const r = n.routes.find((r) => r.id === routeId);
  const section = legs(map, at);
  const available = arms.flatMap((arm, bit) => {
    const to = stepFrom(at, bit);
    return to && !section.some((l) => l.kind === newKind && l.to === to)
      ? [{ arm, to }]
      : [];
  });
  function change(p: Partial<Network>) {
    set(trimNetwork({ ...map, network: { ...n, ...p } }));
  }
  function updateRoute(p: Partial<Route>) {
    change({
      routes: n.routes.map((item) => (item === r ? { ...item, ...p } : item)),
    });
  }
  function add() {
    const id = crypto.randomUUID();
    change({
      routes: [...n.routes, { id, kind: newKind, name: "", links: [] }],
    });
    select(id);
  }
  function assign(link: string, owner: string, source: MapDraft = map) {
    const routes = n.routes.map((item) =>
      item.id === owner
        ? { ...item, links: [...item.links.filter((s) => s !== link), link] }
        : item.kind === newKind
          ? { ...item, links: item.links.filter((s) => s !== link) }
          : item,
    );
    set({ ...source, network: { ...n, routes } });
  }
  const directions = boundaries(at);
  const exits = n.exits.filter((x) => x.at === at);
  const crossing = n.crossings.find((x) => x.at === at);
  function cross(c?: Crossing) {
    change({
      crossings: [...n.crossings.filter((c) => c.at !== at), ...(c ? [c] : [])],
    });
  }
  function exit(direction: Exit["direction"], value?: Exit) {
    change({
      ...(value ? { stops: setStop(n, at, newKind, false).stops } : {}),
      exits: [
        ...n.exits.filter(
          (x) => x.at !== at || x.kind !== newKind || x.direction !== direction,
        ),
        ...(value ? [value] : []),
      ],
    });
  }
  function cell(key: string) {
    pick(key);
    go("");
  }
  function type(k: Way) {
    kind(k);
    go("");
    select("");
  }
  const visibleRoutes = n.routes.filter((item) => item.kind === newKind);
  const locked = r && !r.name.trim();
  return (
    <>
      <div className="route-grid">
        <label>
          Subhex
          <select
            aria-label="Route subhex"
            value={at}
            onChange={(e) => cell(e.target.value)}
          >
            {addresses.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
        <label>
          Type
          <select
            aria-label="Route type"
            disabled={!!locked}
            value={newKind}
            onChange={(e) => type(e.target.value as Way)}
          >
            <option>Road</option>
            <option>River</option>
          </select>
        </label>
      </div>
      {incoming
        .filter((x) => !x.connected)
        .map((x) => (
          <button
            key={x.hexId + x.at + x.kind + x.direction}
            disabled={!!locked}
            onClick={() => {
              type(x.kind);
              cell(x.toKey!);
            }}
          >
            Incoming {x.kind.toLowerCase()} from {x.code} · review {x.toKey}
          </button>
        ))}
      <section>
        <h3>
          {newKind === "Road" ? "Roads" : "Rivers"} in {here.code}
        </h3>
        <div className="route-pair">
          <select
            aria-label="Named route"
            value={routeId}
            disabled={!!locked}
            onChange={(e) => select(e.target.value)}
          >
            <option value="">Unnamed segments</option>
            {visibleRoutes.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name || "New " + newKind.toLowerCase()} (
                {item.links.length})
              </option>
            ))}
          </select>
          <button disabled={!!locked} onClick={add}>
            Add route
          </button>
        </div>
        {r && (
          <div className="route-card">
            <div className="route-grid">
              <label>
                Route name
                <input
                  maxLength={80}
                  value={r.name}
                  onChange={(e) => updateRoute({ name: e.target.value })}
                />
              </label>
              {newKind === "Road" ? (
                <label>
                  Road quality
                  <select
                    value={r.quality ?? ""}
                    onChange={(e) =>
                      updateRoute({
                        quality: (e.target.value ||
                          undefined) as Route["quality"],
                      })
                    }
                  >
                    <option value="">Unknown</option>
                    {grades.map((g) => (
                      <option key={g}>{g}</option>
                    ))}
                  </select>
                </label>
              ) : (
                <label>
                  Navigable
                  <select
                    value={r.navigable === undefined ? "" : String(r.navigable)}
                    onChange={(e) =>
                      updateRoute({
                        navigable:
                          e.target.value === ""
                            ? undefined
                            : e.target.value === "true",
                      })
                    }
                  >
                    <option value="">Unknown</option>
                    <option value="true">Yes</option>
                    <option value="false">No</option>
                  </select>
                </label>
              )}
            </div>
            <Secret
              checked={r.secret}
              onChange={(secret) => updateRoute({ secret })}
            />
            <p>
              {r.links.length
                ? r.links.length +
                  (r.links.length === 1
                    ? " assigned segment."
                    : " assigned segments.")
                : "Assign segments below or leave the route unplaced."}
            </p>
            <div className="place-actions">
              {r.links.map((link) => (
                <button key={link} onClick={() => cell(link.split("/")[0])}>
                  {link.replace("/", " – ")}
                </button>
              ))}
            </div>
            <button
              onClick={() => {
                if (
                  !r.links.length ||
                  confirm(
                    "Remove the route name and private settings? Its lines will remain visible to scouting.",
                  )
                ) {
                  change({ routes: n.routes.filter((a) => a !== r) });
                  select("");
                }
              }}
            >
              Remove route details
            </button>
          </div>
        )}
      </section>
      <section>
        <h3>Segments at {at}</h3>
        {section
          .filter((l) => l.kind === newKind)
          .map((l) => (
            <div key={l.bit} className="route-pair">
              <button onClick={() => cell(l.to)}>
                {arms[l.bit % 6]} · {l.to}
              </button>
              <select
                aria-label={"Assign " + newKind + " to " + l.to}
                value={l.route?.id ?? ""}
                disabled={!l.paired || !!locked}
                onChange={(e) => assign(l.link, e.target.value)}
              >
                <option value="">
                  {l.paired ? "Unnamed" : "Incomplete segment"}
                </option>
                {visibleRoutes.map((a) => (
                  <option key={a.id} value={a.id}>
                    {routeTitle(a)}
                    {a.secret ? " · DM only" : ""}
                  </option>
                ))}
              </select>
              <button
                aria-label={"Remove " + newKind + " to " + l.to}
                onClick={() =>
                  set(
                    line(
                      map,
                      at,
                      grid.find((g) => g.key === l.to)!,
                      newKind === "Road",
                      false,
                    )!,
                  )
                }
              >
                Remove
              </button>
            </div>
          ))}
        {!!available.length && (
          <div className="route-pair">
            <select
              aria-label="Adjacent subhex"
              value={next}
              onChange={(e) => go(e.target.value)}
            >
              <option value="">Draw to…</option>
              {available.map((a) => (
                <option value={a.to} key={a.to}>
                  {a.arm} · {a.to}
                </option>
              ))}
            </select>
            <button
              disabled={!next || !!locked}
              onClick={() => {
                const draft = line(
                  map,
                  at,
                  grid.find((c) => c.key === next)!,
                  newKind === "Road",
                  true,
                )!;
                if (r)
                  assign(
                    legs(draft, at).find(
                      (l) => l.kind === newKind && l.to === next,
                    )!.link,
                    r.id,
                    draft,
                  );
                else set(draft);
                go("");
              }}
            >
              Add segment
            </button>
          </div>
        )}
      </section>
      {hasWater(map, at) && (
        <section>
          <h3>River crossing</h3>
          <select
            aria-label="River crossing"
            value={crossing?.kind ?? ""}
            onChange={(e) =>
              cross(
                e.target.value
                  ? {
                      at,
                      kind: e.target.value as Crossing["kind"],
                      secret: crossing?.secret,
                    }
                  : undefined,
              )
            }
          >
            <option value="">No confirmed crossing</option>
            {crossingKinds.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
          {crossing && (
            <Secret
              checked={crossing.secret}
              onChange={(secret) => cross({ ...crossing, secret })}
            />
          )}
        </section>
      )}
      {directions.length > 0 && (
        <section>
          <h3>{newKind} exits</h3>
          {section.some((l) => l.kind === newKind) &&
            !exits.some((x) => x.kind === newKind) && (
              <>
                <label>
                  <input
                    type="checkbox"
                    checked={
                      !!n.stops?.some((x) => x.at === at && x.kind === newKind)
                    }
                    onChange={(e) =>
                      change(setStop(n, at, newKind, e.target.checked))
                    }
                  />
                  Stop {newKind.toLowerCase()} here
                </label>
                <p>
                  By default a single segment continues to the map edge. Choose
                  an exit below to specify its direction.
                </p>
              </>
            )}
          {directions.map((direction) => {
            const x = exits.find(
              (x) => x.direction === direction && x.kind === newKind,
            );
            const neighbor = atlas.find(
              (h) => neighboring(here, h) === direction,
            );
            const back = incoming.filter(
              (a) =>
                a.toKey === at &&
                a.kind === newKind &&
                a.direction === opposite(direction),
            );
            const match = x && back.find((a) => reciprocal(x, a));
            return (
              <div key={direction} className="route-card">
                <label className="place-filter">
                  <input
                    type="checkbox"
                    checked={!!x}
                    onChange={(e) =>
                      exit(
                        direction,
                        e.target.checked
                          ? { direction, kind: newKind, at }
                          : undefined,
                      )
                    }
                  />
                  {direction} exit
                </label>
                {x && (
                  <>
                    <select
                      aria-label={direction + " neighboring hex"}
                      value={x.toHexId ?? ""}
                      onChange={(e) =>
                        exit(direction, {
                          ...x,
                          toHexId: e.target.value || undefined,
                          toKey: undefined,
                        })
                      }
                    >
                      <option value="">Unknown destination</option>
                      {neighbor && (
                        <option value={neighbor.hexId}>{neighbor.code}</option>
                      )}
                    </select>
                    {x.toHexId && (
                      <label>
                        Arrives at
                        <select
                          aria-label={direction + " destination subhex"}
                          value={x.toKey ?? ""}
                          onChange={(e) =>
                            exit(direction, {
                              ...x,
                              toKey: e.target.value || undefined,
                            })
                          }
                        >
                          <option value="">Unknown subhex</option>
                          {addresses
                            .filter((k) =>
                              boundaries(k).includes(opposite(direction)),
                            )
                            .map((k) => (
                              <option key={k}>{k}</option>
                            ))}
                        </select>
                      </label>
                    )}
                    <Secret
                      checked={x.secret}
                      onChange={(secret) => exit(direction, { ...x, secret })}
                    />
                    <p>
                      {match
                        ? match.connected
                          ? "Connected on both published maps."
                          : "Return matched. Publish to connect."
                        : x.toKey
                          ? "Pending a matching exit on " +
                            neighbor?.code +
                            " at " +
                            x.toKey +
                            "."
                          : "Direction recorded. No verified connection."}{" "}
                      Scouts learn only the direction.
                    </p>
                  </>
                )}
                {!match &&
                  back.map((a) => (
                    <button
                      key={a.at}
                      onClick={() =>
                        exit(direction, {
                          at,
                          kind: newKind,
                          direction,
                          toHexId: a.hexId,
                          toKey: a.at,
                          secret: x?.secret || a.secret,
                        })
                      }
                    >
                      Match return to {a.code} · {a.at}
                    </button>
                  ))}
              </div>
            );
          })}
        </section>
      )}
    </>
  );
}
function Secret({
  checked,
  onChange,
}: {
  checked?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="place-filter">
      <input
        type="checkbox"
        checked={!!checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      DM only · exclude from scouting
    </label>
  );
}
