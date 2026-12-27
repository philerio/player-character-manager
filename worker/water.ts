import { channels, vessels, waterRate } from "../shared/travelRates";
import type { Craft, OwnedBoat, Passage, WaterBoard } from "../shared/water";
import { clearedFor, smallCraft } from "../shared/water";
import { requireDm, type SessionAccess } from "./permissions";
import { ApiError } from "./errors";
import type { Row } from "./ruleContext";

type RouteRow = { id: string; revision: number; details: string };
type BoatRow = RouteRow & {
  owner: string;
  port: string;
  departure: number | null;
  activeCrew: number;
  destination: string | null;
  walkState: string | null;
  ends: number | null;
};

export async function waterBoard(
  access: SessionAccess,
  includeProposal = false,
) {
  const { db, player } = access;
  const dm = player.role === "dm";
  const boatSql = `SELECT b.*,EXISTS(SELECT 1 FROM records r WHERE r.kind='retainer' AND r.character_id=b.owner AND r.id=json_extract(b.details,'$.crew.id') AND coalesce(json_extract(r.data,'$.active'),1)) activeCrew, json_extract(w.plan,'$.destination.hexId') destination,w.state walkState,w.arrival_ms ends FROM geo_water_boats b LEFT JOIN geo_walks w ON w.character_id=b.owner AND w.departure=json_extract(b.details,'$.course.walk')`;
  const [routes, boats] = await Promise.all([
    db
      .prepare(
        "SELECT * FROM geo_water_routes" +
          (dm ? "" : " WHERE json_extract(details,'$.open')=1"),
      )
      .all<RouteRow>(),
    (dm
      ? db.prepare(boatSql)
      : db.prepare(boatSql + " WHERE b.owner=?").bind(access.target.id)
    ).all<BoatRow>(),
  ]);
  const board: WaterBoard = {
    routes: routes.results.map(({ id, revision, details }) => {
      const route: Passage = JSON.parse(details);
      // Older schedules predate the small-craft restriction.
      if (route.service && smallCraft(route.service.vessel)) {
        route.service.mounts = false;
        route.service.wagons = false;
      }
      if (!dm) {
        route.cleared = clearedFor(route);
        delete route.restrictions;
      }
      return { ...route, id, revision };
    }),
    boats: boats.results.map(
      ({
        id,
        revision,
        owner,
        port,
        departure,
        details,
        walkState,
        ends,
        activeCrew,
        destination,
      }) => {
        const b: OwnedBoat = JSON.parse(details);
        delete (b as OwnedBoat & { items?: unknown }).items;
        if (!activeCrew) delete b.crew;
        const c = b.course;
        if (c && ends) c.arrival = ends;
        if (c && destination) c.to = destination;
        const underway =
          departure !== null ||
          !!(
            c &&
            (c.walk
              ? walkState !== "arrived" && walkState !== "replaced"
              : Date.now() < c.arrival)
          );
        return {
          ...b,
          id,
          revision,
          owner,
          port: c
            ? underway || walkState === "replaced"
              ? c.from
              : c.to
            : port,
          underway,
        };
      },
    ),
  };
  if (!dm && includeProposal) {
    const row = await db
      .prepare(
        `SELECT json_extract(route,'$.passage.boarding') AS plan
      FROM geo_transport_requests WHERE leader=? AND json_extract(route,'$.passage.departure')>?
      ORDER BY rowid DESC LIMIT 1`,
      )
      .bind(access.target.id, Date.now())
      .first<{ plan: string }>();
    if (row?.plan) board.proposal = JSON.parse(row.plan);
  }
  return { ok: true, ...board };
}

function invalid(message: string): never {
  throw new ApiError(400, message);
}
function craft(d: Row): Craft {
  if (
    !d ||
    !vessels.includes(d.vessel) ||
    !["Oars", "Sail"].includes(d.propulsion) ||
    !Number.isInteger(d.capacity) ||
    d.capacity < 1 ||
    d.capacity > 10000 ||
    typeof d.mounts !== "boolean" ||
    typeof d.wagons !== "boolean" ||
    (d.wagons && !d.mounts)
  )
    invalid(
      "Check the vessel, passenger capacity and permission for draft animals.",
    );
  const { vessel, propulsion, capacity, mounts, wagons } = d;
  return { vessel, propulsion, capacity, mounts, wagons };
}

export async function saveWater(access: SessionAccess, input: Row) {
  requireDm(access.player);
  const { id, expectedVersion: v, kind, details: d } = input;
  const { db } = access;
  if (
    !/^[a-zA-Z0-9-]{1,72}$/.test(id) ||
    !["boat", "route"].includes(kind) ||
    typeof d.name !== "string" ||
    !d.name.trim() ||
    d.name.trim().length > 80 ||
    v >= Number.MAX_SAFE_INTEGER
  )
    invalid("Enter a name up to 80 characters.");
  const name = d.name.trim();
  const port = async (hex: unknown) => {
    if (
      typeof hex !== "string" ||
      !(await db
        .prepare("SELECT 1 FROM geo_printed_labels WHERE hex_id=?")
        .bind(hex)
        .first())
    )
      invalid("Select a printed settlement as the port.");
    return hex;
  };
  let statement: D1PreparedStatement;
  if (kind === "route") {
    const from = await port(d.from),
      to = await port(d.to);
    if (
      from === to ||
      !channels.includes(d.channel) ||
      (d.openSea !== undefined && typeof d.openSea !== "boolean") ||
      (d.dangerous !== undefined && typeof d.dangerous !== "boolean") ||
      (d.openSea && d.channel !== "Sea") ||
      !Number.isFinite(d.miles) ||
      d.miles < 1 ||
      d.miles > 5000 ||
      !Number.isFinite(d.currentMph) ||
      d.currentMph < 0 ||
      d.currentMph > 10 ||
      (d.currentMph && !["River", "Stream"].includes(d.channel)) ||
      typeof d.open !== "boolean"
    )
      invalid(
        "Choose different ports, 1–5,000 miles and a downstream river or stream current of 0–10 mph.",
      );
    if (
      !Array.isArray(d.cleared) ||
      !d.cleared.length ||
      d.cleared.length > vessels.length ||
      d.cleared.some(
        (vessel: Craft["vessel"]) =>
          !vessels.includes(vessel) ||
          (["Oars", "Sail"] as const).every(
            (propulsion) =>
              "reason" in
              waterRate({
                vessel,
                propulsion,
                channel: d.channel,
                navigable: true,
              }),
          ),
      )
    )
      invalid(
        "Confirm a navigable channel and all crossings for at least one suitable vessel.",
      );
    const details: Passage = {
      name,
      from,
      to,
      miles: d.miles,
      channel: d.channel,
      openSea: d.channel === "Sea" && d.openSea !== false,
      dangerous: d.dangerous === true,
      currentMph: d.currentMph,
      cleared: [...new Set<Craft["vessel"]>(d.cleared)],
      open: d.open,
    };
    if (d.restrictions !== undefined) {
      if (!Array.isArray(d.restrictions) || d.restrictions.length > 32)
        invalid("Add up to 32 crossing restrictions per route.");
      details.restrictions = d.restrictions.map((c: Row) => {
        if (
          !c ||
          typeof c.name !== "string" ||
          !c.name.trim() ||
          c.name.length > 80 ||
          !Array.isArray(c.blocked) ||
          !c.blocked.length ||
          c.blocked.length > vessels.length ||
          c.blocked.some((v: Craft["vessel"]) => !vessels.includes(v))
        )
          invalid(
            "Name each restricted crossing and choose which vessels it blocks.",
          );
        return { name: c.name.trim(), blocked: c.blocked };
      });
      if (details.open && !clearedFor(details).length)
        invalid(
          "All vessels are blocked. Close this route or review its crossings.",
        );
    }
    if (d.service !== undefined) {
      const boat = craft(d.service);
      if (smallCraft(boat.vessel) && (boat.mounts || boat.wagons))
        invalid(
          "Scheduled rafts and small boats cannot carry animals or wagons.",
        );
      const hour = d.service.hour;
      if (
        !Number.isInteger(hour) ||
        hour < 8 ||
        hour > 16 ||
        !clearedFor(details).includes(boat.vessel) ||
        "reason" in waterRate({ ...boat, channel: d.channel, navigable: true })
      )
        invalid(
          "Check the service vessel, propulsion, clearance and daily departure hour.",
        );
      details.service = { ...boat, hour };
    }
    statement =
      v === 0
        ? db
            .prepare(
              "INSERT INTO geo_water_routes(id,revision,origin,destination,details) VALUES(?,1,?,?,?)",
            )
            .bind(id, from, to, JSON.stringify(details))
        : db
            .prepare(
              "UPDATE geo_water_routes SET revision=revision+1,origin=?,destination=?,details=? WHERE id=? AND revision=?",
            )
            .bind(from, to, JSON.stringify(details), id, v);
  } else {
    const owner = d.owner,
      berth = await port(d.port);
    if (typeof owner !== "string" || !owner)
      invalid("Select the PC who owns this boat.");
    const details: Omit<OwnedBoat, "owner" | "port"> = { ...craft(d), name };
    if (v) {
      const current = (await waterBoard(access)).boats.find((b) => b.id === id);
      if (!current || current.underway)
        throw new ApiError(409, "This vessel is underway or missing.");
      if (current.owner === owner) details.crew = current.crew;
      const hold = await db
        .prepare(
          "SELECT json_extract(details,\u0027$.items\u0027) items,EXISTS(SELECT 1 FROM account_totals WHERE account_id=? AND pp+gp+sp+cp>0) paid FROM geo_water_boats WHERE id=?",
        )
        .bind("ship:" + id, id)
        .first<{ items: string | null; paid: number }>();
      if (hold?.paid || JSON.parse(hold?.items ?? "[]").length)
        throw new ApiError(
          409,
          "Unload the ship before changing its registration.",
        );
      access.requireCurrent(
        "NOT EXISTS(SELECT 1 FROM geo_presence WHERE hex_id LIKE ?)",
        "waters/" + id + "/%",
      );
    }
    access.requireCurrent(
      "EXISTS(SELECT 1 FROM notice_owners WHERE character_id=?)",
      owner,
    );
    statement =
      v === 0
        ? db
            .prepare(
              "INSERT INTO geo_water_boats(id,revision,owner,port,details) VALUES(?,1,?,?,?)",
            )
            .bind(id, owner, berth, JSON.stringify(details))
        : db
            .prepare(
              "UPDATE geo_water_boats SET revision=revision+1,owner=?,port=?,details=? WHERE id=? AND revision=? AND departure IS NULL",
            )
            .bind(owner, berth, JSON.stringify(details), id, v);
  }
  const conflict = () =>
    new ApiError(
      409,
      "The record changed or the vessel is underway. Refresh water travel.",
    );
  try {
    if (!(await access.run(statement)).meta.changes) throw conflict();
  } catch (e) {
    if (/constraint/i.test(String(e))) throw conflict();
    throw e;
  }
  return { ok: true, id, revision: v + 1 };
}
