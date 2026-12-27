import type { MapDraft } from "./mapEditor";
import { trimNetwork } from "./routes";
import { localKey, localRowWidths } from "./geography";

// Point-up regular hexes. One edge definition for rendering and hit testing.
export const pitch = 100;
export const radius = pitch / Math.sqrt(3);
export const localSize = { width: 9 * pitch, height: 14 * radius };
export const hexPath =
  [0, 1, 2, 3, 4, 5]
    .map((i) => {
      const angle = (i * Math.PI) / 3;
      return (
        (i ? "L" : "M") +
        Math.sin(angle) * radius +
        " " +
        -Math.cos(angle) * radius
      );
    })
    .join(" ") + "Z";

export const grid = localRowWidths.flatMap((width, row) =>
  Array.from({ length: width }, (_, slot) => ({
    key: localKey(row, slot)!,
    row,
    slot,
    x: localSize.width / 2 + (slot - (width - 1) / 2) * pitch,
    y: (1 + row * 1.5) * radius,
  })),
);
export type Cell = (typeof grid)[number];

export function direction(a: Cell, end: Cell) {
  const dx = end.x - a.x,
    dy = end.y - a.y;
  if (Math.abs(Math.hypot(dx, dy) - pitch) > 0.01) return;
  return (Math.round((Math.atan2(dy, dx) * 3) / Math.PI) + 6) % 6;
}

export function line(
  draft: MapDraft,
  start: string,
  end: Cell,
  road: boolean,
  present?: boolean,
) {
  const a = grid.find((c) => c.key === start)!;
  const dir = direction(a, end);
  if (dir === undefined) return;
  const bits = [dir, (dir + 3) % 6].map((d) => 1 << (d + (road ? 0 : 6)));
  const cells = { ...draft.cells };
  const clear =
    present === undefined
      ? !!((cells[start]?.drawing ?? 0) & bits[0])
      : !present;
  for (const [i, key] of [start, end.key].entries()) {
    const c = cells[key] ?? {},
      old = c.drawing ?? 0;
    cells[key] = { ...c, drawing: clear ? old & ~bits[i] : old | bits[i] };
  }
  return clear ? trimNetwork({ ...draft, cells }) : { ...draft, cells };
}
