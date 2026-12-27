import { legacyLocalKey } from "../shared/geography";
import { landmarks, terrains } from "../shared/knowledge";
import type {
  LegacyRecord,
  LegacyTerritory,
  Holding,
} from "../shared/legacyScouting";
import { ApiError } from "./errors";
import { unsafeSummary } from "../shared/scoutSigns";
import type { SessionAccess } from "./permissions";
import type { Row } from "./ruleContext";
import { memory, rememberedCells, scoutingHistory } from "./knowledge";
import { readLand, changeLand } from "./land";
import { controlAction } from "./control";
import { holdingRecord } from "./holding";
import { playerOwnedSQL } from "./ownership";
import { pendingTradeSql } from "./tradeBook";
import { economyOverview } from "./economy";

const occupied = `SELECT 1 FROM geo_territories l JOIN territories t ON t.id=l.territory_id
 WHERE l.hex_id=? AND (t.active=1 OR EXISTS(SELECT 1 FROM geo_custody k WHERE k.territory_id=t.id)) AND l.territory_id<>?`;

async function holdings(
  access: SessionAccess,
  territoryId?: string,
  renaming = false,
) {
  const id = access.target.id;
  const sql = `SELECT json_group_array(json_object('territoryId',territory_id,
   'hexId',hex_id,'characterId',character_id,'code',code,'name',name,'cells',json(cells))) list
 FROM (SELECT h.territory_id,h.hex_id,h.character_id,g.code,coalesce(json_extract(t.data,'$.name'),'') name,
   h.cells
 FROM (SELECT territory_id,hex_id,character_id,json_group_array(cell_key) cells FROM
  (SELECT * FROM geo_holding_control WHERE character_id=? ${territoryId ? "AND territory_id=?" : ""}
   ORDER BY territory_id,hex_id,cell_key)
  GROUP BY territory_id,hex_id,character_id) h
 JOIN territories t ON t.id=h.territory_id JOIN geo_hexes g ON g.id=h.hex_id
 WHERE coalesce(json_extract(t.data,'$.characterId'),t.character_id)=t.character_id
 AND ${playerOwnedSQL}
 ORDER BY h.territory_id,h.hex_id)`;
  const args = territoryId ? [id, territoryId] : [id];
  const raw = (await access.db
    .prepare(sql)
    .bind(...args)
    .first<{ list: string }>())!.list;
  // The final check runs after the write. Check every control cell and owner
  // again, excluding only the name the command has deliberately changed.
  if (renaming)
    access.requireCurrent(
      "json_remove((" + sql + "),'$[0].name')=json_remove(?,'$[0].name')",
      ...args,
      raw,
    );
  else access.requireCurrent("(" + sql + ")=?", ...args, raw);
  return { ok: true, characterId: id, holdings: JSON.parse(raw) as Holding[] };
}

// The final session barrier in holdings rechecks the grant after the read.
// Even a present owner sees only dated evidence here. Exploration continues
// to require a verified visit through world.local.
async function property(access: SessionAccess, input: Row) {
  const { territoryId, hexId } = input;
  const [holding] = (
    await holdings(
      access,
      territoryId,
      access.action === "world.order" && input.order?.op === "rename",
    )
  ).holdings;
  if (
    !holding ||
    holding.territoryId !== territoryId ||
    holding.hexId !== hexId
  )
    throw new ApiError(
      404,
      "This holding is unavailable for the selected character.",
    );
  const location = await access.db
    .prepare(
      `SELECT r.name AS region, ${pendingTradeSql(false)} AS trade,
  coalesce(json_array_length(t.data,'$.assets'),0) assetCount,
  CASE WHEN a.account_id IS NOT NULL THEN json_object('pp',coalesce(b.pp,0),'gp',coalesce(b.gp,0),
   'sp',coalesce(b.sp,0),'cp',coalesce(b.cp,0)) END coins
  FROM geo_hexes h JOIN geo_regions r ON r.id=h.region_id
  JOIN territories t ON t.id=? AND t.character_id=? AND t.active=1
  LEFT JOIN treasury_access a ON a.territory_id=t.id AND a.character_id=t.character_id AND a.permission='owner'
  LEFT JOIN account_totals b ON b.account_id=a.account_id WHERE h.id=?`,
    )
    .bind(territoryId, holding.characterId, hexId)
    .first<{
      region: string;
      trade: number;
      assetCount: number;
      coins: string | null;
    }>();
  if (!location) throw stale();
  const controlled = new Set(holding.cells);
  const memories = rememberedCells(
    hexId,
    await memory(access, hexId, true),
    true,
  ).flatMap(({ place, ...fact }) =>
    place.cellKey && controlled.has(place.cellKey) && fact.level !== "Rumored"
      ? [{ ...fact, cellKey: place.cellKey }]
      : [],
  );
  const { scouted, scoutedDates } = await scoutingHistory(access, hexId);
  const { coins, trade, ...summary } = location;
  return {
    ok: true,
    ...holding,
    land: await readLand(access, holding, memories),
    ...summary,
    ...(trade ? { tradeRequests: trade } : {}),
    balance: coins ? JSON.parse(coins) : undefined,
    memories,
    scouted: scouted.filter((k) => controlled.has(k)),
    scoutedDates: Object.fromEntries(
      Object.entries(scoutedDates).filter(([k]) => controlled.has(k)),
    ),
  };
}

// DM-only, read-only inventory. Use a single consistent D1 batch. No
// adjudication, completion, disclosure, notifications or campaign writes.
async function inventory(access: SessionAccess) {
  const db = access.db;
  const [campaign, grants, records] = await db.batch<Row>([
    db.prepare("SELECT id FROM geo_campaign"),
    db.prepare(`SELECT t.id,t.character_id, t.active AND c.active AS active, ${playerOwnedSQL} AS player_owned, ${pendingTradeSql(true)} AS trade,
    (SELECT count(*) FROM json_each((SELECT a.data FROM geo_land_settings a
      WHERE a.force_id='trade/stores/'||t.id AND a.character_id=t.character_id
      AND a.id>coalesce((SELECT max(id) FROM geo_land_settings WHERE force_id='trade/reset/'||t.id),0)
      ORDER BY a.id DESC LIMIT 1),'$.entries') j WHERE json_extract(j.value,'$.used') IS NULL) AS materials,
    json_extract(c.data,'$.name') AS character,
    json_extract(t.data,'$.name') AS name,trim(coalesce(json_extract(t.data,'$.hexNumber'),'')) AS label,
    json_extract(t.data,'$.characterId') AS original_owner,
    l.hex_id, h.code, candidate.hex_id AS candidate,
    (SELECT count(*) FROM geo_domain_cells d WHERE d.territory_id=t.id) cell_count,
    EXISTS(SELECT 1 FROM geo_custody k WHERE k.territory_id=t.id) npc,
    (SELECT count(*) FROM geo_territories a JOIN territories b ON b.id=a.territory_id
     WHERE a.hex_id=coalesce(l.hex_id,candidate.hex_id) AND b.active=1 AND b.id<>t.id) AS rival,
    (SELECT count(*) FROM geo_hexes m WHERE m.code=upper(trim(json_extract(t.data,'$.hexNumber')))) AS matches
    FROM territories t JOIN characters c ON c.id=t.character_id
    LEFT JOIN geo_territories l ON l.territory_id=t.id
    LEFT JOIN geo_hexes h ON h.id=l.hex_id
    LEFT JOIN geo_candidates candidate ON candidate.territory_id=t.id ORDER BY t.id`),
    db.prepare(`SELECT r.kind,r.id,r.character_id,r.territory_id,r.hex_key,r.updated_at,g.cell_key,
   json_extract(r.data,'$.characterId') pc,json_extract(r.data,'$.territoryId') parent,
   json_extract(r.data,'$.hexNumber') original,json_extract(r.data,'$.missionId') mission,
   json_extract(r.data,'$.hexId') card,json_extract(r.data,'$.status') status,
   json_extract(r.data,'$.captured') AS captured,json_extract(r.data,'$.dmRevealed') manual,json_extract(r.data,'$.resultsViewedAt') opened,
   json_extract(r.data,'$.completedAt') completed,
   s.fact_id,s.mission success, a.report
   FROM records r JOIN geo_legacy_records g ON g.kind=r.kind AND g.record_id=r.id
   LEFT JOIN geo_holding_success s ON r.kind='scouting' AND s.mission=r.id
   LEFT JOIN geo_holding_reports a ON r.kind='scouting' AND a.mission=r.id
   ORDER BY r.territory_id,r.kind,r.id`),
  ]);
  const candidates = new Map<string, number>();
  for (const r of grants.results)
    if (r.candidate)
      candidates.set(r.candidate, (candidates.get(r.candidate) ?? 0) + 1);
  function holdingIssue(r: Row) {
    if (r.npc) return;
    if (!r.active) return "Inactive territory or character";
    if ((r.original_owner ?? r.character_id) !== r.character_id)
      return "Controller changed";
    if (r.rival && !r.cell_count) return "Competing linked holding";
    if (r.hex_id)
      return r.label && r.code !== r.label.toUpperCase()
        ? "Printed label changed. Permanent link retained."
        : undefined;
    if (r.matches > 1) return "Ambiguous regional code";
    if (!r.candidate) return "No matching regional code";
    return (candidates.get(r.candidate) ?? 0) > 1
      ? "Competing claims"
      : "Awaiting confirmation";
  }
  const territories: LegacyTerritory[] = grants.results.map((r) => ({
    territoryId: r.id,
    ...(r.trade ? { tradeRequests: r.trade } : {}),
    ...(r.materials ? { materialRequests: r.materials } : {}),
    characterId: r.character_id,
    name: r.name || r.id,
    character: r.npc ? "NPC management" : r.character || r.character_id,
    active: !!r.active,
    cellCount: r.cell_count,
    npc: !!r.npc,
    label: r.label,
    hexId: r.hex_id ?? undefined,
    missions: 0,
    cards: 0,
    controlled: !!(
      r.active &&
      r.player_owned &&
      r.hex_id &&
      r.cell_count &&
      (r.original_owner ?? r.character_id) === r.character_id
    ),
    canLink: !!(
      r.active &&
      !r.hex_id &&
      (r.original_owner ?? r.character_id) === r.character_id
    ),
    candidate: r.candidate ?? undefined,
    problem: holdingIssue(r),
  }));
  const parents = new Map(territories.map((t) => [t.territoryId, t]));
  const cards = new Map<string, number>();
  const visible = new Set<string>();
  const key = (r: Row) =>
    JSON.stringify([
      r.territory_id,
      r.character_id,
      legacyLocalKey(String(r.original)) ?? String(r.original),
    ]);
  for (const r of records.results) {
    if (r.kind === "hex") cards.set(key(r), (cards.get(key(r)) ?? 0) + 1);
    if (
      r.kind === "scouting" &&
      r.status === "completed" &&
      typeof r.opened === "string" &&
      r.opened.trim()
    )
      visible.add(key(r));
  }
  const rows: LegacyRecord[] = records.results.map((r) => {
    const t = parents.get(r.territory_id);
    const card = r.kind === "hex",
      scout = r.kind === "scouting";
    if (t && card) t.cards++;
    if (t && scout) t.missions++;
    const original = String(r.original ?? "");
    const cellKey = r.kind === "custom" ? undefined : legacyLocalKey(original);
    const opened = typeof r.opened === "string" ? r.opened.trim() : "";
    const manual = card && r.manual === 1,
      center = card && !r.captured && cellKey === "4.4";
    const cardCount = cards.get(key(r)) ?? 0;
    function checkRecord() {
      if (!t) return "Unknown territory";
      if (!t.active && !t.npc) return "Inactive owner or holding";
      if (
        t.characterId !== r.character_id ||
        (r.pc ?? r.character_id) !== r.character_id
      )
        return "Character alias or changed control";
      const originalId = card ? r.card : r.mission;
      if (
        (r.parent ?? r.territory_id) !== r.territory_id ||
        (originalId ?? r.id) !== r.id
      )
        return "Original IDs disagree";
      if (card || scout) {
        if (!cellKey || (card && legacyLocalKey(String(r.hex_key)) !== cellKey))
          return "Invalid or conflicting coordinate";
        if (cardCount > 1) return "Conflicting hex cards";
        if (t.hexId && !r.cell_key) return "Missing cell";
      }
      if (scout && r.status === "completed" && r.opened && !opened)
        return "Check report opening date";
    }
    function classify(): LegacyRecord["state"] {
      if (card) return "Card";
      if (!scout) return "Order";
      if (r.status === "failed") return "Failed";
      if (r.status !== "completed") return "Other";
      if (!opened) return "Pending";
      if (!r.success) return "Check";
      if (r.fact_id) return "Snapshot";
      if (r.report) return "Reviewed";
      return "Opened";
    }
    const conflict = checkRecord();
    const state = classify();
    function reviewIssue() {
      if (conflict) return conflict;
      if (!t?.hexId) return "No permanent parent";
      if (scout && !cardCount && !r.report)
        return "No old card. Keep mission evidence.";
      if (state === "Opened") return "Missing historical description";
    }
    const issue = reviewIssue();
    return {
      id: r.id,
      kind: r.kind,
      characterId: r.character_id,
      territoryId: r.territory_id ?? "",
      original,
      canReview: !!(state === "Opened" && t?.controlled && !conflict),
      awaitingLink: !!(
        scout &&
        opened &&
        r.status === "completed" &&
        t?.canLink &&
        !conflict
      ),
      cellKey,
      updated: r.updated_at,
      completed: r.completed ?? "",
      opened,
      status: r.status ?? "",
      issue,
      manual,
      center,
      previouslyVisible: !!(
        card &&
        t?.active &&
        (center || manual || visible.has(key(r)))
      ),
      state,
      reviewed: r.report ?? undefined,
    };
  });
  return { ok: true, campaignId: campaign.results[0].id, territories, rows };
}

const stale = () =>
  new ApiError(
    409,
    "The holding or report changed. Refresh and review it again.",
  );
async function link(access: SessionAccess, input: Row) {
  const { hexId, territoryId, label } = input;
  const id = access.target.id,
    db = access.db;
  const check = `SELECT 1 FROM territories t JOIN geo_hexes h ON h.id=? AND h.region_id='damocles'
 WHERE t.id=? AND t.active=1 AND t.character_id=? AND trim(coalesce(json_extract(t.data,'$.hexNumber'),''))=?
 AND coalesce(json_extract(t.data,'$.characterId'),t.character_id)=t.character_id
 AND NOT EXISTS(SELECT 1 FROM geo_territories WHERE territory_id=t.id AND hex_id<>h.id)
 AND NOT EXISTS(${occupied})`;
  const args = [hexId, territoryId, id, label, hexId, territoryId];
  if (
    !(await db
      .prepare(check)
      .bind(...args)
      .first())
  )
    throw stale();
  access.requireCurrent("EXISTS(" + check + ")", ...args);
  await access.batch([
    db
      .prepare(
        "INSERT INTO geo_local_maps(hex_id) VALUES(?) ON CONFLICT(hex_id) DO NOTHING",
      )
      .bind(hexId),
    db
      .prepare(
        "INSERT INTO geo_territories(territory_id,hex_id) VALUES(?,?) ON CONFLICT(territory_id) DO NOTHING",
      )
      .bind(territoryId, hexId),
  ]);
  return { ok: true, hexId };
}

async function approve(access: SessionAccess, input: Row) {
  const { mission, territoryId, hexId, cellKey, opened, terrain, landmark } =
    input;
  const pc = access.target.id;
  const source = input.source.trim(),
    date = input.date.trim(),
    description = input.description.trim();
  if (
    !source ||
    source.length > 80 ||
    !date ||
    date.length > 60 ||
    !description ||
    description.length > 500 ||
    unsafeSummary({ description, source, date }) ||
    (terrain !== undefined && !terrains.includes(terrain)) ||
    (landmark !== undefined &&
      (!landmarks.includes(landmark) || landmark === "Dungeon"))
  )
    throw new ApiError(
      400,
      "Check the source, date, player summary and map symbol.",
    );
  const eligible = `SELECT 1 FROM geo_holding_success s
 WHERE s.mission=? AND s.character_id=? AND s.territory_id=? AND s.hex_id=? AND s.cell_key=? AND s.opened=? AND s.fact_id IS NULL
 AND EXISTS(SELECT 1 FROM geo_holding_control h JOIN territories t ON t.id=h.territory_id
 WHERE h.territory_id=s.territory_id AND h.character_id=s.character_id AND h.hex_id=s.hex_id AND h.cell_key=s.cell_key
 AND coalesce(json_extract(t.data,'$.characterId'),t.character_id)=t.character_id)
 AND (SELECT count(*) FROM records r WHERE r.kind='hex' AND r.character_id=s.character_id AND r.territory_id=s.territory_id
 AND (trim(json_extract(r.data,'$.hexNumber'))=s.cell_key OR trim(json_extract(r.data,'$.hexNumber'))||'.0'=s.cell_key))<=1`;
  const args = [mission, pc, territoryId, hexId, cellKey, opened];
  const db = access.db;
  if (
    !(await db
      .prepare(eligible)
      .bind(...args)
      .first())
  )
    throw stale();
  access.requireCurrent("EXISTS(" + eligible + ")", ...args);
  await access.run(
    db
      .prepare(
        `INSERT INTO geo_holding_reports(mission,character_id,territory_id,hex_id,cell_key,opened,campaign_date,source,report,terrain,landmark,actor_id)
   VALUES(?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(mission) DO NOTHING`,
      )
      .bind(
        ...args,
        date,
        source,
        description,
        terrain ?? null,
        landmark ?? null,
        access.player.id,
      ),
  );
  const same = await db
    .prepare(
      `SELECT 1 FROM geo_holding_reports WHERE mission=? AND character_id=? AND territory_id=? AND hex_id=? AND cell_key=? AND opened=?
   AND campaign_date=? AND source=? AND report=? AND terrain IS ? AND landmark IS ?`,
    )
    .bind(...args, date, source, description, terrain ?? null, landmark ?? null)
    .first();
  if (!same) throw stale();
  return { ok: true, mission };
}
export async function legacyAction(access: SessionAccess, input: Row) {
  switch (access.action) {
    case "world.legacy":
      return inventory(access);
    case "world.linkTerritory":
      return link(access, input);
    case "world.legacyReport":
      return approve(access, input);
    case "world.holdings":
      return holdings(access);
    case "world.control":
    case "world.controlPreview":
      return controlAction(access, input);
    case "world.holdingReview":
      return holdingRecord(access, input.territoryId);
    case "world.economy":
      return economyOverview(access, input);
    case "world.holding": {
      const [grant] = (await holdings(access, input.territoryId)).holdings;
      if (!grant || grant.hexId !== input.hexId)
        throw new ApiError(404, "This holding is unavailable.");
      return holdingRecord(access, input.territoryId, grant, input.orchardArea);
    }
    case "world.property":
      return property(access, input);
    case "world.order":
      return changeLand(access, input, () => property(access, input));
    default:
      throw new ApiError(400, "Unknown territory action.");
  }
}
