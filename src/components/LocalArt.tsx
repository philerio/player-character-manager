import { memo, useEffect, useId, useMemo, useState } from "react";
import { siteFrame, siteSheets } from "./SiteIcon";
import { PartySprite, type Figure } from "./PartySprite";
import { landmarks } from "../../shared/knowledge";
import { fields } from "../../shared/mapEditor";
import { bearings, outsideArm } from "../../shared/routes";
import cultivation from "../assets/world/grain-rows.png";
import { fieldFrame } from "../app/fieldArt";
import {
  grid,
  hexPath,
  radius,
  localSize,
  variants,
  landBoundary,
} from "../app/localGrid";
import { appearance, type LocalLayers, type LocalTile } from "../app/localMap";
import tile1 from "../assets/world/local/terrain-1.webp";
import tile2 from "../assets/world/local/terrain-2.webp";
import tile3 from "../assets/world/local/terrain-3.webp";
import tile4 from "../assets/world/local/terrain-4.webp";
import overview1 from "../assets/world/local/terrain-1.webp?overview";
import overview2 from "../assets/world/local/terrain-2.webp?overview";
import overview3 from "../assets/world/local/terrain-3.webp?overview";
import overview4 from "../assets/world/local/terrain-4.webp?overview";
import groves from "../assets/world/groves.webp";
import forestSites from "../assets/world/forest-sites.webp";
import clearings from "../assets/world/clearings.webp";
import peaks from "../assets/world/mountains.webp";
import valleys from "../assets/world/valleys.webp";
import { frameSize, groundFrame, isForest, peakSize } from "../app/terrainArt";
import type { WorkIndex } from "../app/mapWork";
import { WorkOverlay } from "./MapWork";

const overviews = [overview1, overview2, overview3, overview4];
const sheets = [
  ...[tile1, tile2, tile3, tile4].map((url, i) => ({
    url,
    id: "v" + i,
    width: 900,
    height: 900,
  })),
  {
    url: clearings,
    id: "clearings",
    width: 3 * frameSize,
    height: 3 * frameSize,
  },
  { url: groves, id: "groves", width: 4 * frameSize, height: 2 * frameSize },
  { url: peaks, id: "peaks", width: 2 * peakSize, height: 2 * peakSize },
  { url: valleys, id: "valleys", width: 4 * frameSize, height: 2 * frameSize },
  {
    url: forestSites,
    id: "forestSites",
    width: 4 * frameSize,
    height: 2 * frameSize,
  },
];
const { width, height } = localSize;

// Keep the current pixels on screen while fetching a closer view. Each
// terrain sheet is shared by all its subhexes and stays sharp after zooming out.
function TileSheet({
  id,
  index,
  detailed,
  fail,
}: {
  id: string;
  index: number;
  detailed: boolean;
  fail: () => void;
}) {
  const { url, width, height } = sheets[index];
  const preview = overviews[index];
  const [ready, setReady] = useState(!preview);
  useEffect(() => {
    if (!detailed || ready) return;
    let live = true;
    const img = new Image();
    const loaded = () => {
      if (live) setReady(true);
    };
    if (typeof img.decode === "function") {
      img.src = url;
      img
        .decode()
        .then(loaded)
        .catch(() => {
          /* Retain the overview on a slow or interrupted connection. */
        });
    } else {
      img.onload = loaded;
      img.src = url;
    }
    return () => {
      live = false;
      img.onload = null;
    };
  }, [detailed, ready, url]);
  return (
    <image
      id={id}
      width={width}
      height={height}
      href={ready ? url : preview}
      onError={() => (ready ? fail() : setReady(true))}
    />
  );
}
const road =
  "50," +
  grid.find((c) => c.key === "0.5")!.y +
  " " +
  grid
    .filter((c) => c.row === 5 && c.slot <= 3)
    .map((c) => c.x + "," + c.y)
    .join(" ") +
  " 450," +
  height / 2;
type Props = {
  detailed?: boolean;
  work?: WorkIndex;
  controlled?: ReadonlySet<string>;
  id: string;
  cells: Map<string, LocalTile>;
  layers: LocalLayers;
  active?: string;
  artId?: string;
  here?: string;
  figure?: Figure;
  example: boolean;
  reference?: string;
  opacity?: number;
  flagged?: string[];
  proposed?: string[];
};

// SVG uses the same geometry for every layer. Refer only to generic art,
// never a composite of a DM map. No neighboring tiles outside this parent.
export const LocalArt = memo(function LocalArt({
  active,
  artId,
  work,
  ...base
}: Props) {
  const selected = grid.find((c) => c.key === active)!;
  const visible = base.layers.work ? work : undefined;
  return (
    <>
      <svg
        viewBox={"0 0 " + width + " " + height}
        aria-hidden="true"
        className="local-art"
        id={artId}
      >
        <Backdrop {...base} work={visible} />
        {selected && (
          <g
            data-selected-cell={active}
            transform={`translate(${selected.x} ${selected.y})`}
            fill="none"
            strokeLinejoin="round"
          >
            <path d={hexPath} stroke="#281607" strokeWidth="9" />
            <path d={hexPath} stroke="#ffcd42" strokeWidth="5" />
          </g>
        )}
      </svg>
      {visible && active && <WorkOverlay work={visible} active={active} />}
    </>
  );
});

// Keep the 61 terrain tiles and route geometry stable across selection changes.
const Backdrop = memo(function Backdrop({
  detailed = true,
  work,
  controlled,
  id,
  cells,
  layers,
  here,
  figure,
  example,
  reference,
  opacity,
  flagged,
  proposed,
}: Omit<Props, "active">) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const pattern = useMemo(() => variants(id), [id]);
  const boundary = useMemo(
    () => controlled && landBoundary(controlled),
    [controlled],
  );
  const [missing, failed] = useState(false);
  const items = grid.map((cell) => {
    const visible = appearance(cells.get(cell.key), layers);
    const variant = pattern.get(cell.key)!;
    const farm = !!(visible.drawing && visible.drawing & fields);
    return {
      ...cell,
      ...visible,
      count:
        cells.get(cell.key)?.charted?.siteCount ??
        cells.get(cell.key)?.current?.siteCount,
      farm,
      ground:
        visible.terrain &&
        groundFrame(visible.terrain, variant, !!visible.landmark, farm),
    };
  });
  const movement = ({ x, y }: { x: number; y: number }) =>
    "translate(" + x + " " + y + ")";
  const clip = "url(#" + uid + "tile)";
  const colors: Record<string, string> = {
    Plain: "#a89d4f",
    Forest: "#486739",
    "Pine forest": "#174536",
    Pond: "#346285",
    Ocean: "#22416b",
    Hills: "#7d8842",
    Marsh: "#506856",
    Rough: "#776b5c",
    Scrub: "#84793d",
    Depression: "#815833",
    Mountains: "#715441",
    Valley: "#83943f",
  };
  return (
    <>
      <defs>
        <clipPath id={uid + "tile"}>
          <path d={hexPath} />
        </clipPath>
        <pattern
          id={uid + "paper"}
          width="8"
          height="8"
          patternUnits="userSpaceOnUse"
        >
          <rect width="8" height="8" fill="#223537" />
          <path d="M0 8L8 0" stroke="#304345" strokeWidth="1" />
        </pattern>
        {sheets.map(
          ({ id }, i) =>
            items.some((t) => t.ground?.sheet === id) && (
              <TileSheet
                key={id}
                id={uid + id}
                index={i}
                detailed={detailed}
                fail={() => failed(true)}
              />
            ),
        )}
        {items.some((t) => t.farm) && (
          <image
            id={uid + "fields"}
            href={cultivation}
            width={256}
            height={256}
            onError={() => failed(true)}
          />
        )}
        {(["marks", "places"] as const).map(
          (sheet) =>
            items.some(
              (t) => t.landmark && siteFrame(t.landmark).sheet === sheet,
            ) && (
              <image
                key={sheet}
                id={uid + sheet}
                href={siteSheets[sheet]}
                width={768}
                height={768}
                onError={() => failed(true)}
              />
            ),
        )}
      </defs>
      {items.map((c) => {
        const { ground } = c;
        const woods = isForest(c.terrain);
        return (
          <g key={c.key} data-cell={c.key} transform={movement(c)}>
            <path
              d={hexPath}
              fill={
                c.terrain
                  ? colors[c.terrain]
                  : c.note || c.scouted || c.landmark
                    ? "#546661"
                    : "url(#" + uid + "paper)"
              }
            />
            {ground && (
              <g clipPath={clip}>
                <svg
                  data-grove={
                    woods
                      ? c.terrain === "Pine forest"
                        ? "pine"
                        : "oak"
                      : undefined
                  }
                  data-clearing={ground.sheet === "forestSites" || undefined}
                  x={-ground.width / 2}
                  y={-ground.height / 2}
                  width={ground.width}
                  height={ground.height}
                  overflow="hidden"
                  preserveAspectRatio="none"
                  viewBox={`${ground.x} ${ground.y} ${ground.size} ${ground.size}`}
                >
                  <use href={"#" + uid + ground.sheet} />
                </svg>
              </g>
            )}
            <path
              d={hexPath}
              stroke={c.terrain ? "#f5df9e" : "#8e9887"}
              strokeWidth={1.3}
              strokeOpacity={0.76}
              fill="none"
            />
          </g>
        );
      })}
      {items.map((c) =>
        c.drawing || c.arrows.length ? (
          <g key={c.key} data-drawing={c.key} transform={movement(c)}>
            {c.farm && (
              <g clipPath={clip}>
                <Plot
                  uid={uid}
                  site={!!c.landmark}
                  woods={isForest(c.terrain)}
                />
              </g>
            )}
            {[true, false].map((water) => {
              const kind = water ? "River" : "Road";
              const mask = ((c.drawing ?? 0) >> (water ? 6 : 0)) & 63;
              const exits = c.arrows.filter((a) => a.kind === kind);
              const outside =
                exits.length || c.stops.includes(kind)
                  ? undefined
                  : outsideArm(c.key, mask);
              const ray = (angle: number, length: number) =>
                "M0 0 L" +
                length * Math.cos(angle) +
                " " +
                length * Math.sin(angle);
              const segments = Array.from({ length: 6 }, (_, i) => i)
                .filter((i) => mask & (1 << i))
                .map((i) => ray((i * Math.PI) / 3, 50.4));
              if (outside !== undefined)
                segments.push(ray((outside * Math.PI) / 3, 50.4));
              for (const exit of exits)
                segments.push(
                  ray(
                    (bearings.indexOf(exit.direction) * Math.PI) / 3 -
                      Math.PI / 2,
                    radius + 1,
                  ),
                );
              const path = segments.join(" ");
              return path ? (
                <g
                  key={String(water)}
                  data-continuation={outside !== undefined ? kind : undefined}
                  fill="none"
                  strokeLinecap="round"
                  clipPath={clip}
                >
                  <path
                    d={path}
                    stroke={water ? "#204667" : "#59311b"}
                    strokeWidth={water ? 11 : 9}
                  />
                  <path
                    d={path}
                    stroke={water ? "#55bbe8" : "#efbc77"}
                    strokeWidth={water ? 7 : 5}
                  />
                </g>
              ) : null;
            })}
          </g>
        ) : null,
      )}
      {example && (layers.roads ?? layers.sites) && (
        <g fill="none" strokeLinejoin="round">
          <polyline points={road} stroke="#613719" strokeWidth="9" />
          <polyline points={road} stroke="#e9c187" strokeWidth="5" />
        </g>
      )}
      {items.map((c) => {
        const i = c.landmark ? landmarks.indexOf(c.landmark) : -1;
        return (
          <g key={c.key} transform={movement(c)}>
            {i >= 0 && (
              <g clipPath={clip}>
                <Landmark
                  uid={uid}
                  index={i}
                  terrain={c.terrain}
                  farm={c.farm}
                />
              </g>
            )}
            {c.arrows.map((a, j) => {
              const water = a.kind === "River";
              const both = c.arrows.some(
                (b) => b.direction === a.direction && b.kind !== a.kind,
              );
              return (
                <g
                  key={j}
                  data-exit={a.direction}
                  transform={
                    "rotate(" +
                    bearings.indexOf(a.direction) * 60 +
                    ") translate(" +
                    (both ? (water ? -6 : 6) : 0) +
                    " 0)"
                  }
                >
                  <path
                    d="M0 -23V-45M-7 -38L0 -47L7 -38"
                    fill="none"
                    stroke="#291e16"
                    strokeWidth={8}
                    strokeLinejoin="round"
                  />
                  <path
                    d="M0 -23V-45M-7 -38L0 -47L7 -38"
                    fill="none"
                    stroke={water ? "#88e3ff" : "#ffdc89"}
                    strokeWidth={4}
                    strokeLinejoin="round"
                  />
                </g>
              );
            })}
            {c.crossing && (
              <g
                data-crossing={c.crossing}
                transform={c.landmark ? "translate(-26 13)" : "translate(0 0)"}
              >
                <circle
                  r="14"
                  fill="#302319"
                  stroke="#ffedbb"
                  strokeWidth={1.5}
                />
                <path
                  d="M-10 6q3 -3 6 0t6 0t6 0"
                  fill="none"
                  stroke="#77dbef"
                  strokeWidth="2.5"
                />
                {c.crossing === "Bridge" ? (
                  <path
                    d="M-10 3V-3Q0 -10 10 -3V3H6Q0 -6 -6 3Z"
                    fill="#ffd682"
                  />
                ) : c.crossing === "Ferry" ? (
                  <path d="M-10 -1H10L6 4H-5ZM-1 -2V-10L7 -3Z" fill="#ffdb92" />
                ) : (
                  <path
                    d="M-10 0h5v4h-5zm7 -4h6v4h-6zm8 -4h5v4h-5z"
                    fill="#ffedbb"
                  />
                )}
              </g>
            )}
            {c.note && !c.arrows.length && !c.crossing && (
              <path
                d="M-13 -24H7L14 -17V10H-13ZM-8 -10H8M-8 -3H8"
                fill="#e5d4ac"
                stroke="#4a311f"
                strokeWidth="3"
              />
            )}
            {c.landmark && c.count && c.count > 1 && (
              <g transform="translate(28 16)" data-site-count={c.count}>
                <circle
                  r="10"
                  fill="#fff0c8"
                  stroke="#412613"
                  strokeWidth="1.5"
                />
                <text
                  textAnchor="middle"
                  y="5"
                  fontSize="14"
                  fontWeight="bold"
                  fill="#331e11"
                >
                  {c.count}
                </text>
              </g>
            )}
            {c.scouted && (
              <g
                transform={
                  c.key === here && c.arrows.some((a) => a.direction === "N")
                    ? "translate(28 2)"
                    : "translate(23 -24)"
                }
              >
                <circle
                  r="13"
                  fill="#f1e3b3"
                  stroke="#291f16"
                  strokeWidth="2"
                />
                <text
                  y="7"
                  fill="#342314"
                  textAnchor="middle"
                  fontWeight="bold"
                  fontSize="20"
                >
                  S
                </text>
              </g>
            )}
            {c.key === here &&
              (figure ? (
                <g
                  transform={
                    c.landmark
                      ? c.scouted
                        ? "translate(-21 9)"
                        : "translate(22 8)"
                      : "translate(0 8)"
                  }
                >
                  <PartySprite figure={figure} size={54} />
                </g>
              ) : (
                <g
                  transform={
                    c.arrows.some((a) => a.direction === "N")
                      ? "translate(21 -24)"
                      : "translate(0 -33)"
                  }
                  stroke="#fff1ce"
                  strokeWidth="2"
                >
                  <path
                    d="M0 17Q-13 1 -13 -3A13 13 0 1 1 13 -3Q13 1 0 17"
                    fill="#a11326"
                  />
                  <circle cy="-4" r="4" fill="white" />
                </g>
              ))}
            {layers.coordinates && (
              <text
                className="local-coordinate"
                textAnchor="middle"
                y={c.terrain || c.landmark || c.note ? 42 : 9}
              >
                {c.key}
              </text>
            )}
            {missing && c.landmark && (
              <text y="4" className="local-coordinate" textAnchor="middle">
                {c.landmark[0]}
              </text>
            )}
          </g>
        );
      })}
      {reference && (
        <>
          <image
            href={reference}
            width={width}
            height={height}
            opacity={opacity}
            preserveAspectRatio="none"
          />
          {items.map((c) => (
            <path
              key={c.key}
              transform={movement(c)}
              d={hexPath}
              fill="none"
              stroke="#fff7d5"
              strokeWidth={1.5}
            />
          ))}
        </>
      )}
      {items.map((c) =>
        flagged?.includes(c.key) || proposed?.includes(c.key) ? (
          <g key={c.key} transform={movement(c)}>
            <circle
              cy="-25"
              cx="-23"
              r="13"
              stroke="#fff4dd"
              strokeWidth="2"
              fill={flagged?.includes(c.key) ? "#95132b" : "#1c4c60"}
            />
            <text
              y="-18"
              x="-23"
              textAnchor="middle"
              fontSize="20"
              fill="white"
            >
              {flagged?.includes(c.key) ? "!" : "?"}
            </text>
          </g>
        ) : null,
      )}
      {boundary && layers.control && (
        <g
          data-land="controlled"
          fill="none"
          strokeLinejoin="round"
          strokeLinecap="round"
        >
          {items
            .filter((c) => controlled?.has(c.key))
            .map((c) => (
              <path
                key={c.key}
                data-controlled={c.key}
                d={hexPath}
                transform={movement(c)}
                stroke="#7be5aa"
                strokeOpacity=".62"
                strokeWidth="1.8"
              />
            ))}
          <path d={boundary} stroke="#102d21" strokeWidth="10" />
          <path d={boundary} stroke="#8ceab1" strokeWidth="6" />
        </g>
      )}
    </>
  );
});

function Landmark({
  uid,
  index,
  terrain,
  farm,
}: {
  uid: string;
  index: number;
  terrain?: string;
  farm: boolean;
}) {
  const woods = isForest(terrain);
  const island = terrain === "Pond" || terrain === "Ocean";
  const alpine = terrain === "Mountains";
  const name = landmarks[index];
  const art = siteFrame(name);
  const size = !terrain ? 82 : island || farm ? 55 : woods || alpine ? 61 : 66;
  const x = farm ? -7 : 0;
  const y = island ? -7 : farm ? 2 : alpine ? 4 : woods ? 0 : -3;
  return (
    <g
      data-landmark={landmarks[index]}
      transform={`translate(${x} ${y}) scale(${size / frameSize})`}
    >
      {terrain && (
        <ellipse
          cx="3"
          cy="54"
          rx={
            landmarks[index] === "Dwelling" || landmarks[index] === "Tower"
              ? 57
              : 89
          }
          ry="27"
          fill="#2b1d0c"
          opacity=".33"
        />
      )}
      {art.file ? (
        <image
          href={art.file}
          x={-96}
          y={name === "Barracks" ? -117 : -106}
          width={192}
          height={192}
        />
      ) : (
        <svg
          x={-frameSize / 2}
          y={-frameSize / 2}
          width={frameSize}
          height={frameSize}
          overflow="hidden"
          viewBox={art.viewBox}
        >
          <use href={"#" + uid + art.sheet} />
        </svg>
      )}
    </g>
  );
}

function Plot({
  uid,
  site,
  woods,
}: {
  uid: string;
  site: boolean;
  woods: boolean;
}) {
  const { x, y, width, height } = fieldFrame;
  // Reserve the center for a visible building and the back for the trees.
  const bounds = site
    ? { x: -4, y: -28, width: 48, height: 40 }
    : woods
      ? { x: -38, y: -25, width: 76, height: 64 }
      : { x: -46, y: -40, width: 92, height: 77 };
  return (
    <svg
      data-plot="wheat"
      {...bounds}
      overflow="hidden"
      viewBox={`${x} ${y} ${width} ${height}`}
    >
      <use href={"#" + uid + "fields"} />
    </svg>
  );
}
