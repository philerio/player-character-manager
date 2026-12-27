import {
  useEffect,
  useMemo,
  useState,
  useRef,
  useId,
  useLayoutEffect,
} from "react";
import {
  ArrowLeft,
  BookOpen,
  ChevronLeft,
  ChevronDown,
  Layers,
  X,
  Hammer,
  ChevronRight,
} from "lucide-react";
import type {
  Holding,
  PropertyMap as PropertyRecord,
} from "../../shared/legacyScouting";
import HoldingRegister from "./HoldingRegister";
import { ParcelPlans } from "./CapacityPanel";
import { ParcelCount } from "./ParcelCount";
import { cellAt, grid, localSize, radius, type Cell } from "../app/localGrid";
import { appearance, defaultLayers } from "../app/localMap";
import { featureName } from "../../shared/mapEditor";
import { AtlasViewport, type Camera } from "./AtlasViewport";
import { LocalArt } from "./LocalArt";
import { MapLayers } from "./MapLayers";
import type { PropertyController } from "./usePropertyMap";
import { deferredViews } from "./deferredViews";
import "./WorldView.css";
import "./LocalViewer.css";
import "./PropertyMap.css";
import { LandPanel } from "./LandOrders";
import { indexWork } from "../app/mapWork";

import { indexRecords, usePropertyRecord } from "./PropertyArt";
import { useHoldingRecord } from "./useHoldingRecord";
import {
  EstateOverview,
  LandList,
  EstateAccounts,
  type Page,
} from "./EstateOverview";
import "./Estates.css";
const Tools = deferredViews(
  "territory controls",
  () => import("./TerritorySection"),
).view(
  (m) => m.TerritoryContent,
  (p) => p.task?.close(),
);
type Props = {
  controller: PropertyController;
  characterId: string;
  territoryId: string;
  hexId: string;
  initial: string;
  backLabel: string;
  holdings: Holding[];
  startMap: boolean;
  switchHolding: (h: Holding, map: boolean) => void;
  back: () => void;
  remember: (cell: string) => void;
};
type Task = "manage" | "missions" | "recruit";
export default function PropertyMap(props: Props) {
  const { territoryId, backLabel, back } = props;
  const { data, error, refresh, loading } = usePropertyRecord(props);
  const [task, work] = useState<Task>();
  const c = props.controller;
  const close = () => {
    work(undefined);
    refresh();
  };
  useEffect(() => {
    if (!data) work(undefined);
  }, [data]);
  return (
    <>
      <section
        className="world-atlas property estate"
        aria-label="Property management"
      >
        {data ? (
          <Land {...props} data={data} start={work} refresh={refresh} />
        ) : (
          <>
            <button onClick={back} className="property-back">
              <ArrowLeft size={18} />
              {backLabel}
            </button>
            {error ? (
              <p role="alert">
                {error}{" "}
                <button onClick={refresh} disabled={loading}>
                  Retry
                </button>
              </p>
            ) : (
              <p role="status">Checking property access…</p>
            )}
          </>
        )}
      </section>
      {data && task && (
        <PropertyTools
          controller={c}
          territoryId={territoryId}
          hexId={data.hexId}
          task={task}
          close={close}
        />
      )}
    </>
  );
}

// Load the same dialogs as Territories only when requested. Preserve the
// map, selection and camera while the owner manages this holding.
function PropertyTools({
  controller: c,
  territoryId,
  hexId,
  task,
  close,
}: {
  controller: PropertyController;
  territoryId: string;
  hexId: string;
  task: Task;
  close: () => void;
}) {
  const { territories, retainers } = c.background.resources;
  const match = c.territories.some(
    (t) =>
      t.territoryId === territoryId &&
      t.characterId === c.selectedCharacter?.characterId,
  );
  const ready = territories.hasData && match && retainers.hasData;
  const [failed, fail] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (ready) return;
    let live = true;
    async function fetchTools() {
      if (!match || !territories.hasData)
        await c.background.recheck("territories");
      if (live && !retainers.hasData) await c.background.recheck("retainers");
    }
    fetchTools().catch(() => {
      if (live) fail(true);
    });
    const timer = setTimeout(() => {
      if (live) fail(true);
    }, 8000);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [attempt, ready]);
  return ready ? (
    <Tools
      controller={c}
      task={{ id: territoryId, hexId, kind: task, close }}
      onRefresh={c.refreshTerritoryDataFromCampaign}
    />
  ) : (
    <div className="modal-backdrop">
      <div className="modal" role="dialog" aria-label="Territory controls">
        {failed ? (
          <p role="alert">
            The territory records could not be loaded.{" "}
            <button
              onClick={() => {
                fail(false);
                retry((n) => n + 1);
              }}
            >
              Retry
            </button>
          </p>
        ) : (
          <p role="status">Checking territory records…</p>
        )}
        <button className="secondary-action" onClick={close}>
          Back to property
        </button>
      </div>
    </div>
  );
}

function Land({
  data,
  controller,
  holdings,
  switchHolding,
  initial,
  remember,
  start,
  refresh,
  back,
  backLabel,
  startMap,
}: Props & {
  data: PropertyRecord;
  start: (task: Task) => void;
  refresh: () => void;
}) {
  const owned = useMemo(() => new Set(data.cells), [data]);
  const cells = useMemo(() => indexRecords(data), [data]);
  const projects = useMemo(
    () => indexWork(data.land.projects, owned),
    [data, owned],
  );
  const first =
    grid.find((c) => c.key === initial && owned.has(c.key)) ??
    grid.find((c) => c.key === "4.4" && owned.has(c.key)) ??
    grid.find((c) => owned.has(c.key))!;
  const [choice, pick] = useState(first.key);
  const selected = choice;
  const [register, showRegister] = useState(false);
  const sites = grid.filter((c) => projects.get(c.key)?.jobs.length);
  const nextSite =
    sites[sites.findIndex((c) => c.key === selected) + 1] ?? sites[0];
  const [view, move] = useState<Camera>({
    x: first.x,
    y: first.y,
    zoom: first.key === "4.4" ? 1 : 2.2,
  });
  const [layers, change] = useState(defaultLayers);
  const [options, toggle] = useState(false);
  const [collapsed, collapse] = useState(false);
  const [find, locate] = useState(false);
  const [page, setPage] = useState<Page>(startMap ? "Map" : "Overview");
  const listY = useRef(0);
  const artId = useId().replace(/[^a-z0-9_-]/gi, "");
  const record = useHoldingRecord(data);
  const update = () => {
    refresh();
    record.refresh();
  };
  useEffect(() => {
    const sync = () => update();
    window.addEventListener("pcm-holding-refresh", sync);
    return () => window.removeEventListener("pcm-holding-refresh", sync);
  });
  function go(to: Page) {
    if (to === page) return;
    if (page === "Land") listY.current = window.scrollY;
    setPage(to);
    toggle(false);
    locate(false);
  }
  useLayoutEffect(() => {
    window.scrollTo(0, page === "Land" ? listY.current : 0);
  }, [page]);
  const focus = grid.find((c) => c.key === selected)!;

  const pop = useRef<HTMLDivElement>(null);
  const pane = useRef<HTMLElement>(null);
  const tile = cells.get(selected);
  const visible = appearance(tile, defaultLayers);
  const features = [
    visible.landmark,
    visible.terrain,
    projects.get(selected)?.cleared ? "Cleared ground" : "",
    featureName(visible.drawing),
    visible.crossing,
  ].filter(Boolean);
  useEffect(() => {
    if (!options) return;
    const outside = (e: PointerEvent) => {
      if (!pop.current?.contains(e.target as Node)) toggle(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") toggle(false);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", key);
    };
  }, [options]);
  function select(cell: Cell, center = false) {
    collapse(false);
    locate(false);
    go("Map");
    if (page === "Map" && window.matchMedia("(max-width:800px)").matches)
      requestAnimationFrame(() =>
        pane.current
          ?.closest(".property-layout")
          ?.scrollIntoView({ block: "start" }),
      );
    pick(cell.key);
    remember(cell.key);
    toggle(false);
    if (pane.current) pane.current.scrollTop = 0;
    if (center)
      move((v) => ({ x: cell.x, y: cell.y, zoom: Math.max(v.zoom, 2.2) }));
  }
  return (
    <>
      <header className="estate-head">
        <button
          className="estate-link property-back"
          aria-label={backLabel}
          onClick={back}
        >
          <ChevronLeft size={17} />
          <span>{backLabel}</span>
        </button>
        <div className="estate-name">
          <h1>{data.name || data.code}</h1>
          {holdings.length > 1 &&
            holdings.some((h) => h.territoryId === data.territoryId) && (
              <>
                <ChevronDown size={18} />
                <select
                  value={data.territoryId}
                  aria-label="Switch holding"
                  onChange={(e) => {
                    const h = holdings.find(
                      (t) => t.territoryId === e.target.value,
                    );
                    if (h) switchHolding(h, page === "Map");
                  }}
                >
                  {holdings.map((h) => (
                    <option key={h.territoryId} value={h.territoryId}>
                      {h.territoryId === data.territoryId ? data.name : h.name}{" "}
                      · {h.code}
                    </option>
                  ))}
                </select>
              </>
            )}
        </div>
        <span className="estate-code">{data.code}</span>
        <button
          className="estate-link holding-open"
          onClick={() => showRegister(true)}
        >
          <BookOpen size={17} /> Holding record
        </button>
      </header>
      <nav className="estate-nav" aria-label="Manage holding">
        {(["Overview", "Map", "Land"] as const).map((n) => (
          <button
            key={n}
            aria-current={page === n ? "page" : undefined}
            onClick={() => go(n)}
          >
            {n}
          </button>
        ))}
        <label
          aria-current={
            !["Overview", "Map", "Land"].includes(page) ? "page" : undefined
          }
        >
          More <ChevronDown size={15} />
          <select
            aria-label="More holding sections"
            value={["Overview", "Map", "Land"].includes(page) ? "" : page}
            onChange={(e) => go(e.target.value as Page)}
          >
            <option disabled value="">
              More
            </option>
            {[
              "Population and workforce",
              "Food and trade",
              "Rent and stores",
              "Monthly accounts",
            ].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
      </nav>
      {register && (
        <HoldingRegister
          territoryId={data.territoryId}
          close={() => {
            showRegister(false);
            update();
          }}
          owner={{
            map: data,
            select: (key) => {
              const cell = grid.find((c) => c.key === key);
              if (cell && owned.has(key)) select(cell, true);
            },
          }}
        />
      )}
      {page === "Overview" && (
        <EstateOverview
          {...{ controller, data, go, start }}
          record={record.data}
          refresh={update}
        />
      )}
      {record.error && page !== "Map" && (
        <p role="alert">
          Couldn’t verify the holding record.{" "}
          <button className="estate-link" onClick={update}>
            Retry
          </button>
        </p>
      )}
      <LandList
        hidden={page !== "Land"}
        data={data}
        record={record.data}
        visit={(key) => {
          const cell = grid.find((c) => c.key === key);
          if (cell) select(cell, true);
        }}
      />
      {page !== "Overview" &&
        page !== "Map" &&
        page !== "Land" &&
        (record.data ? (
          <EstateAccounts
            key={page}
            page={page}
            data={record.data}
            map={data}
            refresh={update}
            controller={controller}
          />
        ) : (
          !record.error && <p role="status">Loading accounts…</p>
        ))}
      {page === "Map" && (
        <div className="property-layout" data-collapsed={collapsed}>
          <div className="local-map property-map" data-zoomed={view.zoom > 1}>
            <AtlasViewport
              map="region"
              view={view}
              update={move}
              inspect={() => {}}
              openRegion={() => {}}
              hexes={[]}
              local={{
                ...localSize,
                label: data.code + " property",
                find: () => {
                  locate(!find);
                  toggle(false);
                },
                select: (p) => {
                  const cell = cellAt(p);
                  if (cell) select(cell);
                },
                art: (
                  <LocalArt
                    artId={artId}
                    id={data.code}
                    cells={cells}
                    layers={layers}
                    active={selected}
                    example={false}
                    controlled={owned}
                    work={projects}
                    detailed={view.zoom > 2.3}
                  />
                ),
              }}
            />
            <div ref={pop} className="property-layers">
              <button
                aria-expanded={options}
                aria-controls="property-options"
                aria-label="Layers"
                onClick={() => {
                  locate(false);
                  toggle(!options);
                }}
              >
                <Layers size={18} />
                <span>Layers</span>
                {options ? <X size={16} /> : <ChevronDown size={16} />}
              </button>
              {options && (
                <div id="property-options">
                  <MapLayers layers={layers} change={change} owns projects />
                </div>
              )}
            </div>
            {layers.work && nextSite && (
              <button
                className="property-next"
                onClick={() => select(nextSite, true)}
                aria-label={"Next project location, hex " + nextSite.key}
              >
                <Hammer size={16} />
                {sites.length}
                <span>{sites.length === 1 ? " work site" : " work sites"}</span>
                <ChevronRight size={16} />
              </button>
            )}
            {find && (
              <form
                className="property-find"
                onSubmit={(e) => {
                  e.preventDefault();
                  const i = e.currentTarget.elements.namedItem(
                    "coordinate",
                  ) as HTMLInputElement;
                  const c = grid.find((c) => c.key === i.value.trim());
                  if (c) select(c, true);
                  else {
                    i.setCustomValidity("Enter a coordinate on this map.");
                    i.reportValidity();
                  }
                }}
              >
                <input
                  autoFocus
                  name="coordinate"
                  aria-label="Subhex coordinate"
                  onChange={(e) => e.target.setCustomValidity("")}
                  placeholder="Find subhex"
                />
                <button>Find</button>
                <button
                  type="button"
                  aria-label="Close search"
                  onClick={() => locate(false)}
                >
                  <X size={18} />
                </button>
              </form>
            )}
          </div>
          <aside
            className="property-info"
            aria-label="Property details"
            ref={pane}
          >
            <div className="estate-location" data-selected={selected}>
              <svg
                aria-hidden
                className="estate-cutout"
                viewBox={[
                  focus.x - radius - 6,
                  focus.y - radius - 6,
                  radius * 2 + 12,
                  radius * 2 + 12,
                ].join(" ")}
              >
                <use
                  href={"#" + artId}
                  width={localSize.width}
                  height={localSize.height}
                />
              </svg>
              <div>
                <h2>Subhex {selected}</h2>
                <p aria-live="polite">
                  {owned.has(selected)
                    ? features.join(" · ") || "Terrain unknown"
                    : "Outside holding"}
                </p>
              </div>
              <button
                className="estate-toggle"
                aria-label={collapsed ? "Show orders" : "Collapse orders"}
                aria-expanded={!collapsed}
                onClick={() => collapse(!collapsed)}
              >
                <ChevronDown size={21} />
              </button>
            </div>
            <div className="estate-body">
              <ParcelCount counts={data.land.parcelCounts} cell={selected} />
              <LandPanel
                key={"land-" + selected}
                data={data}
                cell={selected}
                refresh={update}
              />
              {owned.has(selected) && (
                <>
                  {record.data && (
                    <ParcelPlans
                      data={record.data}
                      cell={selected}
                      lock={data.land.timeLock}
                      refresh={update}
                    />
                  )}
                  {(tile?.scouted || !!tile?.history.length) && (
                    <details key={selected} className="parcel-history">
                      <summary>Reports</summary>
                      {tile?.scouted && (
                        <p>
                          Scouting report opened
                          {data.scoutedDates[selected]
                            ? " " + data.scoutedDates[selected] + " (UTC)"
                            : ""}
                          .
                        </p>
                      )}
                      {!tile?.history.length && (
                        <p>
                          {tile?.scouted
                            ? "No description was saved for this report."
                            : "No observations or reports for this subhex."}
                        </p>
                      )}
                      {tile?.history.map((entry, i) => (
                        <article key={i}>
                          <small>
                            {entry.source} · {entry.date}
                          </small>
                          <p>{entry.description}</p>
                        </article>
                      ))}
                    </details>
                  )}
                </>
              )}
            </div>
          </aside>
        </div>
      )}
    </>
  );
}
