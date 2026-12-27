import type { MapWork } from "../../shared/land";
import { grid } from "./localGrid";

export type ParcelWork = {
  jobs: MapWork[];
  cleared: number;
};
export type WorkIndex = ReadonlyMap<string, ParcelWork>;

const order = { active: 0, review: 1, paused: 2, requested: 3 };
const keys = new Set(grid.map((c) => c.key));

// Co-located jobs have individual progress, never an invented average.
// Preserve the newest-first order within each state.
export function indexWork(
  projects?: readonly MapWork[],
  owned?: ReadonlySet<string>,
): WorkIndex {
  const result = new Map<string, ParcelWork>();
  for (const p of projects ?? []) {
    if (!keys.has(p.cell) || (owned && !owned.has(p.cell))) continue;
    const cell = result.get(p.cell) ?? { jobs: [], cleared: 0 };
    if (p.status === "done" && (p.kind === "clear" || p.kind === "scrub"))
      cell.cleared += p.area;
    else if (Object.hasOwn(order, p.status)) cell.jobs.push(p);
    else continue;
    result.set(p.cell, cell);
  }
  for (const [key, cell] of result) {
    if (cell.cleared >= 100) cell.cleared = 0;
    if (!cell.jobs.length && !cell.cleared) result.delete(key);
    else
      cell.jobs.sort(
        (a, b) =>
          order[a.status as keyof typeof order] -
          order[b.status as keyof typeof order],
      );
  }
  return result;
}

export function workLabel(work?: ParcelWork) {
  if (!work) return "";
  const parts = [];
  if (work.jobs.length)
    parts.push(
      work.jobs.length === 1 ? "1 project" : work.jobs.length + " projects",
    );
  if (work.cleared) parts.push(work.cleared + "% cleared");
  return parts.join(" · ");
}
