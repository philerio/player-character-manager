import type { Deposit } from "../shared/capacity";
import { isMineral } from "../shared/commodities";
import type { LandAddress } from "../shared/land";
import {
  marketOres,
  sameOre,
  maxMiners,
  mintOnly,
  type Engineer,
  type MineReport,
  type OreLot,
} from "../shared/mining";
import { capitalMarket } from "../shared/capitals";
import { outboundRoutes } from "./freightRoutes";
import { playerOwnedSQL } from "./ownership";
import {
  mineMonth,
  clearMineMonth,
  type MineSeller,
  type Mine,
  type MineSource,
} from "../shared/mineSales";
import type { Source } from "./freight";
import { marketNetwork, type MarketNetwork } from "./market";
import { mineRatesKey, mineVersionCheck, readMineRates } from "./mineRates";
import { jobGuard, type Batch } from "./shipmentPostings";

export { mineMonth, type Mine };
type Used = Record<string, number>;

// Only aggregate buyer openings and haul rates are needed to test DM prices.
export function minePreviewSources(sources: Source[]): MineSource[] {
  return sources.flatMap(({ book, outbound, loadsPerDay }) => {
    if (!outbound || book.closed) return [];
    const quotes: MineSource["book"]["quotes"] = {};
    for (const key of marketOres) {
      const { supply, demand, reserved } = book.quotes[key];
      if (!mintOnly(key) && demand > supply)
        quotes[key] = { supply, demand, reserved };
    }
    return [
      {
        book: { hub: book.hub, name: book.name, closed: false, quotes },
        loadsPerDay,
        outbound: {
          miles: outbound.miles,
          daily: outbound.daily,
          freightPerUnit: outbound.freightPerUnit,
        },
      },
    ];
  });
}

type Reservation = {
  owner: string;
  territory: string;
  report: MineReport;
};
type MonthBook = { used: Used; waiting: Reservation[]; matched: boolean };
function monthBook(raw: string | null): MonthBook {
  const saved = raw ? JSON.parse(raw) : {};
  // Older closes stored the aggregate pounds directly.
  return Array.isArray(saved.waiting)
    ? { used: saved.used, waiting: saved.waiting, matched: true }
    : { used: saved, waiting: [], matched: false };
}
function sellersFrom(network: MarketNetwork, code: string): MineSource[] {
  if (!network.graph || !network.links.has(code)) return [];
  const routes = outboundRoutes(network.graph, code);
  const sources: MineSource[] = [];
  for (const book of network.books.values()) {
    const outbound = routes.get(book.hub);
    if (outbound && !book.closed)
      sources.push({
        book,
        outbound,
        loadsPerDay: capitalMarket(book.hub).loads,
      });
  }
  return sources;
}

// The first close matches all eligible sellers. Other holdings claim only
// their own awards when their guarded account transaction reaches this month.
// A batch can advance several holdings or replay several months before commit.
const pending = new WeakMap<Batch, Map<number, string>>();
export async function mineBook(
  db: D1Database,
  h: LandAddress,
  now: number,
  preview?: MarketNetwork,
) {
  const rows = await db
    .prepare(
      `SELECT m.project id,m.cell_key cell,hx.code,m.hex_id hex,m.territory_id territory,m.character_id owner,
    (m.character_id=?1 AND m.territory_id=?2 AND m.hex_id=?3) own,
    json_extract(hh.value,'$.accounts.start') start,
    (SELECT through_month FROM geo_census_log WHERE territory_id=m.territory_id AND hex_id=m.hex_id ORDER BY id DESC LIMIT 1) through,
    coalesce(json_extract(v.data,'$.deposit'),json_extract(m.data,'$.deposit')) deposit,
    json_extract(m.data,'$.mining.engineer') engineer,
    json_extract(m.data,'$.mining.longHaul') allowRemote,
    json_extract(m.data,'$.mining.reserves') orePolicy,
    json_extract(m.data,'$.mining.dwarfAvailable') dwarfAvailable,
    (SELECT q.project FROM geo_land_current q WHERE q.territory_id=m.territory_id
      AND q.character_id=m.character_id AND q.hex_id=m.hex_id AND q.cell_key=m.cell_key
      AND json_extract(q.data,'$.engineerFor')=m.project
      AND json_extract(q.data,'$.status')='requested' LIMIT 1) recruiting,
    coalesce(json_extract(m.data,'$.mining.miners'),0) miners,
    coalesce(json_extract(m.data,'$.mining.since'),0) since,s.value stock
    FROM geo_land_current m JOIN geo_holding_control g USING(character_id,territory_id,hex_id,cell_key)
    JOIN geo_land_current v ON v.project=json_extract(m.data,'$.vein')
      AND v.territory_id=m.territory_id AND v.hex_id=m.hex_id AND v.cell_key=m.cell_key
      AND v.character_id=m.character_id AND v.project=json_extract(v.data,'$.vein')
      AND json_extract(v.data,'$.kind')='prospect' AND json_extract(v.data,'$.status')='done'
    LEFT JOIN settings s ON s.key='jobs.ore.'||m.project
    JOIN geo_hexes hx ON hx.id=m.hex_id
    JOIN territories t ON t.id=m.territory_id AND t.character_id=m.character_id
    LEFT JOIN settings hh ON hh.key='jobs.household.'||json_array(m.character_id,m.territory_id,m.hex_id)
    WHERE ( (m.character_id=?1 AND m.territory_id=?2 AND m.hex_id=?3)
      OR (t.active=1 AND ${playerOwnedSQL}
        AND json_extract(hh.value,'$.active')=1
        AND json_extract(hh.value,'$.accounts.start') IS NOT NULL
        AND (json_extract(m.data,'$.mining.miners')>0 OR json_array_length(s.value)>0)
        AND NOT EXISTS(SELECT 1 FROM geo_paused_holdings WHERE territory_id=t.id)
        AND NOT EXISTS(SELECT 1 FROM geo_custody WHERE territory_id=t.id)
        AND EXISTS(SELECT 1 FROM finance_accounts a JOIN treasury_access x ON x.account_id=a.id
          WHERE a.entity_id=t.id AND a.kind='territory' AND a.slot='primary'
          AND x.character_id=m.character_id AND x.permission='owner')))
      AND json_extract(m.data,'$.kind')='mine' AND json_extract(m.data,'$.status')='done'
    UNION ALL
    SELECT 'store/'||t.id,'Stores',hx.code,l.hex_id,t.id,t.character_id,
      (t.character_id=?1 AND t.id=?2 AND l.hex_id=?3),
      json_extract(hh.value,'$.accounts.start'),
      (SELECT through_month FROM geo_census_log WHERE territory_id=t.id AND hex_id=l.hex_id ORDER BY id DESC LIMIT 1),
      json_extract(s.value,'$[0]'),NULL,1,
      (SELECT json_extract(a.data,'$.depotReserves') FROM geo_land_settings a
       WHERE a.force_id='trade/stores/'||t.id AND a.character_id=t.character_id
       AND a.id>coalesce((SELECT max(id) FROM geo_land_settings WHERE force_id='trade/reset/'||t.id),0)
       ORDER BY id DESC LIMIT 1),NULL,NULL,0,0,s.value
    FROM territories t JOIN geo_territories l ON l.territory_id=t.id JOIN geo_hexes hx ON hx.id=l.hex_id
    JOIN settings s ON s.key='jobs.ore.store/'||t.id
    LEFT JOIN settings hh ON hh.key='jobs.household.'||json_array(t.character_id,t.id,l.hex_id)
    WHERE json_array_length(s.value)>0 AND t.active=1 AND ${playerOwnedSQL}
      AND EXISTS(SELECT 1 FROM geo_holding_control g WHERE g.territory_id=t.id AND g.hex_id=l.hex_id AND g.character_id=t.character_id)
      AND NOT EXISTS(SELECT 1 FROM geo_custody WHERE territory_id=t.id)
      AND ((t.character_id=?1 AND t.id=?2 AND l.hex_id=?3) OR
        (json_extract(hh.value,'$.active')=1 AND json_extract(hh.value,'$.accounts.start') IS NOT NULL
        AND NOT EXISTS(SELECT 1 FROM geo_paused_holdings WHERE territory_id=t.id)
        AND EXISTS(SELECT 1 FROM finance_accounts a JOIN treasury_access x ON x.account_id=a.id
         WHERE a.entity_id=t.id AND a.kind='territory' AND a.slot='primary' AND x.character_id=t.character_id AND x.permission='owner')))
    ORDER BY 2,1`,
    )
    .bind(h.characterId, h.territoryId, h.hexId)
    .all<
      Omit<Mine, "stock" | "deposit"> & {
        code: string;
        hex: string;
        territory: string;
        owner: string;
        own: number;
        allowRemote: number | null;
        orePolicy: string | null;
        start: number;
        through: string | null;
        stock: string | null;
        deposit: string | null;
      }
    >();
  const participants = rows.results.flatMap((r) => {
    const d: Deposit | null = r.deposit && JSON.parse(r.deposit);
    if (
      !d ||
      !isMineral(d.mineral) ||
      !Number.isInteger(d.grade) ||
      d.grade < 1 ||
      d.grade > 100
    )
      return [];
    const engineer =
      r.engineer === "dwarven" || r.engineer === "standard"
        ? r.engineer
        : undefined;
    return [
      {
        ...r,
        longHaul: r.allowRemote !== 0,
        reserves: r.orePolicy
          ? (JSON.parse(r.orePolicy) as Mine["reserves"])
          : undefined,
        engineer,
        depot: r.cell === "Stores",
        deposit: { mineral: d.mineral, grade: d.grade },
        stock: r.stock ? JSON.parse(r.stock) : [],
      },
    ];
  });
  const mines: Mine[] = participants.filter((m) => m.own);
  const byId = new Map(participants.map((m) => [m.id, m]));
  const live = mines.some((m) => m.miners || m.stock.length);
  const network =
    preview ??
    (live ? await marketNetwork(db, h.hexId, now, false, true) : undefined);
  const sources = network?.sources ?? [];
  const rates = network?.mineRates ?? (await readMineRates(db));
  const initial = new Map(mines.map((m) => [m.id, JSON.stringify(m.stock)]));
  const paths = new Map<string, MineSource[]>([[h.hexId, sources]]);
  async function close(
    month: number,
    batch?: Batch,
    estimates?: Record<string, number[]>,
    dwarvenEstimates?: Record<string, number[]>,
  ) {
    const key = "jobs.oreSales." + month;
    const staged = batch && pending.get(batch);
    const lookup = async (period: number) =>
      staged?.get(period) ??
      (
        await db
          .prepare("SELECT value FROM settings WHERE key=?")
          .bind("jobs.oreSales." + period)
          .first<{ value: string }>()
      )?.value ??
      null;
    const raw = await lookup(month);
    const ledger = monthBook(raw);
    const reservations = new Map(ledger.waiting.map((w) => [w.report.id, w]));
    const claimed = new Map<string, MineReport>();
    const sellers: MineSeller[] = [];
    for (const mine of mines) {
      const award = reservations.get(mine.id);
      if (
        award &&
        award.owner === h.characterId &&
        award.territory === h.territoryId
      ) {
        // A delivery or a DM release may arrive between two holdings'
        // closes. Carry the extra ore forward without reopening the sale.
        const report = award.report;
        for (const lot of mine.stock) {
          const extra =
            Math.round(
              (lot.lb -
                (report.opening.find((v) => sameOre(v, lot))?.lb ?? 0)) *
                5,
            ) / 5;
          if (extra <= 0) continue;
          const next = report.stock.find((v) => sameOre(v, lot));
          if (next) next.lb = Math.round((next.lb + extra) * 5) / 5;
          else report.stock.push({ ...lot, lb: extra });
        }
        claimed.set(mine.id, { ...report, opening: mine.stock });
        reservations.delete(mine.id);
      } else sellers.push({ mine, sources });
    }
    // Only a new market needs competing sellers. A later entrant can use
    // remaining openings but cannot take an award from an earlier close.
    const localCount = sellers.length;
    const period = new Date(Date.UTC(Math.floor(month / 12), month % 12, 1))
      .toISOString()
      .slice(0, 7);
    if (localCount && network?.graph && !ledger.matched) {
      const rivals = participants.filter(
        (m) => !m.own && m.start <= month && (!m.through || m.through < period),
      );
      const previous = rivals.length
        ? monthBook(await lookup(month - 1)).waiting
        : [];
      for (const rival of rivals) {
        let routes = paths.get(rival.hex);
        if (!routes) {
          routes = sellersFrom(network, rival.code);
          paths.set(rival.hex, routes);
        }
        // An earlier holding can be several closes ahead of this one.
        const earlier = previous.find(
          (w) =>
            w.report.id === rival.id &&
            w.owner === rival.owner &&
            w.territory === rival.territory,
        );
        sellers.push({
          mine: earlier ? { ...rival, stock: earlier.report.stock } : rival,
          sources: routes,
        });
      }
    }
    if (estimates) {
      for (let i = 0; i < localCount; i++) {
        const m = sellers[i].mine;
        if (m.depot) continue;
        const estimate = (type: Engineer) =>
          Array.from({ length: maxMiners + 1 }, (_, miners) => {
            const trial = sellers.slice();
            trial[i] = {
              sources,
              mine: {
                ...m,
                miners,
                engineer: miners ? type : m.engineer,
                since: month,
              },
            };
            return clearMineMonth(trial, month, { ...ledger.used }, rates)[i]
              .netCp;
          });
        estimates[m.id] = estimate(m.engineer ?? "standard");
        if (m.dwarfAvailable && dwarvenEstimates)
          dwarvenEstimates[m.id] = estimate("dwarven");
      }
    }
    const matches = clearMineMonth(sellers, month, ledger.used, rates);
    for (const r of matches.slice(0, localCount)) claimed.set(r.id, r);
    const reports = mines.map((m) => claimed.get(m.id)!);
    if (batch) {
      if (live)
        jobGuard(db, batch)(mineVersionCheck, mineRatesKey, rates.version);
      for (const [i, m] of mines.entries()) m.stock = reports[i].stock;
      for (const report of matches.slice(localCount)) {
        const { owner, territory } = byId.get(report.id)!;
        reservations.set(report.id, { owner, territory, report });
      }
      if (
        localCount < mines.length ||
        matches.some((r) => r.sales.length) ||
        matches.length > localCount
      ) {
        const next = JSON.stringify({
          used: ledger.used,
          waiting: [...reservations.values()],
        });
        const changed = staged ?? new Map<number, string>();
        changed.set(month, next);
        pending.set(batch, changed);
        jobGuard(db, batch)(
          "(SELECT value FROM settings WHERE key=?) IS ?",
          key,
          raw,
        );
        batch.push(
          db
            .prepare(
              "INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
            )
            .bind(key, next),
        );
      }
    }
    return reports;
  }
  function write(batch: Batch) {
    const changes = mines
      .filter((m) => JSON.stringify(m.stock) !== initial.get(m.id))
      .map((m) => ({ id: m.id, stock: m.stock }));
    if (changes.length) {
      jobGuard(db, batch)(
        "NOT EXISTS (SELECT 1 FROM json_each(?) j WHERE coalesce((SELECT value FROM settings WHERE key='jobs.ore.'||json_extract(j.value,'$.id')),'[]')<>json_extract(j.value,'$.before'))",
        JSON.stringify(
          changes.map(({ id }) => ({ id, before: initial.get(id) })),
        ),
      );
      batch.push(
        db
          .prepare(
            `INSERT INTO settings(key,value)
      SELECT 'jobs.ore.'||json_extract(value,'$.id'),json_extract(value,'$.stock') FROM json_each(?) WHERE 1
      ON CONFLICT(key) DO UPDATE SET value=excluded.value`,
          )
          .bind(JSON.stringify(changes)),
      );
    }
  }
  return { close, write };
}
