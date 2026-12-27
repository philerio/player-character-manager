import { columns, names, rivers } from "./plate.ts";
import { damoclesColumns } from "./damocles.ts";

// Coordinates on the printed plate include six offshore columns. Use the
// renderer's vector paths, never secret local terrain or map pixels.
const key = (i: number, j: number) => "WX" + (1 + i * 40 + j);
const cells = new Map<
  string,
  { i: number; j: number; kind: string; land?: string }
>();
for (const [i, col] of damoclesColumns.entries()) {
  for (let j = 0; j < col.length; j++) {
    const letter = Object.keys(columns)[i - 6],
      c = columns[letter];
    const row = j + (i % 2 === 0 ? 0.5 : 0) - (c?.[0] ?? 0) + 1;
    const land =
      c && row > 0 && (row <= c[1] || (c[2] && row >= c[2] && row <= c[3]!))
        ? letter + row
        : undefined;
    cells.set(key(i, j), { i, j, kind: col[j], land });
  }
}
function adjacent(k: string) {
  const { i, j } = cells.get(k)!;
  const d = i % 2 ? -1 : 1;
  return [
    key(i, j - 1),
    key(i, j + 1),
    key(i - 1, j),
    key(i + 1, j),
    key(i - 1, j + d),
    key(i + 1, j + d),
  ].filter((n) => cells.has(n));
}
const riverCells = new Set<string>(),
  links = new Set<string>();
function nearest(x: number, y: number) {
  const u = ((x * 53) / 2912 - 1) / 1.5,
    v = (y * 73) / 3474;
  let best = "",
    dist = Infinity;
  for (let i = Math.floor(u); i <= Math.ceil(u); i++) {
    const j = Math.round((v - (i % 2 ? 0 : 1)) / 2),
      r = 3 * (u - i) ** 2 + (v - 2 * j - (i % 2 ? 0 : 1)) ** 2;
    if (r < dist && cells.has(key(i, j))) {
      dist = r;
      best = key(i, j);
    }
  }
  return best;
}
// Flatten M/L/Q/T segments to sub-hex resolution, keeping consecutive
// crossings so two neighboring stretches don't become an artificial canal.
const parts = rivers.match(/[A-Za-z]|-?[\d.]+/g)!;
let x = 0,
  y = 0,
  cx = 0,
  cy = 0,
  prev = "",
  op = "";
while (parts.length) {
  if (/^[A-Za-z]$/.test(parts[0])) op = parts.shift()!;
  if (!["M", "L", "Q", "T"].includes(op))
    throw Error("Unsupported river segment");
  if (op === "M") {
    prev = "";
    x = Number(parts.shift());
    y = Number(parts.shift());
    cx = x;
    cy = y;
    op = "L";
    continue;
  }
  const a = op === "Q" ? Number(parts.shift()) : op === "T" ? 2 * x - cx : x;
  const b = op === "Q" ? Number(parts.shift()) : op === "T" ? 2 * y - cy : y;
  const xx = Number(parts.shift()),
    yy = Number(parts.shift());
  for (let n = 0; n <= 128; n++) {
    const t = n / 128,
      s = 1 - t;
    const w = nearest(
      s * s * x + 2 * s * t * a + t * t * xx,
      s * s * y + 2 * s * t * b + t * t * yy,
    );
    if (!w || w === prev) continue;
    riverCells.add(w);
    if (prev) {
      links.add(prev + w);
      links.add(w + prev);
    }
    prev = w;
  }
  x = xx;
  y = yy;
  cx = op === "L" ? x : a;
  cy = op === "L" ? y : b;
}
export const chart = new Map(
  Array.from(cells).flatMap(([id, { i, j, kind, land }]) => {
    if (kind === "D" || !(kind === "S" || kind === "L" || riverCells.has(id)))
      return [];
    const channel = kind === "S" ? "Sea" : kind === "L" ? "Lake" : "River";
    const shores = [id, ...adjacent(id)].flatMap((k) => {
      const c = cells.get(k)!;
      return c.land && !["L", "S", "D"].includes(c.kind)
        ? ["damocles/" + c.land]
        : [];
    });
    return [
      [
        id,
        {
          id,
          channel,
          land,
          column: i - 6,
          halfRow: 2 * j + (i % 2 ? 0 : 1),
          shores,
        },
      ],
    ] as const;
  }),
);
export const ports = Object.keys(names).map((c) => "damocles/" + c);
export const waterCode = (s: string) => s.split("/").at(-1)!;
export const berthName = (s: string) => names[waterCode(s)] ?? waterCode(s);
export function moorings(place: string) {
  if (place.startsWith("waters/"))
    return chart.has(waterCode(place)) ? [waterCode(place)] : [];
  return [...chart.values()]
    .filter((c) => c.shores.includes(place))
    .map((c) => c.id);
}
export const coastal = (p: string) =>
  moorings(p).some((k) => chart.get(k)?.channel === "Sea");
export function sailPath(from: string, to: string, seaOnly = false) {
  const permitted = (k: string) =>
    chart.has(k) && (!seaOnly || chart.get(k)!.channel === "Sea");
  const queue = moorings(from).filter(permitted);
  const parent = new Map(queue.map((k) => [k, ""]));
  const targets = new Set(moorings(to));
  for (const k of queue) {
    if (targets.has(k)) {
      const path = [];
      for (let n = k; n; n = parent.get(n)!) path.push(n);
      return path.reverse();
    }
    for (const next of adjacent(k)) {
      if (!permitted(next) || parent.has(next)) continue;
      if (
        chart.get(k)!.channel === "River" &&
        chart.get(next)!.channel === "River" &&
        !links.has(k + next)
      )
        continue;
      parent.set(next, k);
      queue.push(next);
    }
  }
  return [];
}
export function sailing(from: string, to: string) {
  const path = sailPath(from, to);
  if (!path.length || from === to) return;
  const channel = path.some((k) => chart.get(k)?.channel === "Sea")
    ? ("Sea" as const)
    : path.some((k) => chart.get(k)?.channel === "River")
      ? ("River" as const)
      : ("Lake" as const);
  return { path, channel, miles: Math.max(1, path.length - 1) * 27 };
}
export function coastalSchedules() {
  const towns = ports.filter(coastal),
    seen = new Set<string>();
  return towns.flatMap((from) =>
    towns
      .filter((t) => t !== from)
      .map((to) => ({ to, path: sailPath(from, to, true) }))
      .filter((p) => p.path.length)
      .sort((a, b) => a.path.length - b.path.length)
      .slice(0, 2)
      .flatMap(({ to, path }) => {
        const id = "coast-" + [waterCode(from), waterCode(to)].sort().join("-");
        if (seen.has(id)) return [];
        seen.add(id);
        return [
          {
            id,
            details: {
              name: berthName(from) + " – " + berthName(to),
              from,
              to,
              channel: "Sea",
              openSea: false,
              miles: 27 * Math.max(1, path.length - 1),
              currentMph: 0,
              cleared: ["Small merchant"],
              open: true,
              service: {
                vessel: "Small merchant",
                propulsion: "Sail",
                capacity: 24,
                mounts: true,
                wagons: true,
                hour: 9,
              },
            },
          },
        ];
      }),
  );
}
