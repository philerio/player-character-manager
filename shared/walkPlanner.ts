import type { SharedHex } from "./geography";
import { marchRate } from "./party";
import type { LandTraveler } from "./travelRates";
type Travelers = number | readonly LandTraveler[];
import type { MapDraft } from "./mapEditor";
import { stepFrom } from "./routes";
import type { WorldCalendar } from "./worldClock";
import type { Night, Walk } from "./routePlan";
import {
  arrivalTime,
  dayEffort,
  marchingStart,
  travelProgress,
  type Leg,
} from "./travelTime";
import {
  landLegs,
  localLink,
  regionalLink,
  regionSteps,
  type LandLink,
} from "./travelMap";

type Edge = { to: string; link: LandLink; legs: Leg[]; time: number };
type Network = Map<string, Edge[]>;

function connect(
  graph: Network,
  from: string,
  to: string,
  link: LandLink | { reason: string },
  inches: Travelers,
  count: number,
) {
  if ("reason" in link) return;
  const step = landLegs(
    link,
    typeof inches === "number" ? [{ mode: "Foot", inches }] : inches,
  );
  if ("reason" in step) return;
  for (const leg of step.legs)
    leg.milesPerDay = marchRate(leg.milesPerDay, count);
  const { legs } = step,
    time = travelProgress(legs).days;
  graph.get(from)!.push({ to, link, legs, time });
  graph.get(to)!.push({
    to: from,
    link: { ...link, from: link.to, to: link.from },
    legs: [...legs].reverse(),
    time,
  });
}

// A regional label's printed row is relative to its own column. Build the
// undirected graph with the three forward neighbors on the actual plate.
export function regionalWalk(hexes: SharedHex[], inches: Travelers, count = 1) {
  const graph: Network = new Map(hexes.map((h) => [h.code, []]));
  const positions = new Map(hexes.map((h) => [h.column + "/" + h.halfRow, h]));
  for (const a of hexes) {
    for (const [dx, dy] of [
      [0, 2],
      [1, -1],
      [1, 1],
    ]) {
      const b = positions.get(a.column + dx + "/" + (a.halfRow + dy));
      if (b) connect(graph, a.code, b.code, regionalLink(a, b), inches, count);
    }
  }
  return graph;
}

// Only the walking PC's authorized map projection belongs here.
export function localWalk(
  hex: SharedHex,
  map: MapDraft,
  inches: Travelers,
  count = 1,
) {
  const graph: Network = new Map(
    Object.keys(map.cells).map((key) => [key, []]),
  );
  for (const key of graph.keys()) {
    for (let bit = 0; bit < 3; bit++) {
      const next = stepFrom(key, bit);
      if (next && graph.has(next))
        connect(
          graph,
          key,
          next,
          localLink({ hex, map, key }, { hex, map, key: next }),
          inches,
          count,
        );
    }
  }
  return graph;
}

// Dijkstra with real time as the tie breaker. Weight only the search.
// Never apply a preference discount to elapsed time or the night's position.
function between(graph: Network, start: string, end: string, prefer: boolean) {
  type State = { cost: number; time: number; previous?: string; edge?: Edge };
  const found = new Map<string, State>([[start, { cost: 0, time: 0 }]]);
  const pending = new Set([start]);
  const before = (a: State, b: State) =>
    a.cost < b.cost - 1e-10 ||
    (Math.abs(a.cost - b.cost) < 1e-10 && a.time < b.time - 1e-10);
  while (pending.size) {
    let key = pending.values().next().value!;
    for (const k of pending)
      if (before(found.get(k)!, found.get(key)!)) key = k;
    if (key === end) {
      const result: Edge[] = [];
      while (key !== start) {
        const last = found.get(key)!;
        result.push(last.edge!);
        key = last.previous!;
      }
      return result.reverse();
    }
    pending.delete(key);
    const current = found.get(key)!;
    for (const edge of graph.get(key) ?? []) {
      const { to, time, link } = edge;
      const proposal = {
        cost:
          current.cost + time * (prefer && link.road !== "Kingsroad" ? 2 : 1),
        time: current.time + time,
        previous: key,
        edge,
      };
      const prior = found.get(to);
      if (!prior || before(proposal, prior)) {
        found.set(to, proposal);
        pending.add(to);
      }
    }
  }
}

export function nearSettlement(at: SharedHex, hexes: SharedHex[]) {
  return hexes.some((h) => h.siteId && (regionSteps(at, h) ?? Infinity) <= 2);
}

export function traceWalk(
  graph: Network,
  points: string[],
  calendar: WorldCalendar,
  asOf: number,
  near: (key: string) => boolean,
  prefer = false,
) {
  const edges: Edge[] = [];
  const ends: number[] = [];
  for (let i = 1; i < points.length; i++) {
    const section = between(graph, points[i - 1], points[i], prefer);
    if (!section?.length) return;
    edges.push(...section);
    ends.push(edges.length);
  }
  if (!edges.length) return;
  const { departure, firstDayMs } = marchingStart(calendar, asOf);
  const { days, miles } = travelProgress(edges.flatMap((e) => e.legs));
  const path = [points[0], ...edges.map((e) => e.to)];
  const crossings: Walk["crossings"] = [],
    roads: number[] = [],
    stays: Night[] = [];
  // Charge each sunset to the occupied hex. A step ending exactly at
  // closing time belongs to that evening, except at the final destination.
  const finish = Math.round(days * dayEffort);
  let sunset = firstDayMs,
    elapsed = 0;
  for (const [edge, { link, legs }] of edges.entries()) {
    const onRoad = link.road === "Kingsroad";
    if (onRoad) roads.push(edge);
    if (link.crossing)
      crossings.push({
        edge,
        label:
          link.crossing + (link.bridgeSite ? " at " + link.bridgeSite : ""),
      });
    for (const [half, leg] of legs.entries()) {
      const begin = elapsed;
      elapsed += (leg.miles / leg.milesPerDay) * dayEffort;
      const end = Math.round(elapsed);
      while (sunset <= end && sunset < finish) {
        const atCenter = sunset === end && half === 1;
        const fraction =
          sunset === end
            ? (half + 1) / 2
            : (half + (sunset - begin) / (elapsed - begin)) / 2;
        const hex = path[edge + (fraction >= 0.5 ? 1 : 0)];
        const inn =
          onRoad ||
          (atCenter &&
            graph.get(hex)?.some((e) => e.link.road === "Kingsroad"));
        const lodging = inn ? "inn" : near(hex) ? "possible" : "camp";
        const last = stays.at(-1);
        if (last?.edge === edge && last.hex === hex && last.lodging === lodging)
          last.count++;
        else stays.push({ edge, fraction, count: 1, lodging, hex });
        sunset += dayEffort;
      }
    }
  }
  const walk: Walk = {
    path,
    roads,
    crossings,
    days,
    miles,
    arrival: arrivalTime(calendar, departure, days),
    stays,
  };
  return {
    walk,
    ends,
    legs: edges.flatMap((e) => e.legs),
    near: path.map(near),
    inns: path.map(
      (key) => !!graph.get(key)?.some((e) => e.link.road === "Kingsroad"),
    ),
  };
}

export function previewWalk(...args: Parameters<typeof traceWalk>) {
  return traceWalk(...args)?.walk;
}
