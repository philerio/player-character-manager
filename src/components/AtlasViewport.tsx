import { Ships } from "./Fleet";
import { MapCharacters } from "./MapCharacters";
import type { MapPosition } from "../../shared/presence";
import { PartySprite, type Figure, type Facing } from "./PartySprite";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { WalkLine } from "./WalkingRoute";
import type { KeyboardEvent, PointerEvent } from "react";
import { Crosshair, Minus, Plus, Search } from "lucide-react";
import {
  atlasSize,
  damoclesAreas,
  inDamocles,
  outline,
  regionAt,
} from "../app/worldAtlas";
import type { AtlasMap, AtlasHex, Point } from "../app/worldAtlas";
import { capitalKind } from "../../shared/capitals";
import citySheet from "../assets/world/cities.png?overview";
import capitalSheet from "../assets/world/capital.png?overview";
import world from "../assets/world/eordeweard.png";
import region from "../assets/world/damocles.png";

export type Camera = Point & { zoom: number };
export function centered(map: AtlasMap): Camera {
  const { width, height } = atlasSize[map];
  return { x: width / 2, y: height / 2, zoom: 1 };
}
const clamp = (n: number, min: number, max: number) =>
  Math.max(min, Math.min(n, max));

export function AtlasViewport({
  map,
  hexes,
  view,
  update,
  selected,
  controlled,
  current,
  positions,
  boats,
  channels,
  figure,
  facing,
  inspect,
  openRegion,
  wider,
  printed = false,
  planning,
  hideFind,
  line,
  local,
}: {
  map: AtlasMap;
  hexes: AtlasHex[];
  view: Camera;
  update: (step: (previous: Camera) => Camera) => void;
  selected?: AtlasHex;
  controlled?: ReadonlySet<string>;
  current?: AtlasHex;
  boats?: import("../../shared/water").WaterBoard["boats"];
  channels?: AtlasHex[];
  positions?: MapPosition[];
  figure?: Figure;
  facing?: Facing;
  inspect: (h: AtlasHex) => void;
  openRegion: () => void;
  wider?: () => void;
  printed?: boolean;
  planning?: boolean;
  hideFind?: boolean;
  line?: WalkLine;
  local?: {
    width: number;
    height: number;
    label: string;
    select: (position: Point, inspect: boolean) => void;
    activate?: () => void;
    art: React.ReactNode;
    find: () => void;
  };
}) {
  const area = useRef<HTMLDivElement>(null);
  const fingers = useRef(new Map<number, Point>());
  const tap = useRef<Point | null>(null);
  const wheelIntent = useRef({ time: 0, distance: 0 });
  const pinchStart = useRef(0);
  const [size, resize] = useState({ width: 0, height: 0 });
  const [status, setStatus] = useState(local ? "ready" : "loading");
  const [retry, reload] = useState(0);
  const { width, height } = local ?? atlasSize[map];
  useEffect(() => {
    const el = area.current!;
    const measure = () =>
      resize({ width: el.clientWidth, height: el.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [fallback, usePrint] = useState(false);
  const relief = !local && map === "region" && !printed && !fallback;
  const ratio = relief ? 0.78 : 1;
  useEffect(() => {
    const el = canvas.current;
    if (!relief || !el) return;
    let live = true;
    import("../app/regionArt")
      .then((m) => {
        if (live) return m.drawRegion(el, hexes);
      })
      .then(() => {
        if (live) setStatus("ready");
      })
      .catch(() => {
        if (live) usePrint(true);
      });
    return () => {
      live = false;
    };
  }, [relief, hexes]);
  const fit = Math.min(size.width / width, size.height / (height * ratio)) || 1;
  const scale = fit * view.zoom;
  function position(camera: Camera) {
    const limit = (n: number, full: number, frame: number) => {
      const half = Math.min(full / 2, frame / (2 * fit * camera.zoom));
      return clamp(n, half, full - half);
    };
    return {
      x: limit(camera.x, width, size.width),
      y: limit(camera.y, height, size.height / ratio),
    };
  }
  const { x, y } = position(view);
  const initial = map === "world";
  const max = local ? 5 : initial ? 6 : 18;
  const fitted = useRef("");
  useLayoutEffect(() => {
    if (!line || !size.width || !size.height) {
      fitted.current = "";
      return;
    }
    const id = [line.fit, size.width, size.height, ratio].join(":");
    if (fitted.current === id) return;
    fitted.current = id;
    const xs = line.points.map((p) => p.x),
      ys = line.points.map((p) => p.y);
    const left = Math.min(...xs),
      right = Math.max(...xs),
      top = Math.min(...ys),
      bottom = Math.max(...ys);
    const zoom = clamp(
      Math.min(
        size.width / (right - left + 160),
        // Reserve screen space for names at both ends of long regional walks.
        line.progress === undefined && !line.portsOnly
          ? Infinity
          : Math.max(size.width * 0.65, size.width - 104) /
              Math.max(1, right - left),
        size.height / ((bottom - top + 160) * ratio),
        Math.max(size.height * 0.54, size.height - 94) /
          Math.max(1, (bottom - top) * ratio),
      ) / fit,
      1,
      max,
    );
    update(() => ({ x: (left + right) / 2, y: (top + bottom) / 2, zoom }));
  }, [line, size, ratio, fit, max, update]);
  const stepOut = view.zoom <= 1 ? wider : undefined;
  const parent = local ? "Damocles" : "Eordeweard";
  function leaveScale() {
    if (!stepOut) return;
    const host = area.current?.closest(".world-atlas");
    stepOut();
    requestAnimationFrame(() =>
      host
        ?.querySelector<HTMLElement>(".atlas-surface")
        ?.focus({ preventScroll: true }),
    );
  }
  const center = { x: 0, y: 0 };
  const toMap = (p: Point) => ({
    x: x + p.x / scale,
    y: y + p.y / (scale * ratio),
  });
  function transform(from: Point, to: Point, factor = 1) {
    // Two pointer moves can share a render. Apply both deltas to the latest
    // camera and keep the map position under the gesture's midpoint.
    update((previous) => {
      const pos = position(previous),
        zoom = clamp(previous.zoom * factor, 1, max);
      return {
        zoom,
        x: pos.x + (from.x / previous.zoom - to.x / zoom) / fit,
        y: pos.y + (from.y / previous.zoom - to.y / zoom) / (fit * ratio),
      };
    });
  }
  // A non-passive listener confines wheel and trackpad zoom to this surface.
  useEffect(() => {
    const el = area.current!;
    function wheel(e: WheelEvent) {
      if (status !== "ready" || !e.deltaY) return;
      e.preventDefault();
      tap.current = null;
      const box = el.getBoundingClientRect();
      const point = {
        x: e.clientX - box.left - box.width / 2,
        y: e.clientY - box.top - box.height / 2,
      };
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? box.height : 1;
      // Absorb trackpad jitter and the tail of a zoom-to-fit gesture.
      // Only a fresh outward gesture at fit changes maps.
      const last = wheelIntent.current;
      if (e.timeStamp - last.time > 180) last.distance = 0;
      last.time = e.timeStamp;
      if (stepOut && e.deltaY > 0) {
        last.distance += e.deltaY * unit * (e.ctrlKey ? 4 : 1);
        if (last.distance >= 48) leaveScale();
        return;
      }
      last.distance = e.deltaY > 0 ? -Infinity : 0;
      transform(
        point,
        point,
        Math.exp(
          clamp(-e.deltaY * unit * (e.ctrlKey ? 0.01 : 0.0025), -0.7, 0.7),
        ),
      );
    }
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  });
  const zoomBy = (factor: number) => transform(center, center, factor);
  const reset = () => update(() => ({ x: width / 2, y: height / 2, zoom: 1 }));
  function key(e: KeyboardEvent) {
    if (e.key === "Enter" && !e.altKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      if (local) local.activate?.();
      else if (initial) openRegion();
      else {
        const h = regionAt(toMap(center), hexes);
        if (h) inspect(h);
      }
      return;
    }
    const actions: Record<string, () => void> = {
      "+": () => zoomBy(1.6),
      "=": () => zoomBy(1.6),
      "-": stepOut ? leaveScale : () => zoomBy(1 / 1.6),
      Home: reset,
      ArrowUp: () => transform(center, { x: 0, y: 80 }),
      ArrowDown: () => transform(center, { x: 0, y: -80 }),
      ArrowLeft: () => transform(center, { x: 80, y: 0 }),
      ArrowRight: () => transform(center, { x: -80, y: 0 }),
    };
    if (e.ctrlKey || e.metaKey || e.altKey || !Object.hasOwn(actions, e.key))
      return;
    e.preventDefault();
    actions[e.key]();
  }
  function offset(e: PointerEvent<HTMLDivElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    return {
      x: e.clientX - box.left - box.width / 2,
      y: e.clientY - box.top - box.height / 2,
    };
  }
  function gesture() {
    const [a, b] = fingers.current.values();
    if (!b) return { point: a, distance: 0 };
    return {
      point: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      distance: Math.hypot(a.x - b.x, a.y - b.y),
    };
  }
  function down(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || fingers.current.size >= 2 || status !== "ready")
      return;
    e.currentTarget.focus({ preventScroll: true });
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = offset(e);
    tap.current = fingers.current.size ? null : p;
    fingers.current.set(e.pointerId, p);
    pinchStart.current = stepOut ? gesture().distance : 0;
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    if (!fingers.current.has(e.pointerId)) return;
    const prev = gesture(),
      p = offset(e);
    if (tap.current && Math.hypot(p.x - tap.current.x, p.y - tap.current.y) < 5)
      return;
    tap.current = null;
    fingers.current.set(e.pointerId, p);
    const next = gesture();
    if (
      pinchStart.current &&
      next.distance &&
      stepOut &&
      next.distance < pinchStart.current * 0.75
    ) {
      pinchStart.current = 0;
      leaveScale();
      return;
    }
    if (!stepOut) pinchStart.current = 0;
    transform(
      prev.point,
      next.point,
      prev.distance ? next.distance / prev.distance : 1,
    );
  }
  const previousTap = useRef<{ point: Point; at: number } | undefined>(
    undefined,
  );
  function end(e: PointerEvent<HTMLDivElement>) {
    if (!fingers.current.delete(e.pointerId)) return;
    pinchStart.current = 0;
    const start = tap.current;
    tap.current = null;
    if (!start || e.type !== "pointerup") return;
    const p = offset(e);
    if (Math.hypot(p.x - start.x, p.y - start.y) >= 5) return;
    const position = toMap(p);
    if (local) {
      const prior = previousTap.current;
      const twice =
        prior &&
        e.timeStamp - prior.at < 450 &&
        Math.hypot(p.x - prior.point.x, p.y - prior.point.y) < 6;
      previousTap.current = { point: p, at: e.timeStamp };
      local.select(position, e.pointerType === "touch" || !!twice);
    } else if (initial) {
      if (inDamocles(position)) openRegion();
    } else {
      const h = regionAt(position, hexes);
      if (h) inspect(h);
    }
  }
  const label = local?.label ?? (initial ? "Eordeweard" : "Damocles");
  return (
    <div className="atlas-frame">
      <div
        ref={area}
        className="atlas-surface"
        tabIndex={0}
        role="group"
        aria-label={
          label +
          " map. Use plus and minus to zoom, arrows to pan, Enter to inspect and Home to recenter." +
          (wider ? " Zoom out at 100% to open " + parent + "." : "")
        }
        onKeyDown={key}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
        onLostPointerCapture={end}
      >
        <div
          className="atlas-art"
          style={{
            width: width * scale,
            height: height * scale * ratio,
            left: size.width / 2 - x * scale,
            top: size.height / 2 - y * scale * ratio,
            visibility: status === "ready" && size.width ? "visible" : "hidden",
          }}
        >
          {local ? (
            local.art
          ) : (
            <>
              {relief ? (
                <>
                  <canvas
                    aria-label="Damocles terrain, waterways, roads and settlements"
                    role="img"
                    ref={canvas}
                    data-ready={status === "ready" ? "true" : undefined}
                    width={width}
                    height={Math.round(height * ratio)}
                  />
                  <RegionLabels
                    route={line}
                    hexes={hexes}
                    scale={scale}
                    ratio={ratio}
                    selected={selected}
                  />
                </>
              ) : (
                <img
                  key={retry}
                  src={initial ? world : region}
                  alt={
                    initial
                      ? "Political map of Eordeweard. Damocles lies on the southwest coast."
                      : "Regional map of Damocles with labeled hexes, settlements, waterways and roads."
                  }
                  draggable={false}
                  onLoad={() => setStatus("ready")}
                  onError={() => setStatus("failed")}
                />
              )}
              <svg
                preserveAspectRatio="none"
                aria-hidden="true"
                viewBox={`0 0 ${width} ${height}`}
              >
                {!initial && controlled?.size
                  ? hexes
                      .filter((h) => h.hexId && controlled.has(h.hexId))
                      .map((h) => (
                        <polygon
                          key={h.id}
                          className="atlas-owned"
                          data-holding={h.id}
                          points={outline(h)}
                        />
                      ))
                  : null}
                {!initial &&
                  channels?.map((h) => (
                    <polygon
                      key={h.id}
                      points={outline(h)}
                      className="ship-channel"
                    />
                  ))}
                {initial
                  ? damoclesAreas.map((p, i) => (
                      <polygon
                        key={i}
                        points={p.map((pair) => pair.join(",")).join(" ")}
                      />
                    ))
                  : selected && <polygon points={outline(selected)} />}
              </svg>
              {!initial && boats && <Ships boats={boats} hexes={hexes} />}
              {!initial && current && (
                <span
                  className={figure ? "party-location" : "where-pin"}
                  aria-hidden="true"
                  data-current-hex={current.id}
                  style={{
                    left: (current.x / width) * 100 + "%",
                    top: (current.y / height) * 100 + "%",
                  }}
                >
                  {figure && (
                    <svg width="48" height="52" viewBox="-24 -46 48 52">
                      <PartySprite figure={figure} facing={facing} />
                    </svg>
                  )}
                </span>
              )}
            </>
          )}
          {positions && (
            <MapCharacters
              positions={positions}
              map={local ? "local" : map}
              hexes={hexes}
              width={width}
              height={height}
              scale={scale}
            />
          )}
          {line && (
            <RouteOverlay
              figure={figure}
              line={line}
              hideMarker={!!positions}
              width={width}
              height={height}
              scale={scale}
              ratio={ratio}
            />
          )}
        </div>
      </div>
      {fallback && status === "ready" && (
        <small className="atlas-fallback">
          Terrain unavailable · printed map
        </small>
      )}
      {status === "loading" && (
        <span className="atlas-note" role="status">
          Loading {label}…
        </span>
      )}
      {status === "failed" && (
        <span className="atlas-note" role="alert">
          Couldn’t load {label}.{" "}
          <button
            onClick={() => {
              setStatus("loading");
              reload(retry + 1);
            }}
          >
            Retry
          </button>
        </span>
      )}
      <div className="atlas-controls" role="group" aria-label="Map controls">
        {hideFind && !planning ? (
          <span />
        ) : (
          <button
            className="atlas-locate"
            onClick={
              planning
                ? () => document.getElementById("route-search")?.focus()
                : (local?.find ??
                  (() => {
                    const field = document.getElementById("atlas-search");
                    if (field?.getClientRects().length) field.focus();
                    else
                      document
                        .querySelector<HTMLButtonElement>(
                          '[aria-label="Search map"]',
                        )
                        ?.click();
                  }))
            }
          >
            <Search size={17} /> {planning ? "Add stop" : "Find"}
          </button>
        )}
        <button
          aria-label="Zoom out"
          title={stepOut ? "Zoom out to " + parent : "Zoom out"}
          disabled={view.zoom <= 1 && !stepOut}
          onClick={stepOut ? leaveScale : () => zoomBy(1 / 1.6)}
        >
          <Minus size={18} />
        </button>
        <output aria-label="Map zoom">{Math.round(view.zoom * 100)}%</output>
        <button
          aria-label="Zoom in"
          title="Zoom in"
          disabled={view.zoom >= max}
          onClick={() => zoomBy(1.6)}
        >
          <Plus size={18} />
        </button>
        <button aria-label="Recenter map" title="Recenter map" onClick={reset}>
          <Crosshair size={19} /> <span>Fit map</span>
        </button>
      </div>
    </div>
  );
}

function RouteOverlay({
  hideMarker,
  line,
  figure,
  width,
  height,
  scale,
  ratio,
}: {
  line: WalkLine;
  hideMarker: boolean;
  figure?: Figure;
  width: number;
  height: number;
  scale: number;
  ratio: number;
}) {
  const { points, walk, via } = line;
  const road = new Set(walk.roads);
  const position = (line.progress ?? 0) * (points.length - 1);
  const step = Math.min(Math.floor(position), points.length - 2);
  const d = position - step;
  const pos = (p: Point) => p.x + "," + p.y * ratio;
  return (
    <svg
      className="route-overlay"
      aria-hidden="true"
      viewBox={`0 0 ${width} ${height * ratio}`}
      preserveAspectRatio="none"
    >
      {!line.portsOnly && (
        <>
          <polyline
            points={points.map(pos).join(" ")}
            stroke="#251709"
            strokeWidth={7 / scale}
            fill="none"
            strokeLinejoin="round"
          />
          {points.slice(1).map((p, i) => (
            <line
              key={i}
              x1={points[i].x}
              y1={points[i].y * ratio}
              x2={p.x}
              y2={p.y * ratio}
              stroke={
                i < step ? "#93d9bf" : road.has(i) ? "#ffd552" : "#fff8dc"
              }
              strokeWidth={3.5 / scale}
              strokeLinecap="round"
            />
          ))}
        </>
      )}
      {walk.stays.map(({ edge: i, fraction: t, lodging }, key) => (
        <circle
          key={key}
          data-lodging={lodging}
          cx={points[i].x * (1 - t) + points[i + 1].x * t}
          cy={(points[i].y * (1 - t) + points[i + 1].y * t) * ratio}
          fill="#312117"
          stroke="#fff9dc"
          strokeWidth={1.7 / scale}
          r={4 / scale}
        />
      ))}
      {points.map((p, i) => {
        const n = via.indexOf(walk.path[i]);
        if (i > 0 && i < points.length - 1 && n === -1) return null;
        return (
          <g key={i} transform={`translate(${pos(p)}) scale(${1 / scale})`}>
            <circle
              r={n === -1 ? 7 : 10}
              fill={i === points.length - 1 ? "#8a1530" : "#15482f"}
              stroke="#fffbde"
              strokeWidth={2}
            />
            {n >= 0 && (
              <text
                textAnchor="middle"
                y={4}
                fontSize={11}
                fontWeight="bold"
                fill="white"
              >
                {n + 1}
              </text>
            )}
          </g>
        );
      })}
      {!hideMarker && line.progress !== undefined && (
        <g
          className="walk-marker"
          transform={`translate(${points[step].x * (1 - d) + points[step + 1].x * d} ${(points[step].y * (1 - d) + points[step + 1].y * d) * ratio}) scale(${1 / scale})`}
        >
          {figure ? (
            <PartySprite figure={figure} facing={line.facing} />
          ) : (
            <>
              <circle r="10" fill="#fffbde" stroke="#251709" strokeWidth="2" />
              <circle r="6" fill="#156252" />
            </>
          )}
        </g>
      )}
    </svg>
  );
}

// Source coordinates on the supplied sheets. Scale each gate
// from the same baseline and keep it sharp as the viewport zooms.
const cities = { url: citySheet, sheetWidth: 2172, sheetHeight: 724 };
const cityFrames = {
  "Small city": {
    ...cities,
    left: 116,
    top: 158,
    width: 466,
    height: 460,
    display: 43,
  },
  "Medium city": {
    ...cities,
    left: 756,
    top: 119,
    width: 582,
    height: 509,
    display: 50,
  },
  "Large city": {
    ...cities,
    left: 1467,
    top: 8,
    width: 684,
    height: 651,
    display: 60,
  },
  "Capital city": {
    url: capitalSheet,
    sheetWidth: 1254,
    sheetHeight: 1254,
    left: 54,
    top: 3,
    width: 1172,
    height: 1210,
    display: 65,
  },
};
function cityFrame(h: AtlasHex) {
  if (!h.name) return;
  const kind = capitalKind(h.id);
  if (kind === "Town" || kind === "Keep") return;
  return cityFrames[kind];
}

function RegionLabels({
  route,
  hexes,
  scale,
  ratio,
  selected,
}: {
  route?: WalkLine;
  hexes: AtlasHex[];
  scale: number;
  ratio: number;
  selected?: AtlasHex;
}) {
  const { width, height } = atlasSize.region;
  const ids = scale >= 0.56;
  const names = hexes.filter((h) => h.name).sort((a, b) => rank(a) - rank(b));
  function rank(h: AtlasHex) {
    return h === selected
      ? -2
      : h.id === "I5"
        ? -1
        : cityFrame(h) || ["T18", "N5", "K11"].includes(h.id)
          ? 0
          : 1;
  }
  // Keep type readable through zoom and defer crowded names to the next scale.
  const occupied: { x: number; y: number; w: number }[] = [];
  const font = Math.max(13 / scale, 13);
  const labels = names.map((h) => {
    const x = h.x,
      offset = Math.max(
        cityFrame(h) ? 21 + font * 0.67 : 26,
        font * (route ? 1.6 : 0.93),
      ),
      w = (h.name!.length * 0.54 + 1) * font;
    const cx = clamp(x, w / 2 + 3, width - w / 2 - 3);
    // At country scale a label can cover a different hex's walker.
    // Try the other side of the settlement before hiding the name.
    const y = [
      h.y * ratio + offset,
      h.y * ratio -
        (cityFrame(h) ? Math.max(offset, 43 + font * 0.67) : offset),
    ].find(
      (cy) =>
        !route?.points.some((p, i) => {
          const a = route.portsOnly ? p : (route.points[i - 1] ?? p);
          if (
            Math.max(p.x, a.x) < cx - w / 2 - 10 / scale ||
            Math.min(p.x, a.x) > cx + w / 2 + 10 / scale
          )
            return false;
          const margin = font * 0.7 + 10 / scale;
          return (
            Math.max(p.y, a.y) * ratio >= cy - margin &&
            Math.min(p.y, a.y) * ratio <= cy + margin
          );
        }),
    );
    if (
      y === undefined ||
      (rank(h) > 0 && scale < 0.31) ||
      (rank(h) >= 0 && scale < 0.13) ||
      occupied.some(
        (a) =>
          Math.abs(cx - a.x) < (w + a.w) / 2 + 6 &&
          Math.abs(y - a.y) < font * 1.6,
      )
    )
      return null;
    occupied.push({ x: cx, y, w });
    return (
      <g key={h.id} transform={`translate(${cx} ${y})`} fontSize={font}>
        <rect
          x={-w / 2}
          y={-font * 0.67}
          width={w}
          height={font * 1.34}
          rx={font * 0.24}
          fill="#fff0c8"
          stroke="#4a3017"
          strokeWidth={1.4 / scale}
        />
        <text y={font * 0.34} fill="#301d0d">
          {h.name}
        </text>
      </g>
    );
  });
  return (
    <svg
      aria-hidden="true"
      viewBox={`0 0 ${width} ${height * ratio}`}
      textAnchor="middle"
      fontFamily="Georgia, serif"
      fontWeight="bold"
    >
      {names.map((h) => {
        const frame = cityFrame(h);
        if (!frame) return null;
        const w = (frame.width * frame.display) / frame.height;
        return (
          <svg
            key={h.id}
            x={h.x - w / 2}
            y={h.y * ratio + 19 - frame.display}
            width={w}
            height={frame.display}
            overflow="hidden"
            viewBox={[frame.left, frame.top, frame.width, frame.height].join(
              " ",
            )}
          >
            <image
              href={frame.url}
              width={frame.sheetWidth}
              height={frame.sheetHeight}
            />
          </svg>
        );
      })}
      {ids && (
        <g
          fontFamily="system-ui"
          fontSize={Math.max(11 / scale, 10)}
          stroke="#1a1e12"
          strokeWidth={Math.max(3 / scale, 2)}
          fill="white"
          paintOrder="stroke"
        >
          {hexes.map((h) => (
            <text
              key={h.id}
              x={h.x - (cityFrame(h) ? 32 : 0)}
              y={h.y * ratio + (h.name ? -22 : 24)}
            >
              {h.id}
            </text>
          ))}
        </g>
      )}
      {labels}
    </svg>
  );
}
