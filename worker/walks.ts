import { waypoint } from "./mapPositions";
import type { WalkStatus } from "../shared/journey";
import { overnight } from "./travelMeals";
import { hunger } from "../shared/hospitality";
import { parkAtDeparture } from "./parking";
import type { WorldCalendar } from "../shared/worldClock";
import {
  arrivalTime,
  dayEffort,
  marchingStart,
  nextSunset,
  travelProgress,
} from "../shared/travelTime";
import { validPlace, type LocationRecord } from "../shared/presence";
import { mapAdventureGuard } from "./availability";
import { ApiError } from "./errors";
import { commandHash } from "./game";
import type { SessionAccess } from "./permissions";
import { planWalk, type Verified, type WalkPlan } from "./routePlan";
import type { Row } from "./ruleContext";
import { readWorldCalendar } from "./worldCalendar";
import { walkingProfile } from "./travel";
import { companion } from "./march";
import { partyState, pinParty, guard, notice } from "./parties";
import { conveyance } from "./conveyance";
import { boardVoyage, passagePayments, travelApprovers } from "./voyage";

import {
  checkTravel,
  encounterDeadlines,
  die,
  effort,
  nextWatch,
  type Stored,
} from "./travelWatch";
const stale = () =>
  new ApiError(
    409,
    "This journey changed. Refresh World and check the route again.",
  );
const forTrip = "character_id=? AND departure=?";
function loadWalk(db: D1Database, id: string, departure: number) {
  return db
    .prepare(
      "SELECT * FROM geo_walks WHERE " +
        forTrip +
        " AND state<>'replaced' AND NOT EXISTS(SELECT 1 FROM geo_walk_ends s WHERE s.character_id=geo_walks.character_id AND s.departure=geo_walks.departure)",
    )
    .bind(id, departure)
    .first<Stored>();
}

export async function currentWalk(
  access: SessionAccess,
  version: number,
  travelling: boolean,
): Promise<WalkStatus | undefined> {
  const {
    db,
    target: { id },
  } = access;
  const dep = travelling ? version : version - 1;
  if (dep < 2) return;
  const r = await loadWalk(db, id, dep);
  if (!r || (r.state === "arrived") === travelling) return;
  access.requireCurrent(
    "EXISTS(SELECT 1 FROM geo_walks WHERE " + forTrip + " AND revision=?)",
    id,
    dep,
    r.revision,
  );
  const plan: WalkPlan = JSON.parse(r.plan);
  const [{ calendar, asOf }, nights, contact] = await Promise.all([
    readWorldCalendar(db),
    db
      .prepare(
        "SELECT night_ms night,location,lodging,CASE WHEN a.state='helped' THEN 'shared' WHEN a.state IN ('open','asked') THEN 'pending' ELSE h.kind END meal,h.paid_cp cost,CASE WHEN s.state='helped' THEN 'shared' WHEN s.state IN ('open','asked') THEN 'pending' ELSE s.source END feed,s.paid_cp feedCost,count(*) OVER() total FROM geo_walk_nights LEFT JOIN hospitality_nights h USING(character_id,departure,night_ms) LEFT JOIN hospitality_needs a USING(character_id,departure,night_ms) LEFT JOIN stable_nights s USING(character_id,departure,night_ms) WHERE " +
          forTrip +
          " ORDER BY night_ms DESC LIMIT 30",
      )
      .bind(id, dep)
      .all<WalkStatus["lodging"][number] & { total: number }>(),
    db
      .prepare(
        "SELECT e.id FROM travel_party t JOIN travel_encounters e ON e.id=t.encounter JOIN notice_owners o USING(character_id,player_id) WHERE t.character_id=? AND t.departure=? AND e.state='contact' ORDER BY e.occurred_ms DESC LIMIT 1",
      )
      .bind(id, dep)
      .first<Row>(),
  ]);
  const p = travelProgress(
    plan.legs,
    effort(calendar, r, asOf, plan) / dayEffort,
  );
  return {
    state: r.state,
    voyage: plan.voyage,
    transport: plan.transport,
    revision: r.revision,
    asOf,
    started: r.anchor_ms,
    arrival: r.arrival_ms ?? undefined,
    ...(contact ? { encounter: contact.id } : {}),
    path: plan.path,
    roads: plan.roads,
    miles: p.miles,
    covered: p.covered,
    position: waypoint(plan.path, p).near,
    next: waypoint(plan.path, p).next,
    lodging: nights.results.map(
      ({ location, night, lodging, meal, cost, feed, feedCost }) => ({
        location,
        night,
        lodging,
        ...(meal ? { meal, cost } : {}),
        ...(feed ? { feed, feedCost } : {}),
      }),
    ),
    nights: nights.results[0]?.total ?? 0,
    remaining: plan.remaining,
  };
}

function startStatements(
  db: D1Database,
  id: string,
  dep: number,
  actor: string,
  hash: string,
  verified: Verified,
) {
  const { plan, calendar, now } = verified;
  const to = plan.destination,
    departure =
      plan.voyage?.departure ?? marchingStart(calendar, now).departure;
  const arrival = arrivalTime(
    calendar,
    departure,
    travelProgress(plan.legs).days,
  );
  const statements: D1PreparedStatement[] = [];
  if (to.cellKey)
    statements.push(
      db
        .prepare(
          "INSERT INTO geo_local_maps(hex_id) VALUES(?) ON CONFLICT(hex_id) DO NOTHING",
        )
        .bind(to.hexId),
    );
  statements.push(
    db
      .prepare(
        `INSERT INTO geo_movements(character_id,version,actor_id,command_id,request_hash,operation,hex_id,cell_key,site_id,saved_ms)
      VALUES(?,?,?,?,?,'depart',?,?,?,?)`,
      )
      .bind(
        id,
        dep,
        actor,
        crypto.randomUUID(),
        hash,
        to.hexId,
        to.cellKey ?? null,
        to.siteId ?? null,
        now,
      ),
    db
      .prepare(
        `INSERT INTO geo_walks(character_id,departure,plan,state,anchor_ms,elapsed_ms,arrival_ms,next_ms)
      VALUES(?,?,?,'walking',?,0,?,?)`,
      )
      .bind(
        id,
        dep,
        JSON.stringify(plan),
        departure,
        arrival,
        plan.voyage
          ? arrival
          : Math.min(arrival, nextSunset(calendar, departure)),
      ),
  );
  statements.push(
    db
      .prepare(
        "INSERT INTO travel_watch(character_id,departure,next_ms) VALUES(?,?,?)",
      )
      .bind(id, dep, nextWatch(calendar, departure, arrival)),
  );
  return statements;
}

function lock(db: D1Database, r: Stored) {
  const key = crypto.randomUUID();
  return [
    db
      .prepare(
        `INSERT INTO transaction_guards(id,valid) VALUES(?,EXISTS(SELECT 1 FROM geo_walks w
     JOIN geo_travel_reservations t USING(character_id,departure)
     WHERE w.character_id=? AND w.departure=? AND w.revision=? AND w.state=?))`,
      )
      .bind(key, r.character_id, r.departure, r.revision, r.state),
    db.prepare("DELETE FROM transaction_guards WHERE id=?").bind(key),
  ];
}

// The cursor advances with the individual nights. A competing job can commit
// only with the same reservation and revision, including after a DM override.
function dueNights(
  db: D1Database,
  r: Stored,
  plan: WalkPlan,
  c: WorldCalendar,
  now: number,
  rolls: Map<number, number>,
) {
  const nights: {
    at: number;
    place: string;
    lodging: string;
    roll: number | null;
  }[] = [];
  let next = r.next_ms!;
  while (next <= now && next < r.arrival_ms! && nights.length < 90) {
    const p = travelProgress(plan.legs, effort(c, r, next, plan) / dayEffort);
    const step = plan.legs[0].miles * 2;
    const center = Math.round(p.covered / step);
    const exact = Math.abs(center * step - p.covered) < 1e-7;
    const edge = Math.max(0, exact ? center - 1 : Math.floor(p.covered / step));
    const inn = plan.roads.includes(edge) || (exact && plan.inns[center]);
    const roll =
      !inn && plan.near[center]
        ? (rolls.get(next) ?? Math.floor(Math.random() * 100) + 1)
        : null;
    if (roll !== null) rolls.set(next, roll);
    nights.push({
      at: next,
      place: plan.path[center],
      lodging: inn || (roll !== null && roll <= 80) ? "inn" : "camp",
      roll,
    });
    next = Math.min(nextSunset(c, next), r.arrival_ms!);
  }
  const statements = nights.length
    ? [
        db
          .prepare(
            `INSERT INTO geo_walk_nights(character_id,departure,night_ms,location,lodging,roll)
    SELECT ?,?,json_extract(value,'$.at'),json_extract(value,'$.place'),json_extract(value,'$.lodging'),json_extract(value,'$.roll') FROM json_each(?)`,
          )
          .bind(r.character_id, r.departure, JSON.stringify(nights)),
      ]
    : [];
  return { next, statements, nights };
}

// Re-read the live membership of this leg. Detached PCs keep their own
// unchanged walk but no longer share controls or future overnight checks.
export async function walkingTogether(db: D1Database, r: Stored) {
  const rows = await db
    .prepare(
      `SELECT w.*,o.name,o.player_id FROM geo_party_legs a
 JOIN geo_party_members self ON self.character_id=a.character_id AND self.party_id=a.party_id
 JOIN geo_party_legs b ON b.leg_id=a.leg_id
 JOIN geo_party_members peer ON peer.character_id=b.character_id AND peer.party_id=a.party_id
 JOIN geo_walks w ON w.character_id=b.character_id AND w.departure=b.departure
 JOIN notice_owners o ON o.character_id=w.character_id
 WHERE a.character_id=? AND a.departure=? AND w.state IN ('walking','paused')`,
    )
    .bind(r.character_id, r.departure)
    .all<Stored & { player_id: string; name: string }>();
  if (!rows.results.length) return [r];
  const self = rows.results.find((w) => w.character_id === r.character_id);
  if (
    !self ||
    self.revision !== r.revision ||
    rows.results.some(
      (w) =>
        w.state !== r.state ||
        w.next_ms !== r.next_ms ||
        w.arrival_ms !== r.arrival_ms,
    )
  )
    throw stale();
  return rows.results;
}

async function advance(
  db: D1Database,
  c: WorldCalendar,
  r: Stored,
  now: number,
  rolls: Map<number, number>,
  party: string[],
) {
  const { character_id: id, departure: dep, arrival_ms: arrival } = r;
  const plan: WalkPlan = JSON.parse(r.plan);
  const { next, statements, nights } = dueNights(db, r, plan, c, now, rolls);
  const finish = next === arrival && arrival <= now;
  const batch = [...lock(db, r), ...statements];
  if (plan.overnightCp !== undefined && !plan.voyage && nights.length) {
    if (nights.length !== 1) throw stale();
    batch.push(
      ...(await overnight(
        db,
        id,
        dep,
        plan,
        nights[0],
        party,
        r.anchor_ms < nights[0].at,
      )),
    );
  }
  if (finish) {
    const elapsed = Math.round(travelProgress(plan.legs).days * dayEffort);
    batch.push(
      db
        .prepare(
          "UPDATE geo_walks SET revision=revision+1,state='arrived',elapsed_ms=?,next_ms=NULL WHERE " +
            forTrip,
        )
        .bind(elapsed, id, dep),
      db
        .prepare(
          `INSERT INTO geo_movements(character_id,version,actor_id,command_id,request_hash,operation,hex_id,cell_key,site_id,saved_ms)
        SELECT c.id,m.version+1,c.player_id,?,m.request_hash,'arrive',m.hex_id,m.cell_key,m.site_id,?
        FROM geo_effective_moves m JOIN characters c ON c.id=m.character_id WHERE m.character_id=? AND m.version=?`,
        )
        .bind(crypto.randomUUID(), arrival, id, dep),
      db
        .prepare(
          `INSERT INTO notice_events(player_id,character_id,topic,source_id,revision,ready_ms,payload)
        SELECT player_id,character_id,'travel.arrived',character_id,?,?,json_object('title',?,'text',name||?)
        FROM notice_owners WHERE character_id=?`,
        )
        .bind(
          dep,
          arrival,
          (plan.waiting || plan.remaining ? "Stop reached · " : "Arrived · ") +
            plan.label,
          " reached " +
            plan.label +
            ". " +
            (plan.remaining
              ? "Open World to continue when ready."
              : "Open World to review the journey."),
          id,
        ),
    );
  } else
    batch.push(
      db
        .prepare(
          "UPDATE geo_walks SET revision=revision+1,next_ms=? WHERE " + forTrip,
        )
        .bind(next, id, dep),
    );
  return batch;
}

// Marching uses a nine-hour clock. The ten-hour rules express a lost
// movement fraction, so one mandatory rest hour costs 1/10 of a march.
async function recoverMeals(
  db: D1Database,
  c: WorldCalendar,
  now: number,
  only?: string[],
) {
  const due = await db
    .prepare(
      `SELECT * FROM stable_requests WHERE state IN ('open','asked') AND deadline<=? AND (? IS NULL OR character_id IN (SELECT value FROM json_each(?))) ORDER BY deadline,id LIMIT 48`,
    )
    .bind(now, only ? 1 : null, JSON.stringify(only ?? []))
    .all<Row>();
  for (const n of due.results) {
    const w = await db
      .prepare(
        "SELECT * FROM geo_walks WHERE character_id=? AND state='walking'",
      )
      .bind(n.character_id)
      .first<Stored>();
    const table = n.mount ? "stable_nights" : "hospitality_needs";
    const previous = n.mount
      ? await db
          .prepare(
            "SELECT tenths FROM stable_nights WHERE character_id=? AND mount=? AND night_ms<? AND night_ms>=? ORDER BY night_ms DESC LIMIT 1",
          )
          .bind(n.character_id, n.mount, n.night_ms, n.night_ms - 26 * 3600000)
          .first<Row>()
      : await db
          .prepare(
            `SELECT a.tenths FROM geo_walk_nights p LEFT JOIN hospitality_needs a USING(character_id,departure,night_ms)
      WHERE p.character_id=? AND p.night_ms<? AND p.night_ms>=? ORDER BY p.night_ms DESC LIMIT 1`,
          )
          .bind(n.character_id, n.night_ms, n.night_ms - 26 * 3600000)
          .first<Row>();
    const { hours, tenths } = hunger(previous?.tenths ?? 0, !!n.marched);
    const batch = [
      ...guard(
        db,
        "SELECT state IN ('open','asked') FROM " + table + " WHERE id=?",
        Math.abs(n.id),
      ),
      db
        .prepare("UPDATE " + table + " SET state='rest',tenths=? WHERE id=?")
        .bind(tenths, Math.abs(n.id)),
    ];
    const start = marchingStart(c, n.deadline).departure;
    const together = w ? await walkingTogether(db, w) : [];
    const prior = await db
      .prepare("SELECT * FROM hospitality_fatigue WHERE character_id=?")
      .bind(n.character_id)
      .first<Row>();
    const base =
      prior && prior.due === n.deadline
        ? prior.base_ms
        : Math.max(start, prior?.until_ms ?? 0);
    const until = arrivalTime(c, base, hours / 10);
    if (!prior || prior.until_ms < until) {
      for (const id of together.length
        ? together.map((x) => x.character_id)
        : [n.character_id]) {
        batch.push(
          db
            .prepare(
              "INSERT INTO hospitality_fatigue(character_id,due,base_ms,until_ms) VALUES(?,?,?,?) ON CONFLICT(character_id) DO UPDATE SET until_ms=excluded.until_ms,due=excluded.due,base_ms=excluded.base_ms WHERE until_ms<excluded.until_ms",
            )
            .bind(id, n.deadline, base, until),
        );
      }
      for (const member of together) {
        const plan: WalkPlan = JSON.parse(member.plan);
        if (
          plan.voyage ||
          member.arrival_ms! <= start ||
          member.anchor_ms >= until ||
          plan.adjustedUntil === member.arrival_ms
        )
          continue;
        const elapsed = effort(c, member, start, plan);
        const arrival = arrivalTime(
          c,
          until,
          travelProgress(plan.legs).days - elapsed / dayEffort,
        );
        batch.push(
          ...lock(db, member),
          db
            .prepare(
              "UPDATE geo_walks SET revision=revision+1,anchor_ms=?,elapsed_ms=?,arrival_ms=?,next_ms=min(?,?) WHERE " +
                forTrip,
            )
            .bind(
              until,
              elapsed,
              arrival,
              member.next_ms === member.arrival_ms
                ? nextSunset(c, n.deadline)
                : member.next_ms,
              arrival,
              member.character_id,
              member.departure,
            ),
        );
      }
    }
    batch.push(
      notice(
        db,
        n.character_id,
        n.mount
          ? "Unfed mount · mandatory rest"
          : "Missed meal · mandatory rest",
        (n.mount
          ? n.animal + " · exhaustion reached "
          : "Exhaustion from missed meals reached ") +
          tenths * 10 +
          "%. Mandatory rest costs another " +
          hours * 10 +
          "% of a marching day.",
      ),
    );
    await db.batch(batch);
  }
}

// A watch can precede the next overnight or arrival. Read the two deadline
// indexes independently and join plans only for the next page. A failed
// page leaves a rotation point so unrelated PCs can still return.
const travelPage = 24;
export async function advanceWalks(db: D1Database, now: number, roll = die) {
  await encounterDeadlines(db, now);
  const due = await db
    .prepare(
      `WITH deadlines AS (
      SELECT character_id,departure,next_ms FROM geo_walks WHERE next_ms<=?1
      UNION ALL
      SELECT character_id,departure,next_ms FROM travel_watch WHERE next_ms<=?1
    ), pending AS (
      SELECT character_id,departure,min(next_ms) due_ms FROM deadlines GROUP BY character_id,departure
    ), page AS (
      SELECT d.*,s.value cursor FROM pending d
      JOIN characters c ON c.id=d.character_id AND c.active=1
      JOIN players p ON p.id=c.player_id AND p.active=1 AND p.role='player'
      LEFT JOIN settings s ON s.key='jobs.travel.cursor'
      ORDER BY (d.due_ms,d.character_id)<=(json_extract(s.value,'$[0]'),json_extract(s.value,'$[1]')),
         d.due_ms,d.character_id LIMIT ${travelPage}
    )
    SELECT w.*,p.due_ms,p.cursor FROM page p CROSS JOIN geo_walks w
    WHERE w.character_id=p.character_id AND w.departure=p.departure AND w.state='walking'`,
    )
    .bind(now)
    .all<Stored & { due_ms: number; cursor: string | null }>();
  if (
    !due.results.length &&
    !(await db
      .prepare(
        "SELECT 1 FROM stable_requests WHERE state IN ('open','asked') AND deadline<=? LIMIT 1",
      )
      .bind(now)
      .first())
  )
    return 0;
  const { calendar } = await readWorldCalendar(db);
  let failures = 0;
  const handled = new Set<string>();
  for (const r of due.results) {
    if (handled.size >= travelPage) break;
    if (handled.has(r.character_id)) continue;
    try {
      let current: Stored | null = r;
      for (let page = 0; current && page < 12; page++) {
        const group = await walkingTogether(db, current);
        const party = group.map((w) => w.character_id);
        const plan: WalkPlan = JSON.parse(current.plan);
        const stop =
          plan.overnightCp === undefined
            ? now
            : Math.min(now, current.next_ms!);
        const rolls = new Map<number, number>();
        const lodging = dueNights(db, current, plan, calendar, stop, rolls);
        const { through, statements } = await checkTravel(
          db,
          calendar,
          group,
          now,
          Math.min(
            stop,
            lodging.next < current.arrival_ms! ? lodging.next - 1 : stop,
          ),
          lodging.nights,
          roll,
        );
        await db.batch([
          ...statements,
          ...(
            await Promise.all(
              group.map((w) => advance(db, calendar, w, through, rolls, party)),
            )
          ).flat(),
        ]);
        for (const w of group) handled.add(w.character_id);
        if (plan.overnightCp !== undefined)
          await recoverMeals(db, calendar, through, party);
        if (
          through >= now ||
          through >= current.arrival_ms! ||
          !lodging.nights.length
        )
          break;
        current = await loadWalk(db, r.character_id, r.departure);
      }
    } catch {
      const fresh = await loadWalk(db, r.character_id, r.departure);
      if (
        fresh?.state === "walking" &&
        (fresh.revision === r.revision || fresh.next_ms! <= now)
      )
        failures++;
    }
  }
  if (!failures) await recoverMeals(db, calendar, now);
  if (failures && due.results.length === travelPage) {
    const last = due.results[due.results.length - 1];
    await db
      .prepare(
        "INSERT INTO settings(key,value) VALUES('jobs.travel.cursor',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      )
      .bind(JSON.stringify([last.due_ms, last.character_id]))
      .run();
  } else if (due.results[0].cursor) {
    await db
      .prepare(
        "DELETE FROM settings WHERE key='jobs.travel.cursor' AND value=?",
      )
      .bind(due.results[0].cursor)
      .run();
  }
  return failures;
}

export async function walkAction(
  access: SessionAccess,
  input: Row,
  location: () => Promise<LocationRecord>,
  known: () => Promise<void>,
) {
  const {
    db,
    player,
    target: { id },
  } = access;
  const { operation, expectedVersion: v, commandId: cmd } = input;
  if (
    !["start", "pause", "resume", "end", "propose"].includes(operation) ||
    cmd.length > 120 ||
    !v ||
    v >= Number.MAX_SAFE_INTEGER - 1
  )
    throw new ApiError(400, "Choose a walk from the current location.");
  const hash = await commandHash(input);
  const result = { ok: true, characterId: id };
  async function replay() {
    const row = await db
      .prepare(
        "SELECT action,payload_hash FROM command_receipts WHERE actor_id=? AND mutation_id=?",
      )
      .bind(player.id, cmd)
      .first<Row>();
    if (!row) return false;
    if (row.action !== access.action || row.payload_hash !== hash)
      throw stale();
    return true;
  }
  if (await replay()) return result;
  const batch = [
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
        new Date().toISOString(),
      ),
  ];
  if (operation !== "pause") {
    const guard = crypto.randomUUID();
    batch.push(
      await mapAdventureGuard(access, guard),
      db.prepare("DELETE FROM transaction_guards WHERE id=?").bind(guard),
    );
  }
  if (operation === "start" || operation === "propose") {
    if (
      !validPlace(input.target) ||
      typeof input.prefer !== "boolean" ||
      typeof input.signature !== "string"
    )
      throw new ApiError(400, "Preview this route first.");
    const current = await location();
    if (!current.current || current.version !== v) throw stale();
    await known();
    let verified: Verified | undefined;
    const preview = await planWalk(
      access,
      current.current,
      v,
      current.blockers,
      input.target,
      input.via,
      input.wait,
      input.knownSite,
      input.boarding,
      (preferred, value) => {
        if (input.prefer === preferred) verified = value;
      },
    );
    if (preview.issue) throw new ApiError(409, preview.issue);
    const selected = input.prefer ? preview.kingsroad : preview.fastest;
    if (!verified || !selected || selected.signature !== input.signature)
      throw stale();
    const { group } = verified;
    const legId = crypto.randomUUID();
    batch.push(...group.checks);
    const others = travelApprovers(group, id, verified.ticket);
    const fare = verified.ticket?.offer.fare;
    if (operation === "propose") {
      if (!others.length || !group.partyId) throw stale();
      batch.push(
        db
          .prepare(
            "DELETE FROM geo_transport_requests WHERE leader=? AND signature<>?",
          )
          .bind(id, selected.signature),
      );
      for (const d of others) {
        const old = await db
          .prepare(
            "SELECT signature FROM geo_transport_requests WHERE character_id=?",
          )
          .bind(d.pc)
          .first<{ signature: string }>();
        if (old?.signature === selected.signature) continue;
        batch.push(
          db
            .prepare(
              `INSERT INTO geo_transport_requests(character_id,leader,party_id,signature,route) VALUES(?,?,?,?,?)
        ON CONFLICT(character_id) DO UPDATE SET leader=excluded.leader,party_id=excluded.party_id,signature=excluded.signature,route=excluded.route,approved=0`,
            )
            .bind(
              d.pc,
              id,
              group.partyId,
              input.signature,
              JSON.stringify({
                path: verified.plan.path,
                ...(fare && {
                  passage: {
                    boarding: {
                      route: verified.ticket!.offer.route,
                      passengers: fare.passengers.map(
                        ({ token, berth, shareSp }) => ({
                          token,
                          berth,
                          shareSp,
                        }),
                      ),
                    },
                    departure: verified.ticket!.slot,
                    totalSp: fare.totalSp,
                    shareSp: d.shareSp,
                    berth: d.berth,
                    wagon: d.wagon,
                  },
                }),
                label:
                  (verified.ticket
                    ? "By water · " + verified.ticket.offer.name + " → "
                    : "") + verified.plan.label,
              }),
            ),
          notice(
            db,
            d.pc,
            d.shareSp ? "Passage fare requested" : "Wagon travel requested",
            d.shareSp
              ? "Review your " +
                  d.shareSp +
                  " sp share for " +
                  verified.plan.label +
                  (d.wagon ? " and your wagon" : "") +
                  " in World → Water travel. You pay only at boarding."
              : "Review the route to " +
                  verified.plan.label +
                  " in World → Mounts & wagons. Only you can approve your wagon.",
          ),
        );
      }
    } else {
      for (const d of others) {
        if (selected.drivers?.some((r) => r.state !== "approved"))
          throw new ApiError(
            409,
            fare
              ? "Each paying companion and wagon owner must approve this sailing first."
              : "Each wagon owner must approve this route first.",
          );
        batch.push(
          ...guard(
            db,
            "EXISTS(SELECT 1 FROM geo_transport_requests WHERE character_id=? AND leader=? AND party_id=? AND signature=? AND approved=1)",
            d.pc,
            id,
            group.partyId,
            input.signature,
          ),
        );
      }
      if (fare)
        batch.push(
          ...(await passagePayments(
            db,
            group,
            verified.ticket!,
            legId,
            hash,
            verified.plan.label,
          )),
        );
      if (group.partyId)
        batch.push(
          db
            .prepare("DELETE FROM geo_transport_requests WHERE party_id=?")
            .bind(group.partyId),
        );
      const sailing = verified.ticket
        ? boardVoyage(
            db,
            id,
            v + 1,
            verified.plan,
            verified.ticket,
            verified.calendar,
          )
        : [];
      if (verified.ticket?.path) batch.push(...sailing.splice(0));
      for (const m of group.people) {
        const dep = m.version! + 1;
        const plan =
          m.id === id
            ? verified.plan
            : { ...verified.plan, remaining: undefined };
        // Each owner has already opted into leader-directed travel. Preserve
        // the original order's actor in the immutable shared leg history.
        batch.push(
          parkAtDeparture(db, m.id),
          ...startStatements(
            db,
            m.id,
            dep,
            m.id === id ? player.id : m.player_id,
            hash,
            { ...verified, plan },
          ),
        );
        if (group.partyId || m.data)
          batch.push(
            db
              .prepare(
                `INSERT INTO geo_party_legs(character_id,departure,leg_id,party_id,leader,actor_id,data) VALUES(?,?,?,?,?,?,?)`,
              )
              .bind(
                m.id,
                dep,
                legId,
                group.partyId,
                id,
                player.id,
                m.data ?? '{"allocations":[]}',
              ),
          );
        const driver = group.drivers.find((d) => d.pc === m.id);
        if (driver)
          batch.push(
            db
              .prepare(
                "UPDATE geo_transport_wagons SET visit=?,revision=revision+1 WHERE id=?",
              )
              .bind(dep, driver.wagon),
            db
              .prepare(
                "INSERT INTO geo_transport_history(wagon,actor,character_id,operation,command_id,details,saved_ms) VALUES(?,?,?,'depart',?,?,?)",
              )
              .bind(
                driver.wagon,
                player.id,
                m.id,
                cmd,
                JSON.stringify({
                  detail: "Departed for " + plan.label,
                  signature: input.signature,
                  departure: dep,
                }),
                verified.now,
              ),
          );
      }
      batch.push(...sailing);
    }
  } else {
    const first = await loadWalk(db, id, v);
    const ending = operation === "end";
    const pause =
      operation === "pause" || (ending && first?.state === "walking");
    if (
      !first ||
      first.revision !== input.revision ||
      first.state !== (pause ? "walking" : "paused")
    )
      throw stale();
    if ((JSON.parse(first.plan) as WalkPlan).voyage)
      throw new ApiError(
        409,
        "A vessel continues to its next port. Ask the DM for a correction.",
      );
    const state = await partyState(db, id);
    pinParty(access, state);
    if (state.leader && state.leader !== id)
      throw new ApiError(
        403,
        "Only the leader can change the party’s journey. Leave to finish independently.",
      );
    const { calendar, asOf } = await readWorldCalendar(db);
    const rolls = new Map<number, number>();
    const together = await walkingTogether(db, first);
    for (const r of together) {
      const traveler = r.character_id,
        dep = r.departure;
      const plan: WalkPlan = JSON.parse(r.plan);
      batch.push(...lock(db, r));
      if (ending) {
        if (
          plan.voyage ||
          (r.arrival_ms != null && r.arrival_ms <= asOf) ||
          (r.next_ms != null && r.next_ms <= asOf)
        )
          throw stale();
        const elapsed = effort(calendar, r, asOf, plan);
        const point = waypoint(
          plan.path,
          travelProgress(plan.legs, elapsed / dayEffort),
        );
        if (point.near !== input.expectedStop)
          throw new ApiError(
            409,
            "The party moved. Check the current position and confirm again.",
          );
        // Never accept coordinates from the client. Before leaving the first
        // regional hex, restore each companion's own exact starting position.
        const origin = await db
          .prepare(
            "SELECT hex_id,cell_key,site_id FROM geo_movements WHERE character_id=? AND version=?",
          )
          .bind(traveler, dep - 1)
          .first<Row>();
        if (!origin) throw stale();
        const region = point.local
          ? origin.hex_id
          : origin.hex_id.slice(0, origin.hex_id.lastIndexOf("/") + 1) +
            point.near;
        const home =
          !point.local && point.part < 0.5 && origin.hex_id === region;
        const cell = home ? origin.cell_key : point.local ? point.near : null;
        const site = home ? origin.site_id : null;
        const owner = "player_id" in r ? r.player_id : player.id;
        batch.push(
          ...guard(
            db,
            "NOT EXISTS(SELECT 1 FROM travel_watch WHERE character_id=? AND departure=? AND next_ms<=?)",
            traveler,
            dep,
            asOf,
          ),
          db
            .prepare(
              "INSERT INTO geo_walk_ends(character_id,departure,hex_id,cell_key,site_id) VALUES(?,?,?,?,?)",
            )
            .bind(traveler, dep, region, cell, site),
          db
            .prepare("UPDATE travel_watch SET next_ms=NULL WHERE " + forTrip)
            .bind(traveler, dep),
          db
            .prepare(
              "UPDATE geo_walks SET state='arrived',revision=revision+1,elapsed_ms=?,arrival_ms=?,next_ms=NULL WHERE " +
                forTrip,
            )
            .bind(elapsed, asOf, traveler, dep),
          db
            .prepare(
              "INSERT INTO geo_movements(character_id,version,actor_id,command_id,request_hash,operation,hex_id,cell_key,site_id,saved_ms) VALUES(?,?,?,?,?,'arrive',?,?,?,?)",
            )
            .bind(
              traveler,
              dep + 1,
              owner,
              crypto.randomUUID(),
              hash,
              region,
              cell,
              site,
              asOf,
            ),
        );
      } else if (pause) {
        const watch = await db
          .prepare("SELECT next_ms FROM travel_watch WHERE " + forTrip)
          .bind(traveler, dep)
          .first<Row>();
        if (watch?.next_ms != null && watch.next_ms <= asOf)
          throw new ApiError(
            409,
            "Travel is being updated. Refresh World before pausing.",
          );
        batch.push(
          db
            .prepare("UPDATE travel_watch SET next_ms=NULL WHERE " + forTrip)
            .bind(traveler, dep),
        );
        if (asOf >= r.arrival_ms!)
          throw new ApiError(409, "Arrival is due. Refresh World in a moment.");
        if (plan.overnightCp !== undefined && r.next_ms! <= asOf)
          throw new ApiError(
            409,
            "Tonight’s stop is being recorded. Refresh World before pausing.",
          );
        const { next, statements } = dueNights(
          db,
          r,
          plan,
          calendar,
          asOf,
          rolls,
        );
        if (next <= asOf) throw stale();
        batch.push(
          ...statements,
          db
            .prepare(
              "UPDATE geo_walks SET state='paused',revision=revision+1,elapsed_ms=?,arrival_ms=NULL,next_ms=NULL WHERE " +
                forTrip,
            )
            .bind(effort(calendar, r, asOf, plan), traveler, dep),
        );
      } else {
        if (traveler === id) {
          await conveyance(
            db,
            id,
            state.name,
            await walkingProfile(access),
            batch,
          );
        } else if ("player_id" in r && "name" in r) {
          await companion(
            access,
            {
              id: traveler,
              player_id: String(r.player_id),
              name: String(r.name),
            },
            batch,
          );
        } else throw stale();
        const ms =
          Math.round(travelProgress(plan.legs).days * dayEffort) - r.elapsed_ms;
        const { departure } = marchingStart(calendar, asOf);
        const arrival = arrivalTime(calendar, departure, ms / dayEffort);
        batch.push(
          db
            .prepare("UPDATE travel_watch SET next_ms=? WHERE " + forTrip)
            .bind(nextWatch(calendar, departure, arrival), traveler, dep),
        );
        batch.push(
          db
            .prepare(
              "UPDATE geo_walks SET state='walking',revision=revision+1,anchor_ms=?,arrival_ms=?,next_ms=? WHERE " +
                forTrip,
            )
            .bind(
              departure,
              arrival,
              Math.min(arrival, nextSunset(calendar, departure)),
              traveler,
              dep,
            ),
        );
      }
    }
  }
  try {
    await access.batch(batch);
  } catch (error) {
    if (await replay()) return result;
    if (/constraint|walk departure|Sailing changed/i.test(String(error)))
      throw stale();
    throw error;
  }
  return result;
}
