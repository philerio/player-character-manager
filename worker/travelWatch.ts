import {
  worldMoment,
  ordinalDay,
  type WorldCalendar,
} from "../shared/worldClock";
import {
  opens,
  dayEffort,
  travelTime,
  travelProgress,
} from "../shared/travelTime";
import type { WalkPlan } from "./routePlan";
import type { WalkStatus } from "../shared/journey";
import { headcount } from "./parties";
import { ApiError } from "./errors";
import type { Row } from "./ruleContext";

export type Stored = {
  character_id: string;
  departure: number;
  revision: number;
  plan: string;
  state: WalkStatus["state"];
  elapsed_ms: number;
  anchor_ms: number;
  arrival_ms: number | null;
  next_ms: number | null;
};
export function effort(
  c: WorldCalendar,
  r: Stored,
  at: number,
  plan: WalkPlan,
) {
  if (r.state === "walking" && r.arrival_ms && at > r.anchor_ms) {
    if (plan.adjustedUntil === r.arrival_ms) {
      // Stretch only the remaining progress, leaving the journey before the
      // edit and all recorded nights intact. A later resume uses normal pace.
      const total = Math.round(travelProgress(plan.legs).days * dayEffort);
      if (at >= r.arrival_ms) return total;
      const interval = travelTime(c, r.anchor_ms, r.arrival_ms);
      const fraction = interval
        ? travelTime(c, r.anchor_ms, at) / interval
        : (at - r.anchor_ms) / (r.arrival_ms - r.anchor_ms);
      return Math.max(
        r.elapsed_ms,
        Math.min(
          total - 1,
          r.elapsed_ms + Math.round((total - r.elapsed_ms) * fraction),
        ),
      );
    }
  }
  return (
    r.elapsed_ms +
    (r.state === "walking"
      ? Math.round(travelTime(c, r.anchor_ms, at) * dayEffort)
      : 0)
  );
}
export function die(sides: number) {
  const draw = new Uint32Array(1);
  const limit = Math.floor(4294967296 / sides) * sides;
  do {
    crypto.getRandomValues(draw);
  } while (draw[0] >= limit);
  return 1 + (draw[0] % sides);
}
const hour = 3600000;
// 04:00 is after both Eastern clock changes. No duplicated or missing watch.
const watches = [4, 10, 12, 15, 18, 22];
export function nextWatch(c: WorldCalendar, after: number, arrival: number) {
  const t = worldMoment(c, after),
    day = ordinalDay(c, t.year, t.month, t.day);
  const h = watches.find((h) => h > t.hour);
  const at = opens(c, day + (h ? 0 : 1)) + ((h ?? 4) - 8) * hour;
  return at < arrival ? at : null;
}
export function risk(
  plan: WalkPlan,
  covered: number,
  h: number,
  count: number,
  inn: boolean,
) {
  const night = h < 8 || h >= 17;
  if (night && inn && !plan.voyage) return;
  const step = plan.legs[0].miles * 2;
  const center = Math.min(plan.path.length - 1, Math.round(covered / step));
  const edge = Math.max(0, Math.ceil(covered / step) - 1);
  const here = plan.surroundings?.[center];
  const terrain = plan.voyage?.channel ?? here?.terrain ?? "Plain";
  const open = plan.voyage || terrain === "Plain" || terrain === "Fields";
  if (open && count <= 100 && ![10, 15, 22].includes(h)) return;
  const odds = plan.voyage
    ? 10
    : here?.settled
      ? 20
      : plan.roads.includes(edge)
        ? 12
        : plan.near[center]
          ? 20
          : 10;
  const place = plan.voyage
    ? plan.voyage.name + " · " + plan.path.join(" → ")
    : (plan.path[center].includes(".")
        ? plan.destination.hexId.split("/").at(-1) + " · "
        : "") + plan.path[center];
  return { odds, terrain, place };
}
// Automated decisions are independent of the original travel reservation.
// The trigger advances the chat revision and clears the deadline in this insert.
export async function encounterDeadlines(db: D1Database, now: number) {
  if (
    !(await db
      .prepare(
        "SELECT 1 WHERE EXISTS(SELECT 1 FROM travel_encounters WHERE state='waiting' AND deadline_ms<=?1) OR EXISTS(SELECT 1 FROM travel_response WHERE due_ms<=?1)",
      )
      .bind(now)
      .first())
  )
    return;
  await db
    .prepare(
      "UPDATE travel_encounters SET state='expired',decided_ms=deadline_ms WHERE state='waiting' AND deadline_ms<=?",
    )
    .bind(now)
    .run();
  await db
    .prepare(
      `INSERT INTO travel_lines(encounter,revision,speaker,assistant,kind,body,sent_ms)
 SELECT e.id,e.revision+1,'Campaign Manager',0,'message','The leader did not answer in time. The party is assumed to have fled. The DM will determine the outcome.',r.due_ms
 FROM travel_response r JOIN travel_encounters e ON e.id=r.encounter WHERE r.due_ms<=? AND e.state='contact' ORDER BY r.due_ms LIMIT 100`,
    )
    .bind(now)
    .run();
}
export async function checkTravel(
  db: D1Database,
  c: WorldCalendar,
  group: Stored[],
  now: number,
  limit: number,
  nights: { at: number; lodging: string }[],
  roll: (sides: number) => number,
) {
  const r = group[0],
    plan: WalkPlan = JSON.parse(r.plan);
  const { results } = await db
    .prepare(
      `SELECT t.*,a.data,g.leader,
 (SELECT CASE WHEN h.kind IS NULL THEN n.lodging WHEN h.kind='inn' OR (a.state='helped' AND a.gift='coins') THEN 'inn' ELSE 'camp' END
 FROM geo_walk_nights n LEFT JOIN hospitality_nights h USING(character_id,departure,night_ms)
 LEFT JOIN hospitality_needs a USING(character_id,departure,night_ms)
 WHERE n.character_id=t.character_id AND n.departure=t.departure ORDER BY night_ms DESC LIMIT 1) lodging
 FROM json_each(?) x JOIN travel_watch t ON t.character_id=json_extract(x.value,'$[0]') AND t.departure=json_extract(x.value,'$[1]')
 LEFT JOIN geo_party_legs a USING(character_id,departure)
 LEFT JOIN geo_party_members m ON m.character_id=t.character_id AND m.party_id=a.party_id LEFT JOIN geo_party_groups g ON g.id=m.party_id`,
    )
    .bind(JSON.stringify(group.map((w) => [w.character_id, w.departure])))
    .all<Row>();
  const statements: D1PreparedStatement[] = [];
  if (!results.length) return { through: limit, statements };
  const first = results[0];
  if (
    results.length !== group.length ||
    results.some((w) => w.next_ms !== first.next_ms)
  )
    throw new ApiError(409, "Refresh the travel party.");
  const leader =
    results.find((w) => w.character_id === w.leader)?.character_id ??
    first.character_id;
  let next: number | null = first.next_ms,
    through = limit,
    n = 0;
  const events: {
    members: [string, number][];
    leader: string;
    count: number;
    id: string;
    at: number;
    place: string;
    terrain: string;
    odds: number;
  }[] = [];
  while (next !== null && next <= limit) {
    if (n++ >= 360) {
      through = next - 1;
      break;
    }
    const at: number = next;
    const lodging = nights.filter((v) => v.at <= at).at(-1)?.lodging;
    const h = worldMoment(c, at).hour;
    // A traveler sleeping outside an inn can meet a patrol. Companions
    // who paid for rooms stay out of the encounter and its conversation.
    const outside =
      plan.voyage || (h >= 8 && h < 17)
        ? results
        : results.filter((p) => (lodging ?? p.lodging) !== "inn");
    const count = outside.reduce((sum, t) => sum + 1 + headcount(t.data), 0);
    const p = travelProgress(plan.legs, effort(c, r, at, plan) / dayEffort);
    const check = risk(plan, p.covered, h, count, !outside.length);
    next = nextWatch(c, at, r.arrival_ms!);
    if (!check || roll(check.odds) !== 1) continue;
    events.push({
      id: crypto.randomUUID(),
      at,
      ...check,
      count,
      leader:
        outside.find((p) => p.character_id === leader)?.character_id ??
        outside[0].character_id,
      members: outside.map((p) => [p.character_id, p.departure]),
    });
  }
  const crew = JSON.stringify(group.map((w) => [w.character_id, w.departure]));
  if (events.length) {
    const hits = JSON.stringify(events);
    statements.push(
      db
        .prepare(
          `INSERT INTO travel_encounters(id,occurred_ms,queued_ms,deadline_ms,place,terrain,odds,travelers)
 SELECT json_extract(value,'$.id'),json_extract(value,'$.at'),?,?,json_extract(value,'$.place'),json_extract(value,'$.terrain'),json_extract(value,'$.odds'),json_extract(value,'$.count') FROM json_each(?)`,
        )
        .bind(now, now + 24 * hour, hits),
      db
        .prepare(
          `INSERT INTO travel_party(encounter,character_id,departure,player_id)
 SELECT json_extract(x.value,'$.id'),o.character_id,json_extract(m.value,'$[1]'),o.player_id
 FROM json_each(?) x CROSS JOIN json_each(x.value,'$.members') m JOIN notice_owners o ON o.character_id=json_extract(m.value,'$[0]')`,
        )
        .bind(hits),
      db
        .prepare(
          `INSERT INTO travel_response(encounter,leader) SELECT json_extract(value,'$.id'),json_extract(value,'$.leader') FROM json_each(?)`,
        )
        .bind(hits),
    );
  }
  statements.push(
    db
      .prepare(
        "UPDATE travel_watch SET next_ms=? WHERE (character_id,departure) IN (SELECT json_extract(value,'$[0]'),json_extract(value,'$[1]') FROM json_each(?))",
      )
      .bind(next, crew),
  );
  return { through, statements };
}
