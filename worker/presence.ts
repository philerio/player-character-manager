import { shipOrder } from "./ships";
import { readCare } from "./travelMeals";
import {
  samePlace,
  validPlace,
  type Place,
  type LocationRecord,
} from "../shared/presence";
import { checkAvailability, mapAdventureGuard } from "./availability";
import { commandHash } from "./game";
import { ApiError } from "./errors";
import { requireDm, type SessionAccess } from "./permissions";
import type { Row } from "./ruleContext";
import { tabletopRecord, recordTabletop } from "./tabletop";
import { planWalk } from "./routePlan";
import { currentWalk, walkAction } from "./walks";
import { partyAction, partySummary } from "./parties";
import { walkingPace } from "./travel";
import { transportAction } from "./transport";
import { waterBoard, saveWater } from "./water";

type Movement = {
  mode?: string;
  version: number;
  operation: "place" | "depart" | "arrive";
  hex_id: string;
  cell_key: string | null;
  site_id: string | null;
};

const expectedLocation =
  "coalesce((SELECT max(version) FROM geo_movements WHERE character_id=?),0)=?";
function conflict() {
  return new ApiError(
    409,
    "Location or availability changed. Refresh the character before continuing.",
  );
}
function address(row: Movement): Place {
  return {
    hexId: row.hex_id,
    ...(row.cell_key ? { cellKey: row.cell_key } : {}),
    ...(row.site_id ? { siteId: row.site_id } : {}),
  };
}

async function latest({ db, target }: SessionAccess) {
  return db
    .prepare(
      `SELECT m.version,m.operation,m.hex_id,m.cell_key,m.site_id,json_extract(t.choice,'$.mode') mode
       FROM geo_effective_moves m LEFT JOIN geo_transport_choices t ON t.character_id=m.character_id
       WHERE m.character_id=? ORDER BY m.version DESC LIMIT 1`,
    )
    .bind(target.id)
    .first<Movement>();
}

// Restricted reads and writes must recheck the very same visit in the
// authorization barrier, even when someone left and returned to the same hex.
export async function requirePresence(
  access: SessionAccess,
  hexId: string,
  siteId?: string,
) {
  if (access.player.role === "dm") return;
  const characterId = access.target.id;
  const present = await access.db
    .prepare(
      "SELECT version FROM geo_presence WHERE character_id=? AND hex_id=? AND (? IS NULL OR site_id=?)",
    )
    .bind(characterId, hexId, siteId ?? null, siteId ?? null)
    .first<{ version: number }>();
  if (!present)
    throw new ApiError(
      403,
      siteId
        ? "This character is not in that settlement."
        : "This character is not in that hex.",
    );
  access.requireCurrent(expectedLocation, characterId, present.version);
  return present.version;
}

async function readLocation(
  access: SessionAccess,
): Promise<LocationRecord & { ok: true }> {
  const [last, ready, tabletop, parcels] = await Promise.all([
    latest(access),
    checkAvailability(access, true),
    tabletopRecord(access),
    access.action === "world.location"
      ? access.db
          .prepare(
            `SELECT count(*) AS total FROM geo_land_settings WHERE id IN (
      SELECT max(id) FROM geo_land_settings WHERE character_id=? AND force_id GLOB 'parcel/*' GROUP BY force_id)
      AND json_extract(data,'$.amount')>0`,
          )
          .bind(access.target.id)
          .first<{ total: number }>()
      : null,
  ]);
  const version = last?.version ?? 0,
    characterId = access.target.id;
  // A walk command changes this visit. Its movement insert checks the
  // prior version in the transaction, before the post-write response.
  if (access.action !== "world.walk") {
    access.requireCurrent(expectedLocation, characterId, version);
    access.requireCurrent(
      "coalesce((SELECT revision FROM geo_current_tabletop WHERE character_id=?),0)=?",
      characterId,
      tabletop?.revision ?? 0,
    );
  }
  const walk =
    access.action === "world.location" && last && !tabletop
      ? await currentWalk(access, version, last.operation === "depart")
      : undefined;
  const travelMode: LocationRecord["travelMode"] =
    (last?.operation === "depart" && walk?.voyage) ||
    last?.hex_id.startsWith("waters/")
      ? "Sail"
      : last?.mode === "Ride" || last?.mode === "Drive"
        ? last.mode
        : undefined;
  const common = {
    ...(travelMode ? { travelMode } : {}),
    ...(parcels?.total ? { parcelCount: parcels.total } : {}),
    ...(access.action === "world.location"
      ? {
          party: await partySummary(access),
          ...(access.player.role === "player"
            ? { care: await readCare(access.db, characterId) }
            : {}),
        }
      : {}),
    ...(walk ? { walk } : {}),
    ok: true as const,
    version,
    characterId,
    blockers: ready.access.blockers,
  };
  if (!last)
    return { ...common, state: "unplaced", current: null, destination: null };
  if (last.operation === "depart") {
    const trip = await access.db
      .prepare(
        "SELECT origin_hex AS hex_id,origin_cell AS cell_key,origin_site AS site_id,started_ms FROM geo_journeys WHERE character_id=? AND departure=? AND status='travelling'",
      )
      .bind(characterId, version)
      .first<Movement & { started_ms: number }>();
    if (!trip) throw conflict();
    return {
      ...common,
      state: "travelling",
      current: null,
      destination: address(last),
      journey: {
        departure: version,
        origin: address(trip),
        startedMs: trip.started_ms,
      },
    };
  }
  return {
    ...common,
    ...(tabletop ? { tabletop } : {}),
    state: "present",
    current: address(last),
    destination: null,
  };
}

async function requireKnownSite(
  access: SessionAccess,
  input: Row,
  to: Place,
  allowed: boolean,
) {
  const {
    db,
    target: { id: characterId },
  } = access;
  // Named destinations must be drawn from this PC's own dated reports.
  // Never look up a private directory ID or today's occupants to plan a trip.
  if (input.knownSite !== undefined) {
    const eligible = `SELECT 1 FROM geo_sight_memory m,json_each(m.disclosure,'$.sites') j
      WHERE m.character_id=? AND m.hex_id=? AND m.cell_key=? AND m.disclosure IS NOT NULL
        AND json_extract(m.disclosure,'$.level') IN ('Visited','Surveyed') AND j.value=?`;
    if (
      !allowed ||
      !to.cellKey ||
      typeof input.knownSite !== "string" ||
      !input.knownSite.trim()
    )
      throw new ApiError(400, "Choose a visited or surveyed site.");
    const args = [characterId, to.hexId, to.cellKey, input.knownSite];
    if (
      !(await db
        .prepare(eligible)
        .bind(...args)
        .first())
    )
      throw new ApiError(403, "Choose a visited or surveyed site.");
    access.requireCurrent("EXISTS(" + eligible + ")", ...args);
  }
}
export async function locationAction(access: SessionAccess, input: Row) {
  if (access.action === "world.water") return waterBoard(access, true);
  if (access.action === "world.water.save") return saveWater(access, input);
  const {
    player,
    db,
    target: { id: characterId, player_id: owner },
  } = access;
  access.requireCurrent(
    "EXISTS(SELECT 1 FROM players o WHERE o.id=? AND o.active=1 AND o.role='player')",
    owner,
  );
  if (access.action === "world.ship") return shipOrder(access, input);
  if (access.action === "world.location") return readLocation(access);
  if (
    access.action === "world.transport" ||
    access.action === "world.transport.change"
  )
    return transportAction(access, input);
  if (access.action === "world.party" || access.action === "world.party.change")
    return partyAction(access, input);
  if (access.action === "world.walk")
    return walkAction(
      access,
      input,
      () => readLocation(access),
      () => requireKnownSite(access, input, input.target, true),
    );
  if (access.action === "world.route") {
    if (!validPlace(input.target))
      throw new ApiError(400, "Choose a valid destination.");
    const current = await readLocation(access);
    if (current.version !== input.expectedVersion || !current.current)
      throw conflict();
    await requireKnownSite(access, input, input.target, true);
    return planWalk(
      access,
      current.current,
      current.version,
      current.blockers,
      input.target,
      input.via,
      input.wait,
      input.knownSite,
      input.boarding,
    );
  }
  if (access.action === "world.pace") {
    const last = await latest(access);
    if ((last?.version ?? 0) !== input.expectedVersion) throw conflict();
    access.requireCurrent(expectedLocation, characterId, input.expectedVersion);
    return walkingPace(
      access,
      last?.operation === "depart" ? undefined : last?.hex_id,
      input.hexId,
    );
  }
  if (access.action === "world.tabletop") return recordTabletop(access, input);
  const { operation, commandId, expectedVersion, target } = input;
  if (operation === "place") requireDm(player);
  if (
    !["place", "depart", "arrive"].includes(operation) ||
    commandId.length > 120 ||
    expectedVersion >= Number.MAX_SAFE_INTEGER ||
    (operation === "arrive" ? target !== undefined : !validPlace(target))
  )
    throw new ApiError(
      400,
      "Choose a valid destination or confirm the recorded arrival.",
    );
  const requestHash = await commandHash(input),
    version = expectedVersion + 1;
  const ack = { ok: true as const, characterId, version };
  async function replay() {
    const found = await db
      .prepare(
        "SELECT character_id,version,request_hash FROM geo_movements WHERE actor_id=? AND command_id=?",
      )
      .bind(player.id, commandId)
      .first<{ character_id: string; version: number; request_hash: string }>();
    if (!found) return false;
    if (
      found.character_id !== characterId ||
      found.request_hash !== requestHash ||
      found.version !== version
    )
      throw conflict();
    return true;
  }
  if (await replay()) return ack;
  const prior = await latest(access);
  if ((prior?.version ?? 0) !== expectedVersion) {
    if (await replay()) return ack;
    throw conflict();
  }
  let to: Place;
  if (operation === "arrive") {
    if (prior?.operation !== "depart")
      throw new ApiError(409, "There is no journey awaiting arrival.");
    if (
      await db
        .prepare("SELECT 1 FROM geo_walks WHERE character_id=? AND departure=?")
        .bind(characterId, expectedVersion)
        .first()
    )
      throw new ApiError(
        409,
        "This walk arrives automatically. Only a DM can correct its position.",
      );
    to = address(prior);
  } else {
    if (operation === "depart" && (!prior || prior.operation === "depart"))
      throw new ApiError(409, "Depart from a confirmed location first.");
    to = target;
    if (prior && prior.operation !== "depart" && samePlace(address(prior), to))
      throw new ApiError(400, "This character is already there.");
  }
  await requireKnownSite(access, input, to, operation === "depart");
  const destination = `SELECT 1 FROM geo_hexes h LEFT JOIN geo_printed_labels l ON l.hex_id=h.id
   WHERE h.id=? AND h.region_id='damocles' AND (? IS NULL OR l.site_id=?)`;
  const params = [to.hexId, to.siteId ?? null, to.siteId ?? null];
  if (
    !(await db
      .prepare(destination)
      .bind(...params)
      .first())
  )
    throw new ApiError(400, "Choose a location on the shared map.");
  access.requireCurrent("EXISTS(" + destination + ")", ...params);
  const batch: D1PreparedStatement[] = [];
  // Undated corrections must not silently cancel an active release date.
  if (operation === "place") {
    const restriction = await tabletopRecord(access);
    if (restriction && restriction.until > Date.now())
      throw new ApiError(
        409,
        "Use Record tabletop session to confirm the new location and availability date together.",
      );
    const guard = crypto.randomUUID();
    batch.push(
      db
        .prepare(
          "INSERT INTO transaction_guards(id,valid) VALUES(?,coalesce((SELECT revision FROM geo_current_tabletop WHERE character_id=?),0)=?)",
        )
        .bind(guard, characterId, restriction?.revision ?? 0),
      db.prepare("DELETE FROM transaction_guards WHERE id=?").bind(guard),
    );
  }
  if (operation !== "place") {
    const guard = crypto.randomUUID();
    batch.push(
      await mapAdventureGuard(access, guard),
      db.prepare("DELETE FROM transaction_guards WHERE id=?").bind(guard),
    );
  }
  if (operation === "depart" && player.role !== "dm")
    throw new ApiError(409, "Choose Plan route to start a timed walk.");
  if (operation === "depart") {
    const solo =
      "NOT EXISTS(SELECT 1 FROM geo_party_members WHERE character_id=?) AND NOT EXISTS(SELECT 1 FROM geo_party_squads WHERE character_id=?)";
    if (
      !(await db
        .prepare("SELECT 1 WHERE " + solo)
        .bind(characterId, characterId)
        .first())
    )
      throw new ApiError(
        409,
        "Use Plan route for a party or correct the PC’s location.",
      );
    access.requireCurrent(solo, characterId, characterId);
  }
  // Standard coordinates are valid even without artwork. Materialize only
  // the blank grid, atomically with the first precise placement.
  if (to.cellKey)
    batch.push(
      db
        .prepare(
          "INSERT INTO geo_local_maps(hex_id) VALUES(?) ON CONFLICT(hex_id) DO NOTHING",
        )
        .bind(to.hexId),
    );
  batch.push(
    db
      .prepare(
        `INSERT INTO geo_movements(character_id,version,actor_id,command_id,request_hash,operation,hex_id,cell_key,site_id)
   VALUES(?,?,?,?,?,?,?,?,?)`,
      )
      .bind(
        characterId,
        version,
        player.id,
        commandId,
        requestHash,
        operation,
        to.hexId,
        to.cellKey ?? null,
        to.siteId ?? null,
      ),
  );
  try {
    await access.batch(batch);
  } catch (e) {
    if (e instanceof ApiError || !/constraint/i.test(String(e))) throw e;
    if (!(await replay())) throw conflict();
  }
  return ack;
}
