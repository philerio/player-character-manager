import type { SharedAtlas } from "../../shared/geography";

// These are positions on the two common maps, never campaign locations,
// travel links or discoveries. A printed row number is local to its column.
export const atlasSize = {
  world: { width: 951, height: 1201 },
  region: { width: 3000, height: 3579 },
};
export type AtlasMap = keyof typeof atlasSize;
export type Point = { x: number; y: number };

import { columns, names } from "../../shared/plate";
const pitch = atlasSize.region.height / 36.5;
const radius = atlasSize.region.width / 53;

export const regionHexes = Object.entries(columns).flatMap(
  ([letter, [first, end, next, last]], index) => {
    const points = [];
    for (let i = 1; i <= (last ?? end); i++) {
      if (i > end && next && i < next) continue;
      const id = letter + i;
      points.push({
        id,
        name: names[id],
        x: (10 + index * 1.5) * radius,
        y: (first + i - 1) * pitch,
      });
    }
    return points;
  },
);
export type AtlasHex = Point & {
  id: string;
  name?: string;
  hexId?: string;
  siteId?: string;
};

// Keep the printed map usable during outages, but never invent a saved ID.
// Bind only a complete, correctly registered version of this plate.
export function savedHexes(atlas: SharedAtlas): AtlasHex[] {
  if (
    typeof atlas.campaignId !== "string" ||
    !atlas.campaignId.trim() ||
    atlas.worldId !== "eordeweard" ||
    atlas.regionId !== "damocles" ||
    !Array.isArray(atlas.hexes) ||
    atlas.hexes.length !== regionHexes.length
  )
    throw Error("Incomplete regional map");
  const byCode = new Map(atlas.hexes.map((h) => [h.code, h]));
  const ids = new Set<string>(),
    sites = new Set<string>();
  return regionHexes.map((h) => {
    const item = byCode.get(h.id);
    if (
      !item ||
      typeof item.hexId !== "string" ||
      !item.hexId.trim() ||
      ids.has(item.hexId) ||
      Boolean(h.name) !== (item.siteId !== null) ||
      !Number.isInteger(item.column) ||
      !Number.isInteger(item.halfRow) ||
      (10 + item.column * 1.5) * radius !== h.x ||
      (item.halfRow * pitch) / 2 !== h.y ||
      (item.siteId === null
        ? item.caption !== null
        : typeof item.siteId !== "string" ||
          !item.siteId.trim() ||
          sites.has(item.siteId) ||
          typeof item.caption !== "string" ||
          !item.caption.trim())
    )
      throw Error("Invalid regional map");
    ids.add(item.hexId);
    if (item.siteId) sites.add(item.siteId);
    return {
      id: item.code,
      name: item.caption ?? undefined,
      x: h.x,
      y: h.y,
      hexId: item.hexId,
      siteId: item.siteId ?? undefined,
    };
  });
}
export function regionAt(p: Point, hexes: AtlasHex[] = regionHexes) {
  return hexes.find((h) => {
    const dx = Math.abs(p.x - h.x) / radius,
      dy = (2 * Math.abs(p.y - h.y)) / pitch;
    return dy <= 1 && 2 * dx + dy <= 2;
  });
}
export function outline({ x, y }: Point) {
  return [
    [1, 0],
    [0.5, 1],
    [-0.5, 1],
    [-1, 0],
    [-0.5, -1],
    [0.5, -1],
  ]
    .map(([a, b]) => [x + a * radius, y + (b * pitch) / 2].join(","))
    .join(" ");
}

const normalize = (s: string) => s.trim().toLowerCase().replace(/[’']/g, "");
export function findPlaces(query: string, hexes: AtlasHex[] = regionHexes) {
  const value = normalize(query);
  if (!value) return [];
  const exact = hexes.find(
    (h) =>
      h.id.toLowerCase() === value || (h.name && normalize(h.name) === value),
  );
  if (exact) return [exact];
  return hexes
    .filter((h) => h.name && normalize(h.name).includes(value))
    .slice(0, 6);
}

// Click targets follow the political artwork. These outlines are for
// opening the regional plate only. They do not define political borders.
export const damoclesAreas = [
  [
    [100, 1047],
    [104, 1026],
    [126, 1028],
    [130, 1000],
    [118, 979],
    [132, 959],
    [162, 960],
    [187, 947],
    [212, 932],
    [236, 941],
    [261, 925],
    [286, 916],
    [304, 920],
    [330, 904],
    [322, 1068],
    [276, 1053],
    [265, 1065],
    [242, 1025],
    [205, 1056],
    [192, 1075],
    [171, 1060],
    [149, 1077],
  ],
  [
    [200, 1097],
    [208, 1080],
    [228, 1072],
    [268, 1089],
    [264, 1103],
    [232, 1107],
  ],
];
export function inDamocles({ x, y }: Point) {
  return damoclesAreas.some((points) => {
    let inside = false;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const [a, b] = points[i],
        [c, d] = points[j];
      if (b > y !== d > y && x < a + ((y - b) * (c - a)) / (d - b))
        inside = !inside;
    }
    return inside;
  });
}
