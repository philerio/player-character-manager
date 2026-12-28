import { netRentDelivery } from "../shared/rent";
import { playerOwnedSQL } from "./ownership";
import { accountView } from "./holdingAccounts";
import { landCapacity, type SiteEvidence } from "./capacity";
import { domainTaxRateSp } from "../shared/characterClasses";
import { marketNetwork, marketOutlook } from "./market";
import { readMineRates } from "./mineRates";
import { minePreviewSources } from "./mining";
import {
  forecastColumns,
  holdingForecast,
  foodKey,
  type HouseholdRecord,
} from "./harvest";
import { parseCalendar } from "./worldCalendar";
import { foodThrough, harvestWindow, campaignMonth } from "../shared/harvest";
import { dateAt } from "../shared/worldClock";
import { knownFields, mappedFieldsSql, type FieldPlan } from "./mappedFields";
import { memory, knownMapRecords } from "./knowledge";
import { legacyLocalKey } from "../shared/geography";
import type { HoldingParcel, HoldingRecord } from "../shared/holding";
import type { Holding } from "../shared/legacyScouting";
import {
  catalog,
  terrainWork,
  isBuilding,
  usesSpace,
  type Project,
} from "../shared/land";
import { cellSites, type MapCell } from "../shared/mapEditor";
import { ApiError } from "./errors";
import { workAtTime } from "./landTime";
import { visibleHex } from "./projections";
import {
  censusFor,
  censusRoll,
  reviewCount,
  visibleCount,
  summary,
} from "./census";
import type { SessionAccess } from "./permissions";
import type { Row } from "./ruleContext";

type Review = NonNullable<HoldingRecord["review"]>;
const count = (n: unknown) =>
  typeof n === "number" && Number.isSafeInteger(n) && n >= 0 ? n : undefined;

// Read a single consistent snapshot. No wallet initialization, draft maps,
// mission resolution, or population recalculation on inspection.
const header = `SELECT t.character_id, t.active AND c.active AS active,
 (SELECT since_ms FROM geo_custody WHERE territory_id=t.id) custody,
  (SELECT held_ms FROM geo_paused_holdings WHERE territory_id=t.id) AS held_ms,
  ${playerOwnedSQL} AS player_owned,
  EXISTS(SELECT 1 FROM geo_control_history g WHERE g.territory_id=t.id
    AND g.destination=t.id AND g.hex_id=l.hex_id
    AND json_extract(g.data,'$.effect.before')='Unclaimed'
    AND json_extract(g.data,'$.to')=t.character_id) AS granted,
  ${forecastColumns},
  coalesce((SELECT revision FROM campaign_clocks WHERE character_id=t.character_id),0) AS revision,
  json_extract(c.data,'$.name') AS character, json_extract(t.data,'$.name') AS name,
  json_extract(c.data,'$.class') AS class, json_extract(c.data,'$.level') AS level,
  json_extract(t.data,'$.payChurchTithe') AS tithe,
  json_extract(t.data,'$.characterId') AS original, json_extract(t.data,'$.population') AS population,
  trim(coalesce(json_extract(t.data,'$.hexNumber'),'')) AS label,
  CASE WHEN json_type(t.data,'$.assets')='array' THEN json_extract(t.data,'$.assets') END AS assets, g.id AS campaign,
  l.hex_id,h.code,r.name AS region, a.id AS account_id,
  coalesce(b.pp,0) pp,coalesce(b.gp,0) gp,coalesce(b.sp,0) sp,coalesce(b.cp,0) cp,
  (SELECT json_extract(s.data,'$.residents') FROM geo_land_settings s
   WHERE s.character_id=t.character_id AND s.force_id='census:'||t.id
   AND json_extract(s.data,'$.hexId')=l.hex_id ORDER BY s.id DESC LIMIT 1) AS residents
 FROM territories t JOIN characters c ON c.id=t.character_id CROSS JOIN geo_campaign g
 LEFT JOIN geo_territories l ON l.territory_id=t.id
 LEFT JOIN geo_hexes h ON h.id=l.hex_id LEFT JOIN geo_regions r ON r.id=h.region_id
 LEFT JOIN finance_accounts a ON a.entity_id=t.id AND a.kind='territory' AND a.slot='primary'
 LEFT JOIN account_totals b ON b.account_id=a.id WHERE t.id=?`;

const cards = `SELECT id, character_id, hex_key,
 json_extract(data,'$.characterId') AS pc, json_extract(data,'$.territoryId') AS parent,
 json_extract(data,'$.hexNumber') AS coord, json_extract(data,'$.hexId') AS card,
 json_extract(data,'$.dmRevealed') AS revealed, json_extract(data,'$.captured') AS captured,
 json_extract(data,'$.hexPopulationValue') AS residents,
 json_extract(data,'$.taxablePopulation') AS taxable,
 json_extract(data,'$.populationGroups') AS populationGroups,
 json_extract(data,'$.settlementName') AS settlementName,
 json_extract(data,'$.settlement') AS settlement,
 json_extract(data,'$.fieldCapacity') AS capacity,
 json_extract(data,'$.fieldExpansionCompletedAt') AS expanded,
 json_extract(data,'$.cerealFields') AS cereal,
 json_extract(data,'$.cottonFields') AS cotton,
 json_extract(data,'$.pastureFields') AS pasture,
 json_extract(data,'$.farmlandSettlementHexId') AS target,
 json_extract(data,'$.farmlandStartedAt') AS started,
 json_extract(data,'$.farmlandCompletedAt') AS completed
 FROM records WHERE territory_id=? AND kind='hex' ORDER BY id`;

export async function holdingRecord(
  access: SessionAccess,
  territoryId: string,
  grant?: Holding,
  orchardArea?: number,
): Promise<HoldingRecord & { ok: true }> {
  const dm =
    (access.action === "world.holdingReview" ||
      access.action === "world.order") &&
    access.player.role === "dm";
  if (!dm && !grant) throw new ApiError(403, "Choose an authorized holding.");
  if (
    orchardArea !== undefined &&
    (!Number.isInteger(orchardArea) || orchardArea < 1 || orchardArea > 100)
  )
    throw new ApiError(400, "Choose a valid planting area.");
  return readRecord(
    access.db,
    territoryId,
    dm,
    Date.now(),
    grant,
    access,
    undefined,
    orchardArea,
  );
}

export async function readRecord(
  db: D1Database,
  territoryId: string,
  dm: boolean,
  now: number,
  grant?: Pick<Holding, "characterId" | "hexId">,
  access?: SessionAccess,
  impact?: { lost: Set<string>; destroy: Set<string>; burned: Set<string> },
  orchardArea?: number,
  localOnly = false,
): Promise<HoldingRecord & { ok: true }> {
  const select = (sql: string) => db.prepare(sql).bind(territoryId);
  const [
    identity,
    control,
    legacy,
    opened,
    projects,
    farmland,
    map,
    directory,
  ] = await db.batch<Row>([
    select(header),
    select(
      "SELECT hex_id,character_id,cell_key FROM geo_domain_cells WHERE territory_id=? ORDER BY substr(cell_key,3),cell_key",
    ),
    select(cards),
    select(
      "SELECT DISTINCT cell_key,character_id FROM geo_holding_success WHERE territory_id=?",
    ),
    select(
      "SELECT id,hex_id,character_id,cell_key,data,json_extract(private_data,'$.match') AS matched FROM geo_land_current WHERE territory_id=? ORDER BY id",
    ),
    select(mappedFieldsSql),
    ...(dm
      ? [
          select(`SELECT j.key AS cell, json_extract(j.value,'$.populationGroups') AS populationGroups,
            json_extract(j.value,'$.hexPopulation') AS residents,
            json_extract(j.value,'$.taxablePopulation') AS taxable,
            json_extract(j.value,'$.landmark') landmark, json_extract(j.value,'$.siteName') siteName,
            json_extract(j.value,'$.directoryId') directoryId, json_extract(j.value,'$.sites') sites
            FROM geo_territories l JOIN geo_editor_maps m ON m.hex_id=l.hex_id,
            json_each(m.published,'$.cells') j WHERE l.territory_id=?`),
          select(`SELECT s.id,s.cell_key,s.name,s.kind FROM geo_sites s
       JOIN geo_territories l ON l.hex_id=s.hex_id WHERE s.kind<>'counter' AND l.territory_id=? ORDER BY s.id`),
        ]
      : []),
  ]);
  const h = identity.results[0];
  if (!h) throw new ApiError(404, "Holding not found.");
  const active =
    !!h.active &&
    !!h.player_owned &&
    (h.original ?? h.character_id) === h.character_id;
  const controlled =
    (active || (dm && h.custody != null)) &&
    control.results.length > 0 &&
    control.results.every(
      (c) => c.hex_id === h.hex_id && c.character_id === h.character_id,
    );
  if (
    !dm &&
    (!controlled ||
      h.character_id !== grant?.characterId ||
      h.hex_id !== grant?.hexId)
  )
    throw new ApiError(404, "This holding is unavailable.");
  // The owner's grant is checked again by holdings(). Also reject a transfer or
  // import changing the recorded controller before the response leaves the worker.
  access?.requireCurrent(
    `EXISTS(SELECT 1 FROM territories t LEFT JOIN geo_territories l ON l.territory_id=t.id
   WHERE t.id=? AND t.character_id=? AND l.hex_id IS ? AND json_extract(t.data,'$.characterId') IS ? AND (${playerOwnedSQL})=?)`,
    territoryId,
    h.character_id,
    h.hex_id,
    h.original,
    h.player_owned,
  );
  const review: Review | undefined = dm
    ? {
        issues: [],
        legacyPopulation: count(h.population),
        controlledResidents: count(h.residents),
        census: { sum: 0, recorded: 0 },
        taxable: { sum: 0, recorded: 0 },
        regionalSites: [],
      }
    : undefined;
  const flag = (reason: string, cell?: string) =>
    review?.issues.push({ reason, cell });
  if (h.custody != null)
    flag("NPC management. The economy and player access are off.");
  else if (!h.active) flag("Inactive territory or character.");
  else if (!h.player_owned)
    flag("No active player owner. The holding economy is off.");
  if ((h.original ?? h.character_id) !== h.character_id)
    flag("Recorded character differs from the current owner.");
  if (!h.hex_id)
    flag("No confirmed regional link. Check the printed code before linking.");
  else if (!control.results.length && h.active)
    flag(
      "Another active holding claims this hex. Resolve control before assigning land.",
    );

  if (h.hex_id && h.label && h.label.toUpperCase() !== h.code)
    flag("The printed code differs from the permanent map link.");
  if (!h.account_id && h.active && h.custody == null)
    flag("No primary treasury is linked.");
  const raw: Row[] = h.assets ? JSON.parse(h.assets) : [];
  const assets: HoldingRecord["assets"] = [];
  const assetKeys = new Set<string>();
  for (const a of raw) {
    if (!a || typeof a.type !== "string" || count(a.quantity) === undefined) {
      flag("An older asset needs a valid type and quantity.");
      continue;
    }
    const name = typeof a.name === "string" ? a.name.trim() : "";
    const key = JSON.stringify([a.type.trim(), name]).toLowerCase();
    if (assetKeys.has(key))
      flag("Possible duplicate asset · " + (name || a.type) + ".");
    assetKeys.add(key);
    assets.push({ type: a.type, name, quantity: a.quantity });
  }
  const record: HoldingRecord & { ok: true } = {
    ok: true,
    campaignId: h.campaign,
    territoryId,
    characterId: h.character_id,
    character:
      h.custody != null ? "NPC management" : h.character || h.character_id,
    name: h.name || territoryId,
    hexId: h.hex_id ?? undefined,
    code: h.code ?? undefined,
    region: h.region ?? undefined,
    controlled,
    npc: h.custody != null || undefined,
    heldAt: h.held_ms ?? undefined,
    assets: dm ? assets : assets.map((a) => ({ ...a, name: "" })),
    parcels: [],
    review,
    treasury: h.account_id
      ? {
          accountId: h.account_id,
          balance: { pp: h.pp, gp: h.gp, sp: h.sp, cp: h.cp },
        }
      : undefined,
  };
  if (!controlled) return record;
  const parcels = new Map<string, HoldingParcel>();
  for (const row of control.results)
    parcels.set(row.cell_key, {
      key: row.cell_key,
      work: [],
      review: dm ? { sites: [] } : undefined,
    });
  record.parcels = [...parcels.values()];
  const book = (await censusFor(db, h.character_id, territoryId, now, dm)).get(
    territoryId,
  );
  if (!book || book.row.hex_id !== h.hex_id || book.row.revision !== h.revision)
    throw new ApiError(409, "Holding changed. Refresh the register.");
  // A capture preview must use the same remaining population for its
  // dues, settlement mix and food checkpoint. This census is read-only in D1.
  if (impact) {
    for (const key of impact.lost) {
      delete book.state.cells[key];
      book.sources.delete(key);
    }
  }
  record.workforce = summary(book);
  record.taxRateSp = domainTaxRateSp({ class: h.class, level: h.level });
  record.payChurchTithe =
    h.tithe === 1 || String(h.tithe).toLowerCase() === "true";
  if (review) {
    review.revision = h.revision;
    review.basisPoints = book.state.rate;
    if (record.workforce.shortfall)
      flag(
        "The current crews exceed the available workforce. Existing assignments remain in place.",
      );
  }
  for (const p of record.parcels) {
    const count = visibleCount(book, p.key, dm);
    if (count) p.count = count;
    if (review && p.review) {
      const detail = reviewCount(book, p.key);
      p.review.census = detail;
      if (detail.conflict)
        flag(
          "Uploaded and recorded populations differ. Review the census.",
          p.key,
        );
      if (count?.residents !== undefined) {
        review.current = (review.current ?? 0) + count.residents;
        if (count.taxable === undefined)
          flag("Set the taxable population before assigning workers.", p.key);
        else
          review.currentTaxable = (review.currentTaxable ?? 0) + count.taxable;
      }
    }
  }

  const known = new Set([
    ...opened.results
      .filter((r) => r.character_id === h.character_id)
      .map((r) => r.cell_key),
  ]);
  const matches = new Map<string, Row[]>();
  for (const r of legacy.results) {
    const key = legacyLocalKey(String(r.coord));
    if (
      !key ||
      !parcels.has(key) ||
      legacyLocalKey(String(r.hex_key)) !== key ||
      r.character_id !== h.character_id ||
      (r.pc ?? r.character_id) !== r.character_id ||
      (r.parent ?? territoryId) !== territoryId ||
      (r.card ?? r.id) !== r.id
    ) {
      flag(
        "Legacy card " + r.id + " has conflicting identifiers or coordinates.",
      );
      continue;
    }
    if (
      (!r.captured && key === "4.4") ||
      r.revealed === 1 ||
      String(r.revealed).toLowerCase() === "true"
    )
      known.add(key);
    const list = matches.get(key) ?? [];
    list.push(r);
    matches.set(key, list);
  }
  const byId = new Map<string, string>();
  for (const [key, list] of matches) {
    if (list.length === 1) byId.set(list[0].id, key);
    else
      flag(
        "Multiple legacy cards refer to this parcel. Neither was counted.",
        key,
      );
  }
  for (const [key, list] of matches) {
    if (list.length !== 1 || (!dm && !known.has(key))) continue;
    const r = list[0],
      p = parcels.get(key)!;
    const residents = count(r.residents);
    if (p.review) {
      p.review.legacyTaxable = count(r.taxable);
      if (r.populationGroups)
        p.review.legacyGroups = JSON.parse(r.populationGroups);
    }
    if (known.has(key) && residents !== undefined)
      record.knownResidents = (record.knownResidents ?? 0) + residents;
    const cereal = count(r.cereal) ?? 0,
      cotton = count(r.cotton) ?? 0,
      pasture = count(r.pasture) ?? 0,
      capacity = count(r.capacity);
    const used = cereal + cotton + pasture;
    if (used && capacity === undefined) flag("Field capacity is missing.", key);
    if (capacity !== undefined && used > capacity)
      flag("Allocated fields exceed recorded capacity.", key);
    const target = byId.get(r.target);
    if ((r.started || r.completed) && (!target || target === key))
      flag("Check the settlement receiving these fields.", key);
    const label = visibleHex(
      { settlement: r.settlement, settlementName: r.settlementName },
      dm,
    );
    p.legacy = {
      expanded: r.expanded ? true : undefined,
      residents,
      settlement:
        (typeof label.settlementName === "string" && label.settlementName) ||
        undefined,
      fields:
        used || capacity ? { cereal, cotton, pasture, capacity } : undefined,
      farmland:
        r.started || r.completed
          ? {
              target: target && (dm || known.has(target)) ? target : undefined,
              completed: !!r.completed,
            }
          : undefined,
    };
    if (!Object.values(p.legacy).some((v) => v !== undefined)) delete p.legacy;
  }
  const evidence: SiteEvidence = new Map();
  for (const r of projects.results) {
    const parcel = parcels.get(r.cell_key);
    const p = JSON.parse(r.data) as Project;
    if (p.discussion || p.status === "cancelled" || p.status === "denied")
      continue;
    if (!parcel || r.hex_id !== h.hex_id || !Object.hasOwn(catalog, p.kind)) {
      flag("Project " + p.id + " needs a valid parcel or project type.");
      continue;
    }
    if (r.character_id !== h.character_id) {
      if (p.status !== "done" || !usesSpace(p.kind)) {
        flag("Check work recorded under a former owner.", parcel.key);
        continue;
      }
      flag(
        "Completed improvement from a previous owner. Check before production.",
        parcel.key,
      );
    }
    workAtTime(p, Math.min(now, record.heldAt ?? now));
    parcel.work.push({
      id: p.id,
      kind: p.kind,
      status: p.status,
      area: p.area,
      progress: p.progress,
      closedAt: p.closedAt,
      revision: r.id,
      ...(p.kind === "prospect" && p.status === "done" && p.vein === p.id
        ? { discovered: true, deposit: p.deposit }
        : {}),
    });
    evidence.set(p.id, {
      editable: r.character_id === h.character_id,
      firstCropYear: p.firstCropYear,
      orchardPolicy: p.orchardPolicy,
      mix: p.mix,
      deposit: p.deposit,
      vein: p.vein,
      match: r.matched ?? undefined,
    });
  }
  const mapped = new Map<string, FieldPlan>();
  const unseen = new Set<string>();
  if (farmland.results.length) {
    const visible = dm
      ? undefined
      : knownFields(
          (
            await (access
              ? memory(access, h.hex_id, true)
              : knownMapRecords(db, h.character_id, h.hex_id, true))
          ).map((m) => ({
            cellKey: m.cell_key,
            drawing: m.drawing,
            level: m.level,
          })),
        );
    for (const { cell, plan, card } of farmland.results) {
      const visibleCard =
        card && known.has(cell) && matches.get(cell)?.length === 1;
      if (!parcels.has(cell)) continue;
      if (visible && !visible.has(cell) && !visibleCard) {
        // A whole-hex grant includes the harvest from published farms.
        // Keep their coordinates and editing controls behind discovery.
        if (!h.granted || card) continue;
        unseen.add(cell);
      }
      mapped.set(cell, plan ? JSON.parse(plan) : {});
    }
  }
  if (impact) {
    record.parcels = record.parcels.filter((p) => !impact.lost.has(p.key));
    for (const p of record.parcels) {
      p.work = p.work.filter((w) => !impact.destroy.has(w.id));
      if (impact.burned.has(p.key)) mapped.delete(p.key);
      if (p.legacy) {
        if (impact.destroy.has("farm:" + p.key)) delete p.legacy.farmland;
        if (impact.destroy.has("fields:" + p.key)) {
          delete p.legacy.fields;
          delete p.legacy.expanded;
        }
      }
    }
    if (review)
      review.current = record.parcels.reduce(
        (sum, p) => sum + (p.count?.residents ?? 0),
        0,
      );
  }
  record.capacity = landCapacity(record, h.revision, evidence, assets, mapped);
  if (unseen.size)
    record.capacity.sites = record.capacity.sites.filter(
      (site) => !site.mapped || !unseen.has(site.cell),
    );
  if (!record.npc && access?.action !== "world.order") {
    record.rentRoll = censusRoll(book);
    record.harvest = holdingForecast(
      record,
      h.calendar,
      h.farm_plan,
      now,
      book.state.rate,
      h.food_checkpoint,
    );
    const preview =
      access?.action === "world.holding" ||
      access?.action === "world.holdingReview";
    const network =
      preview &&
      record.harvest &&
      record.hexId &&
      (!localOnly || book.row.miners != null)
        ? await marketNetwork(db, record.hexId, now, dm, true)
        : undefined;
    if (preview && review && record.controlled) {
      review.mineRates = network?.mineRates ?? (await readMineRates(db));
      if (record.harvest)
        review.minePreview = {
          month: campaignMonth(record.harvest.today + 1),
          sources: minePreviewSources(network?.sources ?? []),
        };
    }
    if (preview && record.harvest && record.treasury)
      record.monthlyAccounts = await accountView(
        db,
        record,
        h.calendar,
        h.food_checkpoint,
        network,
      );
    // The supply of unsold fruit in a household checkpoint must use the
    // same reachable buyers as the visible forecast.
    if (
      !localOnly &&
      record.hexId &&
      record.harvest &&
      (preview || record.capacity.sites.some((s) => s.orchardPolicy === "sell"))
    ) {
      Object.assign(
        record,
        await marketOutlook(db, record.hexId, now, dm, {
          record,
          calendar: parseCalendar(h.calendar),
          newArea: orchardArea,
          network,
          preview,
        }),
      );
    }
  }
  if (review) {
    const sites = new Map(directory.results.map((s) => [s.id, s]));
    for (const site of directory.results) {
      const target = parcels.get(site.cell_key);
      const entry = { id: site.id, name: site.name, kind: site.kind };
      if (target) target.review!.sites.push(entry);
      else review.regionalSites.push(entry);
    }
    for (const r of map.results) {
      const p = parcels.get(r.cell);
      if (!p) continue;
      const info = p.review!;
      info.residents = count(r.residents);
      info.taxable = count(r.taxable);
      if (r.populationGroups)
        info.populationGroups = JSON.parse(r.populationGroups);
      if (info.residents !== undefined) {
        review.census.recorded++;
        review.census.sum += info.residents;
      }
      if (info.taxable !== undefined) {
        review.taxable.recorded++;
        review.taxable.sum += info.taxable;
        if (info.residents === undefined || info.taxable > info.residents)
          flag("Check taxable residents against the total.", p.key);
      }
      const cell: MapCell = {
        siteName: r.siteName,
        landmark: r.landmark,
        directoryId: r.directoryId,
        sites: r.sites ? JSON.parse(r.sites) : [],
      };
      for (const site of cellSites(cell)) {
        if (site.directoryId) {
          const linked = sites.get(site.directoryId);
          if (linked && linked.cell_key === p.key) continue;
          flag("Check the settlement or site directory link.", p.key);
        }
        info.sites.push({
          name: site.siteName || site.landmark,
          kind: site.landmark,
        });
      }
    }
    if (review.legacyPopulation && review.current === undefined)
      flag(
        "The old holding has a population total. Allocate residents and taxable counts to their subhexes in Manage census.",
      );
    const incomplete =
      review.census.recorded < parcels.size ||
      review.taxable.recorded < parcels.size;
    if (incomplete)
      flag("Published census incomplete. Blank counts remain unknown.");
    // New holdings start at zero even when the published map is complete.
    // Keep the warning for incomplete censuses and actual older cards.
    if (
      review.legacyPopulation === 0 &&
      (incomplete || legacy.results.length > 0) &&
      (record.knownResidents === undefined || record.knownResidents > 0)
    )
      flag(
        "Check the legacy total of zero. Older imports could turn blank populations into zero.",
      );
    if (
      review.census.recorded === parcels.size &&
      review.controlledResidents !== undefined &&
      review.controlledResidents > review.census.sum
    )
      flag("Controlled residents exceed the published population.");
    if (
      review.controlledResidents !== undefined &&
      review.taxable.sum > review.controlledResidents
    )
      flag("Taxable residents exceed controlled residents.");
    const supplied = new Set(
      record.parcels.flatMap((p) =>
        p.legacy?.farmland?.completed && p.legacy.farmland.target
          ? [p.legacy.farmland.target]
          : [],
      ),
    );
    for (const p of record.parcels) {
      if (p.legacy?.fields && !p.legacy.expanded && !supplied.has(p.key))
        flag(
          "Check the origin of these field slots. No completed farmland links here.",
          p.key,
        );
      if (
        p.legacy?.residents === 0 &&
        p.legacy.settlement &&
        p.review?.residents === undefined
      )
        flag(
          "Check the legacy zero for this settlement against a census.",
          p.key,
        );
      const occupied = p.work.filter(
        (w) =>
          w.area > 0 &&
          usesSpace(w.kind) &&
          !terrainWork(w.kind) &&
          !isBuilding(w.kind) &&
          w.kind !== "timber",
      );
      const timberAndClearing = p.work.filter(
        (w) => terrainWork(w.kind) || w.kind === "timber",
      );
      if (
        [
          occupied,
          timberAndClearing,
          p.work.filter((w) => isBuilding(w.kind)),
        ].some((group) => group.reduce((sum, w) => sum + w.area, 0) > 100)
      )
        flag("Projects claim more than the available area.", p.key);
      if (occupied.length && (p.legacy?.farmland || p.legacy?.fields))
        flag("Check overlap between older farmland and map work.", p.key);
    }
  }
  return record;
}

// One due holding per scheduler rotation. Keep separate, non-tradable
// estimates so private census and legacy map details stay DM-only.
export async function checkpointFood(
  db: D1Database,
  characterId: string,
  at: number,
  territoryId?: string,
) {
  const raw = (
    await db
      .prepare("SELECT value FROM settings WHERE key='world.calendar'")
      .first<{ value: string }>()
  )?.value;
  if (!raw) return;
  let calendar;
  try {
    calendar = parseCalendar(raw);
  } catch (error) {
    if (error instanceof ApiError) return;
    throw error;
  }
  const window = harvestWindow(calendar, at);
  if (!window) return;
  const { today, next } = window;
  const boundary =
    today === next ? today : today - dateAt(calendar, today).day + 1;
  const due = await db
    .prepare(
      `SELECT t.id,l.hex_id AS hexId,${foodKey} AS key,s.value AS previous
    FROM territories t JOIN geo_territories l ON l.territory_id=t.id
    LEFT JOIN settings s ON s.key=${foodKey}
    WHERE t.character_id=? AND t.active=1 AND (? IS NULL OR t.id=?)
    AND NOT EXISTS(SELECT 1 FROM geo_paused_holdings WHERE territory_id=t.id)
    AND ${playerOwnedSQL}
    AND coalesce(json_extract(t.data,'$.characterId'),t.character_id)=t.character_id
    AND (s.value IS NULL OR json_extract(s.value,'$.active') IS NOT 1 OR json_extract(s.value,'$.accounts') IS NULL OR json_extract(s.value,'$.day')<?)
    AND EXISTS(SELECT 1 FROM geo_holding_control h WHERE h.territory_id=t.id AND h.character_id=t.character_id AND h.hex_id=l.hex_id)
    ORDER BY t.id LIMIT 1`,
    )
    .bind(characterId, territoryId ?? null, territoryId ?? null, boundary)
    .first<Row>();
  if (!due) return;
  const previous: HouseholdRecord = due.previous
    ? JSON.parse(due.previous)
    : {};
  const value: HouseholdRecord = {
    day: today,
    active: true,
    accounts: previous.accounts ?? { start: campaignMonth(today + 1) },
    lastMonth: previous.lastMonth,
    flows: previous.flows,
    reserves: previous.reserves,
  };
  for (const side of ["owner", "dm"] as const) {
    const record = await readRecord(db, due.id, side === "dm", at, {
      characterId,
      hexId: due.hexId,
    });
    if (
      !record.controlled ||
      record.characterId !== characterId ||
      record.hexId !== due.hexId
    )
      return;
    const f = record.harvest;
    if (!f || f.today !== today) return;
    if (side === "owner" && f.rent)
      value.rentSnapshot = {
        day: f.next,
        delivery: netRentDelivery(f.rent.delivery, record.payChurchTithe),
      };
    const old = previous[side];
    const carried = old && foodThrough(calendar, old, today);
    if (f.residents != null && f.opening != null)
      value[side] = {
        missing: previous.active ? carried?.missing : undefined,
        trade: carried?.trade.filter((r) => r.day > today),
        day: today,
        amount: f.opening,
        residents: f.residents,
        food: f.food,
        harvest: f.next,
        // An export collected on All-Harvest debits that year's crop only.
        ...(today === next && f.exported ? { exported: f.exported } : {}),
      };
  }
  return db
    .prepare(
      `INSERT INTO settings(key,value) VALUES(?,?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value
    WHERE settings.value IS ? AND (json_extract(settings.value,'$.active') IS NOT 1 OR json_extract(settings.value,'$.accounts') IS NULL OR json_extract(settings.value,'$.day')<json_extract(excluded.value,'$.day'))`,
    )
    .bind(due.key, JSON.stringify(value), due.previous);
}
