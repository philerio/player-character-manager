import {
  amount,
  netAtClose,
  type EconomyRow,
  type EconomyPage,
} from "../shared/economy";
import { purseValueInCopper } from "../shared/coins";
import { populationBoundary } from "./census";
import { partiesSql } from "./tradeBook";
import { playerOwnedSQL } from "./ownership";
import type { SessionAccess } from "./permissions";
import type { Row } from "./ruleContext";
import { ApiError } from "./errors";

// Read summaries in one snapshot. Don't open maps, compute market routes,
// load individual ledgers or initialize missing accounts on the DM home page.
const overview = `WITH managed AS MATERIALIZED (${partiesSql})
 SELECT t.id,trim(json_extract(t.data,'$.name')) name,
 coalesce(p.code,nullif(trim(json_extract(t.data,'$.hexNumber')),''),'Unlinked') code,
 p.held,t.character_id pc,p.hex,o.name AS character,
 a.id treasury,coalesce(b.pp,0) pp,coalesce(b.gp,0) gp,coalesce(b.sp,0) sp,coalesce(b.cp,0) cp,
 f.value IS NOT NULL failed, m.through_month,
 json_extract(s.value,'$.active') started,
 json_extract(s.value,'$.owner.residents') residents,
 json_extract(s.value,'$.lastMonth.date') foodDate,
 json_extract(s.value,'$.lastMonth.departures') departures,
 json_extract(s.value,'$.lastMonth.missing') missing,
 json_extract(s.value,'$.lastMonth.skipped') skipped,
 json_extract(s.value,'$.lastMonth.paid') settlers,
 json_extract(s.value,'$.accounts.last.date') date,
 json_extract(s.value,'$.accounts.last.silverSp') silverSp,
 json_extract(s.value,'$.accounts.last.mineSalesCp') mineSalesCp,
 json_extract(s.value,'$.accounts.last.paidCp') paidCp,
 json_extract(s.value,'$.accounts.last.unpaidCp') debt,
 (SELECT count(*) FROM json_each(s.value,'$.accounts.last.mines') j
  WHERE json_extract(j.value,'$.engineerCp')>0 AND json_extract(j.value,'$.miners')=0) idle
 FROM territories t JOIN notice_owners o ON o.character_id=t.character_id
 LEFT JOIN managed p ON p.id=t.id
 LEFT JOIN finance_accounts a ON a.entity_id=t.id AND a.kind='territory' AND a.slot='primary'
 LEFT JOIN account_totals b ON b.account_id=a.id
 LEFT JOIN settings s ON s.key='jobs.household.'||json_array(p.pc,p.id,p.hex)
 LEFT JOIN settings f ON f.key='jobs.failure.'||p.pc
 LEFT JOIN geo_census_log m ON m.id=(SELECT max(id) FROM geo_census_log WHERE territory_id=p.id AND character_id=p.pc AND hex_id=p.hex)
 WHERE t.active=1 AND ${playerOwnedSQL}
 AND NOT EXISTS(SELECT 1 FROM geo_custody k WHERE k.territory_id=t.id)`;

// Only outstanding work, never the shipment manifests or private deal terms.
const pending = `WITH latest AS (SELECT id,force_id,data FROM geo_land_settings WHERE id IN
 (SELECT max(id) FROM geo_land_settings WHERE force_id GLOB 'trade/*' GROUP BY force_id))
 SELECT l.id,l.force_id,
 CASE WHEN l.force_id GLOB 'trade/reset/*' THEN 'reset'
 WHEN l.force_id GLOB 'trade/shipment/*' THEN 'shipment'
 WHEN l.force_id GLOB 'trade/stores/*' THEN 'materials'
 WHEN json_extract(l.data,'$.status')='pending' THEN 'terms'
 ELSE 'renewal' END kind,
 coalesce(json_extract(data,'$.owner'),json_extract(data,'$.initiator'),json_extract(data,'$.buyer')) firstParty,
 coalesce(json_extract(data,'$.other'),json_extract(data,'$.seller')) otherParty
 FROM latest l WHERE force_id GLOB 'trade/reset/*'
 OR (force_id GLOB 'trade/shipment/*' AND json_extract(data,'$.stopped') IS NOT NULL AND json_extract(data,'$.result') IS NULL)
 OR (force_id GLOB 'trade/stores/*' AND EXISTS(SELECT 1 FROM json_each(l.data,'$.entries') j WHERE json_extract(j.value,'$.used') IS NULL))
 OR (force_id GLOB 'trade/agreement/*' AND (
 (json_extract(data,'$.status')='pending' AND json_extract(data,'$.other') IS NULL)
 OR (json_extract(data,'$.status')='active' AND json_extract(data,'$.auto.issue') IS NOT NULL)))`;

export async function economyOverview(
  access: SessionAccess,
  input: Row,
): Promise<EconomyPage & { ok: true }> {
  if (access.player.role !== "dm") throw new ApiError(403, "DM only.");
  const { page = 0, search = "", filter = "all" } = input;
  if (
    !Number.isSafeInteger(page) ||
    page < 0 ||
    typeof search !== "string" ||
    search.length > 100 ||
    !["all", "issues", "held"].includes(filter)
  )
    throw new ApiError(400, "Check the holdings filter.");
  const { through } = populationBoundary(new Date());
  const [records, orders] = await access.db.batch<Row>([
    access.db.prepare(`SELECT * FROM (${overview})`),
    access.db.prepare(`SELECT * FROM (${pending})`),
  ]);
  const current = new Map(records.results.map((r) => [r.id, r]));
  const reset = new Map(
    orders.results
      .filter((o) => o.kind === "reset")
      .map((o) => [o.force_id.slice("trade/reset/".length), o.id]),
  );
  const reasons = new Map<string, Set<string>>();
  const labels: Record<string, string> = {
    shipment: "Shipment interrupted",
    terms: "Trade terms need a ruling",
    materials: "Materials await a ruling",
    renewal: "Trade agreement changed",
  };
  for (const o of orders.results) {
    if (o.kind === "reset") continue;
    const parties = [o.firstParty, o.otherParty]
      .filter(Boolean)
      .map((v) => JSON.parse(v));
    const valid = parties.filter((p) => {
      const owner = current.get(p.id);
      return (
        owner &&
        owner.pc === p.pc &&
        owner.hex === p.hex &&
        (o.kind === "shipment" || o.id > (reset.get(p.id) ?? 0))
      );
    });
    if (o.kind !== "shipment" && valid.length !== parties.length) continue;
    for (const p of valid) {
      const issues = reasons.get(p.id) ?? new Set<string>();
      issues.add(labels[o.kind]);
      reasons.set(p.id, issues);
    }
  }
  const rows = records.results.map((r): EconomyRow => {
    const issues: string[] = [];
    const held = r.held != null;
    if (!r.hex) issues.push("Check ownership and regional link in World");
    else if (!held) {
      if (r.failed) issues.push("Character update failed · check job status");
      if (r.through_month && r.through_month < through)
        issues.push("Month end pending");
      if (!r.treasury) issues.push("Treasury unavailable");
      if (r.started && r.residents == null)
        issues.push("Check census and food count");
      if (r.debt) issues.push(amount(r.debt) + " unpaid");
      if (r.departures)
        issues.push(
          r.departures.toLocaleString("en-US") +
            (r.departures === 1 ? " resident left" : " residents left") +
            " because of hunger",
        );
      else if (r.missing) issues.push("Food shortage last month");
      if (r.skipped) issues.push("Attract settlers skipped");
      if (r.idle) issues.push("Stopped mine paid an engineer");
    }
    issues.push(...(reasons.get(r.id) ?? []));
    return {
      territoryId: r.id,
      character: String(r.character),
      name: r.name || "Unnamed holding",
      code: r.code,
      held,
      issues,
      ...(r.treasury
        ? {
            treasuryCp: purseValueInCopper({
              pp: r.pp,
              gp: r.gp,
              sp: r.sp,
              cp: r.cp,
            }),
          }
        : {}),
      residents: r.residents ?? undefined,
      date: r.date ?? r.foodDate ?? undefined,
      ...(r.date
        ? {
            netCp: netAtClose(
              {
                silverSp: r.silverSp,
                mineSalesCp: r.mineSalesCp,
                paidCp: r.paidCp,
              },
              r.date === r.foodDate ? (r.settlers ?? 0) : 0,
            ),
          }
        : {}),
    };
  });
  const term = search.trim().toLowerCase();
  const matches = rows.filter(
    (r) =>
      (filter === "all" ||
        (filter === "held" ? r.held : r.issues.length > 0)) &&
      [r.name, r.character, r.code].some((v) => v.toLowerCase().includes(term)),
  );
  matches.sort(
    (a, b) =>
      Number(!!b.issues.length) - Number(!!a.issues.length) ||
      Number(a.held) - Number(b.held) ||
      a.name.localeCompare(b.name) ||
      a.territoryId.localeCompare(b.territoryId),
  );
  const size = 20,
    pages = Math.ceil(matches.length / size),
    index = Math.max(0, Math.min(page, pages - 1));
  return {
    ok: true,
    total: rows.length,
    held: rows.filter((r) => r.held).length,
    issues: rows.filter((r) => r.issues.length).length,
    matches: matches.length,
    page: index,
    pages,
    rows: matches.slice(index * size, (index + 1) * size),
  };
}
