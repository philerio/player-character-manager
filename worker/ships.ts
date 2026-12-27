import { guard as transactionGuard } from "./parties";
import { chart, waterCode, ports, sailing } from "../shared/waterChart";
import {
  sailingRate,
  sailingTime,
  delayedStart,
  shipCrew,
  type Course,
} from "../shared/water";
import { waterRate } from "../shared/travelRates";
import { arrivalTime } from "../shared/travelTime";
import { waterBoard } from "./water";
import type { SessionAccess } from "./permissions";
import type { Row } from "./ruleContext";
import { ApiError } from "./errors";
import { currentSpeaker } from "./settlement";
import { readWorldCalendar } from "./worldCalendar";
import { commandHash } from "./game";
import { mapAdventureGuard } from "./availability";

const fail = (s: string): never => {
  throw new ApiError(409, s);
};
export const liveCrew =
  "EXISTS(SELECT 1 FROM records WHERE kind='retainer' AND character_id=? AND id=? AND coalesce(json_extract(data,'$.active'),1))";
export function waterStop(hexId: string) {
  const key = waterCode(hexId),
    cell = chart.get(key);
  if (!cell || !/^waters\/[a-zA-Z0-9-]+\/WX[1-9]\d*$/.test(hexId)) return;
  return {
    hexId,
    code: key,
    column: cell.column,
    halfRow: cell.halfRow,
    siteId: null,
    caption: cell.channel === "Sea" ? "Coastal waters" : cell.channel,
  };
}
export function recordCourse(
  db: D1Database,
  id: string,
  revision: number,
  course: Course,
) {
  return db
    .prepare(
      "UPDATE geo_water_boats SET revision=revision+1,details=json_set(details,'$.course',json(?)) WHERE id=? AND revision=? AND departure IS NULL",
    )
    .bind(JSON.stringify(course), id, revision);
}
// Each vessel is a separate place at anchor. Two parties moored on
// the same water tile cannot inadvertently embark one another.
export function anchorSite(db: D1Database, id: string, hexId: string) {
  const stop = waterStop(hexId);
  if (!stop) return [];
  return [
    db
      .prepare(
        "INSERT INTO geo_regions(id,world_id,name) VALUES(?,'eordeweard','Waterways') ON CONFLICT DO NOTHING",
      )
      .bind("waters/" + id),
    db
      .prepare(
        "INSERT INTO geo_hexes(id,region_id,code,grid_col,half_row) VALUES(?,?,?,?,?) ON CONFLICT DO NOTHING",
      )
      .bind(hexId, "waters/" + id, stop.code, stop.column + 6, stop.halfRow),
  ];
}
export async function shipOrder(access: SessionAccess, input: Row) {
  const {
    db,
    target: { id: pc },
    player,
  } = access;
  const { id, expectedVersion, operation, to, visit } = input;
  const ack = { ok: true as const, id };
  if (player.role !== "player") return fail("Select the traveling character.");
  if (operation === "land") {
    const from = (
      await db
        .prepare(
          "SELECT hex_id FROM geo_presence WHERE character_id=? AND version=?",
        )
        .bind(pc, visit ?? null)
        .first<{ hex_id: string }>()
    )?.hex_id;
    if (
      !from ||
      !waterStop(from) ||
      from.split("/")[1] !== id ||
      !chart.get(waterCode(from))?.shores.includes(to)
    )
      return fail("Select a shore beside this ship.");
    const at = transactionGuard(
      db,
      "EXISTS(SELECT 1 FROM geo_presence WHERE character_id=? AND version=? AND hex_id=?)",
      pc,
      visit,
      from,
    );
    const hash = await commandHash(input),
      guard = crypto.randomUUID();
    const movement = (op: string, i: number) =>
      db
        .prepare(
          "INSERT INTO geo_movements(character_id,version,actor_id,command_id,request_hash,operation,hex_id,site_id) VALUES(?,?,?,?,?,?,?,?)",
        )
        .bind(
          pc,
          visit + i,
          player.id,
          crypto.randomUUID(),
          hash,
          op,
          to,
          ports.includes(to) ? "printed/" + waterCode(to) : null,
        );
    await access.batch([
      ...at,
      await mapAdventureGuard(
        { action: "world.move", db, target: access.target },
        guard,
      ),
      movement("depart", 1),
      movement("arrive", 2),
      db.prepare("DELETE FROM transaction_guards WHERE id=?").bind(guard),
    ]);
    return ack;
  }
  const boat = (await waterBoard(access)).boats.find(
    (b) => b.id === id && b.owner === pc,
  );
  if (!boat || boat.underway || boat.revision !== expectedVersion)
    return fail("Refresh the fleet. The vessel is unavailable.");
  const moored = transactionGuard(
    db,
    "EXISTS(SELECT 1 FROM geo_water_boats WHERE id=? AND owner=? AND revision=? AND departure IS NULL)",
    id,
    pc,
    expectedVersion,
  );
  if (operation === "hire") {
    const { count, wage } = input;
    if (
      boat.crew ||
      boat.port !== input.hexId ||
      !Number.isSafeInteger(count) ||
      count < shipCrew[boat.vessel] ||
      count > 1000 ||
      !Number.isSafeInteger(wage) ||
      wage < 0 ||
      wage > 1000000
    )
      return fail("Check the ship, crew size and agreed monthly wage.");
    const speaker = await currentSpeaker(access, input);
    if (
      speaker.serviceType !== "Harbor" ||
      !(await db
        .prepare(
          "SELECT 1 FROM geo_dialogue_lines WHERE encounter=? AND character_id=? AND actor_id<>? AND kind IN ('reply','resolve')",
        )
        .bind(speaker.encounter, pc, player.id)
        .first())
    )
      return fail(
        "Discuss the terms with the dockmaster first. Wait for a reply before hiring.",
      );
    const crew = { id: crypto.randomUUID(), count, wage };
    const now = new Date().toISOString();
    const record = {
      retainerId: crew.id,
      characterId: pc,
      type: "individual",
      role: "Ship crew · " + count + " sailors",
      name: boat.name + " crew",
      men: count,
      wageGp: wage,
      costCoin: "gp",
      wageFrequency: "monthly",
      status: "",
      loyalty: "",
      level: 0,
      playerVisible: true,
      active: true,
      createdAt: now,
      updatedAt: now,
      rosterJson: "",
      scheduleId: "",
      hiringDate: "",
      clericFightingForce: false,
    };
    await access.batch([
      ...moored,
      db
        .prepare(
          "INSERT INTO records(kind,id,character_id,updated_at,data) VALUES('retainer',?,?,?,?)",
        )
        .bind(crew.id, pc, now, JSON.stringify(record)),
      db
        .prepare(
          "UPDATE geo_water_boats SET details=json_set(details,'$.crew',json(?)), revision=revision+1 WHERE id=? AND revision=?",
        )
        .bind(JSON.stringify(crew), id, expectedVersion),
    ]);
    return ack;
  }
  if (operation !== "send" || !boat.crew || !ports.includes(to))
    return fail("Hire a crew and choose a destination port.");
  const route = sailing(boat.port, to);
  if (
    !route ||
    "reason" in waterRate({ ...boat, channel: route.channel, navigable: true })
  )
    return fail("No navigable course to that port.");
  const empty = "NOT EXISTS(SELECT 1 FROM geo_presence WHERE hex_id=?)";
  if (
    (await db
      .prepare("SELECT 1 FROM geo_presence WHERE hex_id=?")
      .bind(boat.port)
      .first()) &&
    waterStop(boat.port)
  )
    return fail("Everyone must disembark before sending the ship ahead.");
  if (waterStop(boat.port)) access.requireCurrent(empty, boat.port);
  access.requireCurrent(liveCrew, pc, boat.crew.id);
  const { calendar, asOf } = await readWorldCalendar(db);
  const rate = sailingRate(
    boat,
    route.channel,
    0,
    1 + Math.floor(Math.random() * 100),
  );
  const slot = sailingTime(calendar, asOf);
  const start = rate.storm ? delayedStart(calendar, slot) : slot;
  await access.batch([
    ...moored,
    recordCourse(db, id, expectedVersion, {
      path: route.path,
      from: boat.port,
      to,
      start,
      arrival: arrivalTime(calendar, start, route.miles / rate.speed),
    }),
  ]);
  return ack;
}
