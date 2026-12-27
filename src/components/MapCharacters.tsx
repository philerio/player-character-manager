import type { MapPosition } from "../../shared/presence";
import type { AtlasHex, Point } from "../app/worldAtlas";
import { grid } from "../../shared/mapGrid";
import {
  partyFigure,
  PartySprite,
  legFacing,
  type Facing,
} from "./PartySprite";

type Marker = Point & { pc: MapPosition; facing: Facing };

export function markerGroups(
  positions: MapPosition[],
  hexes: AtlasHex[],
  map: "world" | "region" | "local",
) {
  const regional = new Map(hexes.map((h) => [h.id, h]));
  const addresses = new Map(hexes.map((h) => [h.hexId, h]));
  const cells = new Map(grid.map((c) => [c.key, c]));
  const groups = new Map<string, Marker[]>();
  for (const pc of positions) {
    const local = map === "local";
    const leg = pc.transit;
    let point: Point | undefined =
      map === "world"
        ? { x: 201, y: 1010 }
        : local
          ? cells.get(pc.cellKey ?? "")
          : addresses.get(pc.hexId);
    let facing: Facing = "idle";
    if (leg && map !== "world") {
      const positions = leg.local ? cells : regional;
      const a = positions.get(leg.from),
        b = positions.get(leg.to);
      if (a && b) {
        if (leg.local === local)
          point = {
            x: a.x + (b.x - a.x) * leg.fraction,
            y: a.y + (b.y - a.y) * leg.fraction,
          };
        if (leg.state === "walking" || leg.state === "sailing")
          facing = legFacing(b.x - a.x, b.y - a.y);
      }
    }
    if (!point) continue;
    const key = Math.round(point.x) + "/" + Math.round(point.y);
    const group = groups.get(key) ?? [];
    group.push({ ...point, pc, facing });
    groups.set(key, group);
  }
  return Array.from(groups.values());
}

export function MapCharacters({
  positions,
  hexes,
  map,
  width,
  height,
  scale,
}: {
  positions: MapPosition[];
  hexes: AtlasHex[];
  map: "world" | "region" | "local";
  width: number;
  height: number;
  scale: number;
}) {
  const groups = markerGroups(positions, hexes, map);
  return (
    <>
      {groups.map((group) => {
        const { x, y } = group[0];
        const size = Math.round(
          Math.max(24, Math.min(map === "world" ? 32 : 52, scale * 64)),
        );
        const cols = Math.min(
          group.length,
          Math.max(4, Math.ceil(Math.sqrt(group.length))),
        );
        const rows = Math.ceil(group.length / cols);
        const pitch = size * 0.69;
        return (
          <span
            className="party-location dm-figures"
            key={group[0].pc.characterId}
            style={{
              left: (x / width) * 100 + "%",
              top: (y / height) * 100 + "%",
              transform:
                map === "local" && group.length === 1
                  ? "translate(0,-80%)"
                  : "translate(-50%,-78%)",
            }}
          >
            <svg
              width={size + (cols - 1) * pitch}
              height={size + (rows - 1) * pitch}
              role="img"
              aria-label={group.map(({ pc }) => pc.name).join(", ")}
            >
              {group.map(({ pc, facing }, i) => {
                const figure = partyFigure(pc.class, pc.travelMode);
                return (
                  <g
                    key={pc.characterId}
                    data-map-character={pc.characterId}
                    transform={`translate(${size / 2 + (i % cols) * pitch} ${size * 0.94 + Math.floor(i / cols) * pitch})`}
                  >
                    <title>{pc.name}</title>
                    {figure ? (
                      <PartySprite
                        figure={figure}
                        facing={facing}
                        size={size}
                      />
                    ) : (
                      <g>
                        <circle
                          cy={-size / 2}
                          r={size * 0.36}
                          fill="#5c1710"
                          stroke="#f9d67a"
                        />
                        <text
                          textAnchor="middle"
                          fill="#fff"
                          y={-size * 0.38}
                          fontSize={size * 0.42}
                        >
                          {pc.name[0]}
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}
            </svg>
          </span>
        );
      })}
    </>
  );
}

export function CharacterLocations({
  positions,
  locate,
  local = false,
}: {
  positions: MapPosition[];
  locate: (p: MapPosition) => void;
  local?: boolean;
}) {
  if (!positions.length) return null;
  return (
    <details className="dm-locations">
      <summary>
        {local ? "PCs in this hex" : "PCs on the map"} · {positions.length}
      </summary>
      {positions.map((pc) => {
        const figure = partyFigure(pc.class, pc.travelMode);
        const leg = pc.transit;
        return (
          <button
            key={pc.characterId}
            type="button"
            disabled={local && !pc.cellKey}
            onClick={() => locate(pc)}
          >
            <svg
              aria-hidden="true"
              width="32"
              height="34"
              viewBox="-16 -31 32 34"
            >
              {figure && <PartySprite figure={figure} size={32} />}
            </svg>
            <span>
              {pc.name}
              <small>
                {leg
                  ? (leg.local ? pc.hexId.split("/").at(-1) + " · " : "") +
                    leg.from +
                    (leg.to !== leg.from ? " → " + leg.to : "") +
                    " · " +
                    leg.state
                  : pc.hexId.split("/").at(-1) +
                    (pc.cellKey ? " · " + pc.cellKey : " · Regional position")}
              </small>
            </span>
          </button>
        );
      })}
    </details>
  );
}
