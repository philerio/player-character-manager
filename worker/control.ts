import { eventHead, eventReply, eventTerms } from "./eventChat";
import type {
  ControlEffect,
  ControlPlan,
  ControlPreview,
  DamageItem,
} from "../shared/control";
import {
  coinValueInCopper,
  type CoinBalances,
  type CoinType,
} from "../shared/coins";
import { projectSymbols as symbols } from "../shared/knowledge";
import { netRentDelivery } from "../shared/rent";
import { resetKey, writeTrade, readTrade, shipmentKey } from "./tradeBook";
import { readWorldCalendar } from "./worldCalendar";
import { harvestWindow, foodThrough } from "../shared/harvest";
import type { HouseholdRecord } from "./harvest";
import { alert, protect } from "./shipmentPostings";
import {
  catalog,
  existingImprovements,
  improvementName,
  terrainWork,
  type Project,
  type LandBoard,
} from "../shared/land";
import type { HoldingRecord } from "../shared/holding";
import type { PropertyMap } from "../shared/legacyScouting";
import type { SessionAccess } from "./permissions";
import type { Row } from "./ruleContext";
import { ApiError } from "./errors";
import { readRecord } from "./holding";
import {
  advance,
  censusFor,
  censusWrite,
  populationBoundary,
  type Census,
} from "./census";
import { placeExisting } from "./land";
import { noticeStatements } from "./mail";
import { commandHash } from "./game";
import {
  accountPosting,
  characterAccounts,
  loadAccount,
} from "./financialAccounts";

function fail(message: string): never {
  throw new ApiError(400, message);
}
function stale(): never {
  throw new ApiError(
    409,
    "The holding changed. Review the consequences again.",
  );
}
const coins = Object.keys(coinValueInCopper) as CoinType[];
function amounts(raw: Partial<CoinBalances> = {}): CoinBalances {
  if (
    !raw ||
    typeof raw !== "object" ||
    Array.isArray(raw) ||
    Object.keys(raw).some((k) => !Object.hasOwn(coinValueInCopper, k))
  )
    return fail("Enter exact coins.");
  const values = { pp: 0, gp: 0, sp: 0, cp: 0, ...raw };
  if (coins.some((k) => !Number.isSafeInteger(values[k]) || values[k] < 0))
    return fail("Enter whole, nonnegative coins.");
  return values;
}
const any = (v: CoinBalances) => coins.some((k) => v[k] > 0);
const produce = (k: string) => ["field", "pasture", "orchard"].includes(k);
type Card = { cell: string; id: string; data: string };
function damageOptions(record: HoldingRecord, work: Project[], cards: Card[]) {
  const items: DamageItem[] = [];
  for (const p of work) {
    const unfinished = p.status !== "done";
    if (!unfinished && (terrainWork(p.kind) || p.kind === "prospect")) continue;
    items.push({
      id: p.id,
      cell: p.cell,
      title: p.title || catalog[p.kind],
      unfinished,
      workers: unfinished
        ? p.workers
        : p.mining?.engineer
          ? p.mining.miners
          : 0,
      soldiers: unfinished ? p.allocations.reduce((n, v) => n + v.men, 0) : 0,
    });
  }
  for (const s of record.capacity?.sites ?? [])
    if (s.mapped)
      items.push({
        id: s.id,
        cell: s.cell,
        title: "Established fields",
        unfinished: false,
        workers: 0,
        soldiers: 0,
      });
  for (const { cell, data } of cards) {
    const r = JSON.parse(data);
    if (r.farmlandStartedAt || r.farmlandCompletedAt)
      items.push({
        id: "farm:" + cell,
        cell,
        title: "Older farmland",
        unfinished: !r.farmlandCompletedAt,
        workers: r.farmlandCompletedAt ? 0 : 50,
        soldiers: 0,
      });
    if (r.fieldExpansionStartedAt || r.fieldExpansionCompletedAt)
      items.push({
        id: "fields:" + cell,
        cell,
        title: "Settlement field expansion",
        unfinished: !r.fieldExpansionCompletedAt,
        workers: 0,
        soldiers: 0,
      });
  }
  return items;
}
// Read the control, project, map and account revisions again in the same
// transaction as the writes. A preview is neither a reservation nor a grant.
const snapshot = `SELECT json_array(t.character_id,t.active,
 (SELECT max(id) FROM geo_control_history WHERE hex_id=l.hex_id),
 (SELECT version FROM geo_editor_maps WHERE hex_id=l.hex_id),
 (SELECT max(id) FROM geo_sight_facts WHERE hex_id=l.hex_id),
 (SELECT max(id) FROM geo_land_log WHERE hex_id=l.hex_id),
 (SELECT max(id) FROM geo_census_log WHERE hex_id=l.hex_id),
 json((SELECT json_group_array(json_array(g.territory_id,g.cell_key,g.since_ms,g.character_id,
  (SELECT revision FROM campaign_clocks WHERE character_id=g.character_id))) FROM geo_domain_cells g WHERE g.hex_id=l.hex_id)),
 (SELECT revision FROM account_totals WHERE account_id=(SELECT id FROM finance_accounts WHERE entity_id=t.id AND kind='territory' AND slot='primary')),
 (SELECT value FROM settings WHERE key='jobs.household.'||json_array(t.character_id,t.id,l.hex_id))
 ) AS version FROM territories t JOIN geo_territories l ON l.territory_id=t.id WHERE t.id=?`;
const eligible = `SELECT c.id,c.player_id,coalesce(json_extract(c.data,'$.name'),c.id) name
 FROM characters c JOIN players p ON p.id=c.player_id WHERE c.active=1 AND p.active=1 AND p.role='player'`;
type PC = { id: string; player_id: string; name: string };

export async function controlAction(access: SessionAccess, input: Row) {
  const { db, player, action } = access,
    { territoryId: id, commandId } = input;
  if (player.role !== "dm") throw new ApiError(403, "DM only.");
  const apply = action === "world.control",
    at = Date.now(),
    now = new Date(at).toISOString(),
    plan = input.plan as ControlPlan;
  const hash = await commandHash(input);
  const sql = (s: string, ...args: unknown[]) => db.prepare(s).bind(...args);
  if (apply) {
    if (!commandId || commandId.length > 120) fail("Missing command.");
    const previous = await sql(
      "SELECT * FROM command_receipts WHERE actor_id=? AND mutation_id=?",
      player.id,
      commandId,
    ).first<Row>();
    if (previous) {
      if (previous.action !== action || previous.payload_hash !== hash) stale();
      return JSON.parse(previous.response);
    }
  }
  const version = (await sql(snapshot, id).first<Row>())?.version;
  const r = await readRecord(db, id, true, at);
  if (!version || !r.controlled || !r.hexId)
    fail("Choose a confirmed holding.");
  const pc = r.characterId,
    hex = r.hexId;
  const [people, logs, records, events] = await db.batch<Row>([
    db.prepare(eligible + " ORDER BY name,c.id"),
    sql(
      "SELECT data FROM geo_land_current WHERE territory_id=? AND hex_id=? AND json_extract(data,'$.status') NOT IN ('denied','cancelled') AND (json_extract(data,'$.discussion') IS NULL OR json_extract(data,'$.status')='requested') ORDER BY id",
      id,
      hex,
    ),
    sql(
      "SELECT r.id,r.data,g.cell_key cell FROM geo_legacy_records g JOIN records r ON r.kind=g.kind AND r.id=g.record_id JOIN geo_domain_cells d ON d.cell_key=g.cell_key AND d.territory_id=g.territory_id WHERE g.kind='hex' AND r.territory_id=? ORDER BY g.cell_key",
      id,
    ),
    sql(
      "SELECT h.recorded_ms,h.data,coalesce(json_extract(p.data,'$.displayName'),p.id) dm FROM geo_control_history h JOIN players p ON p.id=h.actor_id WHERE h.hex_id=? ORDER BY h.id DESC LIMIT 30",
      hex,
    ),
  ]);
  const pcs = people.results as PC[],
    owner = r.npc ? undefined : pcs.find((p) => p.id === pc);
  const keys = r.parcels.map((p) => p.key),
    cards = records.results as Card[];
  const work: Project[] = logs.results
    .map((w) => JSON.parse(w.data))
    .filter((p) => keys.includes(p.cell));
  const items = damageOptions(r, work, cards);
  const options: ControlPreview = {
    stamp: "",
    items,
    players: pcs
      .filter((p) => p.id !== owner?.id)
      .map(({ id, name }) => ({ id, name })),
    history: events.results.map((e) => ({
      ...JSON.parse(e.data).effect,
      at: e.recorded_ms,
      dm: e.dm,
    })),
  };
  const { mode, target, kind } = plan;
  if (!mode && !apply) return { ok: true, ...options };
  if (!mode || !["transfer", "raid", "place"].includes(mode))
    fail("Choose a change.");
  const transfer = mode === "transfer",
    placing = mode === "place";
  const { cells = [], destroy = [] } = plan;
  if (
    !Array.isArray(cells) ||
    !cells.length ||
    cells.some((c) => !keys.includes(c)) ||
    new Set(cells).size !== cells.length
  )
    fail("Choose controlled subhexes.");
  if (
    !Array.isArray(destroy) ||
    new Set(destroy).size !== destroy.length ||
    destroy.some(
      (v) => !items.some((w) => w.id === v && cells.includes(w.cell)),
    )
  )
    fail("Choose work on the selected land.");
  if (mode === "raid" && !destroy.length)
    fail("Select what the raid destroys.");
  if (
    placing &&
    (destroy.length ||
      !r.npc ||
      cells.length !== 1 ||
      !kind ||
      !existingImprovements.includes(kind))
  )
    fail("Choose one NPC subhex and an improvement.");
  if (
    typeof plan.reason !== "string" ||
    !plan.reason.trim() ||
    plan.reason.length > 500
  )
    fail("Enter a private reason (up to 500 characters).");
  const next = transfer ? pcs.find((p) => p.id === target) : owner;
  if (transfer && ((target !== "npc" && !next) || next?.id === owner?.id))
    fail("Choose another controller.");
  const receiver = owner ?? next;
  if (
    plan.message !== undefined &&
    (typeof plan.message !== "string" ||
      plan.message.length > 2000 ||
      (!receiver && plan.message.trim()))
  )
    fail("Enter a message for the affected player (up to 2,000 characters).");
  const whole = transfer && keys.length === cells.length;
  const event = plan.event;
  const visitor =
    event && next ? await eventHead(access, next.id, event) : undefined;
  if (event) {
    if (
      !visitor ||
      !transfer ||
      destroy.length ||
      plan.take ||
      plan.remove ||
      plan.message
    )
      fail("Choose a land grant for the character in this conversation.");
    eventTerms(event.terms);
  }
  if (whole && !next && r.npc)
    fail("This holding is already in NPC management.");
  const take = amounts(plan.take),
    remove = amounts(plan.remove),
    left = amounts(r.treasury?.balance);
  if ((!whole && (any(take) || any(remove))) || (!owner && any(take)))
    fail(
      "Only a whole holding changes treasury control. Only a former PC owner can take coins.",
    );
  for (const k of coins) {
    if (take[k] > left[k] || remove[k] > left[k] - take[k])
      fail("The split exceeds the available " + k + ".");
    left[k] -= take[k] + remove[k];
  }
  const hit = items.filter((w) => destroy.includes(w.id));
  const cancelled = items.filter(
    (w) =>
      transfer &&
      w.unfinished &&
      cells.includes(w.cell) &&
      !destroy.includes(w.id),
  );
  const stopped = [...hit, ...cancelled];
  const affected = new Set(stopped.map((w) => w.id));
  const burned = new Set(
    hit
      .filter(
        (w) =>
          !w.unfinished &&
          (w.id === "mapped:" + w.cell ||
            w.id === "farm:" + w.cell ||
            w.id === "fields:" + w.cell ||
            work.some((p) => p.id === w.id && produce(p.kind))) &&
          !work.some(
            (p) =>
              p.cell === w.cell &&
              p.status === "done" &&
              produce(p.kind) &&
              !affected.has(p.id),
          ),
      )
      .map((w) => w.cell),
  );
  const lost = new Set(transfer ? cells : []);
  const before = owner?.name ?? "NPC management",
    after = next?.name ?? "NPC management";
  const describe = (w: DamageItem) => w.cell + " · " + w.title;
  const effect: ControlEffect = {
    summary: placing
      ? improvementName(kind!)
      : transfer
        ? (whole ? "Whole holding" : "Partial transfer") +
          " · " +
          before +
          " → " +
          after
        : "Raid · " + before,
    before,
    after,
    cells,
    destroyed: hit.map(describe),
    cancelled: cancelled.map(describe),
    workers: items.reduce(
      (n, w) => n + (affected.has(w.id) || lost.has(w.cell) ? w.workers : 0),
      0,
    ),
    soldiers: stopped.reduce((n, w) => n + w.soldiers, 0),
    residents: r.parcels.reduce(
      (n, p) => n + (lost.has(p.key) ? (p.count?.residents ?? 0) : 0),
      0,
    ),
    take,
    remove,
    left,
    reason: plan.reason.trim(),
    ...(plan.message?.trim()
      ? { message: plan.message.trim(), recipient: receiver?.name }
      : {}),
  };
  const impact = { lost, destroy: affected, burned };
  if (!placing && r.harvest) {
    const result = await readRecord(
      db,
      id,
      true,
      at,
      undefined,
      undefined,
      impact,
    );
    if (result.harvest)
      effect.support = [r.harvest.supported, result.harvest.supported];
  }
  const stamp = await commandHash({
    id,
    version,
    plan,
    effect,
    owner: owner ?? null,
    next: next ?? null,
  });
  if (!apply) return { ok: true, ...options, effect, stamp };
  if (stamp !== input.stamp) stale();
  const batch: D1PreparedStatement[] = [];
  function guard(condition: string, ...args: unknown[]) {
    const key = crypto.randomUUID();
    batch.push(
      sql(
        "INSERT INTO transaction_guards(id,valid) VALUES(?,(" +
          condition +
          "))",
        key,
        ...args,
      ),
      sql("DELETE FROM transaction_guards WHERE id=?", key),
    );
  }
  guard("(" + snapshot + ") IS ?", id, version);
  for (const who of new Set([owner, next]))
    if (who)
      guard(
        "EXISTS(" + eligible + " AND c.id=? AND c.player_id=?)",
        who.id,
        who.player_id,
      );
  const destPC = next?.id ?? pc;
  let destination = id;
  if (transfer && !whole) {
    const existing = (
      await sql(
        "SELECT territory_id FROM geo_domain_cells WHERE hex_id=? AND " +
          (next
            ? "since_ms IS NULL AND character_id=?"
            : "since_ms IS NOT NULL") +
          " ORDER BY territory_id LIMIT 1",
        hex,
        ...(next ? [destPC] : []),
      ).first<Row>()
    )?.territory_id;
    destination = existing ?? crypto.randomUUID();
    batch.push(
      sql(
        "INSERT OR IGNORE INTO geo_parcel_grants(hex_id,cell_key,territory_id) SELECT hex_id,cell_key,territory_id FROM geo_domain_cells WHERE hex_id=?",
        hex,
      ),
    );
    if (!existing) {
      batch.push(
        sql(
          "INSERT INTO territories(id,character_id,active,data) VALUES(?,?,?,?)",
          destination,
          destPC,
          Number(!!next),
          JSON.stringify({
            territoryId: destination,
            characterId: destPC,
            name: r.name + " · " + cells[0],
            hexNumber: r.code,
            createdAt: now,
            active: !!next,
            assets: [],
          }),
        ),
        sql("INSERT INTO geo_territories VALUES(?,?)", destination, hex),
      );
      if (!next)
        batch.push(sql("INSERT INTO geo_custody VALUES(?,?)", destination, at));
    }
  }
  const controller =
    destination === id
      ? destPC
      : ((
          await sql(
            "SELECT character_id FROM territories WHERE id=?",
            destination,
          ).first<Row>()
        )?.character_id ?? destPC);
  const removed = work
    .filter((w) => affected.has(w.id) && w.status === "done" && symbols[w.kind])
    .map((w) => ({ cell: w.cell, mark: symbols[w.kind] }));
  batch.push(
    sql(
      "INSERT INTO geo_control_history(actor_id,command_id,territory_id,destination,hex_id,recorded_ms,data) VALUES(?,?,?,?,?,?,?)",
      player.id,
      commandId,
      id,
      transfer ? destination : null,
      hex,
      at,
      JSON.stringify({
        effect,
        ...(event
          ? {
              thread: event.thread,
              revision: event.revision + 1,
              terms: event.terms,
            }
          : {}),
        from: owner?.id,
        to: next?.id,
        removed,
        burned: [...burned],
      }),
    ),
  );
  if (whole && (any(take) || any(remove))) {
    const fund = await loadAccount(db, r.treasury!.accountId);
    const purse = (await characterAccounts(db, pc, false))[0];
    for (const debit of [take, remove]) {
      if (!any(debit)) continue;
      const pay = debit === take,
        uuid = crypto.randomUUID();
      if (pay && !purse) stale();
      batch.push(
        accountPosting(
          db,
          fund,
          player.id,
          "control:" + uuid,
          hash,
          {
            transactions: [
              {
                id: fund.maxId + 1,
                transactionId: uuid,
                category: pay ? "transfer" : "adjustment",
                kind: "expense",
                timestamp: now,
                label: pay ? "Taken on loss of holding" : "Removed from play",
                note: "",
                ...(pay ? { transferId: uuid } : {}),
                coins: {
                  pp: -debit.pp,
                  gp: -debit.gp,
                  sp: -debit.sp,
                  cp: -debit.cp,
                },
              },
            ],
          },
          pay ? purse : undefined,
          pay
            ? {
                id: purse.maxId + 1,
                transferId: uuid,
                label: "Carried from " + r.name,
              }
            : undefined,
        ),
      );
      for (const k of coins) fund.balance[k] -= debit[k];
      fund.revision++;
      fund.maxId++;
    }
  }
  // The ruling seat is tied to its parcel. A new lord designates their
  // own seat and authorizes their own wages and bills, even on reconquest.
  if (whole) {
    batch.push(
      sql(
        `INSERT INTO geo_land_settings(character_id,force_id,actor_id,data)
      SELECT DISTINCT character_id,force_id,?1,'{"expenses":[]}' FROM geo_land_settings
      WHERE character_id IN (?2,?3) AND force_id=json_array('upkeep',?4,?5)`,
        player.id,
        pc,
        controller,
        id,
        hex,
      ),
    );
  } else {
    const ruined = removed
      .filter((w) => w.mark === "Keep" || w.mark === "Fort")
      .map((w) => w.cell);
    if (lost.size || ruined.length)
      batch.push(
        sql(
          `INSERT INTO geo_land_settings(character_id,force_id,actor_id,data)
      SELECT character_id,force_id,?1,json_remove(data,'$.seat') FROM geo_land_settings
      WHERE id=(SELECT max(id) FROM geo_land_settings WHERE character_id=?2 AND force_id=json_array('upkeep',?3,?4))
      AND json_extract(data,'$.seat.cell') IN (SELECT value FROM json_each(?5))`,
          player.id,
          pc,
          id,
          hex,
          JSON.stringify([...lost, ...ruined]),
        ),
      );
  }
  if (placing) {
    const board = {
      asOf: at,
      heldAt: at,
      projects: work,
      farms: r.parcels
        .filter((p) => p.legacy?.farmland || p.legacy?.fields)
        .map((p) => p.key),
      mappedFields: r.capacity?.sites
        .filter((s) => s.mapped)
        .map((s) => s.cell),
    } as LandBoard;
    const h = {
      territoryId: id,
      hexId: hex,
      characterId: pc,
      cells: keys,
      memories: [],
      land: board,
    } as unknown as PropertyMap;
    const p = await placeExisting(
      access,
      h,
      board,
      {
        commandId,
        territoryId: id,
        hexId: hex,
        characterId: pc,
        revision: r.review!.revision!,
        order: { op: "placeImprovement", cell: cells[0], kind: kind! },
      },
      hash,
      batch,
      guard,
      true,
    );
    batch.push(
      sql(
        "INSERT INTO geo_land_log(project,character_id,territory_id,hex_id,cell_key,actor_id,operation,data,private_data) VALUES(?,?,?,?,?,?,'placeImprovement',?,'{}')",
        p.id,
        pc,
        id,
        hex,
        p.cell,
        player.id,
        JSON.stringify(p),
      ),
    );
  }
  // Only latest project revisions reserve people. Append a closing entry for
  // unfinished work and carry surviving physical improvements without the
  // previous controller's requests, conversations or financial effects.
  const log = `INSERT INTO geo_land_log(project,character_id,territory_id,hex_id,cell_key,actor_id,operation,data,private_data)
 SELECT project,`;
  const selected = JSON.stringify(cells);
  if (affected.size)
    batch.push(
      sql(
        log +
          `character_id,territory_id,hex_id,cell_key,?, 'loss',
 json_set(data,'$.status','cancelled','$.closedAt',?,'$.workers',0,'$.allocations',json('[]')),private_data
 FROM geo_land_current WHERE territory_id=? AND project IN(SELECT value FROM json_each(?))`,
        player.id,
        at,
        id,
        JSON.stringify([...affected]),
      ),
    );
  if (transfer)
    batch.push(
      sql(
        log +
          `?,?,hex_id,cell_key,?,'transfer',
 json_set(json_remove(data,'$.effects','$.reason','$.note','$.timer','$.allocations','$.request','$.mining'),'$.request','','$.allocations',json('[]'),'$.workers',0),
 CASE WHEN ?=territory_id THEN private_data ELSE json_remove(private_data,'$.match') END
 FROM geo_land_current WHERE territory_id=? AND cell_key IN(SELECT value FROM json_each(?)) AND json_extract(data,'$.status')='done' AND json_extract(data,'$.discussion') IS NULL`,
        controller,
        destination,
        player.id,
        destination,
        id,
        selected,
      ),
    );
  for (const card of cards) {
    const c = card.cell;
    const erase: string[] = [];
    if (affected.has("farm:" + c))
      erase.push(
        "farmlandStartedAt",
        "farmlandCompletesAt",
        "farmlandCompletedAt",
        "farmlandSettlementHexId",
      );
    if (affected.has("fields:" + c))
      erase.push(
        "fieldExpansionStartedAt",
        "fieldExpansionCompletesAt",
        "fieldExpansionCompletedAt",
        "fieldCapacity",
        "pastureFields",
        "cottonFields",
        "cerealFields",
      );
    if (burned.has(c)) erase.push("establishedFields");
    if (erase.length)
      batch.push(
        sql(
          "UPDATE records SET data=json_remove(data," +
            erase.map((k) => "'$." + k + "'").join(",") +
            ") WHERE kind='hex' AND id=?",
          card.id,
        ),
      );
  }
  if (burned.size || removed.length) {
    const fields = JSON.stringify([...burned]);
    if (burned.size)
      batch.push(
        sql(
          "INSERT OR IGNORE INTO geo_razed_fields SELECT ?,value FROM json_each(?)",
          hex,
          fields,
        ),
      );
    // Immutable sightings stay dated. Never strip a real settlement which
    // shares its tile with a project of the same type.
    batch.push(
      sql(
        `WITH damage AS (SELECT value cell,NULL mark FROM json_each(?)
 UNION ALL SELECT json_extract(value,'$.cell'),json_extract(value,'$.mark') FROM json_each(?))
 INSERT INTO geo_sight_facts(hex_id,cell_key,actor_id,description,activity,observable,terrain,landmark,drawing,discovery)
 SELECT f.hex_id,f.cell_key,?,f.description,f.activity,f.observable,f.terrain,
 CASE WHEN json_extract(f.discovery,'$.landmark') IS NULL AND EXISTS(SELECT 1 FROM damage WHERE cell=f.cell_key AND mark=f.landmark) THEN NULL ELSE f.landmark END,
 CASE WHEN EXISTS(SELECT 1 FROM damage WHERE cell=f.cell_key AND mark IS NULL) THEN f.drawing & ~4096 ELSE f.drawing END,CASE WHEN EXISTS(SELECT 1 FROM damage WHERE cell=f.cell_key AND mark=json_extract(f.discovery,'$.sprite')) THEN json_remove(f.discovery,'$.sprite') ELSE f.discovery END
 FROM geo_sight_latest f WHERE f.hex_id=? AND f.cell_key IN (SELECT cell FROM damage)`,
        fields,
        JSON.stringify(removed),
        player.id,
        hex,
      ),
    );
  }
  let closed: HouseholdRecord | undefined;
  if (transfer) {
    if (whole) {
      // Never renew under the former owner's authority. Keep open cargo
      // attached to the treasury, and suspend it for a separate ruling.
      const { calendar } = await readWorldCalendar(db);
      const book = await readTrade(db, calendar, at);
      protect(book, guard);
      const today = harvestWindow(calendar, at)!.today;
      for (const { value: s } of book.shipments) {
        if (s.result || !(s.buyer?.id === id || s.seller?.id === id)) continue;
        const side = s.buyer?.id === id ? "buyer" : "seller";
        const peer = s[side === "buyer" ? "seller" : "buyer"];
        s[side] = next || !peer ? { pc: controller, id, hex } : undefined;
        s.stopped = today;
        delete s.paused;
        s.reason = "Control changed. The remaining cargo awaits a DM ruling.";
        for (const party of [s.buyer, s.seller])
          if (party && (next || party.id !== id))
            await alert(
              db,
              batch,
              party,
              "Shipment interrupted",
              s.from + " → " + s.to + "\n" + s.reason,
            );
        batch.push(writeTrade(db, controller, player.id, shipmentKey(s.id), s));
      }
      batch.push(writeTrade(db, pc, player.id, resetKey(id), null));
      if (next)
        batch.push(sql("DELETE FROM geo_custody WHERE territory_id=?", id));
      else batch.push(sql("INSERT INTO geo_custody VALUES(?,?)", id, at));
      batch.push(
        sql(
          `UPDATE territories SET character_id=?,active=?,data=json_set(data,'$.characterId',?,'$.active',json(?)) WHERE id=?`,
          controller,
          Number(!!next),
          controller,
          JSON.stringify(!!next),
          id,
        ),
      );
      if (controller === pc)
        batch.push(
          sql(
            "UPDATE records SET data=json_set(data,'$.dmRevealed',json('false'),'$.captured',1) WHERE territory_id=? AND kind='hex'",
            id,
          ),
        );
    } else {
      batch.push(
        sql(
          "UPDATE geo_parcel_grants SET territory_id=? WHERE territory_id=? AND hex_id=? AND cell_key IN (SELECT value FROM json_each(?))",
          destination,
          id,
          hex,
          selected,
        ),
        sql(
          `UPDATE records SET territory_id=?,character_id=?,data=json_set(data,'$.characterId',?,'$.territoryId',?,'$.dmRevealed',json('false'),'$.captured',1)
 WHERE kind='hex' AND territory_id=? AND id IN(SELECT record_id FROM geo_legacy_records WHERE kind='hex' AND territory_id=? AND cell_key IN (SELECT value FROM json_each(?)))`,
          destination,
          controller,
          controller,
          destination,
          id,
          id,
          selected,
        ),
      );
    }
    const source = (await censusFor(db, pc, id, at, true)).get(id);
    if (!source) stale();
    const through = populationBoundary(new Date(at)).through;
    closed = await advance(db, batch, source, through);
    if (whole)
      batch.push(
        sql(
          `UPDATE settings SET value=json_remove(value,'$.accounts','$.rentSnapshot')
      WHERE key IN ('jobs.household.'||json_array(?,?,?),'jobs.household.'||json_array(?,?,?))`,
          pc,
          id,
          hex,
          controller,
          id,
          hex,
        ),
      );
    // A returning owner must authorize a new order, even if they held
    // this same title earlier in the campaign.
    if (whole)
      batch.push(
        sql(
          `INSERT INTO geo_land_settings(character_id,force_id,actor_id,data)
      SELECT character_id,force_id,?1,json_remove(data,'$.attraction')
      FROM geo_land_settings WHERE character_id IN (?2,?3) AND force_id=json_array('forecast',?4,?5)
      AND id IN (SELECT max(id) FROM geo_land_settings WHERE character_id IN (?2,?3)
        AND force_id=json_array('forecast',?4,?5) GROUP BY character_id)
      AND json_extract(data,'$.attraction') IS NOT NULL`,
          player.id,
          pc,
          controller,
          id,
          hex,
        ),
      );
    const prior = whole
      ? source
      : (await censusFor(db, controller, destination, at, true)).get(
          destination,
        );
    const targetBook: Census = prior ?? {
      ...source,
      row: { id: destination, character_id: controller, hex_id: hex },
      state: { rate: source.state.rate, cells: {} },
      changes: [],
    };
    if (!whole) await advance(db, batch, targetBook, through);
    targetBook.row.character_id = controller;
    for (const cell of cells) {
      const value = source.state.cells[cell];
      if (!value) continue;
      delete value.confirmedBy;
      targetBook.state.cells[cell] = value;
      if (!whole) delete source.state.cells[cell];
    }
    if (!whole) batch.push(censusWrite(db, source, at, player.id));
    batch.push(censusWrite(db, targetBook, at, player.id));
    if (next && (whole || !prior)) {
      batch.push(
        sql(
          "INSERT INTO geo_land_settings(character_id,force_id,actor_id,data) VALUES(?,json_array('setup',?,?),?,?)",
          controller,
          destination,
          hex,
          player.id,
          JSON.stringify({ held: r.heldAt != null || r.npc ? at : null }),
        ),
      );
    }
    batch.push(
      sql(
        "UPDATE campaign_clocks SET revision=revision+1 WHERE character_id IN (?,?)",
        pc,
        controller,
      ),
    );
  }
  // Keep already earned reserves. Lock in the old forecast through today
  // before changing the next harvest, separately for DM and player.
  if (!placing && !r.npc && r.harvest && r.heldAt == null) {
    const own = await readRecord(db, id, false, at, {
      characterId: pc,
      hexId: hex,
    });
    const raw = await sql(
      "SELECT value FROM settings WHERE key='jobs.household.'||json_array(?,?,?)",
      pc,
      id,
      hex,
    ).first<{ value: string }>();
    const previous: HouseholdRecord =
      closed ?? (raw ? JSON.parse(raw.value) : {});
    const { calendar } = await readWorldCalendar(db);
    const saved: HouseholdRecord = {
      day: r.harvest.today,
      active: true,
      ...(!whole && {
        accounts: previous.accounts,
        lastMonth: previous.lastMonth,
        flows: previous.flows,
        reserves: previous.reserves,
      }),
    };
    for (const [side, prior] of [
      ["dm", r],
      ["owner", own],
    ] as const) {
      const f = prior.harvest;
      if (!f || f.residents == null || f.opening == null) continue;
      const result = await readRecord(
        db,
        id,
        side === "dm",
        at,
        { characterId: pc, hexId: hex },
        undefined,
        whole ? { ...impact, lost: new Set() } : impact,
      );
      if (!whole && side === "owner" && result.harvest?.rent)
        saved.rentSnapshot = {
          day: result.harvest.next,
          delivery: netRentDelivery(
            result.harvest.rent.delivery,
            result.payChurchTithe,
          ),
        };
      const old = previous[side];
      const seen = old && foodThrough(calendar, old, f.today);
      const assessed = old?.closed && old.day === f.today + 1;
      saved[side] = {
        day: assessed ? old.day : f.today,
        closed: !!assessed,
        amount: assessed ? old.amount : f.opening,
        missing: !whole && previous.active ? seen?.missing : undefined,
        exported: f.exported,
        residents: result.harvest?.residents ?? 0,
        food: result.harvest?.food ?? 0,
        harvest: f.next,
      };
    }
    batch.push(
      sql(
        "INSERT INTO settings(key,value) VALUES('jobs.household.'||json_array(?,?,?),?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        whole ? controller : pc,
        id,
        hex,
        JSON.stringify(saved),
      ),
    );
  }
  if (effect.message && receiver) {
    const thread = crypto.randomUUID();
    batch.push(
      ...(await noticeStatements(db, {
        threadId: thread,
        commandId: "control:" + thread,
        source: { kind: "territory.control", id: thread, revision: 1 },
        recipient: {
          voice: "character",
          characterId: receiver.id,
          playerId: receiver.player_id,
        },
        subject: ("News from " + r.name).slice(0, 100),
        body: effect.message,
      })),
    );
  }
  if (visitor && event)
    batch.push(
      ...eventReply(
        access,
        visitor,
        "Land granted · " +
          r.name +
          " · " +
          r.code +
          " · " +
          (whole ? "Whole holding" : cells.join(", ")) +
          "\n" +
          eventTerms(event.terms),
      ),
    );
  const result = { ok: true, destination };
  batch.push(
    sql(
      "INSERT INTO command_receipts(actor_id,mutation_id,action,character_id,payload_hash,response,created_at) VALUES(?,?,?,?,?,?,?)",
      player.id,
      commandId,
      action,
      pc,
      hash,
      JSON.stringify(result),
      now,
    ),
  );
  try {
    await access.batch(batch);
  } catch (e) {
    if (/constraint/i.test(String(e))) stale();
    throw e;
  }
  return result;
}
