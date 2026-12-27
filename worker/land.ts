import {
  type Ground,
  type Project,
  type LandBoard,
  type Force,
  type Service,
  type Effects,
  type LandCommand,
  type WorkRates,
  defaultWorkRates,
  workBudget,
  workDay,
  catalog,
  existingImprovements,
  improvementName,
  terrainWork,
  isBuilding,
  usesSpace,
  availableArea,
  parcelWork,
  restriction,
  staffed,
} from "../shared/land";
import { checkpointFood, holdingRecord } from "./holding";
import { changeDemand } from "./settlementGrowth";
import { saveUpkeep } from "./holdingAccounts";
import { saveForecast } from "./harvest";
import { campaignMonth, nextCropYear, harvestWindow } from "../shared/harvest";
import { readWorldCalendar } from "./worldCalendar";
import { marketSetting } from "./market";
import {
  defaultMineRates,
  marketOres,
  mineLimits,
  sameOre,
  validOreWeight,
  oreForProject,
} from "../shared/mining";
import { mineRatesKey, mineVersionCheck, readMineRates } from "./mineRates";
import { saveSupply } from "./supplyOrders";
import { setHoldingStatus } from "./holdingSetup";
import {
  hasFieldWork,
  knownFields,
  mappedFieldsSql,
  saveFieldPlan,
  type MappedField,
} from "./mappedFields";
import {
  compatible,
  defaultMix,
  validMix,
  defaultOrchardPolicy,
  validOrchardPolicy,
  type Mix,
} from "../shared/capacity";
import { isMineral } from "../shared/commodities";
import { discoverOre, discoveryReport, maxMiners } from "../shared/mining";
import type { Holding, PropertyMap } from "../shared/legacyScouting";
import {
  terrains,
  projectSymbols,
  separateSprite,
  type ScoutUnit,
} from "../shared/knowledge";
import { soldierWageBreakdown } from "../shared/soldierPay";
import {
  advance,
  censusFor,
  mapCounts,
  censusWrite,
  populationBoundary,
  revise,
  summary,
} from "./census";
import { legacyLocalKey } from "../shared/geography";
import { ApiError } from "./errors";
import { commandHash, readClock } from "./game";
import { freeScouts } from "./localScouting";
import { readTimeLock } from "./timeLock";
import {
  oddsFilter,
  projectCalendar,
  rateFilter,
  scheduleWork,
  workAtTime,
  workRates,
} from "./landTime";
import { accountPosting, characterAccounts } from "./financialAccounts";
import { adjustmentEntry } from "./finance";
import { noticeStatements } from "./mail";
import { readFact, terrainColumns } from "./mapFacts";
import type { SessionAccess } from "./permissions";
import type { Row } from "./ruleContext";

const defaults: Record<Ground, number> = {
  Plain: 10,
  Depression: 10,
  Hills: 40,
  Mountains: 80,
  Valley: 10,
  Pond: 0,
  Forest: 10,
  "Pine forest": 10,
  Marsh: 10,
  Rough: 10,
  Scrub: 10,
  Ocean: 0,
};
const fail = (message: string): never => {
  throw new ApiError(400, message);
};
const stale = () =>
  new ApiError(
    409,
    "The project, crew or holding changed. Refresh before continuing.",
  );
function number(n: unknown, min: number, max: number) {
  if (typeof n !== "number" || !Number.isSafeInteger(n) || n < min || n > max)
    return fail("Check the amount or percentage.");
  return n;
}
function text(v: unknown, max = 500, required = false) {
  if (typeof v !== "string" || v.trim().length > max || (required && !v.trim()))
    return fail("Check the length of the project details.");
  return v.trim();
}
const match = (a: ScoutUnit, f: Force, g: Force["groups"][number]) =>
  a.retainerId === f.id &&
  a.rosterGroupId === g.group &&
  a.soldierType === g.type;
const settingsSQL =
  "SELECT coalesce(max(id),0) FROM geo_land_settings WHERE " + oddsFilter;
const clockSQL =
  "SELECT coalesce((SELECT revision FROM campaign_clocks WHERE character_id=?),0)";
type Batch = D1PreparedStatement[];

export async function readLand(
  access: SessionAccess,
  h: Holding,
  memories: PropertyMap["memories"],
): Promise<LandBoard> {
  const { db } = access,
    pc = access.target.id,
    dm = access.player.role === "dm";
  const revision = await readClock(db, pc);
  const asOf = Date.now();
  const [
    rows,
    people,
    free,
    projects,
    settings,
    timeLock,
    pricing,
    calendar,
    farmland,
  ] = await Promise.all([
    db
      .prepare(
        "SELECT kind,data FROM records WHERE character_id=? AND territory_id=? AND kind IN ('hex','scouting')",
      )
      .bind(pc, h.territoryId)
      .all<Row>(),
    db
      .prepare(
        "SELECT data FROM records WHERE character_id=? AND kind='retainer' AND json_extract(data,'$.type')='force' AND coalesce(json_extract(data,'$.active'),1)=1 ORDER BY id",
      )
      .bind(pc)
      .all<Row>(),
    freeScouts(db, pc, asOf),
    db
      .prepare(
        `SELECT character_id,data,private_data FROM geo_land_current
           WHERE (character_id=? OR json_extract(data,'$.status')='done')
           AND territory_id=? AND hex_id=?
           AND (json_extract(data,'$.discussion') IS NULL OR EXISTS(
              SELECT 1 FROM order_chat_latest d WHERE d.thread=json_extract(geo_land_current.data,'$.discussion')
           )) ORDER BY id DESC`,
      )
      .bind(pc, h.territoryId, h.hexId)
      .all<Row>(),
    dm
      ? db
          .prepare(
            `SELECT id,data FROM geo_land_settings WHERE ${oddsFilter} ORDER BY id DESC LIMIT 1`,
          )
          .first<Row>()
      : null,
    !dm && access.action === "world.property"
      ? readTimeLock(db, pc, asOf)
      : null,
    workRates(db),
    access.action === "world.property" ? projectCalendar(db) : undefined,
    db.prepare(mappedFieldsSql).bind(h.territoryId).all<MappedField>(),
  ]);
  const inherited = projects.results
    .filter((r) => r.character_id !== pc)
    .flatMap((r) => {
      const p = JSON.parse(r.data) as Project;
      if (
        !h.cells.includes(p.cell) ||
        !Object.hasOwn(catalog, p.kind) ||
        !usesSpace(p.kind)
      )
        return [];
      return [{ cell: p.cell, kind: p.kind, status: p.status, area: p.area }];
    });
  const work = projects.results
    .filter((r) => r.character_id === pc)
    .map(
      (r) =>
        ({
          ...JSON.parse(r.data),
          ...(dm ? JSON.parse(r.private_data) : {}),
        }) as Project,
    )
    .filter((w) => h.cells.includes(w.cell));
  const known = new Set<string>(),
    farms: string[] = [];
  const cards: Row[] = [];
  for (const row of rows.results) {
    const r = JSON.parse(row.data),
      key = legacyLocalKey(String(r.hexNumber));
    if (!key || !h.cells.includes(key)) continue;
    if (row.kind === "hex") {
      cards.push({ ...r, key });
      if (
        (!r.captured && key === "4.4") ||
        r.dmRevealed === true ||
        String(r.dmRevealed).toLowerCase() === "true"
      )
        known.add(key);
    } else if (r.status === "completed" && r.resultsViewedAt) known.add(key);
  }
  // Only known residents contribute. Unpublished DM census data never leaks through labor.
  for (const r of cards) {
    if (!known.has(r.key)) continue;
    if (
      r.farmlandStartedAt ||
      r.farmlandCompletedAt ||
      r.fieldExpansionStartedAt ||
      r.fieldExpansionCompletedAt ||
      r.fieldCapacity > 0 ||
      r.cerealFields ||
      r.cottonFields ||
      r.pastureFields
    )
      farms.push(r.key);
  }
  const visible = knownFields(memories);
  const mappedFields = farmland.results
    .filter(({ cell, card }) => {
      if (
        !h.cells.includes(cell) ||
        (!dm && !visible.has(cell) && !(card && known.has(cell))) ||
        farms.includes(cell)
      )
        return false;
      return !hasFieldWork(
        [...work, ...inherited].filter((p) => p.cell === cell),
      );
    })
    .map((r) => r.cell);
  const book = (await censusFor(db, pc, h.territoryId, asOf)).get(
    h.territoryId,
  );
  if (!book || book.row.hex_id !== h.hexId) throw stale();
  const heldAt: number | undefined = book.row.held_ms ?? undefined;
  for (const p of work) workAtTime(p, Math.min(asOf, heldAt ?? asOf));
  const controlled = book.row.controlled ?? undefined;
  const pool = summary(book);
  const published = dm
    ? ((
        await db
          .prepare(
            `SELECT sum(json_extract(j.value,'$.hexPopulation')) population
 FROM geo_editor_maps e,json_each(e.published,'$.cells') j JOIN geo_holding_control own ON own.hex_id=e.hex_id AND own.cell_key=j.key WHERE e.hex_id=? AND own.territory_id=?`,
          )
          .bind(h.hexId, h.territoryId)
          .first<Row>()
      )?.population ?? undefined)
    : undefined;
  const forces: Force[] = people.results.map((row) => {
    const r = JSON.parse(row.data);
    return {
      id: r.retainerId,
      name: r.name,
      service: r.clericFightingForce
        ? "exempt"
        : (r.landService ?? "mercenary"),
      cleric: !!r.clericFightingForce,
      monthly: r.wageGp ?? 0,
      groups: (r.roster ?? []).map((g: Row) => ({
        type: g.soldierType,
        group: g.rosterGroupId || undefined,
        men: g.men,
        free:
          free.find(
            (a) =>
              a.retainerId === r.retainerId &&
              a.soldierType === g.soldierType &&
              a.rosterGroupId === (g.rosterGroupId || undefined),
          )?.men ?? 0,
      })),
    };
  });
  const fund = dm
    ? (await characterAccounts(db, pc)).find(
        (a) =>
          a.kind === "territory" &&
          a.entityId === h.territoryId &&
          a.access?.permission === "owner",
      )
    : undefined;
  if ((await readClock(db, pc)) !== revision) throw stale();
  return {
    revision,
    asOf,
    heldAt,
    calendar,
    ...pricing,
    ...(timeLock ? { timeLock } : {}),
    labor: pool.labor,
    workforce: pool,
    ...mapCounts(book),
    reserved: pool.farmland + (pool.miners ?? 0),
    farms,
    ...(mappedFields.length ? { mappedFields } : {}),
    forces,
    projects: work,
    ...(inherited.length ? { inherited } : {}),
    ...(dm
      ? { census: { known: pool.residents ?? 0, controlled, published } }
      : {}),
    ...(dm
      ? {
          chance: settings
            ? { ...defaults, ...JSON.parse(settings.data) }
            : defaults,
          setting: settings?.id ?? 0,
          treasuryRevision: fund?.revision,
        }
      : {}),
  };
}
function assign(
  board: LandBoard,
  p: Project,
  workers: number,
  units: ScoutUnit[],
) {
  const available =
    board.labor -
    board.reserved -
    board.projects
      .filter((x) => x.id !== p.id && staffed(x))
      .reduce((n, x) => n + x.workers, 0);
  number(workers, 0, Math.max(0, available));
  if (!Array.isArray(units) || units.length > 100)
    return fail("Choose available troops.");
  const used = new Set<string>();
  const assigned = units.map((a) => {
    const f = board.forces.find((f) => f.id === a?.retainerId);
    const g = f?.groups.find((g) => match(a, f, g));
    if (!g || !f) throw stale();
    const key = JSON.stringify([f.id, g.group ?? g.type]);
    const freed = staffed(p)
      ? (p.allocations.find((t) => match(t, f, g))?.men ?? 0)
      : 0;
    if (used.has(key) || a.men % 10)
      return fail("Assign each squad once in groups of ten.");
    used.add(key);
    return {
      retainerId: f.id,
      forceName: f.name,
      soldierType: g.type,
      rosterGroupId: g.group,
      men: number(a.men, 10, g.free + freed),
    };
  });
  if (!workers && !assigned.length && p.kind !== "custom")
    return fail("Assign laborers or an available squad first.");
  p.allocations = assigned;
  p.workers = workers;
}

function modifier(value: Row) {
  if (!value || typeof value.percent !== "boolean")
    return fail("Choose a modifier type.");
  return {
    label: text(value.label, 70, true),
    value: number(value.value, -100000, 100000),
    percent: value.percent,
  };
}

async function updateForce(
  access: SessionAccess,
  board: LandBoard,
  batch: Batch,
  id: string,
  change: Service | NonNullable<Effects["troops"]>,
) {
  const { db, target } = access;
  const f = board.forces.find((f) => f.id === id);
  const row = await db
    .prepare(
      "SELECT data FROM records WHERE kind='retainer' AND id=? AND character_id=?",
    )
    .bind(id, target.id)
    .first<Row>();
  if (!f || !row) throw stale();
  const force = JSON.parse(row.data);
  if (typeof change === "string") {
    if (!["mercenary", "pledged", "exempt"].includes(change) || f.cleric)
      return fail("Choose an eligible force and its terms.");
    force.landService = change;
  } else {
    const i = number(change.index, 0, f.groups.length - 1),
      g = f.groups[i];
    if (g.men !== change.before || g.type !== change.type) throw stale();
    const delta = number(change.delta, -g.free, 100000);
    if (!delta || g.men + delta < 1)
      return fail(
        "Keep at least one soldier in an existing group. Assigned soldiers cannot be removed.",
      );
    force.roster[i].men = g.men + delta;
    force.men = force.roster.reduce((sum: number, x: Row) => sum + x.men, 0);
    if (f.cleric && force.men > 200)
      return fail("A cleric fighting force is limited to 200 soldiers.");
  }
  const wages = force.roster.map(
    (g: Row) => soldierWageBreakdown(g.soldierType, g.men)?.monthlyTotal,
  );
  if (
    !force.clericFightingForce &&
    force.landService !== "exempt" &&
    wages.some((n: unknown) => n === undefined)
  )
    return fail(
      "This force needs a manual wage. Update it in Hirelings first.",
    );
  force.wageGp =
    force.clericFightingForce || force.landService === "exempt"
      ? 0
      : wages.reduce((n: number, x: number) => n + x, 0);
  force.wageFrequency = "monthly";
  force.costCoin = "gp";
  const now = new Date().toISOString();
  force.updatedAt = now;
  batch.push(
    db
      .prepare(
        "UPDATE records SET data=?,updated_at=? WHERE kind='retainer' AND id=? AND character_id=?",
      )
      .bind(JSON.stringify(force), now, id, target.id),
    db
      .prepare(
        "INSERT INTO revisions(character_id,tab,revision,updated_at) VALUES(?,'retainers',1,?) ON CONFLICT(character_id,tab) DO UPDATE SET revision=revision+1,updated_at=excluded.updated_at",
      )
      .bind(target.id, now),
  );
}

async function applyEffects(
  access: SessionAccess,
  board: LandBoard,
  batch: Batch,
  p: Project,
  raw: Effects,
  cmd: LandCommand,
  hash: string,
) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    return fail("Check the effects.");
  const effects: Effects = {};
  if (raw.economy) effects.economy = modifier(raw.economy);
  if (raw.military) effects.military = modifier(raw.military);
  if (raw.troops) {
    const { force, index, delta, before, type } = raw.troops;
    effects.troops = { force, index, delta, before, type };
    await updateForce(access, board, batch, force, effects.troops);
  }
  if (raw.treasury) {
    const { coin, delta, revision } = raw.treasury;
    const fund = (await characterAccounts(access.db, access.target.id)).find(
      (a) =>
        a.kind === "territory" &&
        a.entityId === cmd.territoryId &&
        a.access?.permission === "owner",
    );
    if (!fund || revision !== fund.revision) throw stale();
    const change = adjustmentEntry(
      { maxId: fund.entries },
      {
        reason: "Land project " + p.cell + " · " + p.title + " · " + p.id,
        amount: Math.abs(number(delta, -100000000, 100000000)),
        direction: delta < 0 ? "debit" : "credit",
        coin,
      },
    );
    batch.push(
      accountPosting(
        access.db,
        fund,
        access.player.id,
        "land:" + cmd.commandId,
        hash,
        change,
      ),
    );
    effects.treasury = { coin, delta, revision };
  }
  p.effects = effects;
}

// The DM confirms changes against the current version. Keep the original description,
// private discovery policy, routes and sites, and send only the work itself to the owner.
export async function placeExisting(
  access: SessionAccess,
  h: PropertyMap,
  board: LandBoard,
  command: LandCommand,
  hash: string,
  batch: Batch,
  guard: (sql: string, ...args: unknown[]) => void,
  npc = false,
) {
  const { db } = access,
    o = command.order,
    at = board.asOf;
  if (o.op !== "placeImprovement")
    return fail("Choose an existing improvement.");
  let p: Project;
  if (
    board.heldAt == null ||
    !h.cells.includes(o.cell) ||
    !existingImprovements.includes(o.kind)
  )
    return fail("Put the holding on hold and select a completed improvement.");
  const work = parcelWork(board, o.cell);
  if (
    work.some(
      (w) =>
        w.kind === o.kind && w.status !== "cancelled" && w.status !== "denied",
    )
  )
    return fail("This improvement already exists here or is in progress.");
  const building = isBuilding(o.kind);
  const drawing = await db
    .prepare(
      "SELECT json_extract(published,'$.cells.\"'||?||'\".terrain') AS terrain FROM geo_editor_maps WHERE hex_id=?",
    )
    .bind(o.cell, h.hexId)
    .first<{ terrain: string }>();
  const terrain =
    drawing?.terrain ??
    h.memories.find((m) => m.cellKey === o.cell && m.terrain)?.terrain;
  if (terrain === "Pond" || terrain === "Ocean")
    return fail("Select dry land for this improvement.");
  if (
    !building &&
    (board.farms.includes(o.cell) ||
      board.mappedFields?.includes(o.cell) ||
      work.some(
        (w) =>
          w.area > 0 &&
          !isBuilding(w.kind) &&
          w.status !== "cancelled" &&
          w.status !== "denied" &&
          !(w.status === "done" && terrainWork(w.kind)),
      ))
  )
    return fail(
      "That land is already in use. Check the existing project or field record.",
    );
  const vein = work.find(
    (w) => w.kind === "prospect" && w.status === "done" && w.vein,
  )?.vein;
  if (o.kind === "mine" && !vein)
    return fail("Select a known ore vein for this mine.");
  p = {
    id: crypto.randomUUID(),
    cell: o.cell,
    kind: o.kind,
    title: improvementName(o.kind),
    request: "",
    status: "done",
    progress: 100,
    area: building ? 0 : 100,
    workers: 0,
    allocations: [],
    opened: at,
    closedAt: at,
    ...(o.kind === "mine" ? { vein } : {}),
  };
  await finish(access, h, board, p, command, hash, batch, guard, npc);

  return p;
}
async function finish(
  access: SessionAccess,
  h: Holding,
  b: LandBoard,
  p: Project,
  cmd: LandCommand,
  hash: string,
  batch: Batch,
  guard: (sql: string, ...args: unknown[]) => void,
  npc = false,
) {
  const { db, player } = access;
  const work = parcelWork(b, p.cell).filter((x) => x.status === "done");
  const existing = await db
    .prepare("SELECT * FROM geo_sight_latest WHERE hex_id=? AND cell_key=?")
    .bind(h.hexId, p.cell)
    .first<Row>();
  const fact = existing ? readFact(existing) : undefined;
  guard(
    "coalesce((SELECT id FROM geo_sight_latest WHERE hex_id=? AND cell_key=?),0)=?",
    h.hexId,
    p.cell,
    existing?.id ?? 0,
  );
  if (p.kind === "prospect") {
    const terrain = (fact?.terrain ?? p.terrain) as Ground;
    if (!b.chance || !terrains.includes(terrain))
      return fail("Record the terrain before confirming the survey.");
    const prior = (await db
      .prepare(
        "SELECT count(*) n FROM geo_land_current WHERE hex_id=? AND cell_key=? AND json_extract(data,'$.kind')='prospect' AND json_extract(data,'$.status')='done'",
      )
      .bind(h.hexId, p.cell)
      .first<{ n: number }>())!.n;
    if ((prior ?? 0) >= 3)
      return fail("This subhex has already been surveyed three times.");
    p.chance = b.chance[terrain];
    p.roll = 1 + Math.floor(Math.random() * 100);
    if (p.roll <= p.chance) {
      p.vein = p.id;
      p.deposit = discoverOre();
    }
    p.result = p.deposit
      ? discoveryReport(p.deposit)
      : prior === 2
        ? "No worthwhile deposit found after three surveys."
        : "No vein found this survey.";
  } else if (p.kind !== "custom") {
    const clearing = terrainWork(p.kind);
    const cleared =
      (clearing ? p.area : 0) +
      work.filter((v) => terrainWork(v.kind)).reduce((n, v) => n + v.area, 0);
    const field = ["field", "pasture", "orchard"].includes(p.kind);
    const site = projectSymbols[p.kind];
    if (terrainWork(p.kind) && fact?.terrain && fact.terrain !== p.terrain)
      return fail(
        "The ground has changed. Review this parcel before clearing.",
      );
    const whole = clearing && cleared >= 100;
    if (p.kind === "field") p.mix = { ...defaultMix };
    if (p.kind === "mine") {
      // Construction never rerolls the discovery or retains the builders as miners.
      p.deposit = b.projects.find(
        (v) =>
          v.kind === "prospect" &&
          v.id === p.vein &&
          v.cell === p.cell &&
          v.status === "done",
      )?.deposit;
    }
    p.result =
      cmd.order.op === "placeImprovement"
        ? p.title + " · Existing improvement"
        : clearing
          ? cleared + "% cleared."
          : p.title + " completed (" + p.area + "%).";
    if (p.kind === "mine")
      p.result +=
        " Hire an engineer-miner in Monthly accounts and assign 1–30 residents to start extraction.";
    const known = h as PropertyMap;
    // Never copy hidden details to the construction report. Preserve only the
    // character's previous drawing and symbols when recording this update.
    const reports = known.memories.filter((m) => m.cellKey === p.cell);
    const prior = reports.find((m) => m.terrain);
    const ground = whole ? "Plain" : (prior?.terrain ?? p.terrain);
    const art = {
      terrain: ground,
      landmark:
        prior?.landmark ?? reports.find((m) => m.landmark)?.landmark ?? site,
      drawing: (prior?.drawing ?? 0) | (field ? 4096 : 0),
      stops: prior?.stops,
      arrows: prior?.arrows,
      crossing: prior?.crossing,
    };
    if (whole || field || site) {
      const { terrain, discovery } = terrainColumns(
        whole ? "Plain" : (fact?.terrain ?? p.terrain),
        fact?.discovery ?? null,
      );
      const mark =
        fact?.landmark ?? (!fact?.discovery?.landmark ? site : null) ?? null;
      const details = separateSprite(mark)
        ? { ...discovery, mode: discovery?.mode ?? "visit", sprite: mark }
        : discovery;
      batch.push(
        db
          .prepare(
            "INSERT INTO geo_sight_facts(hex_id,cell_key,actor_id,description,activity,observable,terrain,landmark,drawing,discovery) VALUES(?,?,?,?,?,?,?,?,?,?)",
          )
          .bind(
            h.hexId,
            p.cell,
            player.id,
            existing?.description ?? p.title,
            existing?.activity ?? "",
            existing?.observable ?? 0,
            terrain ?? null,
            separateSprite(mark) ? null : mark,
            (existing?.drawing ?? 0) | (field ? 4096 : 0),
            details ? JSON.stringify(details) : null,
          ),
      );
    }
    if (npc) return;
    batch.push(
      db
        .prepare(
          "INSERT INTO geo_sight_memory(character_id,hex_id,cell_key,actor_id,command_id,request_hash,report,source,campaign_date,art,zone) VALUES(?,?,?,?,?,?,?,'Land project',?,?,coalesce((SELECT value FROM settings WHERE key='campaignTimeZone'),'UTC'))",
        )
        .bind(
          h.characterId,
          h.hexId,
          p.cell,
          player.id,
          "land:" + p.id,
          hash,
          p.result,
          new Date().toISOString().slice(0, 10),
          JSON.stringify(art),
        ),
    );
  }
}

export async function changeLand(
  access: SessionAccess,
  input: Row,
  property: () => Promise<PropertyMap>,
) {
  const command = input as LandCommand,
    { db, target, player } = access;
  const { territoryId, hexId, order: o, commandId, revision } = command;
  const dm = player.role === "dm";
  if (!o || typeof o !== "object" || commandId.length > 120)
    return fail("Choose a valid order.");
  const permission = `EXISTS(SELECT 1 FROM geo_holding_control h JOIN territories t ON t.id=h.territory_id
      WHERE h.territory_id=? AND h.character_id=? AND h.hex_id=?
      AND coalesce(json_extract(t.data,'$.characterId'),t.character_id)=t.character_id)`;
  access.requireCurrent(permission, territoryId, target.id, hexId);
  const hash = await commandHash(input);
  const prior = await db
    .prepare(
      "SELECT * FROM command_receipts WHERE actor_id=? AND mutation_id=?",
    )
    .bind(player.id, commandId)
    .first<Row>();
  if (prior) {
    if (
      prior.payload_hash !== hash ||
      prior.character_id !== target.id ||
      prior.action !== access.action
    )
      throw stale();
    if (
      !(await db
        .prepare("SELECT 1 WHERE " + permission)
        .bind(territoryId, target.id, hexId)
        .first())
    )
      throw new ApiError(404, "This holding is no longer available.");
    return JSON.parse(prior.response);
  }
  const playerOps = [
    "rename",
    "create",
    "crew",
    "pause",
    "resume",
    "cancel",
    "plant",
    "orchardPolicy",
    "supply",
    "upkeep",
    "miners",
    "mineFreight",
    "oreReserve",
    "engineer",
    "rent",
    "attract",
  ];
  if (!dm && !playerOps.includes(o.op)) throw new ApiError(403, "DM only.");
  const h = await property();
  const board = h.land;
  if (board.revision !== revision) throw stale();
  if (
    board.heldAt != null &&
    (!dm ||
      ![
        "setup",
        "placeImprovement",
        "seat",
        "rent",
        "forecast",
        "market",
        "mineRates",
        "supply",
        "growth",
        "count",
        "change",
        "move",
        "deposit",
        "recordVein",
        "match",
        "plant",
        "orchardPolicy",
        "note",
        "rates",
        "chances",
        "population",
      ].includes(o.op))
  )
    throw new ApiError(409, "This holding is on hold for DM setup.");
  const at = board.asOf,
    now = new Date(at).toISOString(),
    batch: Batch = [];
  function guard(sql: string, ...args: unknown[]) {
    const id = crypto.randomUUID();
    batch.push(
      db
        .prepare(
          "INSERT INTO transaction_guards(id,valid) VALUES(?," + sql + ")",
        )
        .bind(id, ...args),
      db.prepare("DELETE FROM transaction_guards WHERE id=?").bind(id),
    );
  }
  guard("(" + clockSQL + ")=?", target.id, revision);
  let p: Project | undefined,
    notice = "";
  if (o.op === "chances" || o.op === "complete") {
    if (o.setting !== board.setting) throw stale();
    guard("(" + settingsSQL + ")=?", o.setting);
  }
  if (o.op === "rates" || (o.op === "create" && o.kind !== "custom")) {
    if ((o.rateVersion ?? 0) !== board.rateVersion) throw stale();
    guard(
      `(SELECT coalesce(max(id),0) FROM geo_land_settings WHERE ${rateFilter})=?`,
      board.rateVersion,
    );
  }
  async function closeBeforeChange() {
    const c = (await censusFor(db, target.id, territoryId, at)).get(
      territoryId,
    );
    if (!c || c.row.revision !== revision) throw stale();
    await advance(db, batch, c, populationBoundary(new Date(at)).through);
    if (c.changed) batch.push(censusWrite(db, c, at, player.id));
    const opening = await checkpointFood(db, target.id, at, territoryId);
    if (opening) batch.push(opening);
  }
  const linked: Project[] = [];
  if (o.op === "rename") {
    const name = text(o.name, 120, true);
    if (/\p{Cc}/u.test(name))
      return fail("Use a single line for the holding name.");
    if (o.previous !== h.name) throw stale();
    guard(
      "EXISTS(SELECT 1 FROM territories WHERE id=? AND character_id=? AND active=1 AND coalesce(json_extract(data,'$.name'),'')=?)",
      territoryId,
      target.id,
      h.name,
    );
    batch.push(
      db
        .prepare(
          "UPDATE territories SET data=json_set(data,'$.name',?,'$.updatedAt',?) WHERE id=? AND character_id=?",
        )
        .bind(name, now, territoryId, target.id),
    );
  } else if (
    o.op === "growth" ||
    o.op === "count" ||
    o.op === "change" ||
    o.op === "move"
  ) {
    const c = (await censusFor(db, target.id, territoryId, at)).get(
      territoryId,
    );
    if (!c || c.row.revision !== revision || c.row.hex_id !== hexId)
      throw stale();
    const through = populationBoundary(new Date(at)).through;
    const current = await advance(db, batch, c, through);
    let dest = c,
      otherFood;
    if (o.op === "move" && o.toHolding) {
      const a = o.toHolding;
      if (
        typeof a.territoryId !== "string" ||
        typeof a.characterId !== "string" ||
        a.territoryId === territoryId
      )
        throw stale();
      const other = (await censusFor(db, a.characterId, a.territoryId, at)).get(
        a.territoryId,
      );
      if (
        !other ||
        other.row.revision !== a.revision ||
        other.row.hex_id !== a.hexId
      )
        throw stale();
      guard("(" + clockSQL + ")=?", a.characterId, a.revision);
      otherFood = await advance(db, batch, other, through);
      dest = other;
    }
    revise(c, o, at, dest);
    if (o.op !== "growth")
      await changeDemand(db, batch, c, at, summary(c).residents, current);
    if (dest !== c)
      await changeDemand(
        db,
        batch,
        dest,
        at,
        summary(dest).residents,
        otherFood,
      );
    batch.push(censusWrite(db, c, at, player.id));
    if (dest !== c) batch.push(censusWrite(db, dest, at, player.id));
  } else if (
    o.op === "upkeep" ||
    o.op === "seat" ||
    o.op === "miners" ||
    o.op === "mineFreight" ||
    o.op === "oreReserve" ||
    o.op === "engineer"
  ) {
    const { calendar } = await readWorldCalendar(db);
    const window = harvestWindow(calendar, at);
    if (!window) throw stale();
    if (
      o.op === "miners" ||
      o.op === "engineer" ||
      o.op === "mineFreight" ||
      o.op === "oreReserve"
    ) {
      if (dm) throw new ApiError(403, "Only the lord can manage this mine.");
      p = board.projects.find(
        (v) => v.id === o.id && v.kind === "mine" && v.status === "done",
      );
      if (!p || !h.cells.includes(p.cell)) throw stale();
      const holding = await holdingRecord(access, territoryId, h);
      const site = holding.capacity?.sites.find((v) => v.id === o.id);
      if (!site?.editable || !site.deposit || site.kind !== "mine")
        return fail("Confirm the survey, mineral and quality first.");
      const current = p.mining;
      const since = campaignMonth(window.today + 1);
      if (o.op === "oreReserve") {
        const saved = current?.reserves ?? [];
        if (
          !sameOre(site.deposit, o) &&
          !saved.some((r) => sameOre(r, o)) &&
          !(await db
            .prepare(
              `SELECT 1 FROM settings s,json_each(s.value) j
            WHERE s.key=? AND json_extract(j.value,'$.mineral')=? AND json_extract(j.value,'$.grade')=?`,
            )
            .bind("jobs.ore." + o.id, o.mineral, o.grade)
            .first())
        )
          return fail("Choose ore from this mine or its existing stock.");
        const lb =
          o.basis === undefined
            ? o.lb
            : o.basis === "project" && typeof o.lb === "number"
              ? oreForProject(o.lb, o.grade)
              : undefined;
        if (lb === undefined)
          return fail(
            "Enter a positive project requirement in pounds at 100% quality.",
          );
        if (lb !== "all" && !validOreWeight(lb))
          return fail("Enter a nonnegative weight in steps of 0.2 lb.");
        await closeBeforeChange();
        const reserves = saved.filter((r) => !sameOre(r, o));
        if (lb !== 0)
          reserves.push({
            mineral: o.mineral,
            grade: o.grade,
            lb,
            ...(o.basis === "project" && typeof o.lb === "number"
              ? { projectLb: o.lb }
              : {}),
          });
        p.mining = {
          ...(current ?? { miners: 0, since: 0 }),
          reserves: reserves.length ? reserves : undefined,
        };
      } else if (o.op === "mineFreight") {
        if (typeof o.longHaul !== "boolean")
          return fail("Choose whether to sell surplus on long-haul routes.");
        await closeBeforeChange();
        p.mining = {
          ...(current ?? { miners: 0, since: 0 }),
          longHaul: o.longHaul,
        };
      } else if (o.op === "engineer" && o.action === "attract") {
        if (
          current?.engineer === "dwarven" ||
          current?.dwarfAvailable ||
          board.projects.some(
            (v) => v.engineerFor === o.id && v.status === "requested",
          )
        )
          return fail(
            "A dwarven engineer is already hired, available or sought for this mine.",
          );
        p = {
          id: crypto.randomUUID(),
          kind: "custom",
          cell: p.cell,
          engineerFor: o.id,
          title: "Attract a dwarven engineer",
          request:
            "Seek a dwarven engineer-miner for this mine. Approval lets the lord hire one for 300 gp per month. It starts no wages or work.",
          status: "requested",
          opened: at,
          progress: 0,
          area: 0,
          workers: 0,
          allocations: [],
        };
      } else if (o.op === "engineer") {
        if (o.action !== "dismiss" || !current?.engineer)
          return fail("Choose a hired engineer to dismiss.");
        await closeBeforeChange();
        p.mining = {
          miners: 0,
          since,
          dwarfAvailable: current.dwarfAvailable,
          longHaul: current.longHaul,
          reserves: current.reserves,
        };
      } else {
        const prior = current?.engineer ? current.miners : 0;
        const miners = number(o.miners, 0, maxMiners);
        if (
          o.hire !== undefined &&
          (!miners ||
            (o.hire !== "standard" && o.hire !== "dwarven") ||
            (o.hire === "dwarven" && !current?.dwarfAvailable) ||
            (current?.engineer &&
              !(o.hire === "dwarven" && current.engineer === "standard")))
        )
          return fail("Choose an available engineer and at least one miner.");
        const engineer = o.hire ?? current?.engineer;
        if (!engineer)
          return fail("Hire an engineer-miner before starting this mine.");
        if (
          miners > prior &&
          miners - prior > (board.workforce?.available ?? 0)
        )
          return fail("Choose a crew within the available workforce.");
        await closeBeforeChange();
        p.mining = {
          miners,
          since,
          engineer,
          longHaul: current?.longHaul,
          reserves: current?.reserves,
          dwarfAvailable:
            engineer === "dwarven" ? undefined : current?.dwarfAvailable,
        };
      }
    } else {
      await closeBeforeChange();
      batch.push(...(await saveUpkeep(db, h, player.id, dm, window.today, o)));
    }
  } else if (o.op === "supply") {
    if (o.action === "giveStock" && o.recipient === "character") {
      const { lookupLimit } = await import("./mailApi");
      await lookupLimit(access);
    }
    const trade = await saveSupply(db, h, player.id, dm, at, o, guard);
    batch.push(...(Array.isArray(trade) ? trade : [trade]));
  } else if (o.op === "mineRates") {
    const version = number(o.version, 0, Number.MAX_SAFE_INTEGER - 1);
    const yields = { ...defaultMineRates.yields };
    const prices = { ...defaultMineRates.prices };
    for (const ore of marketOres) {
      yields[ore] = number(o.yields?.[ore], 1, mineLimits.yield);
      prices[ore] = number(o.prices?.[ore], 1, mineLimits.price);
    }
    const commissionPercent =
      o.commissionPercent === undefined
        ? (await readMineRates(db)).commissionPercent
        : number(o.commissionPercent, 0, 100);
    guard(mineVersionCheck, mineRatesKey, version);
    batch.push(
      db
        .prepare(
          "INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        )
        .bind(
          mineRatesKey,
          JSON.stringify({
            version: version + 1,
            yields,
            prices,
            commissionPercent,
          }),
        ),
    );
  } else if (o.op === "market") {
    const { key, write } = await marketSetting(db, hexId, o);
    guard(
      "coalesce((SELECT json_extract(value,'$.version') FROM settings WHERE key=?),0)=?",
      key,
      o.version,
    );
    batch.push(write);
  } else if (o.op === "setup") {
    batch.push(...(await setHoldingStatus(db, h, board, player.id, o.pending)));
  } else if (o.op === "forecast" || o.op === "attract" || o.op === "rent") {
    if (o.op === "attract" && dm)
      throw new ApiError(403, "Only the owner can set a settlement budget.");
    if (o.op === "attract" && o.authorize === true && o.budget) {
      const opening = await checkpointFood(db, target.id, at, territoryId);
      if (opening) batch.push(opening);
    }
    batch.push(
      ...(await saveForecast(db, target.id, player.id, territoryId, hexId, o)),
    );
  } else if (o.op === "rates") {
    const rates = { ...defaultWorkRates };
    for (const kind of Object.keys(rates) as (keyof WorkRates)[])
      rates[kind] = number(o.rates?.[kind], 1, 100000);
    batch.push(
      db
        .prepare("INSERT INTO geo_land_settings(actor_id,data) VALUES(?,?)")
        .bind(player.id, JSON.stringify({ workRates: rates })),
    );
  } else if (o.op === "chances") {
    const rates = Object.fromEntries(
      terrains.map((t) => [t, number(o.chance?.[t], 0, 100)]),
    );
    batch.push(
      db
        .prepare("INSERT INTO geo_land_settings(actor_id,data) VALUES(?,?)")
        .bind(player.id, JSON.stringify(rates)),
    );
  } else if (o.op === "population") {
    const residents =
      o.residents === null ? null : number(o.residents, 0, 100000000);
    const inUse =
      board.reserved +
      board.projects.filter(staffed).reduce((n, p) => n + p.workers, 0);
    if (
      residents !== null &&
      residents < board.workforce!.controlled &&
      Math.floor(Math.min(residents, board.workforce!.taxable ?? 0) / 2) < inUse
    )
      return fail(
        "Reduce assigned crews before lowering the available population.",
      );
    batch.push(
      db
        .prepare(
          "INSERT INTO geo_land_settings(character_id,force_id,actor_id,data) VALUES(?,?,?,?)",
        )
        .bind(
          target.id,
          "census:" + territoryId,
          player.id,
          JSON.stringify({ hexId, residents }),
        ),
      db
        .prepare(
          "UPDATE campaign_clocks SET revision=revision+1 WHERE character_id=?",
        )
        .bind(target.id),
    );
  } else if (o.op === "terms") {
    if (typeof o.service !== "string") return fail("Choose service terms.");
    await updateForce(access, board, batch, o.force, o.service);
    batch.push(
      db
        .prepare(
          "INSERT INTO geo_land_settings(character_id,force_id,actor_id,data) VALUES(?,?,?,?)",
        )
        .bind(
          target.id,
          o.force,
          player.id,
          JSON.stringify({ service: o.service }),
        ),
    );
  } else if (o.op === "placeImprovement") {
    p = await placeExisting(access, h, board, command, hash, batch, guard);
  } else if (o.op === "deposit" || o.op === "recordVein") {
    if (!isMineral(o.deposit?.mineral)) return fail("Choose a mineral.");
    const deposit = {
      mineral: o.deposit.mineral,
      grade: number(o.deposit.grade, 1, 100),
    };
    if (o.op === "recordVein") {
      if (
        !h.cells.includes(o.cell) ||
        parcelWork(board, o.cell).some(
          (w) =>
            w.kind === "prospect" &&
            w.status !== "cancelled" &&
            (w.status !== "done" || w.vein),
        )
      )
        return fail(
          "Choose a controlled subhex without a known vein or pending survey.",
        );
      const id = crypto.randomUUID();
      p = {
        id,
        cell: o.cell,
        kind: "prospect",
        title: catalog.prospect,
        request: "",
        status: "done",
        progress: 100,
        area: 0,
        workers: 0,
        allocations: [],
        opened: at,
        closedAt: at,
        vein: id,
      };
    } else {
      const site = board.projects.find(
        (v) =>
          v.id === o.id &&
          v.status === "done" &&
          (v.kind === "mine" || v.kind === "prospect"),
      );
      if (!site?.vein) return fail("Choose a discovered vein.");
      p = board.projects.find(
        (v) =>
          v.kind === "prospect" &&
          v.cell === site.cell &&
          v.status === "done" &&
          v.id === site.vein &&
          v.vein === v.id,
      );
      if (!p) return fail("Verify the original survey first.");
      const mine = board.projects.find(
        (v) =>
          v.kind === "mine" &&
          v.status === "done" &&
          v.vein === site.vein &&
          v.cell === site.cell,
      );
      if (mine) {
        if (board.heldAt == null) await closeBeforeChange();
        mine.deposit = deposit;
        linked.push(mine);
      }
    }
    p.deposit = deposit;
    p.result = discoveryReport(deposit);
  } else if (o.op === "create") {
    if (
      !h.cells.includes(o.cell) ||
      typeof o.kind !== "string" ||
      !Object.hasOwn(catalog, o.kind)
    )
      return fail("Select a controlled parcel and order.");
    const work = parcelWork(board, o.cell),
      terrain = h.memories.find(
        (m) => m.cellKey === o.cell && m.terrain,
      )?.terrain;
    const blocked = restriction(
      o.kind,
      terrain,
      work,
      board.farms.includes(o.cell),
      board.mappedFields?.includes(o.cell),
    );
    if (blocked) return fail(blocked);
    const custom = o.kind === "custom";
    p = {
      id: crypto.randomUUID(),
      cell: o.cell,
      kind: o.kind,
      terrain,
      title: custom ? text(o.title, 80, true) : catalog[o.kind],
      request: text(o.request, 1000, custom),
      area: usesSpace(o.kind)
        ? number(o.area, 1, availableArea(o.kind, terrain, work))
        : 0,
      status: custom ? "requested" : "active",
      progress: 0,
      workers: 0,
      allocations: [],
      opened: at,
    };
    if (o.kind === "mine")
      p.vein = work.find((w) => w.kind === "prospect" && w.vein)?.vein;
    if (custom && !dm) {
      p.discussion = "order:" + p.id;
      p.orderPlace = [h.name, h.code, p.cell].join(" · ");
    }
    if (o.kind === "orchard") {
      const choice =
        o.orchardPolicy === undefined ? defaultOrchardPolicy : o.orchardPolicy;
      if (!validOrchardPolicy(choice))
        return fail("Select how to use the fruit.");
      p.orchardPolicy = choice;
    }
    if (o.kind !== "custom") {
      assign(board, p, o.workers, o.allocations);
      p.started = at;
      scheduleWork(p, at, workBudget(board.rates, o.kind, p.area));
    }
  } else if (o.op === "plant" || o.op === "match" || o.op === "orchardPolicy") {
    p = board.projects.find((j) => j.id === o.id);
    if (p && p.status !== "done") return fail("Confirm the improvement first.");
    const book = (await holdingRecord(access, territoryId, h)).capacity;
    const site = book?.sites.find((v) => v.id === o.id);
    if (
      !book ||
      book.revision !== revision ||
      !site?.editable ||
      !h.cells.includes(site.cell) ||
      (!p && !site.mapped)
    )
      throw stale();
    if (o.op === "orchardPolicy") {
      if (p?.kind !== "orchard" || !validOrchardPolicy(o.policy))
        return fail("Choose a confirmed orchard and how to use its fruit.");
      p.orchardPolicy = o.policy;
    } else {
      let change: { mix: Mix } | { match: string | null };
      if (o.op === "plant") {
        if (site.kind !== "field" || !validMix(o.mix))
          return fail(
            "Use whole percentages totaling 100 for prepared fields.",
          );
        const { cereal, cotton, pasture } = o.mix;
        change = { mix: { cereal, cotton, pasture } };
      } else {
        if (o.source !== null) {
          const source = book.provisional.find((s) => s.id === o.source);
          if (
            !source ||
            source.quantity <= source.matched ||
            !compatible(site.kind, source.unit)
          )
            return fail("Choose an unmatched record of the same kind.");
        }
        change = { match: o.source };
      }
      if (p) {
        if ("mix" in change) p.mix = change.mix;
        else p.match = change.match ?? undefined;
      } else {
        batch.push(
          saveFieldPlan(
            db,
            target.id,
            player.id,
            territoryId,
            hexId,
            site.cell,
            change,
          ),
          db
            .prepare(
              "INSERT INTO campaign_clocks(character_id,revision) VALUES(?,1) ON CONFLICT(character_id) DO UPDATE SET revision=revision+1",
            )
            .bind(target.id),
        );
      }
    }
  } else {
    p = board.projects.find((j) => j.id === o.id);
    if (!p || !h.cells.includes(p.cell)) throw stale();
    if (p.discussion && o.op !== "cancel" && o.op !== "note")
      return fail("Write the ruling in the order discussion.");
    switch (o.op) {
      case "note":
        p.note = text(o.note, 2000);
        break;
      case "approve":
      case "deny":
        if (p.status !== "requested") throw stale();
        p.reason = text(o.reason, 500, o.op === "deny");
        p.note = text(o.note, 2000);
        p.status = o.op === "approve" ? "active" : "denied";
        if (o.op === "approve" && p.engineerFor) {
          const mine = board.projects.find(
            (v) =>
              v.id === p!.engineerFor &&
              v.cell === p!.cell &&
              v.kind === "mine" &&
              v.status === "done",
          );
          if (!mine)
            return fail(
              "That mine is no longer available. Deny the request to close it.",
            );
          mine.mining = {
            ...(mine.mining ?? { miners: 0, since: 0 }),
            dwarfAvailable: true,
          };
          linked.push(mine);
          p.status = "done";
          p.progress = 100;
          p.closedAt = at;
          p.result =
            "A dwarven engineer is available. Hire them in Monthly accounts for 300 gp per month.";
        } else if (o.op === "approve") p.started = at;
        else p.closedAt = at;
        notice = o.op === "approve" ? "Approved" : "Denied";
        break;
      case "duration":
        if (p.status !== "active" && p.status !== "paused") throw stale();
        if (o.workerDays === null) delete p.timer;
        else {
          if (
            typeof o.workerDays !== "number" ||
            Math.round(o.workerDays * 100) / 100 !== o.workerDays
          )
            return fail("Enter worker-days with up to two decimal places.");
          scheduleWork(
            p,
            at,
            number(Math.round(o.workerDays * 100), 1, 10000000) *
              (workDay / 100),
          );
        }
        break;
      case "progress": {
        if (p.status !== "active" && p.status !== "review") throw stale();
        const released = p.status === "review";
        p.progress = number(o.progress, 0, 100);
        if (o.note !== undefined) p.note = text(o.note, 2000);
        // Never reclaim a crew already released and perhaps working elsewhere.
        p.status =
          p.progress === 100 ? "review" : released ? "paused" : "active";
        if (p.status === "review") p.readyAt ??= at;
        else delete p.readyAt;
        scheduleWork(p, at, undefined, true);
        break;
      }
      case "pause":
        if (p.status !== "active") throw stale();
        p.status = "paused";
        scheduleWork(p, at);
        break;
      case "crew":
      case "resume":
        if (
          p.status !== "paused" &&
          (o.op === "resume" || p.status !== "active")
        )
          throw stale();
        assign(
          board,
          p,
          o.op === "crew" ? o.workers : p.workers,
          o.op === "crew" ? o.allocations : p.allocations,
        );
        p.status = "active";
        scheduleWork(p, at);
        break;
      case "cancel":
        if (!["requested", "active", "paused"].includes(p.status))
          throw stale();
        p.status = "cancelled";
        p.closedAt = at;
        scheduleWork(p, at);
        break;
      case "complete":
        if (p.status !== "review" || p.progress !== 100) throw stale();
        if (p.kind === "orchard") {
          p.firstCropYear = nextCropYear(
            (await readWorldCalendar(db)).calendar,
            at,
          );
          if (p.firstCropYear == null)
            return fail(
              "Set an All-Harvest date before confirming this orchard.",
            );
        }
        p.note = text(o.note, 2000);
        p.reason = text(o.reason, 500);
        await finish(access, h, board, p, command, hash, batch, guard);
        await applyEffects(access, board, batch, p, o.effects, command, hash);
        p.status = "done";
        p.closedAt = at;
        scheduleWork(p, at, undefined, true);
        notice = "Completed";
        break;
      default:
        return fail("Choose an available land order.");
    }
  }
  for (const project of p ? [...linked, p] : []) {
    const { note, roll, chance, match, ...visible } = project;
    batch.push(
      db
        .prepare(
          `INSERT INTO geo_land_log(project,character_id,territory_id,hex_id,cell_key,actor_id,operation,data,private_data)
           VALUES(?,?,?,?,?,?,?,?,coalesce(?,(SELECT private_data FROM geo_land_current WHERE project=?),'{}'))`,
        )
        .bind(
          project.id,
          target.id,
          h.territoryId,
          h.hexId,
          project.cell,
          player.id,
          o.op,
          JSON.stringify(visible),
          // Player projections exclude private data. Carry it forward inside the transaction.
          dm ? JSON.stringify({ note, roll, chance, match }) : null,
          project.id,
        ),
    );
    if (project.discussion && o.op === "create") {
      batch.push(
        db
          .prepare(
            `INSERT INTO order_chat_lines(thread,revision,opening,player_id,actor_id,kind,body,zone)
        VALUES(?,1,(SELECT id FROM geo_land_current WHERE project=?),?,?,'request',?,
        coalesce((SELECT value FROM settings WHERE key='campaignTimeZone'),'UTC'))`,
          )
          .bind(
            project.discussion,
            project.id,
            target.player_id,
            player.id,
            project.request,
          ),
      );
    }
    if (notice && p && p.id === project.id) {
      const id = crypto.randomUUID();
      const effects = p.effects;
      const body = [
        h.name + " · " + h.code + " · " + p.cell,
        p.title + " — " + notice,
        p.result,
        p.reason,
        ...[effects?.military, effects?.economy].map(
          (x) =>
            x &&
            x.label +
              " " +
              (x.value >= 0 ? "+" : "") +
              x.value +
              (x.percent ? "%" : ""),
        ),
        effects?.treasury &&
          "Treasury " +
            (effects.treasury.delta > 0 ? "+" : "") +
            effects.treasury.delta +
            " " +
            effects.treasury.coin,
        effects?.troops &&
          effects.troops.type +
            " " +
            (effects.troops.delta > 0 ? "+" : "") +
            effects.troops.delta,
      ]
        .filter(Boolean)
        .join("\n");
      batch.push(
        ...(await noticeStatements(db, {
          threadId: id,
          commandId: "land:" + id,
          source: { kind: "land.project", id: p.id, revision: revision + 1 },
          recipient: {
            voice: "character",
            characterId: target.id,
            playerId: target.player_id,
          },
          subject: (notice + " · " + p.title).slice(0, 100),
          body,
        })),
      );
    }
  }
  const result = { ok: true, ...(p ? { projectId: p.id } : {}) };
  batch.push(
    db
      .prepare(
        "INSERT INTO command_receipts(actor_id,mutation_id,action,character_id,payload_hash,response,created_at) VALUES(?,?,?,?,?,?,?)",
      )
      .bind(
        player.id,
        commandId,
        access.action,
        target.id,
        hash,
        JSON.stringify(result),
        now,
      ),
  );
  try {
    await access.batch(batch);
  } catch (error) {
    if (/constraint/i.test(String(error))) throw stale();
    throw error;
  }
  return result;
}
