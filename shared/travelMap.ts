import { damoclesColumns } from "./damocles";
import { localPosition, localRowWidths, type SharedHex } from "./geography";
import {
  boundaries,
  edge,
  legs,
  neighboring,
  opposite,
  type Crossing,
  type Route,
  type Way,
} from "./routes";
import type { MapDraft } from "./mapEditor";
import type { MapSymbols } from "./knowledge";
import { groundRate, type Ground, type LandTraveler } from "./travelRates";
import type { Leg } from "./travelTime";

export const regionMiles = 27,
  cellMiles = 3;
type Terrain = NonNullable<MapSymbols["terrain"]> | "Fields" | "Woods" | "Lake";
const tileNames: Record<string, Terrain> = {
  ".": "Plain",
  f: "Fields",
  w: "Woods",
  F: "Forest",
  T: "Pine forest",
  M: "Mountains",
  p: "Pond",
  L: "Lake",
  D: "Ocean",
  S: "Ocean",
};
const ground: Record<Terrain, Ground | null> = {
  Plain: "Normal",
  Valley: "Rugged",
  Fields: "Normal",
  Forest: "Rugged",
  "Pine forest": "Rugged",
  Woods: "Rugged",
  Depression: "Rugged",
  Hills: "Rugged",
  Scrub: "Rugged",
  Rough: "Rugged",
  Mountains: "Very rugged",
  Marsh: "Very rugged",
  Lake: null,
  Pond: null,
  Ocean: null,
};
export function groundType(terrain: Terrain) {
  return ground[terrain];
}
export function regionTerrain(h: SharedHex) {
  if (
    !h.hexId.startsWith("damocles/") ||
    h.column < 0 ||
    h.column >= 28 ||
    h.halfRow % 2 === h.column % 2
  )
    return;
  const cell = damoclesColumns[h.column + 6]?.[Math.floor(h.halfRow / 2)];
  return cell ? tileNames[cell] : undefined;
}
// Both projections use a doubled coordinate. The longer axis is vertical
// on Damocles and horizontal in each local map.
function steps(across: number, along: number) {
  return Math.max(Math.abs(across), (Math.abs(along) + Math.abs(across)) / 2);
}
export function regionSteps(a: SharedHex, b: SharedHex) {
  if (a.hexId.split("/")[0] !== b.hexId.split("/")[0]) return;
  return steps(a.column - b.column, a.halfRow - b.halfRow);
}
export function localSteps(a: string, b: string) {
  const start = localPosition(a),
    finish = localPosition(b);
  if (!start || !finish) return;
  const x = (p: typeof start) => p.slot * 2 + 9 - localRowWidths[p.row];
  return steps(start.row - finish.row, x(start) - x(finish));
}

// Reviewed center-to-center links on the common Damocles plate. No interpolation
// from pixels at runtime. Branches share their junction with the main road.
export const kingsroadPaths = [
  "B1 B2 C3 D4 E4 F4 G4 H4 I5 J4 J3 J2 K2 L2 M2 N3 O3 P2 Q2 R3 S3 T2 U1 V3 W2 X2 Y4 Z4 Z3 AA3 AB3 AB4 AB5 AB6 AB7 AB8 AB9 AB10 AB11 AB12 AB13 AB14 AB15 AB16 AB17 AA17 Z17",
  "AB6 AA6",
  "AB11 AA10",
  "AB15 AA14 Z14 Y14 X11 W12 V13 U12 T12 S12 R11 Q11 P11 P12 O13 N13 M11 L10 K9 K8 K7 J6 J5 I5 H5 G6 G7 G8 G9 H9 I10 H10 H11 G12 F12 E12 D11 C10 B10 A2",
];
const road = new Set(
  kingsroadPaths.flatMap((path) => {
    const stops = path.split(" ");
    return stops.slice(1).map((s, i) => edge(stops[i], s));
  }),
);
// K2 is one bridge site at a confluence. The two approaches meet there.
const bridges = new Map(
  [
    ["J2 K2", "K2"],
    ["K2 L2", "K2"],
    ["P2 Q2", "Q2"],
    ["W2 X2", "X2"],
    ["K9 L10", "L10"],
    ["H10 H11", "H11"],
    ["R11 S12", "S12"],
    ["V13 W12", "V13"],
  ].map(([pair, at]) => [edge(...(pair.split(" ") as [string, string])), at]),
);
// Ordinary river crossings are assumed. Only named bridges are annotated
// on the regional map. Open water still requires a separate passage.

type Road = "Kingsroad" | "Ungraded" | NonNullable<Route["quality"]>;
export type LandLink = {
  miles: number;
  from: Terrain;
  to: Terrain;
  road?: Road;
  bridgeSite?: string;
  crossing?: Crossing["kind"];
};
type Obstacle = { reason: string };
export function regionalLink(a: SharedHex, b: SharedHex): LandLink | Obstacle {
  const from = regionTerrain(a),
    to = regionTerrain(b);
  if (!from || !to || !neighboring(a, b))
    return { reason: "Choose adjoining regional hexes." };
  if (!groundType(from) || !groundType(to))
    return { reason: "Open water needs a separate passage." };
  const key = edge(a.code, b.code);
  const bridgeSite = bridges.get(key);
  return {
    miles: regionMiles,
    from,
    to,
    ...(road.has(key) ? ({ road: "Kingsroad" } as const) : {}),
    ...(bridgeSite ? ({ crossing: "Bridge", bridgeSite } as const) : {}),
  };
}

// Two adjacent centers share the distance equally. A road on just one
// tile confers no benefit. Retain both costs when terrain changes.
export function landLegs(
  link: LandLink,
  party: readonly LandTraveler[],
): { legs: Leg[] } | Obstacle {
  if (!party.length || !(link.miles > 0) || !Number.isFinite(link.miles))
    return { reason: "Check travellers and distance." };
  const wheeled = party.some((t) => t.mode === "Cart" || t.mode === "Wagon");
  if (wheeled && link.crossing && link.crossing !== "Bridge")
    return { reason: "Confirm that this crossing can take a vehicle." };
  const legs: Leg[] = [];
  for (const terrain of [link.from, link.to]) {
    const grade = groundType(terrain);
    if (!grade) return { reason: "No ordinary land passage here." };
    if (
      wheeled &&
      grade !== "Normal" &&
      (!link.road || link.road === "Trail" || link.road === "Ungraded")
    )
      return { reason: "A cart or wagon needs open land or a suitable road." };
    let milesPerDay = Infinity;
    for (const traveler of party) {
      const result = groundRate(
        traveler,
        link.road === "Kingsroad" ? "Normal" : grade,
      );
      if ("reason" in result) return result;
      milesPerDay = Math.min(milesPerDay, result.milesPerDay);
    }
    legs.push({ miles: link.miles / 2, milesPerDay });
  }
  return { legs };
}

export type LocalPoint = { hex: SharedHex; key: string; map: MapDraft };
// Supply the same authorized snapshot at both ends of an internal step.
// Secret metadata and lines that only run to the rim grant no passage.
export function localConnection(a: LocalPoint, b: LocalPoint, kind: Way) {
  const dir = neighboring(a.hex, b.hex);
  if (a.hex.hexId === b.hex.hexId) {
    if (a.map !== b.map || localSteps(a.key, b.key) !== 1) return;
    const match = legs(a.map, a.key).find(
      (l) => l.kind === kind && l.to === b.key && l.paired && !l.route?.secret,
    );
    if (!match) return;
    return {
      quality: match.route?.quality,
      navigable: match.route?.navigable === true,
    };
  }
  if (
    !dir ||
    !boundaries(a.key).includes(dir) ||
    !boundaries(b.key).includes(opposite(dir))
  )
    return;
  function confirms(p: LocalPoint, q: LocalPoint) {
    return p.map.network?.exits.some(
      (e) =>
        !e.secret &&
        e.kind === kind &&
        e.at === p.key &&
        e.direction === neighboring(p.hex, q.hex) &&
        e.toKey === q.key &&
        e.toHexId === q.hex.hexId,
    );
  }
  if (!confirms(a, b) || !confirms(b, a)) return;
  // A reciprocal exit alone makes no promises about grade or navigability.
  return { quality: undefined, navigable: false };
}
export function localLink(a: LocalPoint, b: LocalPoint): LandLink | Obstacle {
  const same = a.hex.hexId === b.hex.hexId;
  const path = localConnection(a, b, "Road");
  if (same ? a.map !== b.map || localSteps(a.key, b.key) !== 1 : !path)
    return { reason: "No confirmed connection between these subhexes." };
  const from = a.map.cells[a.key]?.terrain,
    to = b.map.cells[b.key]?.terrain;
  if (!from || !to) return { reason: "Terrain is unknown. Ask the DM." };
  if (!groundType(from) || !groundType(to))
    return { reason: "Open water needs a separate passage." };
  // A river alone never blocks passage. Only describe known public crossings.
  let crossing: Crossing["kind"] | undefined;
  for (const p of [a, b]) {
    const n = p.map.network;
    const water =
      legs(p.map, p.key).some(
        (l) => l.kind === "River" && l.paired && !l.route?.secret,
      ) ||
      n?.exits.some((e) => e.at === p.key && e.kind === "River" && !e.secret);
    if (!water) continue;
    const found = n?.crossings.find((c) => c.at === p.key && !c.secret);
    if (!found) continue;
    if (!crossing || found.kind !== "Bridge") crossing = found.kind;
  }
  return {
    from,
    to,
    miles: cellMiles,
    ...(path ? ({ road: path.quality ?? "Ungraded" } as const) : {}),
    ...(crossing ? { crossing } : {}),
  };
}
