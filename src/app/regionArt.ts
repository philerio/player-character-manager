import type { AtlasHex } from "./worldAtlas";
import a from "../assets/world/local/terrain-1.webp?overview";
import b from "../assets/world/local/terrain-2.webp?overview";
import c from "../assets/world/local/terrain-3.webp?overview";
import d from "../assets/world/local/terrain-4.webp?overview";
import groves from "../assets/world/groves.webp";
import forestSites from "../assets/world/forest-sites.webp";
import clearings from "../assets/world/clearings.webp";
import { frameSize, groveFrame } from "./terrainArt";
import mountains from "../assets/world/mountains.webp";
import cultivation from "../assets/world/grain-rows.png";
import { fieldFrame } from "./fieldArt";
import sites from "../assets/world/local/landmarks.webp";
import { capitalKind } from "../../shared/capitals";
import { atlasSize } from "./worldAtlas";

import { damoclesColumns as columns } from "../../shared/damocles";
const roads =
  "M631 1237 L631 1335 713 1381 1043 1381 1209 1476 1291 1434 1291 1238 1416 1169 1538 1094 1785 951 1828 929 1950 952 2033 904 2158 832 2567 835 2652 737 2775 691 2830 666 2856 666 2856 1955 2620 2092 M2856 922 L2815 930 2694 1000 M2856 1406 H2692 M2856 1808 L2774 1811 2692 1782 2609 1814 2484 1737 2405 1737 2282 1815 2114 1815 1950 1729 1785 1809 1703 1955 1538 1968 1375 1875 1375 1670 1291 1626 1291 1528 1209 1490 1126 1525 1043 1576 1043 1858 1200 1949 1126 2096 1042 2142 879 2142 755 2071 550 2079";
import { rivers } from "../../shared/plate";
function load(url: string) {
  const img = new Image();
  img.src = url;
  return img.decode().then(() => img);
}
// One fixed backing store. Labels, camera changes and pins never repaint it.
export async function drawRegion(canvas: HTMLCanvasElement, hexes: AtlasHex[]) {
  const [
    sheets,
    landmarks,
    groveTiles,
    clearingTiles,
    mountainTiles,
    fields,
    forestSiteTiles,
  ] = await Promise.all([
    Promise.all([a, b, c, d].map(load)),
    load(sites),
    load(groves),
    load(clearings),
    load(mountains),
    load(cultivation),
    load(forestSites),
  ]);
  if (!canvas.isConnected) return;
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) throw Error("Could not create map");
  const { width, height } = canvas,
    rx = width / 53,
    ry = height / 73;
  // The named sites come only from the public regional map. Match by
  // column and half-row so the canvas and original plate can differ in height.
  const address = (x: number, y: number) =>
    Math.round((x / rx) * 2) + "," + Math.round(y / ry);
  const siteCells = new Set(
    hexes
      .filter((h) => h.name)
      .map((h) => address(h.x, (h.y * height) / atlasSize.region.height)),
  );
  const cells = columns.flatMap((column, i) =>
    Array.from(column, (kind, j) => ({
      x: (1 + i * 1.5) * rx,
      y: (2 * j + (i % 2 === 0 ? 1 : 0)) * ry,
      kind,
      // Stagger the four new paintings so no two sharing an edge match.
      // Retain the original arrangement for the other terrain.
      variant: "wFTMf".includes(kind)
        ? (j + Math.floor(i / 2) + 2 * (i % 2)) % 4
        : ((i * 31 + j * 53 + i * j * 37) % 17) % 4,
      water: "DSL".includes(kind),
    })),
  );
  const outline = new Path2D();
  for (const [x, y] of [
    [1, 0],
    [0.5, 1],
    [-0.5, 1],
    [-1, 0],
    [-0.5, -1],
    [0.5, -1],
  ])
    outline.lineTo(x * rx, y * ry);
  outline.closePath();
  ctx.fillStyle = "#061b37";
  ctx.fillRect(0, 0, width, height);
  const colors: Record<string, string> = {
    D: "#011435d9",
    S: "#00779163",
    L: "#1b88e87a",
    ".": "#8db93c49",
    w: "#91ad4316",
    F: "#12351518",
    T: "#103b4518",
    f: "#8db93c49",
    p: "#238fda28",
  };
  const woodedSites = new Set<string>();
  ctx.lineJoin = "round";
  for (const water of [true, false]) {
    if (!water) {
      for (const cell of cells)
        if (!cell.water) {
          ctx.save();
          ctx.translate(cell.x, cell.y + 6);
          ctx.lineWidth = 4;
          ctx.strokeStyle = "#7cdbc980";
          ctx.stroke(outline);
          ctx.fillStyle = "#48371e";
          ctx.fill(outline);
          ctx.restore();
        }
    }
    for (const { x, y, kind, variant, water: isWater } of cells) {
      if (isWater !== water) continue;
      ctx.save();
      ctx.translate(x, y);
      const woods = "wFT".includes(kind);
      const mountain = kind === "M";
      const site = siteCells.has(address(x, y));
      const tile = mountain ? variant : water ? 8 : kind === "p" ? 3 : 0;
      const base = mountain
        ? mountainTiles
        : site
          ? clearingTiles
          : sheets[variant];
      const across = mountain ? 2 : 3;
      const pitch = woods ? frameSize : base.naturalWidth / across;
      const inset = mountain || site || woods ? 3 : (14 * pitch) / 300;
      const frame = woods
        ? groveFrame(kind === "T", variant)
        : {
            x: (tile % across) * pitch,
            y: Math.floor(tile / across) * pitch,
          };
      const size = pitch - 2 * inset;
      if (woods && site) woodedSites.add(address(x, y));
      ctx.save();
      ctx.clip(outline);
      ctx.drawImage(
        woods ? (site ? forestSiteTiles : groveTiles) : base,
        frame.x + inset,
        frame.y + inset,
        size,
        size,
        -rx - 1,
        -ry - 1,
        rx * 2 + 2,
        ry * 2 + 2,
      );
      if (!mountain) {
        ctx.fillStyle = colors[kind];
        ctx.fillRect(-rx, -ry, 2 * rx, 2 * ry);
      }
      if (kind === "f") {
        ctx.drawImage(
          fields,
          fieldFrame.x,
          fieldFrame.y,
          fieldFrame.width,
          fieldFrame.height,
          site ? -4 : -43,
          -29,
          site ? 45 : 86,
          site ? 31 : 58,
        );
      }
      ctx.restore();
      ctx.lineWidth = 1.35;
      ctx.strokeStyle = water ? "#aacfed39" : "#ffed9480";
      ctx.stroke(outline);
      ctx.restore();
    }
  }
  // Centerlines traced on the public 2912 x 3474 reference.
  ctx.save();
  ctx.scale(width / 2912, height / 3474);
  ctx.lineCap = "round";
  for (const [path, lines] of [
    [
      rivers,
      [
        [11, "#284a46"],
        [8, "#297dba"],
        [2, "#83d5eb"],
      ],
    ],
    [
      roads,
      [
        [9, "#513516"],
        [6, "#c99855"],
        [2, "#ffe2a8"],
      ],
    ],
  ] as const) {
    for (const [w, color] of lines) {
      ctx.lineWidth = w;
      ctx.strokeStyle = color;
      ctx.stroke(new Path2D(path));
    }
  }
  ctx.restore();
  for (const h of hexes) {
    if (!h.name) continue;
    const kind = capitalKind(h.id);
    // The zoomable label layer draws cities from the full sprite frame.
    if (kind !== "Town" && kind !== "Keep") continue;
    const y = (h.y * height) / atlasSize.region.height;
    const woods = woodedSites.has(address(h.x, y));
    const x = h.x;
    ctx.save();
    ctx.shadowColor = "#1a110b";
    ctx.shadowBlur = 4;
    ctx.shadowOffsetY = 4;
    const tile = kind === "Keep" ? 7 : 2;
    const size = woods ? 51 : tile === 2 ? 53 : 62;
    ctx.drawImage(
      landmarks,
      (tile % 4) * 192,
      Math.floor(tile / 4) * 192,
      192,
      192,
      x - size / 2,
      y - size * (woods ? 0.5 : 0.59),
      size,
      size,
    );
    ctx.restore();
  }
}
