import { type SharedHex, localPosition } from "../shared/geography";
import {
  travelProgress,
  dayEffort,
  nextSunset,
  type Leg,
} from "../shared/travelTime";
import {
  type TravelRequest,
  type TravelPreview,
} from "../shared/upcomingDates";
import { clearedFor, type Passage } from "../shared/water";
import {
  localWalk,
  regionalWalk,
  nearSettlement,
  traceWalk,
} from "../shared/walkPlanner";
import { regionTerrain } from "../shared/travelMap";
import { neighboring } from "../shared/routes";
import { maxWaypoints } from "../shared/routePlan";
import type { WorldCalendar } from "../shared/worldClock";
import type { SessionAccess } from "./permissions";
import type { Row } from "./ruleContext";
import { commandHash } from "./game";
import { ApiError } from "./errors";
import { readWorldCalendar } from "./worldCalendar";
import { effort, nextWatch, type Stored } from "./travelWatch";
import { walkingTogether } from "./walks";
import { companion } from "./march";
import { partyState, pinParty } from "./parties";
import { publicAtlas } from "./geography";
import { entryCells, knownGround, type WalkPlan } from "./routePlan";

const changed = () =>
  new ApiError(
    409,
    "Travel has changed or a check is due. Reopen the trip in Upcoming dates.",
  );
const invalid = () =>
  new ApiError(
    400,
    "Choose a reachable destination and valid waypoints on the same map.",
  );

// Keep the actual vessel, its passengers, booked seats and rolled weather.
// Ports along a diversion must already have a navigable connection.
async function waterLegs(
  access: SessionAccess,
  points: SharedHex[],
  voyage: NonNullable<WalkPlan["voyage"]>,
) {
  const legs: Leg[] = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i];
    const rows = await access.db
      .prepare(
        `SELECT id,revision,details FROM geo_water_routes
      WHERE (origin=?1 AND destination=?2) OR (origin=?2 AND destination=?1) ORDER BY id`,
      )
      .bind(a.hexId, b.hexId)
      .all<Row>();
    const selected = rows.results.find((row) => {
      const p: Passage = JSON.parse(row.details);
      return p.open && clearedFor(p).includes(voyage.vessel);
    });
    if (!selected)
      throw new ApiError(
        400,
        "Choose connected ports open to this vessel. There is no usable passage between " +
          a.code +
          " and " +
          b.code +
          ".",
      );
    access.requireCurrent(
      "EXISTS(SELECT 1 FROM geo_water_routes WHERE id=? AND revision=?)",
      selected.id,
      selected.revision,
    );
    const p: Passage = JSON.parse(selected.details);
    legs.push(
      ...[0, 1].map(() => ({ miles: p.miles / 2, milesPerDay: voyage.speed })),
    );
  }
  return legs;
}

async function redirect(
  access: SessionAccess,
  original: WalkPlan,
  first: Stored,
  route: NonNullable<TravelRequest["route"]>,
  calendar: WorldCalendar,
  now: number,
  elapsed: number,
) {
  if (
    !route ||
    !Array.isArray(route.via) ||
    route.via.length > maxWaypoints ||
    typeof route.prefer !== "boolean"
  )
    throw invalid();
  const { hexes } = await publicAtlas(access.db);
  const byCode = new Map(hexes.map((h) => [h.code, h]));
  const local = original.path[0].includes(".");
  const prefix = Math.min(
    original.path.length - 2,
    Math.floor(
      travelProgress(original.legs, elapsed / dayEffort).completed / 2,
    ),
  );
  const start = original.path[prefix];
  const points = [start, ...route.via, route.destination];
  if (
    points.some(
      (v) =>
        typeof v !== "string" || (local ? !localPosition(v) : !byCode.has(v)),
    ) ||
    new Set(points).size !== points.length
  )
    throw invalid();
  const plan = { ...original };
  let tail: string[], legs: Leg[];
  const end = byCode.get(route.destination);
  if (original.voyage) {
    if (!end?.siteId) throw invalid();
    tail = points;
    legs = await waterLegs(
      access,
      points.map((p) => byCode.get(p)!),
      original.voyage,
    );
  } else {
    const here = hexes.find((h) => h.hexId === original.destination.hexId);
    if (!here) throw invalid();
    const ground = local
      ? await knownGround(access, here.hexId, first.departure - 1)
      : undefined;
    // Older departures predate pace snapshots. Their arrival is still set explicitly by the DM.
    const pace = original.pace ?? {
      travelers: original.transport
        ? [{ mode: "Wagon" as const, load: 0 }]
        : [{ mode: "Foot" as const, inches: 12 }],
      count: 1,
    };
    const graph = ground
      ? localWalk(here, ground, pace.travelers, pace.count)
      : regionalWalk(hexes, pace.travelers, pace.count);
    if (points.some((p) => !graph.has(p))) throw invalid();
    const trace = traceWalk(
      graph,
      points,
      calendar,
      now,
      (key) => nearSettlement(ground ? here : byCode.get(key)!, hexes),
      route.prefer,
    );
    if (!trace) throw invalid();
    tail = trace.walk.path;
    legs = trace.legs;
    plan.roads = [
      ...original.roads.filter((i) => i < prefix),
      ...trace.walk.roads.map((i) => i + prefix),
    ];
    plan.near = [...original.near.slice(0, prefix), ...trace.near];
    plan.inns = [...original.inns.slice(0, prefix), ...trace.inns];
    plan.surroundings = [
      ...(original.surroundings?.slice(0, prefix) ??
        original.path
          .slice(0, prefix)
          .map(() => ({ terrain: "Plain", settled: false }))),
      ...tail.map((key) => {
        const h = ground ? here : byCode.get(key)!;
        return {
          terrain: ground?.cells[key]?.terrain ?? regionTerrain(h) ?? "Plain",
          settled: !!h.siteId,
        };
      }),
    ];
  }
  plan.path = [...original.path.slice(0, prefix), ...tail];
  plan.legs = [...original.legs.slice(0, prefix * 2), ...legs];
  if (local) {
    plan.destination = {
      hexId: original.destination.hexId,
      cellKey: route.destination,
    };
    plan.label = "Subhex " + route.destination;
  } else if (end?.siteId) {
    plan.destination = { hexId: end.hexId, siteId: end.siteId };
    plan.label = end.caption + " (" + end.code + ")";
  } else {
    if (!end) throw invalid();
    const side = neighboring(end, byCode.get(tail.at(-2)!)!);
    if (!side) throw invalid();
    plan.destination = { hexId: end.hexId, cellKey: entryCells[side] };
    plan.label = end.code + " · " + side + " edge " + plan.destination.cellKey;
  }
  if (route.destination !== original.path.at(-1)) {
    delete plan.waiting;
    delete plan.remaining;
  }
  // Retain all completed steps and the fraction already covered on this step.
  const base = travelProgress(original.legs.slice(0, prefix * 2)).days;
  const oldStep = original.legs.slice(prefix * 2, prefix * 2 + 2);
  const fraction =
    travelProgress(oldStep, Math.max(0, elapsed / dayEffort - base)).covered /
    travelProgress(oldStep).miles;
  const step = legs.slice(0, 2);
  const used =
    (step[0].miles * Math.min(1, 2 * fraction)) / step[0].milesPerDay +
    (step[1].miles * Math.max(0, 2 * fraction - 1)) / step[1].milesPerDay;
  return { plan, elapsed: Math.round((base + used) * dayEffort) };
}

export async function overseeTravel(access: SessionAccess, input: Row) {
  const {
    db,
    player,
    target: { id },
  } = access;
  if (player.role !== "dm") throw new ApiError(403, "DM only.");
  const saving = access.action === "dates.travel";
  const { crew, arrival, route } = input as TravelRequest;
  const cmd = input.commandId;
  if (
    !Array.isArray(crew) ||
    !crew.length ||
    !Number.isSafeInteger(arrival) ||
    arrival > 253402214399999 ||
    (saving && (typeof cmd !== "string" || !cmd.trim() || cmd.length > 120))
  )
    throw invalid();
  const hash = saving ? await commandHash(input) : "";
  async function replay() {
    const row = await db
      .prepare(
        "SELECT action,payload_hash,response FROM command_receipts WHERE actor_id=? AND mutation_id=?",
      )
      .bind(player.id, cmd)
      .first<Row>();
    if (!row) return;
    if (row.action !== access.action || row.payload_hash !== hash)
      throw changed();
    return JSON.parse(row.response);
  }
  if (saving) {
    const done = await replay();
    if (done) return done;
  }
  const resume = input.resume === true;
  const first = await db
    .prepare(
      "SELECT w.*,v.next_ms watch_ms FROM geo_walks w JOIN geo_travel_reservations t USING(character_id,departure) LEFT JOIN travel_watch v USING(character_id,departure) WHERE w.character_id=? AND w.state=?",
    )
    .bind(id, resume ? "paused" : "walking")
    .first<Stored & { watch_ms: number | null }>();
  if (!first) throw changed();
  pinParty(access, await partyState(db, id));
  const group = await walkingTogether(db, first);
  if (
    group.length !== crew.length ||
    group.some(
      (r) =>
        !crew.some(
          (m) =>
            m?.characterId === r.character_id &&
            m.departure === r.departure &&
            m.revision === r.revision,
        ),
    )
  )
    throw changed();
  const { calendar, asOf: now } = await readWorldCalendar(db);
  if (
    !resume &&
    (first.next_ms! <= now ||
      first.arrival_ms! <= now ||
      (first.watch_ms !== null && first.watch_ms <= now))
  )
    throw changed();
  const checks: D1PreparedStatement[] = [];
  if (resume) {
    for (const r of group) {
      const member = await db
        .prepare(
          "SELECT character_id id,name,player_id FROM notice_owners WHERE character_id=?",
        )
        .bind(r.character_id)
        .first<{ id: string; name: string; player_id: string }>();
      if (!member) throw changed();
      await companion(access, member, checks);
    }
  }
  const anchor = Math.max(first.anchor_ms, now);
  if (arrival <= anchor)
    throw new ApiError(
      400,
      "Choose an arrival after the departure and the current time.",
    );
  const original: WalkPlan = JSON.parse(first.plan);
  const earned = effort(calendar, first, now, original);
  const { plan, elapsed } =
    route === undefined
      ? { plan: original, elapsed: earned }
      : await redirect(access, original, first, route, calendar, now, earned);
  if (arrival === first.arrival_ms && original.path.join() === plan.path.join())
    throw new ApiError(400, "Change the route, destination or arrival first.");
  plan.adjustedUntil = arrival;
  const signature = await commandHash({ id, crew, arrival, plan, resume });
  const result: TravelPreview & { ok: true } = {
    ok: true,
    signature,
    arrival,
    destination: plan.label,
    path: plan.path,
    waiting: !!plan.waiting,
  };
  if (!saving) return result;
  if (signature !== input.signature) throw changed();
  const batch = [
    ...checks,
    db
      .prepare(
        "INSERT INTO command_receipts(actor_id,mutation_id,action,character_id,payload_hash,response,created_at) VALUES(?,?,?,?,?,?,?)",
      )
      .bind(
        player.id,
        cmd,
        access.action,
        id,
        hash,
        JSON.stringify(result),
        new Date(now).toISOString(),
      ),
  ];
  if (plan.destination.cellKey)
    batch.push(
      db
        .prepare(
          "INSERT INTO geo_local_maps(hex_id) VALUES(?) ON CONFLICT(hex_id) DO NOTHING",
        )
        .bind(plan.destination.hexId),
    );
  for (const r of group) {
    const prior: WalkPlan = JSON.parse(r.plan);
    if (
      prior.path.join() !== original.path.join() ||
      r.anchor_ms !== first.anchor_ms ||
      r.elapsed_ms !== first.elapsed_ms
    )
      throw changed();
    const revised = {
      ...plan,
      remaining: plan.waiting ? prior.remaining : undefined,
    };
    batch.push(
      db
        .prepare(
          `INSERT INTO geo_travel_edits(character_id,departure,revision,actor_id,command_id,
      previous_plan,previous_ms,plan,arrival_ms,anchor_ms,elapsed_ms,next_ms,watch_ms,saved_ms) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        )
        .bind(
          r.character_id,
          r.departure,
          r.revision + 1,
          player.id,
          cmd,
          r.plan,
          r.arrival_ms ?? 0,
          JSON.stringify(revised),
          arrival,
          anchor,
          elapsed,
          plan.voyage
            ? arrival
            : Math.min(arrival, nextSunset(calendar, anchor)),
          nextWatch(calendar, anchor, arrival),
          now,
        ),
    );
  }
  try {
    await access.batch(batch);
  } catch (e) {
    const done = await replay();
    if (done) return done;
    if (/constraint|revision/i.test(String(e))) throw changed();
    throw e;
  }
  return result;
}
