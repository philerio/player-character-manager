import { anchorSite, recordCourse, waterStop, liveCrew } from "./ships";
import { sailing, chart, waterCode } from "../shared/waterChart";
import type { SharedHex } from "../shared/geography";
import type { Place } from "../shared/presence";
import { waterRate } from "../shared/travelRates";
import {
  sailingTime,
  delayedStart,
  sailingRate,
  type Boarding,
  type Forecast,
  type Craft,
} from "../shared/water";
import { arrivalTime, dayNumber } from "../shared/travelTime";
import type { WorldCalendar } from "../shared/worldClock";
import type { SessionAccess } from "./permissions";
import type { March } from "./march";
import type { WalkPlan } from "./routePlan";
import { guard } from "./parties";
import { ApiError } from "./errors";
import { waterBoard } from "./water";
import {
  berthRates,
  clearedFor,
  passagePrice,
  smallCraft,
  type PassageFare,
} from "../shared/water";
import { departureDock } from "./settlement";
import { accountPosting, characterAccounts } from "./financialAccounts";
import { holdingEntry } from "./finance";
import { coinValueInCopper, purseValueInCopper } from "../shared/coins";

function blocked(message: string): never {
  throw new ApiError(409, message);
}
export type Ticket = {
  dock?: number;
  offer: Forecast;
  slot: number;
  origin: string;
  revision: number;
  boat?: string;
  boatRevision?: number;
  path?: string[];
  from?: string;
  roll?: number;
};

function ticketPrice(
  group: March,
  leader: string,
  boarding: Boarding,
  terms: Pick<PassageFare, "days" | "openSea" | "dangerous">,
): PassageFare {
  const input = boarding.passengers;
  const invalid = () =>
    new ApiError(
      400,
      "Choose accommodation and a whole silver share for each party member.",
    );
  if (
    input !== undefined &&
    (!Array.isArray(input) || input.length !== group.people.length)
  )
    throw invalid();
  const passengers = group.people.map((m) => {
    const token = m.token || "self";
    const row = input?.find((p) => p?.token === token);
    if (
      input &&
      (!row ||
        typeof row.berth !== "string" ||
        !Object.hasOwn(berthRates, row.berth) ||
        !Number.isSafeInteger(row.shareSp) ||
        row.shareSp < 0)
    )
      throw invalid();
    return {
      token,
      name: m.name,
      leader: m.id === leader,
      berth: row?.berth ?? "Deck",
      shareSp: row?.shareSp ?? 0,
    };
  });
  const counts = {
    ...terms,
    soldiers: group.count - passengers.length,
    animals: group.travelers.filter(
      (t) => t.mode !== "Foot" && t.mode !== "Wagon",
    ).length,
    wagons: group.drivers.length,
  };
  const totalSp = passagePrice(counts, passengers);
  if (!input) passengers.find((p) => p.leader)!.shareSp = totalSp;
  if (
    !Number.isSafeInteger(totalSp * coinValueInCopper.sp) ||
    totalSp <= 0 ||
    passengers.reduce((n, p) => n + p.shareSp, 0) !== totalSp
  )
    blocked(
      "Fare shares must add up to the current ticket price. Preview the sailing again.",
    );
  return { ...counts, passengers, totalSp };
}

// A companion who contributes and drives gives one explicit approval for both.
export function travelApprovers(group: March, leader: string, ticket?: Ticket) {
  return group.people.flatMap((m) => {
    const wagon = group.drivers.some((d) => d.pc === m.id);
    const payer = ticket?.offer.fare?.passengers.find(
      (p) => p.token === m.token,
    );
    const shareSp = payer?.shareSp ?? 0;
    return m.id !== leader && (wagon || shareSp)
      ? [{ pc: m.id, name: m.name, shareSp, wagon, berth: payer?.berth }]
      : [];
  });
}

export async function passagePayments(
  db: D1Database,
  group: March,
  ticket: Ticket,
  trip: string,
  hash: string,
  label: string,
) {
  const fare = ticket.offer.fare;
  const statements: D1PreparedStatement[] = [];
  if (!fare) return statements;
  for (const [index, p] of fare.passengers.entries()) {
    if (!p.shareSp) continue;
    const m = group.people[index];
    const [purse] = await characterAccounts(db, m.id, false);
    const cost = p.shareSp * coinValueInCopper.sp;
    if (!purse?.revision || purseValueInCopper(purse.balance) < cost)
      blocked(
        m.name +
          " cannot cover their share from their available purse. No fares were charged.",
      );
    const tx = holdingEntry(
      purse,
      "Water passage",
      ticket.offer.name +
        " → " +
        label +
        " · " +
        p.berth +
        " · " +
        fare.days +
        (fare.days === 1 ? " day" : " days"),
      -cost,
    );
    statements.push(
      accountPosting(
        db,
        purse,
        m.player_id,
        "passage:" + trip + ":" + index,
        hash,
        { origin: "manual", transactions: [tx] },
      ),
    );
  }
  return statements;
}

export async function prepareVoyage(
  access: SessionAccess,
  boarding: Boarding,
  group: March,
  from: Place,
  target: Place,
  start: SharedHex,
  end: SharedHex,
  calendar: WorldCalendar,
  now: number,
) {
  if (
    !boarding ||
    typeof boarding.route !== "string" ||
    (boarding.boat !== undefined &&
      (typeof boarding.boat !== "string" || boarding.passengers !== undefined))
  )
    throw new ApiError(400, "Choose a water passage.");
  const {
    db,
    target: { id },
  } = access;
  const board = await waterBoard(access);
  const boat =
    boarding.boat === undefined
      ? undefined
      : board.boats.find(
          (b) => b.id === boarding.boat && b.owner === id && !b.underway,
        );
  if (boarding.boat !== undefined && !boat)
    blocked("Choose an available vessel of your own.");
  const course = boat ? sailing(boat.port, end.hexId) : undefined;
  if (boat) {
    if (!boat.crew)
      blocked("Negotiate a crew with the dockmaster before sailing.");
    if (
      boat.port !== start.hexId &&
      !(
        waterStop(boat.port) &&
        chart.get(waterCode(boat.port))?.shores.includes(start.hexId)
      )
    )
      blocked("Board where your vessel is moored.");
    if (
      !waterStop(boat.port) &&
      start.siteId &&
      from.siteId !== start.siteId &&
      !from.cellKey
    )
      blocked("Board from the docks.");
    if (
      !course ||
      target.cellKey ||
      (!end.hexId.startsWith("waters/" + boat.id + "/") &&
        (!end.siteId || end.siteId !== target.siteId))
    )
      blocked("Choose connected coastal waters, a river, a lake or a port.");
    group.checks.push(
      ...guard(
        db,
        "EXISTS(SELECT 1 FROM geo_water_boats WHERE id=? AND revision=? AND owner=? AND departure IS NULL)",
        boat.id,
        boat.revision,
        id,
      ),
      ...guard(db, liveCrew, id, boat.crew.id),
    );
    if (waterStop(boat.port)) {
      const onboard =
        "SELECT 1 FROM geo_presence WHERE hex_id=? AND character_id NOT IN (SELECT value FROM json_each(?))";
      const args = [boat.port, JSON.stringify(group.people.map((m) => m.id))];
      if (
        await db
          .prepare(onboard)
          .bind(...args)
          .first()
      )
        blocked("Other passengers must disembark first.");
      group.checks.push(...guard(db, "NOT EXISTS(" + onboard + ")", ...args));
    }
  }
  const route =
    boat && course && boarding.route === "chart"
      ? {
          id: "chart",
          name: boat.name,
          open: true,
          revision: boat.revision,
          from: start.hexId,
          to: end.hexId,
          currentMph: 0,
          cleared: [boat.vessel],
          miles: course.miles,
          channel: course.channel,
          service: undefined,
          openSea: false,
          dangerous: false,
        }
      : board.routes.find((r) => r.id === boarding.route);
  if (
    !route?.open ||
    (route.id !== "chart" &&
      (!start.siteId ||
        from.siteId !== start.siteId ||
        !end.siteId ||
        target.siteId !== end.siteId ||
        !(
          (route.from === start.hexId && route.to === end.hexId) ||
          (route.to === start.hexId && route.from === end.hexId)
        )))
  )
    blocked(
      "Board at a settlement served by this passage. Check both ports and route availability.",
    );
  if (route.id !== "chart")
    group.checks.push(
      ...guard(
        db,
        "EXISTS(SELECT 1 FROM geo_water_routes WHERE id=? AND revision=?)",
        route.id,
        route.revision,
      ),
    );
  const craft: Craft | undefined = boat ?? route.service;
  if (!craft || !clearedFor(route).includes(craft.vessel))
    blocked("This vessel lacks clearance for the entire passage.");
  const { vessel, propulsion, capacity, mounts, wagons } = craft;
  const dock = boat
    ? undefined
    : await departureDock(
        access,
        start.hexId,
        start.siteId!,
        group.people.find((m) => m.id === id)!.version!,
      );
  if (
    !boat &&
    smallCraft(vessel) &&
    group.travelers.some((t) => t.mode !== "Foot")
  )
    blocked("Scheduled rafts and small boats cannot carry animals or wagons.");
  if (group.drivers.length && !wagons)
    blocked(
      "This vessel cannot take wagons. Change travel mode or choose another vessel.",
    );
  if (!mounts && group.travelers.some((t) => t.mode !== "Foot"))
    blocked(
      "This vessel cannot take mounts. Change travel mode or choose another vessel.",
    );
  const currentMph = route.currentMph * (start.hexId === route.from ? 1 : -1);
  const channel = route.channel;
  const rate = waterRate({
    vessel,
    propulsion,
    channel,
    navigable: true,
    currentMph,
  });
  if ("reason" in rate) blocked(rate.reason!);
  const slot = sailingTime(
    calendar,
    now,
    boat ? undefined : route.service!.hour,
  );
  const seats = boat
    ? null
    : await db
        .prepare(
          "SELECT sum(passengers) booked,max(roll) roll,max(revision) revision FROM geo_water_bookings WHERE route=? AND origin=? AND slot=? AND boat IS NULL",
        )
        .bind(route.id, start.hexId, slot)
        .first<{
          booked: number | null;
          roll: number | null;
          revision: number | null;
        }>();
  if (seats?.revision && seats.revision !== route.revision)
    blocked(
      "The next departure already has bookings under an earlier schedule. Check again after departure.",
    );
  const booked = seats?.booked ?? 0;
  if (group.count + booked > capacity)
    blocked(
      "Your group needs " +
        group.count +
        " passenger places. Only " +
        (capacity - booked) +
        " of " +
        capacity +
        " are available.",
    );
  const at = (roll: number) => {
    const { storm, speed } = sailingRate(craft, channel, currentMph, roll);
    if (speed < 0.1)
      blocked(
        "Insufficient upstream progress in light wind. Choose another vessel or propulsion.",
      );
    return {
      speed,
      arrival: arrivalTime(
        calendar,
        storm ? delayedStart(calendar, slot) : slot,
        route.miles / speed,
      ),
    };
  };
  const normal = at(50),
    estimates = [at(10), normal, at(100), at(1)].map((e) => e.arrival);
  const offer: Forecast = {
    ...(!boat
      ? {
          fare: ticketPrice(group, id, boarding, {
            days:
              dayNumber(calendar, normal.arrival) -
              dayNumber(calendar, slot) +
              1,
            openSea: channel === "Sea" && route.openSea !== false,
            dangerous: !!route.dangerous,
          }),
        }
      : {}),
    name: boat?.name ?? route.name,
    route: route.id,
    scheduled: !boat,
    channel,
    currentMph,
    vessel,
    propulsion,
    mounts,
    wagons,
    capacity,
    booked,
    aboard: group.count,
    speed: normal.speed,
    earliest: Math.min(...estimates),
    latest: Math.max(...estimates),
  };
  const ticket: Ticket = {
    dock,
    offer,
    slot,
    origin: start.hexId,
    revision: route.revision,
    boat: boat?.id,
    boatRevision: boat?.revision,
    path: boarding.route === "chart" ? course?.path : undefined,
    from: boat?.port,
    roll: seats?.roll ?? undefined,
  };
  const plan: WalkPlan = {
    path: [start.code, end.code],
    destination: target,
    label: end.caption + " (" + end.code + ")",
    roads: [],
    near: [],
    inns: [],
    legs: [0, 1].map(() => ({
      miles: route.miles / 2,
      milesPerDay: normal.speed,
    })),
  };
  return { plan, ticket, arrival: normal.arrival };
}

// Only confirmation consumes seats and rolls weather. The same immutable
// weather and departure apply to every PC and every booking on this sailing.
export function boardVoyage(
  db: D1Database,
  leader: string,
  departure: number,
  plan: WalkPlan,
  ticket: Ticket,
  calendar: WorldCalendar,
) {
  const { offer, slot, origin, revision, boat } = ticket;
  const {
    name,
    route,
    scheduled,
    channel,
    currentMph,
    vessel,
    propulsion,
    aboard,
    capacity,
  } = offer;
  const roll = ticket.roll ?? 1 + Math.floor(Math.random() * 100);
  const { speed, weather, storm } = sailingRate(
    offer,
    channel,
    currentMph,
    roll,
  );
  plan.voyage = {
    ...(offer.fare
      ? { fareSp: offer.fare.totalSp, billedDays: offer.fare.days }
      : {}),
    name,
    route,
    scheduled,
    channel,
    currentMph,
    vessel,
    propulsion,
    aboard,
    speed,
    weather,
    bookedFor: slot,
    departure: storm ? delayedStart(calendar, slot) : slot,
  };
  for (const leg of plan.legs) leg.milesPerDay = speed;
  if (boat && ticket.path && ticket.from) {
    const start = plan.voyage.departure;
    return [
      ...anchorSite(db, boat, plan.destination.hexId),
      recordCourse(db, boat, ticket.boatRevision!, {
        path: ticket.path,
        from: ticket.from,
        to: plan.destination.hexId,
        start,
        arrival: arrivalTime(
          calendar,
          start,
          plan.legs.reduce((sum, leg) => sum + leg.miles, 0) / speed,
        ),
        walk: departure,
      }),
    ];
  }
  const statements = [
    db
      .prepare(
        "INSERT INTO geo_water_bookings(leader,departure,route,revision,origin,slot,boat,passengers,capacity,roll) VALUES(?,?,?,?,?,?,?,?,?,?)",
      )
      .bind(
        leader,
        departure,
        route,
        revision,
        origin,
        slot,
        boat ?? null,
        aboard,
        capacity,
        roll,
      ),
  ];
  if (boat)
    statements.push(
      db
        .prepare(
          "UPDATE geo_water_boats SET departure=?,revision=revision+1 WHERE id=?",
        )
        .bind(departure, boat),
    );
  return statements;
}
