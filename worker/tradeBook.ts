import type { Load } from "../shared/freight";
import type { Allocation, LotRef, StoreGood } from "../shared/stores";
import type { HarvestGood } from "../shared/harvest";
import type { SupplyPolicy, TradeTerms } from "../shared/supply";
import { usualSupply } from "../shared/supply";
import { playerOwnedSQL } from "./ownership";
import { ApiError } from "./errors";
import { dateAt, type WorldCalendar } from "../shared/worldClock";
import { harvestWindow } from "../shared/harvest";

export type Party = {
  id: string;
  pc: string;
  hex: string;
  code: string;
  name: string;
  player: string;
  held: number | null;
  revision: number;
};
export type Stamp = Pick<Party, "id" | "pc" | "hex">;
export const stamp = ({ id, pc, hex }: Party): Stamp => ({ id, pc, hex });
export type Deal = TradeTerms & {
  id: string;
  initiator: Stamp;
  other?: Stamp;
  hub: string;
  buying: boolean;
  status: "active" | "pending" | "declined" | "canceled";
  custom: boolean;
  waiting: string | null;
  first: number;
  priority?: number;
  sellerOK?: string;
  auto?: {
    actor: string;
    next: number;
    issue?: string;
    ceiling: number;
    amount: number;
    via: string;
  };
};
export type Stores = {
  owner: Stamp;
  through: number;
  goods: Record<HarvestGood, number>;
  reserves?: Partial<Record<HarvestGood, number | "all">>;
  stockpilePercent?: Partial<Record<HarvestGood, number>>;
  depotReserves?: import("../shared/mining").OreReserve[];
  entries?: Allocation[];
  offered?: number;
};
export const storesKey = (id: string) => "trade/stores/" + id;
export type Shipment = (
  | { transfer?: undefined; good: HarvestGood }
  | { transfer: LotRef; good: StoreGood }
) & {
  id: string;
  stored?: boolean;
  agreement?: string;
  period?: "year" | "before";
  cycle: number;
  buyer?: Stamp;
  seller?: Stamp;
  from: string;
  to: string;
  hub: string;
  actor: string;
  amount: number;
  rent: boolean;
  via: string;
  price: number;
  freight: number;
  included: boolean;
  loads: Load[];
  sent: number;
  received: number;
  textileShareCp?: number;
  paused?: number;
  stopped?: number;
  cleared?: boolean;
  ruling?: "return" | "lost" | "paySeller" | "refund";
  reason?: string;
  result?: "returned" | "lost" | "delivered";
};
export type Gift = LotRef & {
  id: string;
  pc: string;
  amount: number;
  from: string;
  note: string;
  origin: string;
  hub: string;
  location: string;
  arrival?: number;
  freight?: number;
};
export const giftKey = (id: string) => "parcel/" + id;
export const shipmentKey = (id: string) => "trade/shipment/" + id;
export type Decision = {
  quote: string;
  accept: boolean;
  next: number;
  priority: number;
};
export type Plan = {
  owner: Stamp;
  policy: SupplyPolicy;
  year?: Decision;
  before?: Decision;
};
type Entry = { version: number; data: string; key: string };
export const partiesSql = `SELECT t.id,t.character_id pc,(SELECT player_id FROM characters WHERE id=t.character_id) player,l.hex_id hex,h.code,trim(json_extract(t.data,'$.name')) name,p.held_ms held,
 coalesce((SELECT revision FROM campaign_clocks WHERE character_id=t.character_id),0) revision
 FROM territories t JOIN geo_territories l ON l.territory_id=t.id JOIN geo_hexes h ON h.id=l.hex_id
 LEFT JOIN geo_paused_holdings p ON p.territory_id=t.id
 WHERE t.active=1 AND ${playerOwnedSQL} AND coalesce(json_extract(t.data,'$.characterId'),t.character_id)=t.character_id
 AND EXISTS(SELECT 1 FROM geo_holding_control g WHERE g.territory_id=t.id AND g.character_id=t.character_id AND g.hex_id=l.hex_id)
 AND NOT EXISTS(SELECT 1 FROM geo_custody k WHERE k.territory_id=t.id)`;
export const tradeClock =
  "(SELECT coalesce(max(id),0) FROM geo_land_settings WHERE force_id GLOB 'trade/*')";
export const ownKey = (id: string) => "trade/plan/" + id;
export const contractKey = (id: string) => "trade/agreement/" + id;
// The property and DM pickers need a count, never another party's terms.
export function pendingTradeSql(dm: boolean) {
  const recipient = dm
    ? "json_extract(a.data,'$.other.id') IS NULL AND json_extract(a.data,'$.initiator.id')=t.id"
    : "json_extract(a.data,'$.waiting')=t.id";
  return `(SELECT count(*) FROM geo_land_settings a
    WHERE a.id IN (SELECT max(id) FROM geo_land_settings WHERE force_id GLOB 'trade/agreement/*' GROUP BY force_id)
    AND json_extract(a.data,'$.status')='pending' AND ${recipient}
    AND NOT EXISTS(SELECT 1 FROM geo_land_settings r WHERE r.id>a.id AND r.force_id IN ('trade/reset/'||json_extract(a.data,'$.initiator.id'),'trade/reset/'||json_extract(a.data,'$.other.id')))
    AND NOT EXISTS (SELECT 1 FROM json_each(json_array(json_extract(a.data,'$.initiator'),json_extract(a.data,'$.other'))) s WHERE s.type='object' AND NOT EXISTS(SELECT 1 FROM geo_holding_control g
      WHERE g.character_id=json_extract(s.value,'$.pc') AND g.territory_id=json_extract(s.value,'$.id') AND g.hex_id=json_extract(s.value,'$.hex'))))`;
}
export const resetKey = (id: string) => "trade/reset/" + id;
export function writeTrade(
  db: D1Database,
  pc: string,
  actor: string,
  key: string,
  data: Deal | Plan | Shipment | Stores | Gift | null,
) {
  return db
    .prepare(
      "INSERT INTO geo_land_settings(character_id,force_id,actor_id,data) VALUES(?,?,?,?)",
    )
    .bind(pc, key, actor, JSON.stringify(data));
}
export const refreshTrade = () =>
  new ApiError(
    409,
    "Trade has changed. Refresh the holding and review the terms.",
  );
export type TradeBook = Awaited<ReturnType<typeof readTrade>>;
export async function readTrade(
  db: D1Database,
  calendar: WorldCalendar,
  at: number,
) {
  const [people, events] = await db.batch<Party & Entry>([
    db.prepare(partiesSql),
    db.prepare(`SELECT id version,force_id key,data FROM geo_land_settings
     WHERE id IN (SELECT max(id) FROM geo_land_settings WHERE force_id GLOB 'trade/*' GROUP BY force_id) ORDER BY id`),
  ]);
  const all = new Map(people.results.map((p) => [p.id, p as Party]));
  const entries = events.results;
  const resets = new Map(
    entries
      .filter((e) => e.key.startsWith("trade/reset/"))
      .map((e) => [e.key, e.version]),
  );
  function current(p: Stamp, v: number) {
    const now = all.get(p.id);
    return (
      now &&
      now.hex === p.hex &&
      now.pc === p.pc &&
      (resets.get(resetKey(p.id)) ?? 0) < v
    );
  }
  function year(held?: number | null) {
    const window = harvestWindow(calendar, Math.min(held ?? at, at));
    if (!window) throw refreshTrade();
    return dateAt(calendar, window.next).year;
  }
  const now = year();
  const deals: { value: Deal; version: number; remaining: number | null }[] =
    [];
  const stores = new Map<string, { value: Stores; version: number }>();
  const shipments: { value: Shipment; version: number }[] = [];
  const plans = new Map<string, { value: Plan; version: number }>();
  for (const e of entries) {
    if (e.key.startsWith("trade/stores/")) {
      const stock: Stores = JSON.parse(e.data);
      if (current(stock.owner, e.version))
        stores.set(stock.owner.id, { value: stock, version: e.version });
    } else if (e.key.startsWith("trade/shipment/")) {
      shipments.push({ value: JSON.parse(e.data), version: e.version });
    } else if (e.key.startsWith("trade/plan/")) {
      const p: Plan = JSON.parse(e.data);
      if (current(p.owner, e.version))
        plans.set(p.owner.id, { value: p, version: e.version });
    } else if (e.key.startsWith("trade/agreement/")) {
      const d: Deal = JSON.parse(e.data);
      if (
        !current(d.initiator, e.version) ||
        (d.other && !current(d.other, e.version))
      )
        continue;
      const held = Math.min(
        all.get(d.initiator.id)!.held ?? at,
        (d.other && all.get(d.other.id)?.held) ?? at,
      );
      const elapsed =
        d.status === "active"
          ? Math.max(0, (held < at ? year(held) : now) - d.first)
          : 0;
      deals.push({
        value: d,
        version: e.version,
        remaining:
          d.harvests == null ? null : Math.max(0, d.harvests - elapsed),
      });
    }
  }
  function plan(p: Party): Plan {
    return plans.get(p.id)?.value ?? { owner: stamp(p), policy: usualSupply };
  }
  function version(p: Party) {
    return deals.reduce(
      (n, d) =>
        d.value.initiator.id === p.id || d.value.other?.id === p.id
          ? Math.max(n, d.version)
          : n,
      shipments.reduce(
        (v, s) =>
          s.value.buyer?.id === p.id || s.value.seller?.id === p.id
            ? Math.max(v, s.version)
            : v,
        Math.max(
          stores.get(p.id)?.version ?? 0,
          plans.get(p.id)?.version ?? 0,
          resets.get(resetKey(p.id)) ?? 0,
        ),
      ),
    );
  }
  return {
    all,
    shipments,
    stores,
    deals,
    plan,
    plans,
    version,
    clock: entries.at(-1)?.version ?? 0,
    now,
    year,
  };
}

// A pause consumes no contract harvests. Preserve acceptance priority by
// shifting elapsed time separately from the original agreement.
export function shiftTerms(
  db: D1Database,
  pc: string,
  actor: string,
  id: string,
  first: number,
  now: number,
) {
  return db
    .prepare(
      `INSERT INTO geo_land_settings(character_id,force_id,actor_id,data)
   SELECT ?1,force_id,?2,json_set(data,'$.first',json_extract(data,'$.first')+?5-?4,
     '$.priority',coalesce(json_extract(data,'$.priority'),id))
   FROM geo_land_settings WHERE id IN (SELECT max(id) FROM geo_land_settings WHERE force_id GLOB 'trade/agreement/*' GROUP BY force_id)
   AND json_extract(data,'$.status')='active'
   AND id>coalesce((SELECT max(reset.id) FROM geo_land_settings reset WHERE reset.force_id IN ('trade/reset/'||json_extract(geo_land_settings.data,'$.initiator.id'),'trade/reset/'||json_extract(geo_land_settings.data,'$.other.id'))),0)
   AND (json_extract(data,'$.initiator.id')=?3 OR json_extract(data,'$.other.id')=?3)
   AND NOT EXISTS (SELECT 1 FROM geo_paused_holdings p WHERE p.territory_id<>?3 AND p.territory_id IN (json_extract(data,'$.initiator.id'),json_extract(data,'$.other.id')) AND p.held_ms < (SELECT held_ms FROM geo_paused_holdings WHERE territory_id=?3))
   ORDER BY id`,
    )
    .bind(pc, actor, id, first, now);
}
