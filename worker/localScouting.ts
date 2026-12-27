import { localPosition } from "../shared/geography";
import type { LocalOrder, ScoutUnit, WorldFact } from "../shared/knowledge";
import type { Squad } from "../shared/party";
import { squadRate } from "./squadArmor";
import { walkingProfile } from "./travel";
import { timeScouts } from "./scoutTime";
import { reservedCrews } from "./landTime";
import { mapAdventureGuard } from "./availability";
import { ApiError } from "./errors";
import { commandHash, readClock } from "./game";
import type { SessionAccess } from "./permissions";
import { requirePresence } from "./presence";
import { readFact } from "./mapFacts";
import { searchFactId } from "./scoutReview";
import type { Row } from "./ruleContext";

function changed() {
  return new ApiError(
    409,
    "The scouting order or available scouts changed. Refresh the map.",
  );
}

export function scoutSnapshot(row: Row, order: LocalOrder): WorldFact | null {
  if (!row.factId) return null;
  const { terrain, landmark, drawing, discovery } = readFact(row);
  return {
    place: { hexId: order.hexId, cellKey: order.cellKey },
    version: row.factId,
    terrain,
    landmark,
    drawing,
    discovery,
    observable: false,
    description: "",
    activity: "",
  };
}

export async function ordersAt(db: D1Database, hexId: string, pc?: string) {
  const rows = await db
    .prepare(
      `SELECT r.data ${pc === undefined ? ",f.id factId,f.terrain,f.landmark,f.drawing,f.discovery" : ""}
       FROM records r ${pc === undefined ? `LEFT JOIN geo_sight_facts f ON json_extract(r.data,'$.status')='review' AND f.id=${searchFactId}` : ""}
       WHERE r.kind='map-scout' AND r.hex_key=?
       AND (? IS NULL OR r.character_id=?) AND json_extract(r.data,'$.status') IN ('active','review') ORDER BY r.updated_at,r.id`,
    )
    .bind(hexId, pc ?? null, pc ?? null)
    .all<Row>();
  return rows.results.map((r) => {
    const order = JSON.parse(r.data) as LocalOrder;
    if (pc === undefined && order.status === "review")
      order.searchFact = scoutSnapshot(r, order);
    return order;
  });
}

// Use the same roster, reservations and serjeant shortfalls as territory missions.
export async function freeScouts(db: D1Database, pc: string, now = Date.now()) {
  return (await freeUnits(db, pc, false, now)).map(
    ({ armor: _armor, inches: _inches, ...unit }) => unit,
  );
}
export async function freeUnits(
  db: D1Database,
  pc: string,
  editingEscort = false,
  now = Date.now(),
  groupSize = editingEscort ? 1 : 10,
) {
  const rows = await db
    .prepare(
      `SELECT kind,data FROM records WHERE character_id=? AND
    (kind='retainer' OR (kind IN ('scouting','custom','map-scout') AND json_extract(data,'$.status')='active')
    OR (kind='custom' AND json_extract(data,'$.status')='scheduled'))
    UNION ALL SELECT 'crew',data FROM (${reservedCrews("?3")})
    UNION ALL SELECT 'escort',data FROM geo_party_squads WHERE character_id=?1 AND ?2=0`,
    )
    .bind(pc, Number(editingEscort), now)
    .all<{ kind: string; data: string }>();
  const forces: Row[] = [],
    assigned: Row[] = [];
  for (const r of rows.results) {
    const row = JSON.parse(r.data);
    if (r.kind === "retainer") {
      if (row.active !== false && row.type === "force") forces.push(row);
    } else assigned.push(...(row.allocations ?? []));
  }
  const free: Squad[] = [];
  for (const force of forces)
    for (const g of force.roster ?? []) {
      const reserved = assigned
        .filter(
          (a) =>
            a.retainerId === force.retainerId &&
            (a.rosterGroupId && g.rosterGroupId
              ? a.rosterGroupId === g.rosterGroupId
              : a.soldierType === g.soldierType),
        )
        .reduce((n, a) => n + a.men, 0);
      const men =
        groupSize *
        Math.floor(
          (g.men - (g.missingSerjeants || 0) * 9 - reserved) / groupSize,
        );
      if (men >= groupSize)
        free.push({
          armor: g.armor || "None",
          inches: squadRate(g.armor || "None"),
          retainerId: force.retainerId,
          rosterGroupId: g.rosterGroupId || undefined,
          soldierType: g.soldierType,
          forceName: force.name || "Troops",
          men,
        });
    }
  return free;
}

export function selectUnits<T extends ScoutUnit>(
  request: unknown,
  free: T[],
  groupSize = 10,
) {
  if (!Array.isArray(request) || request.length > free.length) throw changed();
  return request.map((a) => {
    const i = free.findIndex(
      (g) =>
        g.retainerId === a?.retainerId &&
        g.rosterGroupId === a?.rosterGroupId &&
        g.soldierType === a?.soldierType,
    );
    if (
      i < 0 ||
      !Number.isSafeInteger(a.men) ||
      a.men < groupSize ||
      a.men % groupSize ||
      a.men > free[i].men
    )
      throw changed();
    return { ...free.splice(i, 1)[0], men: a.men };
  });
}

// These statements run together with the DM's dated report or a recall.
// A stale report cannot reveal anything after a recall, or close another PC's order.
export async function finishScout(
  access: SessionAccess,
  id: string,
  place: { hexId: string; cellKey?: string },
  status: "reported" | "closed" | "recalled",
  expectedData?: string,
) {
  const {
    db,
    target: { id: pc },
  } = access;
  if (typeof id !== "string" || !place.cellKey) throw changed();
  const check = `SELECT data FROM records WHERE kind='map-scout' AND id=? AND character_id=? AND hex_key=?
    AND json_extract(data,'$.cellKey')=? AND ${
      status === "recalled"
        ? "json_extract(data,'$.status')='active' AND coalesce(json_extract(data,'$.trip.due'),9007199254740991)>?"
        : "json_extract(data,'$.status') IN ('active','review')"
    }${expectedData === undefined ? "" : " AND data=?"}`;
  const at = Date.now();
  const args = [
    id,
    pc,
    place.hexId,
    place.cellKey,
    ...(status === "recalled" ? [at] : []),
    ...(expectedData === undefined ? [] : [expectedData]),
  ];
  const row = await db
    .prepare(check)
    .bind(...args)
    .first<{ data: string }>();
  if (!row) throw changed();
  const { patrolId } = JSON.parse(row.data);
  const key = crypto.randomUUID(),
    now = new Date().toISOString();
  return [
    db
      .prepare(
        "INSERT INTO transaction_guards(id,valid) VALUES(?,EXISTS(" +
          check +
          "))",
      )
      .bind(key, ...args),
    db
      .prepare(
        "UPDATE records SET data=json_set(data,'$.status',?),updated_at=? WHERE kind='map-scout' AND id=?",
      )
      .bind(status, now, id),
    db
      .prepare(
        "UPDATE character_commitments SET released_at=? WHERE character_id=? AND kind='adventure' AND source_id=? AND released_at IS NULL",
      )
      .bind(now, pc, "scout:" + id),
    ...(patrolId
      ? [
          db
            .prepare(
              `UPDATE records SET data=json_set(data,'$.status',?,'$.dismissedAt',?,'$.updatedAt',?),updated_at=?
        WHERE kind='scouting' AND id=? AND character_id=? AND json_extract(data,'$.status')='review'`,
            )
            .bind(status, now, now, now, patrolId, pc),
          db
            .prepare(
              `INSERT INTO revisions(character_id,tab,revision,updated_at) VALUES(?,'territories',1,?)
        ON CONFLICT(character_id,tab) DO UPDATE SET revision=revision+1,updated_at=excluded.updated_at`,
            )
            .bind(pc, now),
        ]
      : []),
    db.prepare("DELETE FROM transaction_guards WHERE id=?").bind(key),
  ];
}

export async function scout(access: SessionAccess, input: Row) {
  const {
    db,
    target: { id: pc },
    player,
  } = access;
  const { hexId, cellKey, personal, commandId, operation } = input;
  if (!localPosition(cellKey) || commandId.length > 120)
    throw new ApiError(400, "Choose a valid subhex and command.");
  const hash = await commandHash(input);
  const prior = await db
    .prepare(
      "SELECT * FROM command_receipts WHERE actor_id=? AND mutation_id=?",
    )
    .bind(player.id, commandId)
    .first<Row>();
  const response = { ok: true, characterId: pc };
  if (prior) {
    if (
      prior.action !== access.action ||
      prior.character_id !== pc ||
      prior.payload_hash !== hash
    )
      throw changed();
    return response;
  }
  const now = new Date().toISOString(),
    batch: D1PreparedStatement[] = [];
  if (operation === "end") {
    batch.push(
      ...(await finishScout(
        access,
        input.orderId,
        { hexId, cellKey },
        player.role === "dm" ? "closed" : "recalled",
      )),
    );
  } else if (operation === "start") {
    if (player.role !== "player")
      throw new ApiError(
        403,
        "Only a present player character can start scouting.",
      );
    if ((await requirePresence(access, hexId)) !== input.visit) throw changed();
    const revision = await readClock(db, pc);
    if ((await ordersAt(db, hexId, pc)).some((o) => o.cellKey === cellKey))
      throw changed();
    const squads = selectUnits(input.allocations, await freeUnits(db, pc));
    const allocations = squads.map(
      ({ armor: _armor, inches: _inches, ...a }) => a,
    );
    if (typeof personal !== "boolean" || (!personal && !allocations.length))
      throw new ApiError(400, "Choose a character or assign troops.");
    const location = await db
      .prepare(
        "SELECT cell_key FROM geo_presence WHERE character_id=? AND version=? AND hex_id=?",
      )
      .bind(pc, input.visit, hexId)
      .first<{ cell_key: string | null }>();
    if (!location) throw changed();
    const group = squads.map(({ men, inches }) => ({ men, inches }));
    if (personal) {
      const { speed, report } = await walkingProfile(access);
      if (!speed || report.issue)
        throw new ApiError(
          409,
          report.issue ?? "Check walking speed before scouting.",
        );
      group.push({ men: 1, inches: speed });
    }
    const { trip } = await timeScouts(
      db,
      { hexId },
      location.cell_key ?? "4.4",
      cellKey,
      group,
    );
    const key = crypto.randomUUID(),
      id = crypto.randomUUID();
    batch.push(
      db
        .prepare(
          "INSERT INTO transaction_guards(id,valid) VALUES(?,coalesce((SELECT revision FROM campaign_clocks WHERE character_id=?),0)=?)",
        )
        .bind(key, pc, revision),
      db.prepare("DELETE FROM transaction_guards WHERE id=?").bind(key),
    );
    if (personal)
      batch.push(
        await mapAdventureGuard(access, key),
        db.prepare("DELETE FROM transaction_guards WHERE id=?").bind(key),
        db
          .prepare(
            "INSERT INTO character_commitments(character_id,kind,source_id,started_at,due_at) VALUES(?,'adventure',?,?,?)",
          )
          .bind(pc, "scout:" + id, now, new Date(trip.due).toISOString()),
      );
    const order: LocalOrder = {
      trip,
      id,
      characterId: pc,
      hexId,
      cellKey,
      personal,
      allocations,
    };
    batch.push(
      db
        .prepare(
          "INSERT INTO records(kind,id,character_id,hex_key,updated_at,data) VALUES('map-scout',?,?,?,?,?)",
        )
        .bind(
          id,
          pc,
          hexId,
          now,
          JSON.stringify({ ...order, status: "active" }),
        ),
    );
  } else throw new ApiError(400, "Choose a scouting action.");
  batch.push(
    db
      .prepare(
        "INSERT INTO command_receipts(actor_id,mutation_id,action,character_id,payload_hash,response,created_at) VALUES(?,?,?,?,?,?,?)",
      )
      .bind(
        player.id,
        commandId,
        access.action,
        pc,
        hash,
        JSON.stringify(response),
        now,
      ),
  );
  await access.batch(batch);
  return response;
}
