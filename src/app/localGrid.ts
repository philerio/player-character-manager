import type { Point } from "./worldAtlas";
import { grid, pitch, radius } from "../../shared/mapGrid";
export {
  grid,
  pitch,
  radius,
  hexPath,
  localSize,
  type Cell,
} from "../../shared/mapGrid";
// Shared edges stay thin. Draw a continuous outline only where control ends.
export function landBoundary(controlled: ReadonlySet<string>) {
  const edges = new Set<string>();
  for (const cell of grid) {
    if (!controlled.has(cell.key)) continue;
    const corners = Array.from({ length: 6 }, (_, i) => {
      const a = (i * Math.PI) / 3;
      return (
        (cell.x + Math.sin(a) * radius).toFixed(3) +
        "," +
        (cell.y - Math.cos(a) * radius).toFixed(3)
      );
    });
    for (let i = 0; i < 6; i++) {
      const [a, b] = [corners[i], corners[(i + 1) % 6]].sort();
      const key = "M" + a + "L" + b;
      if (!edges.delete(key)) edges.add(key);
    }
  }
  return [...edges.values()].join("");
}

export function cellAt(point: Point) {
  return grid.find((c) => {
    const x = Math.abs(point.x - c.x),
      y = Math.abs(point.y - c.y);
    return x <= pitch / 2 && y <= radius - x / Math.sqrt(3) + 1e-8;
  });
}

// Choose from the entire grid in printed order, before applying visibility.
// Three earlier neighbors at most. Variants never encode hidden terrain.
export function variants(id: string) {
  const result = new Map<string, number>();
  const counts = [0, 0, 0, 0];
  for (const cell of grid) {
    const options = [0, 1, 2, 3];
    for (const prev of grid) {
      if (prev === cell) break;
      if (Math.hypot(prev.x - cell.x, prev.y - cell.y) > pitch + 0.01) continue;
      const i = options.indexOf(result.get(prev.key)!);
      if (i >= 0) options.splice(i, 1);
    }
    let seed = 9631;
    for (const ch of id + "/" + cell.key)
      seed = (Math.imul(seed, 31) + ch.charCodeAt(0)) | 0;
    let v =
      options[
        Math.abs(Math.imul(seed ^ (seed >>> 16), 1597334677)) % options.length
      ];
    if (counts[v] > Math.min(...options.map((x) => counts[x])) + 2)
      v = options.sort((a, b) => counts[a] - counts[b])[0];
    counts[v]++;
    result.set(cell.key, v);
  }
  return result;
}
