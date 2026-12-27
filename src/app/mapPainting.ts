import { grid, type Cell } from "./localGrid";
import type { MapDraft, MapCell, SightPreview } from "../../shared/mapEditor";
import { sight, recordAt } from "../../shared/mapEditor";
import {
  trimNetwork,
  publicDrawing,
  routeStops,
  routeArt,
  wayFacts,
} from "../../shared/routes";
import { chartedSite } from "../../shared/knowledge";
import { direction } from "../../shared/mapGrid";
export { line } from "../../shared/mapGrid";
import type { LocalTile } from "./localMap";

// Erasing is one undoable edit. Remove only the arms that face the
// erased tile, including one-sided paths left by an earlier import.
export function eraseCell(draft: MapDraft, target: Cell): MapDraft {
  const cells = { ...draft.cells };
  delete cells[target.key];
  for (const neighbor of grid) {
    const cell = cells[neighbor.key];
    if (!cell?.drawing) continue;
    const dir = direction(neighbor, target);
    if (dir === undefined) continue;
    const drawing = cell.drawing & ~((1 << dir) | (1 << (dir + 6)));
    if (drawing !== cell.drawing)
      cells[neighbor.key] = { ...cell, drawing: drawing || undefined };
  }
  return trimNetwork({ ...draft, cells }, target.key);
}

export function painted(
  draft: MapDraft,
  hexId: string,
  preview?: SightPreview,
) {
  const tiles = new Map<string, LocalTile>();
  if (preview && !preview.present) return tiles;
  const cells = { ...draft.cells };
  for (const exit of draft.network?.exits ?? []) cells[exit.at] ??= {};
  for (const [key, c] of Object.entries(cells)) {
    const place = { hexId, cellKey: key };
    const record = recordAt(draft, key);
    const charted = preview
      ? chartedSite(place, record.discovery, preview.here === key)
      : undefined;
    if (charted) tiles.set(key, { charted, history: [] });
    const s = preview
      ? {
          terrain: record.terrain,
          landmark: record.landmark,
          drawing: publicDrawing(record.drawing, record.discovery.ways),
          stops: routeStops(record.discovery.ways ?? []),
          description: record.description,
          activity: record.activity,
          observable: record.observable,
        }
      : { ...routeArt(wayFacts(draft, key)), ...sight(c) };
    if (preview && (!s.observable || !preview.allowed.includes(key))) continue;
    const landmark = s.landmark ?? (!preview ? c.proposed : undefined);
    if (!s.description && !landmark && !("arrows" in s && s.arrows)) continue;
    tiles.set(key, {
      charted,
      current: {
        ...s,
        ...(!preview && c.sites?.length
          ? { siteCount: c.sites.length + 1 }
          : {}),
        landmark,
        place: { hexId, cellKey: key },
      },
      history: [],
    });
  }
  if (preview) {
    for (const m of preview.memories) {
      const key = m.place.cellKey!;
      const t: LocalTile = tiles.get(key) ?? { history: [] };
      if (!t.current || m.kind !== "observation") t.history.push(m);
      tiles.set(key, t);
    }
    for (const key of preview.scouted)
      tiles.set(key, { history: [], ...tiles.get(key), scouted: true });
  }
  return tiles;
}

export function patchCell(
  draft: MapDraft,
  key: string,
  change: Partial<MapCell>,
) {
  return {
    ...draft,
    cells: { ...draft.cells, [key]: { ...draft.cells[key], ...change } },
  };
}
