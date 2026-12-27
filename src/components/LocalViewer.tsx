import { CharacterLocations } from "./MapCharacters";
import type { MapPosition } from "../../shared/presence";
import { partyFigure } from "./PartySprite";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ArrowLeft, Layers, MapPin, RefreshCw, Search } from "lucide-react";
import type { LocalKnowledge } from "../../shared/knowledge";
import { siteLabel } from "../../shared/knowledge";
import { DmSubhex } from "./DmSubhex";
import type { SiteFocus } from "./MapSites";
import { cellAt, grid, localSize, type Cell } from "../app/localGrid";
import {
  indexLocal,
  positionIn,
  type LocalLayers,
  type LocalTile,
} from "../app/localMap";
import type { AtlasHex } from "../app/worldAtlas";
import { AtlasViewport, type Camera } from "./AtlasViewport";
import { useWalkingRoute, WalkingRoute } from "./WalkingRoute";
import { ParcelCount } from "./ParcelCount";
import { LocalArt } from "./LocalArt";
import { SettlementButtons } from "./SettlementButton";
import { WorkDetails } from "./MapWork";
import { indexWork } from "../app/mapWork";
import { RefereeDetails } from "./RefereeDetails";
import { RevealDiscovery } from "./RevealDiscovery";
import { LocalScouting } from "./LocalScouting";
import { PlaceButton } from "./PlaceButton";
import { RouteButton } from "./RouteButton";
import { wayFacts } from "../../shared/routes";
import type { PresenceModel } from "./WorldPresence";
import { TravelCare } from "./TravelCare";
import { TravelParty } from "./TravelParty";
import "./LocalViewer.css";
import { MapLayers } from "./MapLayers";
import { deferredViews } from "./deferredViews";
import { defaultLayers as defaults } from "../app/localMap";
import type { Holding } from "../../shared/legacyScouting";

const SeatValue = deferredViews(
  "ruling seat",
  () => import("./SeatValue"),
).view((m) => m.default);

export type LocalSettings = {
  camera: Camera;
  active: string;
  layers: LocalLayers;
  scroll: number;
};
type Props = {
  landControl?: ReactNode;
  shareWith?: string;
  positions?: MapPosition[];
  holding?: Holding;
  openProperty?: (cell: string) => void;
  edit: (target: SiteFocus) => void;
  importSheet?: () => void;
  hex: AtlasHex;
  model: PresenceModel;
  data: LocalKnowledge;
  initial?: LocalSettings;
  remember: (settings: LocalSettings) => void;
  back: () => void;
  switcher: ReactNode;
  reload: (message?: string) => void;
  notice: string;
};
const center = { x: localSize.width / 2, y: localSize.height / 2, zoom: 1 };

export default function LocalViewer({
  landControl,
  shareWith,
  positions,
  holding,
  openProperty,
  edit,
  importSheet,
  hex,
  model: m,
  data,
  initial,
  remember,
  back,
  switcher,
  reload,
  notice,
}: Props) {
  const current = positionIn(hex.hexId!, m.record?.current ?? undefined);
  // Keep the PC selected while showing all known ground on first entry.
  const [recipient] = useState(shareWith);
  const [camera, move] = useState<Camera>(initial?.camera ?? center);
  const [active, select] = useState(
    initial?.active ??
      (recipient &&
        positions?.find((p) => p.characterId === recipient)?.cellKey) ??
      current ??
      "4.4",
  );
  const [layers, toggle] = useState(initial?.layers ?? defaults);
  const [query, search] = useState("");
  const [issue, warn] = useState("");
  const [example, showExample] = useState<Map<string, LocalTile>>();
  const [details, expand] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const beforeExample = useRef<LocalSettings>(undefined);
  const searchBox = useRef<HTMLInputElement>(null);
  const [loading, busy] = useState(false);
  const info = useMemo(() => indexLocal(data), [data]);
  const owned = useMemo(
    () => (holding ? new Set(holding.cells) : undefined),
    [holding],
  );
  const owner =
    data.role === "player" &&
    holding?.characterId === data.characterId &&
    holding.hexId === data.hexId
      ? holding
      : undefined;
  const managed = owner && owned?.has(active) && !example;
  const estate =
    !example &&
    data.role === "dm" &&
    data.estates?.find((e) => e.cells.includes(active));
  const cells = example ?? info;
  const draft = data.role === "dm" && !!data.draftCells;
  const route = useWalkingRoute(
    m,
    grid.map((c) => ({ id: c.key, x: c.x, y: c.y })),
    !example && !draft && current ? "local" : undefined,
  );
  const projects = useMemo(
    () =>
      indexWork(
        !example && !draft && (data.role === "dm" || owned)
          ? data.work
          : undefined,
        data.role === "player" ? owned : undefined,
      ),
    [example, draft, data, owned],
  );
  const tile = cells.get(active);
  const known = tile?.current ?? tile?.history[0] ?? tile?.charted;
  const reviewing = m.dm && data.role === "dm" && !example;
  const siteCount = reviewing
    ? (tile?.current?.siteCount ?? (tile?.current?.landmark ? 1 : 0))
    : 0;
  const here = example ? undefined : current;
  const memories = tile?.history ?? [];
  const located = m.record?.current?.hexId === hex.hexId;
  const status = example
    ? "DM example"
    : draft
      ? "DM draft"
      : tile?.fact
        ? tile.fact.discovery?.mode === "mapped"
          ? "On the map"
          : tile.fact.discovery?.mode === "passage"
            ? "Settlement on passage"
            : tile.fact.discovery?.mode === "scout"
              ? "Site found by scouts"
              : tile.fact.observable
                ? "Observable"
                : "DM only"
        : tile?.current
          ? "In sight"
          : tile?.charted
            ? "On the map"
            : memories.length
              ? "Last known"
              : tile?.scouted
                ? "Scouted"
                : m.dm
                  ? "Unmapped"
                  : "Unknown";
  const context =
    data.role === "player"
      ? [...data.observed, ...data.remembered].filter((d) => !d.place.cellKey)
      : data.facts.filter((d) => d.place.siteId);
  const matches = query.trim()
    ? grid.filter((c) => {
        const t = cells.get(c.key);
        const q = query.trim().toLowerCase();
        return (
          c.key === q ||
          [t?.current, t?.charted, ...(t?.history ?? [])].some(
            (d) =>
              d &&
              [
                d.description,
                d.terrain,
                d.landmark,
                t?.fact?.discovery?.siteName,
                ...(t?.fact?.discovery?.sites ?? []).map(siteLabel),
              ].some((s) => s?.toLowerCase().includes(q)),
          )
        );
      })
    : [];
  useLayoutEffect(() => {
    if (panel.current) panel.current.scrollTop = initial?.scroll ?? 0;
    // Restore only when this authorized visit opens.
  }, []);
  useEffect(() => {
    const node = panel.current;
    const save = () => {
      if (!example)
        remember({ camera, layers, active, scroll: node?.scrollTop ?? 0 });
    };
    save();
    node?.addEventListener("scroll", save);
    return () => node?.removeEventListener("scroll", save);
  }, [camera, layers, active, remember, example]);
  function inspectSelection() {
    requestAnimationFrame(() => {
      const selected =
        panel.current?.querySelector<HTMLElement>(".local-selection");
      if (selected && panel.current) {
        panel.current.scrollTop +=
          selected.getBoundingClientRect().top -
          panel.current.getBoundingClientRect().top -
          48;
        selected.focus({ preventScroll: true });
      }
    });
  }
  function pick(c: Cell, focus = false) {
    select(c.key);
    search("");
    warn("");
    if (focus) move((v) => ({ x: c.x, y: c.y, zoom: Math.max(2.2, v.zoom) }));
    if (panel.current) panel.current.scrollTop = 0;
    if (focus && window.matchMedia("(max-width:1000px)").matches)
      window.scrollTo(0, 0);
  }
  function find() {
    expand(true);
    requestAnimationFrame(() => {
      searchBox.current?.focus();
      searchBox.current?.select();
    });
  }
  async function sample() {
    if (example) {
      showExample(undefined);
      search("");
      warn("");
      const saved = beforeExample.current;
      if (saved) {
        select(saved.active);
        move(saved.camera);
        toggle(saved.layers);
      }
      return;
    }
    busy(true);
    try {
      const mod = await import("../app/localExample");
      beforeExample.current = {
        active,
        camera,
        layers,
        scroll: panel.current?.scrollTop ?? 0,
      };
      showExample(mod.example());
      select("4.4");
      move(center);
      toggle(defaults);
      search("");
      warn("");
    } catch {
      warn("Couldn’t load the example. Try again.");
    } finally {
      busy(false);
    }
  }
  const canSample =
    m.dm &&
    !draft &&
    hex.id === "M4" &&
    ["127.0.0.1", "localhost", "[::1]"].includes(location.hostname);
  return (
    <div className="atlas-layout local-layout" data-owner={!!owner}>
      <div className="local-map" data-zoomed={camera.zoom > 1}>
        <AtlasViewport
          line={route.line}
          planning={!!route.plan}
          map="region"
          hexes={[]}
          positions={example ? undefined : positions}
          view={camera}
          update={move}
          inspect={() => {}}
          openRegion={back}
          wider={example ? undefined : back}
          local={{
            ...localSize,
            label: hex.id + " local",
            find,
            activate: inspectSelection,
            select: (p, inspect) => {
              const c = cellAt(p);
              if (c) {
                if (route.plan) route.stop(c.key);
                else {
                  pick(c);
                  if (
                    inspect ||
                    (reviewing &&
                      window.matchMedia("(max-width:1000px)").matches)
                  )
                    inspectSelection();
                }
              }
            },
            art: (
              <LocalArt
                id={hex.id}
                cells={cells}
                active={active}
                here={m.dm ? undefined : here}
                figure={partyFigure(m.pc?.class, m.record?.travelMode)}
                layers={layers}
                example={!!example}
                controlled={owned}
                work={projects}
                detailed={camera.zoom > 2.3}
              />
            ),
          }}
        />
        <div className="local-title">
          <b>{hex.id}</b>
          <span>
            {example ? "Example map" : draft ? "DM draft" : "3 mi per hex"}
          </span>
        </div>
        <div className="local-north" aria-hidden="true">
          N
          <svg viewBox="0 0 40 48">
            <path d="M20 1L31 43L20 34L9 43Z" fill="#efd297" />
            <path d="M20 3L20 34L10 42Z" fill="#917047" />
          </svg>
        </div>
      </div>
      <aside
        ref={panel}
        className={"atlas-index local-sheet" + (route.plan ? " planning" : "")}
        aria-label="Local map details"
      >
        {route.plan && (
          <WalkingRoute
            route={route}
            controls={
              <>
                <TravelParty planning model={m} />
                {m.record?.care && !m.dm && (
                  <TravelCare id={m.record.characterId} care={m.record.care} />
                )}
              </>
            }
          />
        )}
        <div className="local-toolbar">
          <button onClick={back}>
            <ArrowLeft size={17} /> Back
          </button>
          <button
            aria-expanded={details}
            aria-controls="local-options"
            onClick={() => expand(!details)}
          >
            <Layers size={17} /> Layers
          </button>
          <button
            aria-label="Refresh local map"
            title="Refresh local map"
            onClick={() => reload()}
          >
            <RefreshCw size={16} />
          </button>
        </div>
        {!route.plan && !owner && !example && !draft && located && (
          <TravelParty key={m.scope} model={m} />
        )}
        <div id="local-options" hidden={!details}>
          <MapLayers
            layers={layers}
            change={toggle}
            owns={!!holding}
            projects={projects.size > 0}
          />
          <form
            role="search"
            onSubmit={(e) => {
              e.preventDefault();
              if (matches.length === 1) {
                pick(matches[0], true);
                expand(false);
              } else
                warn(
                  matches.length
                    ? "Choose a matching subhex."
                    : "No matching subhex or known detail.",
                );
            }}
          >
            <label htmlFor="local-search">Find in {hex.id}</label>
            <div className="atlas-field">
              <input
                ref={searchBox}
                type="search"
                id="local-search"
                value={query}
                autoComplete="off"
                placeholder="4.4 or known place"
                maxLength={80}
                onChange={(e) => {
                  search(e.target.value);
                  warn("");
                }}
              />
              <button aria-label="Find subhex" disabled={!query.trim()}>
                <Search size={17} />
              </button>
            </div>
            <div className="local-results">
              {matches.map((c) => (
                <button
                  type="button"
                  key={c.key}
                  onClick={() => {
                    pick(c, true);
                    expand(false);
                  }}
                >
                  {c.key}
                </button>
              ))}
            </div>
          </form>
        </div>
        {issue && <p role="status">{issue}</p>}
        {draft && (
          <p className="local-help" data-draft>
            Private draft · Use Edit map → Review &amp; publish to make terrain
            available. Then choose Reveal discovery to share it with characters.
          </p>
        )}
        {m.dm && !example && landControl}
        {positions && !example && (
          <CharacterLocations
            positions={positions}
            local
            locate={(pc) => {
              const c = grid.find((c) => c.key === pc.cellKey);
              if (c) pick(c, true);
            }}
          />
        )}
        {m.dm && !example && (
          <button className="atlas-open" onClick={() => edit({ cell: active })}>
            Edit map
          </button>
        )}
        {m.dm && !example && (
          <PlaceButton
            importSheet={importSheet}
            hexId={hex.hexId!}
            cellKey={active}
            refresh={() => reload("Place saved to private draft.")}
          />
        )}
        <div
          className="local-selection"
          tabIndex={-1}
          aria-live="polite"
          data-selected={active}
        >
          {m.dm && !example && (
            <RouteButton
              hexId={hex.hexId!}
              cellKey={active}
              refresh={() => reload("Routes saved to private draft.")}
            />
          )}
          {recipient && (
            <p className="local-here">
              Select a subhex to share with{" "}
              {m.pcs.find((p) => p.characterId === recipient)?.name}. Review the
              details before sending.
            </p>
          )}
          <div className="local-coordinate-row">
            <h2>Subhex {active}</h2>
            <span className={managed ? "local-controlled" : undefined}>
              {siteCount > 1
                ? (draft ? "DM draft · " : "") + siteCount + " sites"
                : managed
                  ? "Controlled"
                  : status}
            </span>
          </div>
          {route.onward && (
            <button className="route-trigger" onClick={route.onward}>
              Continue route
            </button>
          )}
          {route.canOpen && current !== active && (
            <button
              className="route-trigger"
              onClick={() => route.open({ hexId: hex.hexId!, cellKey: active })}
            >
              Travel here
            </button>
          )}
          {layers.work && !managed && (
            <WorkDetails parcel={projects.get(active)} />
          )}
          {!example && (
            <SettlementButtons
              leave={back}
              local={data}
              code={hex.id}
              cell={active}
            />
          )}
          {positions &&
            !example &&
            positions
              .filter((p) => p.cellKey === active)
              .map((p) => (
                <div className="local-here" key={p.characterId}>
                  <MapPin size={16} />
                  {p.name} {p.transit ? "in transit" : "is here"}
                </div>
              ))}
          {!positions && here === active && (
            <div className="local-here">
              <MapPin size={16} /> {m.pc?.name} is here
            </div>
          )}
          {siteCount
            ? known?.terrain && (
                <span className="dm-terrain">
                  {[siteCount === 1 && known.landmark, known.terrain]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              )
            : known &&
              (known.terrain || known.landmark) && (
                <h2>
                  {[known.landmark, known.terrain].filter(Boolean).join(" · ")}
                </h2>
              )}
          {estate &&
            (known?.landmark?.match(/manor|keep|castle/i) ||
              tile?.fact?.discovery?.sites?.some((s) =>
                /manor|keep|castle/i.test(s.landmark ?? ""),
              )) && (
              <SeatValue
                key={estate.territoryId + active}
                territoryId={estate.territoryId}
                cell={active}
                hexId={data.hexId}
              />
            )}
          {tile?.charted && <p>{tile.charted.description}</p>}
          {!example && <ParcelCount counts={data.parcelCounts} cell={active} />}
          {reviewing && data.role === "dm" && (
            <DmSubhex
              data={data}
              fact={tile?.fact}
              at={active}
              hex={hex}
              edit={edit}
              model={m}
              recipient={recipient}
              reload={reload}
            />
          )}
          {(!m.dm || example) && tile?.current && (
            <>
              <p>{tile.current.description}</p>
              {tile.current.activity && (
                <p className="local-live">
                  <strong>Now</strong> · {tile.current.activity}
                </p>
              )}
            </>
          )}
          {!known && !tile?.scouted && (
            <p>
              {draft
                ? "Use Edit map to fill this subhex."
                : m.dm
                  ? "Choose a terrain and landmark by adding a detail here."
                  : "You have no observations or reports for this subhex."}
            </p>
          )}
          {tile?.scouted && (
            <p className="local-scout">
              <b>S · Scouted</b> ·{" "}
              {data.role === "player" && data.scoutedDates?.[active]
                ? "Last report opened " + data.scoutedDates[active] + " (UTC)."
                : "A previous scouting report was opened here."}{" "}
              It gives no live view.
            </p>
          )}
          {m.dm &&
            tile?.fact &&
            (
              tile.fact.discovery?.ways ??
              wayFacts(
                { cells: { [active]: { drawing: tile.fact.drawing } } },
                active,
              )
            ).map((w, i) => (
              <p key={i}>
                {w.label}
                {w.destination
                  ? " → " + m.hexes?.find((h) => h.hexId === w.destination)?.id
                  : ""}
                {w.arrival && " / " + w.arrival}
                {w.secret ? " · DM only" : ""}
              </p>
            ))}
          {managed && (
            <>
              {openProperty && (
                <button
                  className="local-holding"
                  onClick={() => openProperty(active)}
                >
                  Territory map · {owner.name}
                </button>
              )}
            </>
          )}
          {memories.map((a, i) => (
            <div key={a.kind + i} className="sight-memory">
              <p>{a.description}</p>
              <small>
                {[a.level, a.source, a.date].filter(Boolean).join(" · ")}
              </small>
            </div>
          ))}
        </div>
        {!route.plan && owner && located && (
          <TravelParty key={m.scope} model={m} />
        )}
        {notice && <p role="status">{notice}</p>}
        {!example && (
          <LocalScouting
            key={active}
            hex={hex}
            model={m}
            at={active}
            data={data}
            fact={tile?.fact}
            reload={reload}
            pick={(key) =>
              pick(
                grid.find((c) => c.key === key)!,
                true,
              )
            }
          />
        )}
        {m.dm && !example && (
          <div className="world-knowledge">
            <RevealDiscovery
              recipient={recipient}
              key={"reveal" + active}
              areaFacts={data.role === "dm" ? data.facts : undefined}
              hex={hex}
              model={m}
              at={active}
              fact={tile?.fact}
              reload={reload}
            />
            {!draft && (
              <details key={"sight" + active} open={!siteCount}>
                <summary>Sight &amp; activity</summary>
                <RefereeDetails
                  key={active}
                  hex={hex}
                  model={m}
                  facts={tile?.fact ? [tile.fact] : []}
                  reload={reload}
                  at={active}
                />
              </details>
            )}
          </div>
        )}
        {canSample && (
          <button className="local-example" disabled={loading} onClick={sample}>
            {example
              ? "Return to saved map"
              : loading
                ? "Loading…"
                : "Preview M4 example"}
          </button>
        )}
        {example ? (
          <p className="local-help">
            Read-only example. Terrain and landmarks are illustrative. Nothing
            is saved.
          </p>
        ) : (
          <>
            {located && !current && (
              <p className="local-help">
                {m.pc?.name} ·{" "}
                {m.record?.current?.siteId
                  ? hex.name
                  : "Regional position only"}
              </p>
            )}
            {here && here !== active && (
              <button
                className="local-find-pc"
                onClick={() =>
                  pick(
                    grid.find((c) => c.key === here)!,
                    true,
                  )
                }
              >
                <MapPin size={16} /> Find {m.pc?.name} · {here}
              </button>
            )}
            {!m.dm && !switcher && (
              <p className="local-help">Viewing as {m.pc?.name}</p>
            )}
            {switcher}
            {context.map((o, i) => (
              <div className="sight-memory" key={i}>
                <b>{o.place.siteId ? hex.name : "Hex " + hex.id}</b>
                <p>{o.description}</p>
                {"source" in o && (
                  <small>
                    {[o.level, o.source, o.date].filter(Boolean).join(" · ")}
                  </small>
                )}
                {"activity" in o && o.activity && <p>Now · {o.activity}</p>}
              </div>
            ))}
            <p className="local-help">
              Each subhex spans three miles. The gold outline marks your
              selection. Zoom out past the full map to choose a destination in
              Damocles.
            </p>
          </>
        )}
      </aside>
    </div>
  );
}
