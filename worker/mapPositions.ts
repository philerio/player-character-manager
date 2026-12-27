import type { MapPosition } from "../shared/presence";
import type { WalkPlan } from "./routePlan";
import { effort, type Stored } from "./travelWatch";
import { dayEffort, travelProgress } from "../shared/travelTime";
import { readWorldCalendar } from "./worldCalendar";

// The same halfway boundary drives the DM marker, the PC's progress and
// stopping. Path nodes are equally spaced, even across changes of pace.
export function waypoint(
  path: string[],
  progress: { miles: number; covered: number },
) {
  const last = path.length - 1;
  const part =
    last *
    Math.min(
      1,
      Math.max(0, progress.miles ? progress.covered / progress.miles : 0),
    );
  const index = Math.max(0, Math.min(last - 1, Math.floor(part)));
  const from = path[index],
    to = path[index + 1] ?? from;
  const fraction = part - index;
  const near = fraction < 0.5 ? from : to;
  return {
    from,
    to,
    part,
    fraction,
    near,
    local: from.includes("."),
    next: path[Math.round(part) + 1],
  };
}
// One DM-only query across active players. Ignore superseded journeys, DM
// personas, archived PCs and unplaced PCs. Never expose a trip plan or notes.
export async function mapPositions(
  db: D1Database,
  ids?: string[],
): Promise<MapPosition[]> {
  const { results } = await db
    .prepare(
      `
 SELECT c.id character_id, json_extract(c.data,'$.name') name, json_extract(c.data,'$.class') class,
 g.operation,g.hex_id,g.cell_key, json_extract(t.choice,'$.mode') mode, j.origin_hex, j.origin_cell, w.plan, w.elapsed_ms,w.anchor_ms,w.arrival_ms,w.state
 FROM characters c JOIN players p ON p.id=c.player_id
 JOIN geo_latest g ON g.character_id=c.id
 LEFT JOIN geo_transport_choices t ON t.character_id=c.id
 LEFT JOIN geo_journeys j ON j.character_id=c.id AND j.departure=g.version AND g.operation='depart' AND j.status='travelling'
 LEFT JOIN geo_walks w ON w.character_id=j.character_id AND w.departure=j.departure AND w.state IN ('walking','paused')
 WHERE p.role='player' AND c.active=1 AND p.active=1 ${ids ? "AND c.id IN (SELECT value FROM json_each(?))" : ""} ORDER BY name COLLATE NOCASE, c.id`,
    )
    .bind(...(ids ? [JSON.stringify(ids)] : []))
    .all<
      Stored & {
        name: string;
        class: string;
        operation: string;
        mode: string | null;
        hex_id: string;
        cell_key: string | null;
        origin_hex: string;
        origin_cell: string | null;
      }
    >();
  const clock = results.some((r) => r.plan)
    ? await readWorldCalendar(db)
    : undefined;
  return results.map((r) => {
    const marker: MapPosition = {
      characterId: r.character_id,
      name: r.name || "Unnamed PC",
      class: r.class || "Other",
      hexId: r.hex_id,
    };
    if (r.mode === "Ride" || r.mode === "Drive") marker.travelMode = r.mode;
    if (r.hex_id.startsWith("waters/")) marker.travelMode = "Sail";
    if (r.operation !== "depart") {
      if (r.cell_key) marker.cellKey = r.cell_key;
      return marker;
    }
    marker.hexId = r.origin_hex;
    if (!r.plan || !clock) {
      const from = r.origin_hex.split("/").at(-1)!;
      marker.transit = {
        local: false,
        from,
        to: from,
        fraction: 0,
        state: "travelling",
      };
      return marker;
    }
    const plan: WalkPlan = JSON.parse(r.plan);
    if (plan.voyage) marker.travelMode = "Sail";
    const progress = travelProgress(
      plan.legs,
      effort(clock.calendar, r, clock.asOf, plan) / dayEffort,
    );
    const { part, from, to, fraction, near, local } = waypoint(
      plan.path,
      progress,
    );
    if (local) marker.cellKey = near;
    else {
      marker.hexId = r.hex_id.slice(0, r.hex_id.lastIndexOf("/") + 1) + near;
      // A scheduled departure has a known starting subhex until the first
      // movement. Do not guess a local cell between regional waypoints.
      if (part === 0 && r.origin_hex === marker.hexId && r.origin_cell)
        marker.cellKey = r.origin_cell;
    }
    const moving =
      r.state === "walking" &&
      clock.asOf >= r.anchor_ms &&
      (r.arrival_ms == null || clock.asOf < r.arrival_ms);
    marker.transit = {
      local,
      from,
      to,
      fraction,
      state:
        r.state === "paused"
          ? "paused"
          : plan.voyage
            ? "sailing"
            : moving
              ? "walking"
              : "travelling",
    };
    return marker;
  });
}
