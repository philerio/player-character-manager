import {
  localKey,
  localPosition,
  localRowWidths,
  type SharedHex,
} from "./geography";
import type { MapDraft } from "./mapEditor";

export const bearings = ["N", "NE", "SE", "S", "SW", "NW"] as const;
export const arms = ["E", "SE", "SW", "W", "NW", "NE"] as const;
export const grades = ["Trail", "Dirt", "Gravel", "Paved"] as const;
export const crossingKinds = ["Bridge", "Ford", "Ferry"] as const;
export type Bearing = (typeof bearings)[number];
export type Way = "Road" | "River";
export type Route = {
  id: string;
  kind: Way;
  name: string;
  quality?: (typeof grades)[number];
  navigable?: boolean;
  secret?: boolean;
  links: string[];
};
export type Exit = {
  at: string;
  direction: Bearing;
  kind: Way;
  toHexId?: string;
  toKey?: string;
  secret?: boolean;
};
export type Crossing = {
  at: string;
  kind: (typeof crossingKinds)[number];
  secret?: boolean;
};
export type Stop = Pick<Exit, "at" | "kind">;
export type Network = {
  routes: Route[];
  exits: Exit[];
  crossings: Crossing[];
  stops?: Stop[];
};
export type Incoming = Exit & {
  hexId: string;
  code: string;
  connected: boolean;
};
export type Marks = {
  stops?: Way[];
  crossing?: Crossing["kind"];
  arrows?: { kind: Way; direction: Bearing }[];
};
export type WayFact = {
  stop?: true;
  label: string;
  bit?: number;
  secret?: boolean;
  crossing?: Crossing["kind"];
  exit?: { kind: Way; direction: Bearing };
  destination?: string;
  arrival?: string;
};
export const emptyNetwork = (): Network => ({
  routes: [],
  exits: [],
  crossings: [],
});
export const opposite = (d: Bearing) => bearings[(bearings.indexOf(d) + 3) % 6];
export function boundaries(key: string): Bearing[] {
  const pos = localPosition(key);
  if (!pos) return [];
  const { row, slot } = pos,
    right = slot === localRowWidths[row] - 1;
  return bearings.filter(
    (_, i) =>
      [
        row === 0,
        right && row <= 4,
        right && row >= 4,
        row === 8,
        slot === 0 && row >= 4,
        slot === 0 && row <= 4,
      ][i],
  );
}
export function neighboring(at: SharedHex, other: SharedHex) {
  return bearings.find(
    (_, i) =>
      at.column + [0, 1, 1, 0, -1, -1][i] === other.column &&
      at.halfRow + [-2, -1, 1, 2, 1, -1][i] === other.halfRow,
  );
}
export function stepFrom(key: string, bit: number) {
  const pos = localPosition(key);
  if (!pos) return;
  const dir = bit % 6,
    row = pos.row + [0, 1, 1, 0, -1, -1][dir];
  const slot =
    pos.slot +
    ([2, 1, -1, -2, -1, 1][dir] +
      localRowWidths[row] -
      localRowWidths[pos.row]) /
      2;
  return localKey(row, slot);
}
export const edge = (a: string, b: string) => [a, b].sort().join("/");
// A visible dead end on the rim continues through the nearest outward side.
// This is map ink only. It never establishes a travel link to another map.
export function outsideArm(key: string, mask: number) {
  if (!mask || mask & (mask - 1) || !boundaries(key).length) return;
  const opposite = (Math.log2(mask) + 3) % 6;
  return [0, 1, -1, 2, -2, 3]
    .map((turn) => (opposite + turn + 6) % 6)
    .find((bit) => !stepFrom(key, bit));
}
export function setStop(
  n: Network,
  at: string,
  kind: Way,
  end: boolean,
): Network {
  const stops = (n.stops ?? []).filter((s) => s.at !== at || s.kind !== kind);
  if (end) stops.push({ at, kind });
  return { ...n, stops: stops.length ? stops : undefined };
}
export function legs(draft: MapDraft, key: string) {
  const drawing = draft.cells[key]?.drawing ?? 0;
  return Array.from({ length: 12 }, (_, bit) => bit).flatMap((bit) => {
    if (!(drawing & (1 << bit))) return [];
    const to = stepFrom(key, bit);
    if (!to) return [];
    const kind: Way = bit < 6 ? "Road" : "River";
    const link = edge(key, to);
    const reverse = ((bit + 3) % 6) + (bit < 6 ? 0 : 6);
    const paired = !!((draft.cells[to]?.drawing ?? 0) & (1 << reverse));
    const route = draft.network?.routes.find(
      (r) => r.kind === kind && r.links.includes(link),
    );
    return [{ bit, kind, to, link, paired, route }];
  });
}
export function routeTitle(r: Route) {
  return [
    r.name,
    r.quality,
    r.navigable === true
      ? "navigable"
      : r.navigable === false
        ? "not navigable"
        : undefined,
  ]
    .filter(Boolean)
    .join(" · ");
}
export function wayFacts(draft: MapDraft, key: string): WayFact[] {
  const ways: WayFact[] = legs(draft, key).map(({ bit, kind, to, route }) => ({
    bit,
    // If an exit is specified, only its own disclosure can extend this line.
    // A withheld exit and an ordinary endpoint look identical.
    ...(draft.network?.stops?.some((x) => x.at === key && x.kind === kind) ||
    draft.network?.exits.some((x) => x.at === key && x.kind === kind)
      ? { stop: true as const }
      : {}),
    label:
      kind +
      " " +
      arms[bit % 6] +
      " to " +
      to +
      (route ? " · " + routeTitle(route) : ""),
    secret: route?.secret,
  }));
  for (const x of draft.network?.exits ?? [])
    if (x.at === key)
      ways.push({
        label: x.kind + " exit " + x.direction,
        exit: { direction: x.direction, kind: x.kind },
        secret: x.secret,
        destination: x.toHexId,
        arrival: x.toKey,
      });
  for (const c of draft.network?.crossings ?? [])
    if (c.at === key)
      ways.push({ label: c.kind, crossing: c.kind, secret: c.secret });
  return ways;
}
export function routeArt(facts: WayFact[]): Marks & { drawing?: number } {
  const arrows = facts.flatMap((f) => (f.exit ? [f.exit] : []));
  const stops = routeStops(facts);
  return {
    ...(stops.length ? { stops } : {}),
    drawing:
      facts.reduce(
        (bits, f) => (f.bit === undefined ? bits : bits | (1 << f.bit)),
        0,
      ) || undefined,
    crossing: facts.find((f) => f.crossing)?.crossing,
    arrows: arrows.length ? arrows : undefined,
  };
}
export function routeStops(facts: WayFact[]): Way[] {
  return (["Road", "River"] as const).filter((kind) =>
    facts.some(
      (f) =>
        f.bit !== undefined &&
        f.bit < 6 === (kind === "Road") &&
        (f.stop || facts.some((x) => x.exit?.kind === kind)),
    ),
  );
}
export function publicDrawing(drawing = 0, ways?: WayFact[]) {
  return (
    ways?.reduce(
      (b, w) => (w.secret && w.bit !== undefined ? b & ~(1 << w.bit) : b),
      drawing,
    ) ?? drawing
  );
}
export function reciprocal(x: Exit, incoming: Incoming) {
  return (
    x.kind === incoming.kind &&
    x.at === incoming.toKey &&
    x.direction === opposite(incoming.direction) &&
    x.toHexId === incoming.hexId &&
    x.toKey === incoming.at
  );
}
export function hasWater(d: MapDraft, at: string) {
  return (
    !!((d.cells[at]?.drawing ?? 0) & 4032) ||
    !!d.network?.exits.some((x) => x.at === at && x.kind === "River")
  );
}
// Dropping a line removes its assignment. A crossing cannot survive the
// removal of its last waterway. Never touch other map layers.
export function trimNetwork(d: MapDraft, erased?: string) {
  if (!d.network) return d;
  const network = {
    ...d.network,
    exits: d.network.exits.filter((x) => x.at !== erased),
  };
  const next = { ...d, network };
  if (network.stops)
    network.stops = network.stops.filter(
      (s) => s.at !== erased && legs(next, s.at).some((l) => l.kind === s.kind),
    );
  network.crossings = network.crossings.filter(
    (c) => c.at !== erased && hasWater(next, c.at),
  );
  network.routes = network.routes.map((r) => ({
    ...r,
    links: r.links.filter((link) =>
      legs(next, link.split("/")[0]).some(
        (l) => l.paired && l.kind === r.kind && l.link === link,
      ),
    ),
  }));
  return next;
}
export function networkProblem(d: MapDraft) {
  const n = d.network;
  if (n === undefined) return;
  const allowed = (value: unknown, keys: string[]) =>
    !!value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.keys(value).every((k) => keys.includes(k));
  const optional = (b: unknown) => b === undefined || typeof b === "boolean";
  const way = (k: unknown) => k === "River" || k === "Road";
  const text = (s: unknown, max: number) =>
    typeof s === "string" && !!s.trim() && s.length <= max && !s.includes("\0");
  if (
    !allowed(n, ["routes", "exits", "crossings", "stops"]) ||
    (n.stops !== undefined && !Array.isArray(n.stops)) ||
    !Array.isArray(n.routes) ||
    !Array.isArray(n.exits) ||
    !Array.isArray(n.crossings)
  )
    return "Check the route list.";
  const ids = new Set<string>(),
    taken = new Set<string>();
  for (const r of n.routes) {
    if (
      !allowed(r, [
        "id",
        "kind",
        "name",
        "quality",
        "navigable",
        "secret",
        "links",
      ]) ||
      !way(r.kind) ||
      !optional(r.secret) ||
      !text(r.name, 80) ||
      !text(r.id, 80) ||
      ids.has(r.id) ||
      !Array.isArray(r.links) ||
      (r.quality !== undefined &&
        (r.kind !== "Road" || !grades.includes(r.quality))) ||
      !optional(r.navigable) ||
      (r.navigable !== undefined && r.kind !== "River")
    )
      return "Check route names, types and road or river details.";
    ids.add(r.id);
    for (const link of r.links) {
      if (!text(link, 7) || taken.has(r.kind + link))
        return "A segment can belong to only one route of its type.";
      taken.add(r.kind + link);
    }
  }
  for (const r of n.routes)
    for (const link of r.links) {
      if (
        !legs(d, link.split("/")[0]).some(
          (l) => l.paired && l.link === link && l.kind === r.kind,
        )
      )
        return "Use connected, neighboring segments for this route.";
    }
  for (const x of n.exits) {
    if (
      !allowed(x, ["at", "direction", "kind", "secret", "toHexId", "toKey"]) ||
      !text(x.at, 3) ||
      !boundaries(x.at).includes(x.direction) ||
      !way(x.kind) ||
      !optional(x.secret) ||
      (x.toHexId !== undefined && !text(x.toHexId, 120)) ||
      (x.toKey !== undefined &&
        (!x.toHexId ||
          !text(x.toKey, 3) ||
          !boundaries(x.toKey).includes(opposite(x.direction)))) ||
      taken.has(x.at + x.direction + x.kind)
    )
      return "Choose a unique edge exit and a facing destination.";
    taken.add(x.at + x.direction + x.kind);
  }
  for (const s of n.stops ?? []) {
    if (
      !allowed(s, ["at", "kind"]) ||
      !text(s.at, 3) ||
      !boundaries(s.at).length ||
      !way(s.kind) ||
      n.exits.some((x) => x.at === s.at && x.kind === s.kind) ||
      !legs(d, s.at).some((l) => l.kind === s.kind) ||
      taken.has("stop/" + s.at + s.kind)
    )
      return "Stop a route on a border subhex with a matching segment and no explicit exit.";
    taken.add("stop/" + s.at + s.kind);
  }
  for (const c of n.crossings) {
    if (
      !allowed(c, ["at", "kind", "secret"]) ||
      !text(c.at, 3) ||
      !localPosition(c.at) ||
      !crossingKinds.includes(c.kind) ||
      !optional(c.secret) ||
      !hasWater(d, c.at) ||
      taken.has(c.at)
    )
      return "Place one confirmed crossing on a river subhex.";
    taken.add(c.at);
  }
}
