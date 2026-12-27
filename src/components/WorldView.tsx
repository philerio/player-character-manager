import {
  ShipPanel,
  useFleet,
  waterPoint,
  waterPoints,
  spritePosition,
  passageMarker,
  type Helm,
} from "./Fleet";
import { chart, ports, sailing } from "../../shared/waterChart";
import { WorldDiplomacy } from "./WorldDiplomacy";
import { HexGrant, GrantDialog } from "./HexGrant";
import { CharacterLocations } from "./MapCharacters";
import type { MapPosition } from "../../shared/presence";
import { partyFigure, localFacing } from "./PartySprite";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  Anchor,
  ScrollText,
  ChevronRight,
  Search,
  LocateFixed,
  Layers,
  X,
} from "lucide-react";
import { TravelCare } from "./TravelCare";
import {
  findPlaces,
  regionHexes,
  savedHexes,
  type AtlasHex,
  type AtlasMap,
} from "../app/worldAtlas";
import { loadWorldAtlas, postSheetAction } from "../google-sheets-api";
import { isDemoMode } from "../app/runtime";
import { AtlasViewport, centered, type Camera } from "./AtlasViewport";
import { useWorldPresence, WorldPresence, PortContext } from "./WorldPresence";
import { TripProgress } from "./TripProgress";
import { TravelParty } from "./TravelParty";
import { useWalkingRoute, WalkingRoute, type WalkLine } from "./WalkingRoute";
import "./WorldView.css";
import "./Regional.css";
import { WorldKnowledge, Reader } from "./WorldKnowledge";
import type { LocalSettings } from "./LocalViewer";
import type { SiteFocus } from "./MapSites";
import { usePropertyMap, type PropertyController } from "./usePropertyMap";
import type { KnownSite } from "../../shared/disclosures";
import { deferredViews } from "./deferredViews";
const HoldingRegister = deferredViews(
  "holding record",
  () => import("./HoldingRegister"),
).view(
  (m) => m.default,
  (p) => p.close(),
);
const MapEditor = deferredViews("map editor", () => import("./MapEditor")).view(
  (m) => m.default,
);
const LegacyScouting = deferredViews(
  "scouting history",
  () => import("./LegacyScouting"),
).view((m) => m.default);
const localMap = deferredViews("local map", () => import("./LocalViewer"));
const LocalViewer = localMap.view((m) => m.default);
const WaterTravel = deferredViews(
  "water travel",
  () => import("./WaterTravel"),
).view((m) => m.default);

// Browsing and the character's saved position are independent.
export function WorldView({
  target,
  clearTarget,
  controller,
  mapExit,
}: {
  target?: { hexId: string; importSheet: boolean };
  clearTarget?: () => void;
  controller: PropertyController;
  mapExit: React.RefObject<((leave: () => void) => void) | null>;
}) {
  const [map, show] = useState<AtlasMap>(
    controller.permissions.isDm ? "region" : "world",
  );
  const [views, setViews] = useState({
    world: centered("world"),
    region: centered("region"),
  });
  const [tools, showTools] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [shareWith, share] = useState<string>();
  const rail = useRef<HTMLElement>(null);
  const [printed, setPrinted] = useState(false);
  const [water, showWater] = useState(false);
  const [passage, showPassage] = useState<WalkLine>();
  const [roster, setRoster] = useState<MapPosition[]>();
  const [showPCs, setShowPCs] = useState(true);
  const [allMaps, expandMaps] = useState(false);
  const [review, reviewHistory] = useState(false);
  const [estates, setEstates] = useState<
    import("../../shared/presence").MapHolding[]
  >([]);
  const [grantHex, startGrant] = useState<string>();
  const [holdingsFailed, setHoldingsFailed] = useState(false);
  const [landRevision, refreshLand] = useState(0);
  const [register, inspectHolding] = useState<string>();
  const [maps, setMaps] = useState<
    {
      hexId: string;
      draft: boolean;
      published: boolean;
      requests?: string[];
      scouts?: number;
    }[]
  >();
  const [opened, open] = useState<string>();
  const [editor, setEditor] = useState<{ id: string; focus?: SiteFocus }>();
  const editing = editor?.id;
  function edit(id?: string, focus?: SiteFocus) {
    setEditor(id ? { id, focus } : undefined);
  }
  const [importing, startImport] = useState(false);
  const cameras = useRef(new Map<string, LocalSettings>());
  const scroll = useRef({ world: 0, region: 0 });
  const [code, select] = useState<string>();
  const [saved, setSaved] = useState<AtlasHex[] | null>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (isDemoMode) return;
    let active = true;
    loadWorldAtlas()
      .then(savedHexes)
      .then((items) => {
        if (active) setSaved(items);
      })
      .catch(() => {
        if (active) setSaved(null);
      });
    return () => {
      active = false;
    };
  }, [attempt]);
  const hexes: AtlasHex[] = saved ?? regionHexes;

  const presence = useWorldPresence(controller, saved);
  const [helm, steer] = useState<Helm>();
  const fleet = useFleet(
    presence.record?.characterId,
    presence.dm,
    presence.record?.version,
  );
  const ship = fleet.find((b) => b.id === helm?.id && !b.underway && b.crew);
  const anchored = presence.record?.current?.hexId;
  const afloat = anchored?.startsWith("waters/");
  const shipAt = fleet.flatMap((b) => {
    const h = spritePosition(b, hexes);
    return h?.id.startsWith("WX") ? [h] : [];
  });
  const mooring = anchored && waterPoint(anchored);
  if (mooring) shipAt.unshift(mooring);
  const waterTargets = presence.dm
    ? []
    : ship && helm?.mode === "board"
      ? waterPoints
      : shipAt;
  const selected = code
    ? (waterTargets.find((h) => h.id === code) ??
      hexes.find((h) => h.id === code))
    : undefined;
  const waterSelected = selected?.id.startsWith("WX");
  useEffect(() => {
    function sail(e: Event) {
      const command = (e as CustomEvent<Helm>).detail;
      steer(command);
      select(undefined);
      setDrawer(false);
      show("region");
      window.dispatchEvent(new Event("pcm-fleet"));
    }
    window.addEventListener("pcm-helm", sail);
    return () => window.removeEventListener("pcm-helm", sail);
  }, []);
  useEffect(() => {
    steer(undefined);
  }, [presence.scope, presence.record?.version]);
  const [arrival, arrived] = useState<string>();
  useEffect(() => {
    function circleArrival(event: Event) {
      const { characterId, arrival } = (
        event as CustomEvent<import("../../shared/circles").CircleResult>
      ).detail;
      if (
        !arrival ||
        presence.dm ||
        characterId !== presence.record?.characterId
      )
        return;
      const destination = saved?.find((h) => h.hexId === arrival.hexId);
      if (!destination) return;
      show("region");
      select(destination.id);
      open(undefined);
      setPrinted(false);
      setViews((v) => ({
        ...v,
        region: { x: destination.x, y: destination.y, zoom: 6 },
      }));
      arrived(arrival.name);
    }
    window.addEventListener("pcm-circle-arrived", circleArrival);
    return () =>
      window.removeEventListener("pcm-circle-arrived", circleArrival);
  }, [saved, presence.dm, presence.record?.characterId]);
  useEffect(() => {
    if (!arrival) return;
    const timer = window.setTimeout(() => arrived(undefined), 9000);
    return () => window.clearTimeout(timer);
  }, [arrival]);
  const [entered, setEntered] = useState<string>();
  const starting =
    !isDemoMode &&
    !presence.dm &&
    !!presence.pc &&
    entered !== presence.scope &&
    saved !== null &&
    !presence.error;
  const [query, search] = useState("");
  const [issue, setIssue] = useState("");
  const world = map === "world";
  const property = usePropertyMap(
    controller,
    !!saved && !world && !presence.dm,
  );
  const [showLand, setLand] = useState(true);
  const own = property.holdings.find((h) => h.hexId === selected?.hexId);
  useLayoutEffect(() => setLand(true), [presence.scope]);
  const matches = findPlaces(query, hexes);
  const here = presence.record?.current?.hexId;
  const moving =
    presence.record?.state === "travelling" && !!presence.record.walk;
  const passageSprite = passageMarker(presence.record, fleet, hexes);
  const sailingAt = passageSprite?.point;
  const nowAt =
    sailingAt ??
    (moving
      ? (hexes.find((h) => h.id === presence.record?.walk?.position) ??
        presence.at)
      : presence.at);
  const withinHex =
    presence.record?.state === "travelling"
      ? localFacing(presence.record.walk)
      : undefined;
  const eligible =
    !world &&
    !presence.saving &&
    selected?.hexId &&
    (presence.dm || here === selected.hexId);
  // Inspecting a PC must not close the independent DM editor when that PC moves.
  const visit = JSON.stringify([
    presence.scope,
    presence.dm ? undefined : presence.record?.version,
  ]);
  const [results, setResults] = useState<{
    visit: string;
    term: string;
    sites: KnownSite[];
    failed?: boolean;
  }>();
  const [planned, plan] = useState<{ visit: string; site: KnownSite }>();
  const searchPc =
    !presence.dm && saved ? presence.record?.characterId : undefined;
  const term = query.trim();
  useEffect(() => {
    setResults(undefined);
    if (!searchPc || !term) return;
    let active = true;
    const timer = window.setTimeout(() => {
      postSheetAction("world.discoveries", {
        characterId: searchPc,
        query: term,
      })
        .then((r) => {
          if (active && r.characterId === searchPc)
            setResults({ visit, term, sites: r.sites });
        })
        .catch(() => {
          if (active) setResults({ visit, term, sites: [], failed: true });
        });
    }, 180);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [visit, searchPc, term]);
  const found =
    results?.visit === visit && results.term === term ? results : undefined;
  const discoveries =
    found?.sites.flatMap((site) => {
      const h = hexes.find((h) => h.hexId === site.hexId);
      return h ? [{ site, h }] : [];
    }) ?? [];
  const viewId = JSON.stringify([visit, selected?.hexId]);
  const local = eligible && opened === viewId;
  const route = useWalkingRoute(
    presence,
    hexes,
    !world && !local && saved ? "region" : undefined,
  );
  const atSubhex = !presence.dm && !!presence.record?.current?.cellKey;
  useEffect(() => {
    // Load the viewer code while a positioned PC's regional map draws.
    // Reader still verifies the visit afresh before rendering any local facts.
    if ((atSubhex || local) && !editing) localMap.preload();
  }, [atSubhex, local, editing]);
  useEffect(() => {
    if (!presence.dm || !saved || editing || isDemoMode) {
      setRoster(undefined);
      return;
    }
    let live = true,
      loading = false;
    async function updateMaps() {
      if (loading || document.hidden) return;
      loading = true;
      try {
        const r = await postSheetAction("world.maps", {});
        if (live) {
          setHoldingsFailed(false);
          setEstates(r.holdings ?? []);
          setMaps(r.maps);
          setRoster(r.positions);
        }
      } catch {
        if (live) {
          setHoldingsFailed(true);
          setEstates([]);
          setMaps(undefined);
          setRoster(undefined);
        }
      } finally {
        loading = false;
      }
    }
    void updateMaps();
    const timer = window.setInterval(updateMaps, 60000);
    window.addEventListener("focus", updateMaps);
    document.addEventListener("visibilitychange", updateMaps);
    return () => {
      live = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", updateMaps);
      document.removeEventListener("visibilitychange", updateMaps);
    };
  }, [
    presence.dm,
    controller.currentPlayer?.playerId,
    saved,
    editing,
    local,
    landRevision,
    presence.record?.version,
  ]);
  const markers = presence.dm && showPCs ? roster : undefined;
  useLayoutEffect(() => {
    cameras.current.clear();
    plan(undefined);
    open(undefined);
    edit(undefined);
  }, [visit]);
  useLayoutEffect(() => {
    search("");
    setDrawer(false);
    showTools(false);
    showWater(false);
    setIssue("");
    arrived(undefined);
    if (!presence.dm) {
      setEntered(undefined);
      select(undefined);
      show("world");
      setViews({ world: centered("world"), region: centered("region") });
      scroll.current = { world: 0, region: 0 };
    }
  }, [presence.scope]);
  // The first verified read sets the camera once. Refreshes may invalidate
  // a visit, but must never yank a player away from a destination or form.
  useLayoutEffect(() => {
    if (!starting || !presence.record) return;
    setEntered(presence.scope);
    const h = nowAt;
    if (!h) return;
    show("region");
    setViews((v) => ({ ...v, region: { x: h.x, y: h.y, zoom: 6 } }));
    // World opens at regional scale. A local visit is always an explicit choice.
  }, [starting, presence.scope, presence.record, presence.at, visit]);
  useLayoutEffect(() => {
    window.scrollTo(0, local ? 0 : scroll.current[map]);
  }, [map, local, entered]);
  function change(next: AtlasMap) {
    plan(undefined);
    if (next === "world") setDrawer(false);
    share(undefined);
    edit(undefined);
    startImport(false);
    if (!local && next !== map) scroll.current[map] = window.scrollY;
    open(undefined);
    search("");
    setIssue("");
    show(next);
  }
  function breadcrumb(next: AtlasMap) {
    if (mapExit.current) mapExit.current(() => change(next));
    else change(next);
  }
  function focus(hex: AtlasHex, viaSearch = false) {
    if (viaSearch) {
      document.getElementById("atlas-search")?.blur();
      if (window.scrollY) window.scrollTo(0, 0);
    }
    select(hex.id);
    setDrawer(true);
    showTools(false);
    rail.current?.scrollTo(0, 0);
    change("region");
    if (viaSearch || views.region.zoom < 3) {
      setViews((current) => ({
        ...current,
        region: { x: hex.x, y: hex.y, zoom: Math.max(6, current.region.zoom) },
      }));
    }
  }
  useEffect(() => {
    if (!presence.dm || !saved || !target) return;
    const h = saved.find((item) => item.hexId === target.hexId);
    if (h) {
      focus(h, true);
      if (target.importSheet) {
        const id = JSON.stringify([visit, h.hexId]);
        open(id);
        startImport(true);
        edit(id);
      }
    } else setIssue("This hex is no longer on the regional map.");
    clearTarget?.();
  }, [target, saved, presence.dm, visit]);
  function showSite({ h, site }: { h: AtlasHex; site: KnownSite }) {
    focus(h, true);
    plan({ site, visit });
    setIssue("");
  }
  function jump(h: AtlasHex) {
    if (!presence.dm || !h.hexId || presence.saving) return;
    if (!world && !local) scroll.current.region = window.scrollY;
    focus(h, true);
    open(JSON.stringify([visit, h.hexId]));
  }
  const prepared =
    maps?.flatMap((item) => {
      const h = hexes.find((h) => h.hexId === item.hexId);
      return h && (!local || h !== selected) ? [{ h, ...item }] : [];
    }) ?? [];
  const shortcuts =
    presence.dm && saved && prepared.length > 0 ? (
      <div className="atlas-quick" aria-label="Prepared local maps">
        <b>Local maps</b>
        {prepared
          .slice(0, allMaps ? prepared.length : 6)
          .map(({ h, draft, published, scouts, requests }) => (
            <button
              key={h.id}
              title={h.name}
              disabled={presence.saving}
              onClick={() => {
                jump(h);
                if (draft && !published && !scouts)
                  edit(JSON.stringify([visit, h.hexId]));
              }}
            >
              {h.id}
              {requests?.length ? " · Requested by " + requests.join(", ") : ""}
              {draft ? (published ? " · Edits" : " · Draft") : ""}
              {scouts ? " · Scouting (" + scouts + ")" : ""}
            </button>
          ))}
        {prepared.length > 6 && (
          <button aria-expanded={allMaps} onClick={() => expandMaps(!allMaps)}>
            {allMaps ? "Show fewer" : "Show all " + prepared.length}
          </button>
        )}
      </div>
    ) : null;
  function update(step: (previous: Camera) => Camera) {
    setViews((current) => ({ ...current, [map]: step(current[map]) }));
  }
  const regional = !world && !local;
  const dmRegion = regional && presence.dm;
  const showing = drawer || !!route.plan;
  const playerMap = regional && !presence.dm;
  function dismissHex() {
    setDrawer(false);
    select(undefined);
  }
  useEffect(() => {
    if (!playerMap || !drawer || route.plan) return;
    const prior = document.activeElement;
    rail.current?.focus({ preventScroll: true });
    function escape(e: KeyboardEvent) {
      if (
        e.key === "Escape" &&
        !document.querySelector("dialog[open]") &&
        rail.current?.contains(e.target as Node)
      )
        dismissHex();
    }
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("keydown", escape);
      if (prior instanceof HTMLElement) prior.focus({ preventScroll: true });
    };
  }, [playerMap, drawer, !!route.plan]);
  const landControl =
    presence.dm && maps && selected?.hexId && !isDemoMode ? (
      <HexGrant
        key={selected.hexId}
        start={startGrant}
        hexId={selected.hexId}
        estates={estates}
        inspect={inspectHolding}
      />
    ) : null;
  const chosenMap = maps?.find((m) => m.hexId === selected?.hexId);
  const passing = roster?.filter((p) => p.hexId === selected?.hexId);
  const atHome = !!here && here === selected?.hexId;
  const viewPlace =
    planned?.visit === visit && planned.site.hexId === selected?.hexId
      ? planned.site
      : undefined;
  const [tripBlocked, blockTrip] = useState(false);
  const travelSetup = presence.record && !moving && (
    <>
      <TravelParty
        key={presence.scope}
        model={presence}
        planning={!atHome}
        onTripBlocked={blockTrip}
        direct
      />
      {presence.record.care && !presence.dm && (
        <TravelCare
          meals={!atHome}
          key={presence.record.characterId}
          id={presence.record.characterId}
          care={presence.record.care}
        />
      )}
    </>
  );
  const searchMap = () => {
    setDrawer(true);
    requestAnimationFrame(() =>
      document.getElementById("atlas-search")?.focus(),
    );
  };
  const lastTrip = useRef(false);
  useLayoutEffect(() => {
    if (!presence.record) return;
    if (lastTrip.current && !moving && nowAt && !presence.dm)
      focus(nowAt, true);
    if (!lastTrip.current && moving) setDrawer(false);
    lastTrip.current = !!moving;
  }, [moving, presence.record?.version, presence.scope]);
  if (property.screen) return property.screen;
  if (starting)
    return (
      <section className="world-atlas" aria-label="World">
        <p role="status">Locating {presence.pc!.name}…</p>
        <button onClick={() => setEntered(presence.scope)}>
          Browse the world map
        </button>
      </section>
    );
  const atlas = (
    <section
      className={
        "world-atlas" +
        (regional ? " region-screen" : "") +
        (dmRegion ? " dm-region" : playerMap ? " player-region" : "")
      }
      aria-labelledby="world-title"
    >
      {presence.dm &&
        !isDemoMode &&
        grantHex !== undefined &&
        saved &&
        maps && (
          <GrantDialog
            model={presence}
            initial={grantHex}
            hexes={saved}
            estates={estates}
            close={() => startGrant(undefined)}
            inspect={(id) => {
              startGrant(undefined);
              inspectHolding(id);
            }}
            done={(id) => {
              startGrant(undefined);
              refreshLand((n) => n + 1);
              inspectHolding(id);
            }}
          />
        )}
      {presence.dm && register && (
        <HoldingRegister
          territoryId={register}
          close={() => {
            inspectHolding(undefined);
            refreshLand((n) => n + 1);
          }}
        />
      )}
      <div className="atlas-head">
        <h1 id="world-title">World</h1>
        <nav aria-label="Map scale">
          {world ? (
            <strong>Eordeweard</strong>
          ) : (
            <>
              <button
                onClick={() => breadcrumb("world")}
                aria-label="Back to Eordeweard"
              >
                Eordeweard
              </button>
              <ChevronRight size={16} />
              {local ? (
                <>
                  <button
                    aria-label="Back to Damocles"
                    onClick={() => breadcrumb("region")}
                  >
                    Damocles
                  </button>
                  <ChevronRight size={16} />
                  <strong>{selected!.id}</strong>
                </>
              ) : (
                <strong>Damocles</strong>
              )}
            </>
          )}
        </nav>
        {presence.dm && !isDemoMode && !editing && (
          <div className="atlas-grants">
            <button
              type="button"
              className="grant-hex"
              aria-haspopup="dialog"
              disabled={!maps || !saved}
              onClick={() => startGrant(world ? "" : (selected?.hexId ?? ""))}
            >
              <ScrollText size={17} /> Grant land
            </button>
            {(holdingsFailed || saved === null) && (
              <span role="alert">
                Couldn’t check land ownership.{" "}
                <button
                  type="button"
                  onClick={() => {
                    if (saved === null) retry((n) => n + 1);
                    refreshLand((n) => n + 1);
                  }}
                >
                  Retry
                </button>
              </span>
            )}
          </div>
        )}
        {regional && (
          <>
            <div className="region-tools">
              {nowAt && !presence.dm && (
                <button
                  onClick={() => focus(nowAt, true)}
                  aria-label={"Find " + presence.pc?.name}
                >
                  <LocateFixed size={17} />
                  <span>Find {presence.pc?.name.split(" ")[0]}</span>
                </button>
              )}
              {ship && (
                <button
                  onClick={() => {
                    steer(undefined);
                    dismissHex();
                  }}
                >
                  {" "}
                  {ship.name} · Cancel{" "}
                </button>
              )}
              {moving && !presence.dm && (
                <button onClick={() => setDrawer(true)}>Journey</button>
              )}
              {presence.dm && (
                <button
                  onClick={
                    route.plan
                      ? () => document.getElementById("route-search")?.focus()
                      : searchMap
                  }
                  aria-label="Search map"
                >
                  <Search size={17} />
                  <span>Search</span>
                </button>
              )}
              <button
                onClick={() => showTools(!tools)}
                aria-expanded={tools}
                aria-label="Map layers"
              >
                <Layers size={17} />
                <span>Layers</span>
              </button>
            </div>
            {dmRegion && maps?.some((m) => m.requests?.length) && (
              <button
                className="requests-link"
                onClick={() => {
                  setDrawer(true);
                  requestAnimationFrame(() =>
                    rail.current
                      ?.querySelector(".atlas-quick")
                      ?.scrollIntoView({ block: "nearest" }),
                  );
                }}
              >
                Map requests · {maps.filter((m) => m.requests?.length).length}
              </button>
            )}
          </>
        )}
        {(!regional || tools) && (
          <div className={regional ? "region-layers" : undefined}>
            {presence.dm && roster && !editing && (
              <label className="atlas-land atlas-pcs">
                <input
                  type="checkbox"
                  checked={showPCs}
                  onChange={() => setShowPCs(!showPCs)}
                />
                Player characters
              </label>
            )}
            {!world && !local && property.holdings.length > 0 && (
              <label className="atlas-land">
                <input
                  type="checkbox"
                  checked={showLand}
                  onChange={() => setLand(!showLand)}
                />
                Your land
              </label>
            )}
            {!world && !local && (
              <button
                className="atlas-style"
                onClick={() => setPrinted((v) => !v)}
              >
                {printed ? "Terrain map" : "Printed map"}
              </button>
            )}
          </div>
        )}
      </div>
      {local && selected ? (
        <>
          {presence.dm && editing === viewId ? (
            <MapEditor
              key={viewId}
              mapExit={mapExit}
              hex={selected}
              model={presence}
              initialImport={importing}
              focus={editor?.focus}
              done={() => {
                edit(undefined);
                startImport(false);
              }}
            />
          ) : (
            <Reader
              key={viewId}
              hex={selected}
              model={presence}
              renderLocal={(data, reload, notice) => (
                <LocalViewer
                  landControl={landControl}
                  shareWith={shareWith}
                  positions={markers?.filter((p) => p.hexId === selected.hexId)}
                  hex={selected}
                  model={presence}
                  data={data}
                  edit={(focus) => edit(viewId, focus)}
                  importSheet={() => {
                    startImport(true);
                    edit(viewId);
                  }}
                  holding={own}
                  openProperty={
                    own
                      ? (key) => property.open(own, "Local map", key)
                      : undefined
                  }
                  reload={reload}
                  notice={notice}
                  switcher={
                    presence.dm ? (
                      <>
                        <DmJump hexes={hexes} jump={jump} />
                        {shortcuts}
                      </>
                    ) : null
                  }
                  back={() => change("region")}
                  initial={cameras.current.get(viewId)}
                  remember={(settings) => cameras.current.set(viewId, settings)}
                />
              )}
            />
          )}
        </>
      ) : (
        <div
          className={
            "atlas-layout" +
            (regional && !showing ? " full-atlas" : "") +
            (moving && !presence.dm
              ? " travelling" + (!drawer ? " underway" : "")
              : "")
          }
        >
          {playerMap && ship && (
            <div className="course-prompt">
              {helm?.mode === "send"
                ? "Select a port"
                : "Select water or a port"}
            </div>
          )}
          <AtlasViewport
            boats={fleet.filter(
              (b) =>
                !(
                  sailingAt &&
                  b.underway &&
                  b.course?.walk === presence.record?.journey?.departure
                ) && !(afloat && b.port === anchored),
            )}
            channels={
              ship
                ? helm?.mode === "board"
                  ? waterPoints
                  : hexes.filter(
                      (h) =>
                        h.siteId &&
                        ports.includes(h.hexId!) &&
                        sailing(ship.port, h.hexId!),
                    )
                : undefined
            }
            line={
              route.line ??
              (water && !world && !route.plan ? passage : undefined)
            }
            hideFind={!presence.dm}
            planning={!!route.plan}
            key={map + printed}
            printed={printed}
            map={map}
            hexes={
              world || route.plan
                ? hexes
                : [
                    ...hexes,
                    ...waterTargets.filter((h) => !chart.get(h.id)?.land),
                  ]
            }
            view={views[map]}
            update={update}
            selected={selected}
            positions={presence.dm && roster ? (markers ?? []) : undefined}
            current={
              !presence.dm &&
              (presence.record?.current || withinHex || sailingAt)
                ? (sailingAt ?? presence.at)
                : undefined
            }
            facing={passageSprite?.facing ?? withinHex}
            figure={partyFigure(
              presence.pc?.class,
              presence.record?.travelMode,
            )}
            controlled={
              !world && showLand
                ? new Set(property.holdings.map((h) => h.hexId))
                : undefined
            }
            inspect={(h) =>
              route.plan
                ? route.stop(h.id)
                : presence.dm && h === selected
                  ? jump(h)
                  : focus(
                      ((!h.siteId || !ship) &&
                        waterTargets.find(
                          (w) => chart.get(w.id)?.land === h.id,
                        )) ||
                        h,
                    )
            }
            openRegion={() => change("region")}
            wider={world ? undefined : () => change("world")}
          />
          {playerMap && showing && !route.plan && (
            <div className="hex-shade" onClick={dismissHex} />
          )}
          {(!playerMap || showing) && (
            <aside
              tabIndex={-1}
              role={playerMap ? "dialog" : undefined}
              ref={rail}
              className={"atlas-index" + (route.plan ? " planning" : "")}
              aria-label="Map details"
            >
              {regional && !route.plan && (
                <button
                  className="close-region"
                  aria-label="Close map details"
                  onClick={() => {
                    select(undefined);
                    setDrawer(false);
                  }}
                >
                  <X size={18} />
                </button>
              )}
              {route.plan && (
                <WalkingRoute
                  route={route}
                  controls={
                    <div className="route-arrangements">
                      {!presence.dm && controller.walletReady && (
                        <div className="route-purse">
                          Available Purse{" "}
                          <strong>
                            {[
                              [controller.platinum, "pp"],
                              [controller.gold, "gp"],
                              [controller.silver, "sp"],
                              [controller.copper, "cp"],
                            ]
                              .filter(([v]) => v)
                              .map(
                                ([v, u]) =>
                                  Number(v).toLocaleString() + " " + u,
                              )
                              .join(" · ") || "Empty"}
                          </strong>
                        </div>
                      )}
                    </div>
                  }
                />
              )}
              {moving && (
                <TripProgress
                  model={presence}
                  destinationName={
                    property.holdings.find(
                      (h) => h.hexId === presence.at?.hexId,
                    )?.name
                  }
                  key={presence.scope + ":" + presence.record?.version}
                />
              )}
              {moving && presence.record?.care && !presence.dm && (
                <TravelCare
                  meals={false}
                  key={presence.scope}
                  id={presence.record.characterId}
                  care={presence.record.care}
                />
              )}
              {saved && presence.dm && !!selected?.siteId && (
                <section
                  className="travel-party regional-water"
                  aria-label="Water travel"
                >
                  <button
                    className="party-toggle water-toggle"
                    aria-expanded={water}
                    onClick={() => showWater(!water)}
                  >
                    <Anchor size={18} />
                    <span>Water travel</span>
                    <span aria-hidden>{water ? "−" : "+"}</span>
                  </button>
                  {water && (
                    <WaterTravel
                      model={presence}
                      showPassage={showPassage}
                      key={
                        presence.dm
                          ? "dm"
                          : presence.scope + "/" + presence.record?.version
                      }
                    />
                  )}
                </section>
              )}
              {saved === null && (
                <p role="status">
                  Showing the printed map. Campaign data is unavailable.{" "}
                  <button
                    onClick={() => {
                      setSaved(undefined);
                      retry((n) => n + 1);
                    }}
                  >
                    Retry
                  </button>
                </p>
              )}
              <div
                className="atlas-selection"
                aria-live="polite"
                data-hex-id={selected?.hexId}
              >
                {world ? (
                  <>
                    <h2>Kingdom of Damocles</h2>
                    <p>
                      On the southwest coast of Eordeweard, including the island
                      to the south.
                    </p>
                    <button
                      className="atlas-open"
                      onClick={() => change("region")}
                    >
                      Open Damocles <ChevronRight size={18} />
                    </button>
                  </>
                ) : selected ? (
                  <>
                    {atHome && !presence.dm && (
                      <small className="you-here">You are here</small>
                    )}
                    <h2>
                      {waterSelected
                        ? (chart.get(selected.id)?.channel === "Sea"
                            ? "Coastal waters"
                            : chart.get(selected.id)?.channel) +
                          " · " +
                          (chart.get(selected.id)?.land ?? selected.id)
                        : selected.name || "Hex " + selected.id}
                    </h2>
                    {selected.name && <small>Damocles · {selected.id}</small>}
                    {!presence.dm &&
                      !ship &&
                      !afloat &&
                      !waterSelected &&
                      !atHome &&
                      route.canOpen &&
                      selected.hexId &&
                      !route.plan && (
                        <>
                          <div className="departure-choices">{travelSetup}</div>
                          <button
                            type="button"
                            className="route-trigger"
                            disabled={tripBlocked}
                            onClick={() =>
                              route.open(
                                {
                                  hexId: selected.hexId!,
                                  ...(viewPlace?.cellKey
                                    ? { cellKey: viewPlace.cellKey }
                                    : selected.siteId
                                      ? { siteId: selected.siteId }
                                      : {}),
                                },
                                viewPlace?.cellKey
                                  ? viewPlace.label
                                  : undefined,
                              )
                            }
                          >
                            Travel here <ChevronRight size={17} />
                          </button>
                        </>
                      )}
                    {presence.dm && (
                      <>
                        <p>
                          {chosenMap?.published
                            ? "Published map"
                            : chosenMap?.draft
                              ? "Private draft"
                              : "No local map yet"}
                        </p>
                        {chosenMap?.requests && (
                          <p>
                            Exploration requested by{" "}
                            {chosenMap.requests.join(", ")}
                          </p>
                        )}
                        {landControl}
                        {passing?.map((p) => (
                          <div className="passing-pc" key={p.characterId}>
                            <button
                              className="at-hex"
                              onClick={() => presence.choose(p.characterId)}
                            >
                              {p.name}
                              {p.transit
                                ? " · Passing through"
                                : p.cellKey
                                  ? " · " + p.cellKey
                                  : ""}
                            </button>
                            <button
                              className="at-hex"
                              onClick={() => {
                                // A disclosure has its own recipient. Changing the inspected PC here resets the map.
                                share(p.characterId);
                                cameras.current.delete(viewId);
                                open(viewId);
                              }}
                            >
                              Reveal discovery
                            </button>
                          </div>
                        ))}
                        {saved && (
                          <button
                            className="atlas-open"
                            onClick={() => {
                              open(viewId);
                              edit(viewId);
                            }}
                          >
                            Edit map or import Inhabitants
                          </button>
                        )}
                      </>
                    )}

                    {arrival && arrival === selected.name && (
                      <p role="status">Arrived by teleportation circle.</p>
                    )}
                    {planned?.visit === visit &&
                      planned.site.hexId === selected.hexId && (
                        <p>
                          <strong>{planned.site.label}</strong> ·{" "}
                          {planned.site.level} · {planned.site.date}
                          <br />
                          {planned.site.cellKey
                            ? "Choose Travel here to preview the route."
                            : "Visit or survey this place before choosing it as a travel destination."}
                        </p>
                      )}
                    {presence.record &&
                      !presence.dm &&
                      !atHome &&
                      !route.canOpen &&
                      !moving && (
                        <p>
                          {presence.record.blockers[0] ??
                            (presence.record.state === "unplaced"
                              ? "Ask the DM for a starting location."
                              : "The party leader chooses the route.")}
                        </p>
                      )}
                    {eligible && presence.dm && (
                      <button
                        className="atlas-open"
                        onClick={() => {
                          scroll.current.region = window.scrollY;
                          open(viewId);
                        }}
                      >
                        Open local map <ChevronRight size={18} />
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    <h2>Kingdom of Damocles</h2>
                    <p>
                      Select a labeled hex to inspect it, or find a place by
                      name.
                    </p>
                  </>
                )}
              </div>

              {playerMap && selected && (
                <ShipPanel
                  key={selected.id + helm?.id + presence.record?.version}
                  boats={fleet}
                  selected={selected}
                  model={presence}
                  helm={ship ? helm : undefined}
                  close={() => {
                    steer(undefined);
                    dismissHex();
                  }}
                />
              )}
              {shortcuts}
              {presence.dm &&
                saved &&
                selected &&
                (chosenMap?.scouts || chosenMap?.published || review) && (
                  <>
                    <button
                      className="atlas-open"
                      onClick={() => reviewHistory(true)}
                    >
                      Scouting history
                    </button>
                    {review && (
                      <LegacyScouting
                        hexes={hexes}
                        close={() => reviewHistory(false)}
                      />
                    )}
                  </>
                )}
              {markers && (
                <CharacterLocations
                  positions={markers}
                  locate={(pc) => {
                    const hex = hexes.find((h) => h.hexId === pc.hexId);
                    if (hex) {
                      presence.choose(pc.characterId);
                      focus(hex, true);
                    }
                  }}
                />
              )}
              {property.warning}
              {own && !ship && (
                <div className="holding-status">
                  <b>
                    {own.name} · {own.code}
                  </b>
                  <button
                    className="atlas-open"
                    onClick={() => property.open(own, "Damocles")}
                  >
                    Manage holding <ChevronRight size={18} />
                  </button>
                </div>
              )}
              {!presence.dm &&
                atHome &&
                !waterSelected &&
                !ship &&
                !world &&
                selected?.hexId &&
                saved &&
                presence.record &&
                !presence.saving && (
                  <WorldKnowledge
                    leaveSettlement={dismissHex}
                    model={presence}
                    hex={selected}
                    openMap={() => {
                      scroll.current.region = window.scrollY;
                      open(viewId);
                    }}
                  />
                )}
              {!route.plan && atHome && !ship && !waterSelected && travelSetup}
              {saved &&
                !waterSelected &&
                !ship &&
                !world &&
                !presence.dm &&
                presence.record &&
                selected &&
                !moving &&
                !route.plan && (
                  <WorldDiplomacy
                    key={presence.record.characterId}
                    pc={presence.record.characterId}
                    hex={selected.id}
                  />
                )}
              {presence.dm && (
                <form
                  role="search"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (matches.length === 1) focus(matches[0], true);
                    else if (!matches.length && discoveries.length === 1)
                      showSite(discoveries[0]);
                    else
                      setIssue(
                        matches.length
                          ? "Choose a result below."
                          : "No matching place or hex on the Damocles map.",
                      );
                  }}
                >
                  <label htmlFor="atlas-search">Find in Damocles</label>
                  <div className="atlas-field">
                    <input
                      id="atlas-search"
                      name="place"
                      type="search"
                      autoComplete="off"
                      value={query}
                      maxLength={64}
                      placeholder="Name or hex, e.g. M4"
                      onChange={(e) => {
                        search(e.target.value);
                        setIssue("");
                      }}
                    />
                    <button aria-label="Find on map" disabled={!query.trim()}>
                      <Search size={19} />
                    </button>
                  </div>
                  {presence.dm && saved && matches.length === 1 && (
                    <button
                      className="atlas-jump"
                      type="button"
                      disabled={presence.saving}
                      onClick={() => jump(matches[0])}
                    >
                      Open {matches[0].id} local map
                    </button>
                  )}
                  {found?.failed && (
                    <p role="alert">
                      Could not check your discoveries. Search again.
                    </p>
                  )}
                  {issue && !discoveries.length && !found?.failed && (
                    <p role="status">
                      {searchPc && term && !found
                        ? "Checking your discoveries…"
                        : issue}
                    </p>
                  )}
                  {discoveries.map(({ site, h }, i) => (
                    <button
                      type="button"
                      key={i}
                      className="atlas-result known-site"
                      onClick={() => showSite({ site, h })}
                    >
                      <span>
                        {site.label}
                        <small>
                          {site.level} · {site.date}
                          {site.cellKey ? " · Known destination" : ""}
                        </small>
                      </span>
                      <strong>{h.id}</strong>
                    </button>
                  ))}
                  {matches.map((h) => (
                    <button
                      type="button"
                      className="atlas-result"
                      key={h.id}
                      onClick={() => focus(h, true)}
                    >
                      <span>{h.name || "Hex " + h.id}</span>
                      {h.name && <strong>{h.id}</strong>}
                    </button>
                  ))}
                </form>
              )}
              {!presence.dm && presence.error && (
                <p role="alert">
                  {presence.error}{" "}
                  <button onClick={() => void presence.refresh()}>Retry</button>
                </p>
              )}
              {!presence.dm &&
                atHome &&
                presence.record?.walk?.remaining &&
                !moving && (
                  <TripProgress model={presence} onward={route.onward} />
                )}
              {!isDemoMode && saved && presence.dm && (
                <details
                  className="location-info"
                  open={
                    presence.dm ||
                    !presence.record ||
                    presence.record.state === "unplaced" ||
                    !!presence.error ||
                    !!presence.record.walk?.remaining
                  }
                >
                  <summary>Character placement</summary>
                  <WorldPresence
                    preview={route.open}
                    onward={route.onward}
                    model={presence}
                    selected={world ? undefined : selected}
                    site={
                      !world &&
                      planned?.visit === visit &&
                      planned.site.hexId === selected?.hexId
                        ? planned.site
                        : undefined
                    }
                    focus={(hex) => focus(hex, true)}
                  />
                </details>
              )}
              {presence.dm &&
                !world &&
                selected?.hexId &&
                saved &&
                !presence.saving && (
                  <WorldKnowledge model={presence} hex={selected} />
                )}
              <p className="atlas-hint">
                Drag to pan. Scroll, pinch or use + and − to zoom.{" "}
                {!world && "Zoom out at 100% for Eordeweard. "}Browsing leaves
                your character in place.
              </p>
            </aside>
          )}
        </div>
      )}
    </section>
  );
  return <PortContext.Provider value={presence}>{atlas}</PortContext.Provider>;
}
function DmJump({
  hexes,
  jump,
}: {
  hexes: AtlasHex[];
  jump: (h: AtlasHex) => void;
}) {
  const [value, setValue] = useState("");
  const results = findPlaces(value, hexes);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (results.length === 1) jump(results[0]);
      }}
    >
      <label htmlFor="atlas-direct">Open another local map</label>
      <div className="atlas-field">
        <input
          id="atlas-direct"
          placeholder="Name or hex"
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <button disabled={results.length !== 1}>Open</button>
      </div>
      {value.trim() && results.length === 0 && (
        <small>No matching place or hex.</small>
      )}
      {results.length > 1 &&
        results.map((h) => (
          <button
            type="button"
            className="atlas-result"
            key={h.id}
            onClick={() => jump(h)}
          >
            {h.name} · {h.id}
          </button>
        ))}
    </form>
  );
}
