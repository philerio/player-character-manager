import { waterStop } from "./ships";
import { carriedRations } from "../shared/gear";
import { hospitalityRates } from "./hospitality";
import { localPosition } from "../shared/geography";
import { regionTerrain } from "../shared/travelMap";
import { appearance, defaultLayers, indexLocal } from "../shared/localMap";
import type { MapDraft } from "../shared/mapEditor";
import type { Place } from "../shared/presence";
import { maxWaypoints, type RoutePreview } from "../shared/routePlan";
import { emptyNetwork, neighboring } from "../shared/routes";
import {
  arrivalTime,
  marchingStart,
  travelProgress,
  type Leg,
} from "../shared/travelTime";
import { commandHash } from "./game";
import type { Itinerary } from "../shared/journey";
import type { WorldCalendar } from "../shared/worldClock";
import {
  localWalk,
  nearSettlement,
  traceWalk,
  regionalWalk,
} from "../shared/walkPlanner";
import { ApiError } from "./errors";
import { publicAtlas } from "./geography";
import { routeSight } from "./knowledge";
import type { SessionAccess } from "./permissions";
import { walkingProfile } from "./travel";
import { march, type March } from "./march";
import { prepareVoyage, travelApprovers, type Ticket } from "./voyage";
import { guard } from "./parties";
import type { Boarding, Voyage } from "../shared/water";

export async function knownGround(
  access: SessionAccess,
  hexId: string,
  visit: number,
) {
  const cells: MapDraft["cells"] = {},
    network = emptyNetwork();
  const sight = await routeSight(access, hexId, visit);
  for (const [key, tile] of indexLocal(sight)) {
    const { terrain, drawing, crossing, arrows } = appearance(
      tile,
      defaultLayers,
    );
    if (!terrain) continue;
    cells[key] = { terrain, drawing };
    if (crossing) network.crossings.push({ at: key, kind: crossing });
    for (const a of arrows) network.exits.push({ at: key, ...a });
  }
  return { cells, network };
}

const invalid = () =>
  new ApiError(
    400,
    "Choose a valid destination and distinct stops on the same map.",
  );
export type WalkPlan = {
  overnightCp?: number;
  goodMealCp?: number;
  stableCp?: number;
  pace?: { travelers: March["travelers"]; count: number };
  adjustedUntil?: number;
  surroundings?: { terrain: string; settled: boolean }[];
  voyage?: Voyage;
  transport?: boolean;
  path: string[];
  roads: number[];
  near: boolean[];
  inns: boolean[];
  legs: Leg[];
  destination: Place;
  label: string;
  remaining?: Itinerary;
  waiting?: boolean;
};
export type Verified = {
  ticket?: Ticket;
  plan: WalkPlan;
  calendar: WorldCalendar;
  now: number;
  group: March;
};
// Use only the public plate for an unresolved approach. Local map edits or
// undisclosed sites cannot influence this choice or be probed via a preview.
export const entryCells = {
  N: "4.0",
  NE: "7.2",
  SE: "7.6",
  S: "4.8",
  SW: "1.6",
  NW: "1.2",
};
export async function planWalk(
  access: SessionAccess,
  from: Place,
  version: number,
  blockers: string[],
  target: Place,
  via: unknown,
  wait: unknown = [],
  knownSite?: string,
  boarding?: Boarding,
  capture?: (preferred: boolean, verified: Verified) => void,
): Promise<RoutePreview & { ok: true }> {
  if (
    !Array.isArray(via) ||
    via.length > maxWaypoints ||
    via.some((v) => typeof v !== "string" || !v || v.length > 120) ||
    !Array.isArray(wait) ||
    wait.length > via.length ||
    new Set(wait).size !== wait.length ||
    wait.some((v) => !via.includes(v))
  )
    throw invalid();
  // For a paid departure the purse load is a precondition, and changes
  // inside the transaction itself. Check it at commit just as for companions.
  const boardingChecks: D1PreparedStatement[] = [];
  const [{ hexes }, profile] = await Promise.all([
    publicAtlas(access.db),
    walkingProfile(
      boarding && access.action === "world.walk"
        ? {
            db: access.db,
            target: access.target,
            player: access.player,
            action: access.action,
            requireCurrent: (sql, ...args) =>
              boardingChecks.push(...guard(access.db, sql, ...args)),
          }
        : access,
    ),
  ]);
  const { report, calendar } = profile;
  const start =
      hexes.find((h) => h.hexId === from.hexId) ??
      (boarding?.boat ? waterStop(from.hexId) : undefined),
    end =
      hexes.find((h) => h.hexId === target.hexId) ??
      (boarding?.boat ? waterStop(target.hexId) : undefined);
  if (!start || !end || (target.siteId && target.siteId !== end.siteId))
    throw invalid();
  const local = start === end;
  const { characterId, asOf, movement } = report;
  const result: RoutePreview & { ok: true } = {
    ok: true,
    characterId,
    version,
    asOf,
    scale: local ? "local" : "region",
    movement,
  };
  if (blockers.length) return { ...result, issue: blockers.join(" ") };
  let group: March;
  try {
    group = await march(access, from.hexId, version, profile);
  } catch (e) {
    if (report.issue && e instanceof ApiError && e.message === report.issue)
      return { ...result, issue: report.issue };
    throw e;
  }
  const { speed, count, travelers } = group;
  if (group.summary) {
    result.march = group.summary;
    result.movement = group.summary.modes ? "Land travel" : speed + "″";
  }
  async function driverApprovals(signature: string, ticket?: Ticket) {
    const drivers = travelApprovers(group, characterId, ticket);
    if (!drivers.length) return;
    return Promise.all(
      drivers.map(async (d) => {
        const request = await access.db
          .prepare(
            "SELECT approved FROM geo_transport_requests WHERE character_id=? AND leader=? AND party_id=? AND signature=?",
          )
          .bind(d.pc, characterId, group.partyId, signature)
          .first<{ approved: number }>();
        return {
          name: d.name,
          ...(d.shareSp ? { shareSp: d.shareSp, wagon: d.wagon } : {}),
          state: request
            ? request.approved
              ? ("approved" as const)
              : ("requested" as const)
            : ("needed" as const),
        };
      }),
    );
  }
  if (boarding !== undefined) {
    group.checks.push(...boardingChecks);
    if (local || via.length || wait.length || knownSite !== undefined)
      throw invalid();
    const { plan, ticket, arrival } = await prepareVoyage(
      access,
      boarding,
      group,
      from,
      target,
      start,
      end,
      calendar,
      asOf,
    );
    const { miles, days } = travelProgress(plan.legs);
    const signature = await commandHash({
      party: group.stamp,
      characterId,
      version,
      from,
      plan,
      route: ticket.offer.route,
      revision: ticket.revision,
      boat: ticket.boat ?? null,
      boatRevision: ticket.boatRevision ?? null,
      slot: ticket.offer.scheduled ? ticket.slot : null,
      fare: ticket.offer.fare,
      dock: ticket.dock,
    });
    capture?.(false, { plan, ticket, calendar, now: asOf, group });
    return {
      ...result,
      water: ticket.offer,
      movement: ticket.offer.vessel,
      departure: ticket.slot,
      fastest: {
        signature,
        drivers: await driverApprovals(signature, ticket),
        miles,
        days,
        arrival,
        path: plan.path,
        roads: [],
        crossings: [],
        stays: [],
      },
    };
  }
  if (local && (!from.cellKey || !target.cellKey))
    return {
      ...result,
      issue:
        "A local walk needs a confirmed starting subhex and a destination subhex.",
    };
  const byCode = new Map(hexes.map((h) => [h.code, h]));
  const points = local
    ? [from.cellKey!, ...via, target.cellKey!]
    : [start.code, ...via, end.code];
  if (
    new Set(points).size !== points.length ||
    via.some((v) => (local ? !localPosition(v) : !byCode.has(v)))
  )
    throw invalid();

  const ground = local
    ? await knownGround(access, start.hexId, version)
    : undefined;
  const graph = ground
    ? localWalk(start, ground, travelers, count)
    : regionalWalk(hexes, travelers, count);
  const near = new Map<string, boolean>();
  function nearby(key: string) {
    const hex = local ? start! : byCode.get(key)!;
    if (!near.has(hex.code)) near.set(hex.code, nearSettlement(hex, hexes));
    return near.get(hex.code)!;
  }
  const departure = marchingStart(calendar, asOf).departure;
  const { prices } = await hospitalityRates(access.db);
  const rationDays = carriedRations(profile.gear.items).reduce(
    (sum, item) => sum + item.quantity,
    0,
  );
  async function option(prefer: boolean) {
    const trace = traceWalk(graph, points, calendar, asOf, nearby, prefer);
    if (!trace) return;
    const { walk, ends } = trace;
    walk.overnightCp = prices.room + prices.poor;
    walk.goodMealCp = prices.room + prices.meal;
    if (group.summary?.modes) walk.stableCp = prices.stable;
    if (group.feed !== undefined) walk.grainDays = group.feed;
    walk.rationDays = rationDays;
    const pause = viaPoints.findIndex((v) => waiting.includes(v));
    const index = ends[pause < 0 ? ends.length - 1 : pause];
    const path = walk.path.slice(0, index + 1);
    const at = path[index];
    let destination: Place;
    let label: string;
    if (local) {
      if (group.people.some((m) => m.cell_key === at))
        throw new ApiError(
          409,
          "A companion is already at this stop. Choose a different stop or split the party first.",
        );
      destination = { hexId: from.hexId, cellKey: at };
      label = "Subhex " + at;
    } else {
      const h = byCode.get(at)!;
      if (h.siteId) {
        destination = { hexId: h.hexId, siteId: h.siteId };
        label = h.caption + " (" + at + ")";
      } else {
        const direction = neighboring(h, byCode.get(path[index - 1])!);
        if (!direction) throw invalid();
        destination = { hexId: h.hexId, cellKey: entryCells[direction] };
        label = at + " · " + direction + " edge " + destination.cellKey;
      }
    }
    const legs = trace.legs.slice(0, index * 2);
    const plan: WalkPlan = {
      overnightCp: walk.overnightCp,
      goodMealCp: walk.goodMealCp,
      stableCp: walk.stableCp,
      pace: { travelers, count },
      surroundings: path.map((key) => {
        const h = ground ? start! : byCode.get(key)!;
        return {
          terrain: ground?.cells[key]?.terrain ?? regionTerrain(h) ?? "Plain",
          settled: !!h.siteId,
        };
      }),
      ...(group.summary?.modes ? { transport: true } : {}),
      path,
      roads: walk.roads.filter((i) => i < index),
      near: trace.near.slice(0, index + 1),
      inns: trace.inns.slice(0, index + 1),
      legs,
      destination,
      label,
    };
    if (pause >= 0) {
      plan.waiting = true;
      const rest = viaPoints.slice(pause + 1);
      plan.remaining = {
        target,
        via: rest,
        wait: rest.filter((v) => waiting.includes(v)),
        prefer,
        ...(knownSite ? { knownSite } : {}),
      };
    }
    const { miles, days } = travelProgress(legs);
    walk.endpoint = {
      label,
      arrival: arrivalTime(calendar, departure, days),
      miles,
      waiting: pause >= 0,
    };
    walk.signature = await commandHash({
      party: group.stamp,
      characterId,
      version,
      from,
      target,
      plan,
      via: viaPoints,
      wait: waiting,
      knownSite: knownSite ?? null,
      prefer,
    });
    walk.drivers = await driverApprovals(walk.signature);
    capture?.(prefer, { plan, calendar, now: asOf, group });
    return walk;
  }
  const viaPoints: string[] = via,
    waiting: string[] = wait;
  const fastest = await option(false);
  if (!fastest)
    return {
      ...result,
      issue: group.drivers.length
        ? "No connected wagon route. Check the road and terrain, or leave the wagon behind."
        : local
          ? "No connected walk is known. Check the character’s terrain reports."
          : "No connected walking route. Check for open water or an unreachable stop.",
    };
  result.fastest = fastest;
  result.departure = departure;
  if (!local) {
    const preferred = await option(true);
    if (preferred && preferred.path.join("/") !== fastest.path.join("/"))
      result.kingsroad = preferred;
    if (target.cellKey)
      result.notice =
        "Estimate ends in " +
        end.code +
        ". The local approach to " +
        target.cellKey +
        " is unconfirmed. This walk does not include it.";
    else if (target.siteId)
      result.notice =
        "Estimate ends in " +
        end.code +
        ". Time inside the settlement is excluded.";
  } else
    result.notice =
      "Based on this character’s observations and dated reports. Conditions may have changed.";
  return result;
}
