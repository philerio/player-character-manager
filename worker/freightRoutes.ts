import type { SharedHex } from "../shared/geography";
import { edge } from "../shared/routes";
import { regionalWalk } from "../shared/walkPlanner";
import { waterRate } from "../shared/travelRates";
import { clearedFor, type Passage } from "../shared/water";
import { horseLoads } from "../shared/horseLoads";

// Trial merchant freight. A staple day weighs two pounds (20 coin-weight).
// Allow for driver and tackle. Prices include the return allowance.
// A merchant can pool small orders. The upper bound is one load a day.
const unitWeight = 20;
const packLoad = horseLoads["Draft horse"][0];
const carriers = {
  Wagon: { daily: (15000 - 2000) / unitWeight, cp: 120 },
  "Pack train": { daily: (3 * (packLoad - 400)) / unitWeight, cp: 160 },
  Barge: { daily: 3000, cp: 240 },
  "Small merchant": { daily: 5000, cp: 360 },
  "Large merchant": { daily: 10000, cp: 600 },
} as const;
type Carrier = keyof typeof carriers;
type Segment = { from: string; mode: Carrier; days: number; miles: number };
type Inbound = Map<string, Segment[]>;
export type FreightPath = {
  miles: number;
  days: number;
  daily: number;
  freightPerUnit: number;
  modes: Carrier[];
};

export function landFreight(
  hexes: SharedHex[],
  blocked: ReadonlySet<string> = new Set(),
) {
  const graph: Inbound = new Map(hexes.map((h) => [h.code, []]));
  for (const mode of ["Wagon", "Pack train"] as const) {
    const network = regionalWalk(
      hexes,
      mode === "Wagon"
        ? [{ mode: "Wagon", load: 15000 }]
        : [{ mode: "Draft horse", load: packLoad }],
    );
    for (const [from, steps] of network)
      for (const s of steps) {
        if (!blocked.has(edge(from, s.to)))
          graph
            .get(s.to)!
            .push({ from, mode, days: s.time, miles: s.link.miles });
      }
  }
  return graph;
}
export function freightGraph(
  hexes: SharedHex[],
  passages: Passage[],
  land = landFreight(hexes),
) {
  if (!passages.length) return land;
  // Reuse the printed links. Never persist a changed waterway in the land graph.
  const graph: Inbound = new Map(
    [...land].map(([key, links]) => [key, [...links]]),
  );
  const ports = new Map(
    hexes.filter((h) => h.siteId).map((h) => [h.hexId, h.code]),
  );
  for (const p of passages) {
    const a = ports.get(p.from),
      b = ports.get(p.to);
    if (!p.open || !a || !b) continue;
    for (const mode of clearedFor(p)) {
      if (
        mode !== "Barge" &&
        mode !== "Small merchant" &&
        mode !== "Large merchant"
      )
        continue;
      // Independent merchant traffic uses the authorized waterway, never
      // passenger seats, private craft or a player's weather roll.
      for (const [from, to, sign] of [
        [a, b, 1],
        [b, a, -1],
      ] as const) {
        const rate = waterRate({
          vessel: mode,
          propulsion: mode === "Barge" ? "Oars" : "Sail",
          channel: p.channel,
          navigable: true,
          currentMph: p.currentMph * sign,
        });
        if ("reason" in rate) continue;
        graph.get(to)!.push({
          from,
          mode,
          days: p.miles / ((rate.minimum + rate.maximum) / 2),
          miles: p.miles,
        });
      }
    }
  }
  return graph;
}

// Reverse the search, not the cost of the trip. A current that helps an
// inbound shipment can slow the return trip with fruit.
export function outboundRoutes(
  graph: Inbound,
  origin: string,
  priority: "cost" | "time" = "cost",
) {
  const reverse: Inbound = new Map([...graph.keys()].map((key) => [key, []]));
  for (const [to, legs] of graph)
    for (const leg of legs) reverse.get(leg.from)!.push({ ...leg, from: to });
  const routes = inboundRoutes(reverse, origin, priority);
  for (const path of routes.values()) path.modes.reverse();
  return routes;
}

// Search backwards from the receiving holding, respecting current direction.
// Merchant relays can transfer a load to pack horses at the end of the road.
export function inboundRoutes(
  graph: Inbound,
  destination: string,
  priority: "cost" | "time",
) {
  const result = new Map<string, FreightPath>();
  if (!graph.has(destination)) return result;
  result.set(destination, {
    miles: 0,
    days: 0,
    daily: Number.MAX_SAFE_INTEGER,
    freightPerUnit: 0,
    modes: [],
  });
  const pending = new Set([destination]);
  const earlier = (a: FreightPath, b: FreightPath) => {
    const cost = a.freightPerUnit - b.freightPerUnit,
      time = a.days - b.days;
    const [major, minor] = priority === "cost" ? [cost, time] : [time, cost];
    return (
      major < -1e-9 ||
      (Math.abs(major) < 1e-9 &&
        (minor < -1e-9 || (Math.abs(minor) < 1e-9 && a.daily > b.daily)))
    );
  };
  while (pending.size) {
    let at = pending.values().next().value!;
    for (const key of pending)
      if (earlier(result.get(key)!, result.get(at)!)) at = key;
    pending.delete(at);
    const rest = result.get(at)!;
    for (const leg of graph.get(at)!) {
      const carrier = carriers[leg.mode];
      const candidate: FreightPath = {
        miles: leg.miles + rest.miles,
        days: leg.days + rest.days,
        daily: Math.min(carrier.daily, rest.daily),
        freightPerUnit:
          rest.freightPerUnit + (leg.days * carrier.cp) / carrier.daily,
        modes:
          rest.modes[0] === leg.mode ? rest.modes : [leg.mode, ...rest.modes],
      };
      const current = result.get(leg.from);
      if (!current || earlier(candidate, current)) {
        result.set(leg.from, candidate);
        pending.add(leg.from);
      }
    }
  }
  return result;
}
