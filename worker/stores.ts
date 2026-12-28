import { isMineral } from "../shared/commodities";
import { harvestGoods, harvestLabel, harvestWindow } from "../shared/harvest";
import type { WorldCalendar } from "../shared/worldClock";
import type { OreLot, MineReport } from "../shared/mining";
import { sameOre } from "../shared/mining";
import {
  lotRef,
  lotWeight,
  material,
  validAmount,
  roundStock,
  projectAmount,
  purposes,
  sameLot,
  freightFor,
  type LotRef,
  type StoreAction,
  type StoreView,
  type StoredLine,
  type Allocation,
  type StoreRoute,
} from "../shared/stores";
import { ApiError } from "./errors";
import { marketNetwork, type MarketNetwork } from "./market";
import { outboundRoutes } from "./freightRoutes";
import {
  inventory,
  saveStores,
  checkOwner,
  post,
  type Guard,
  type Batch,
} from "./shipmentPostings";
import {
  writeTrade,
  stamp,
  giftKey,
  shipmentKey,
  refreshTrade,
  type Party,
  type TradeBook,
} from "./tradeBook";

function invalid(message: string): never {
  throw new ApiError(400, message);
}
function text(s: string, required = true) {
  if (
    typeof s !== "string" ||
    s.length > 400 ||
    s.includes("\0") ||
    (required && !s.trim())
  )
    invalid("Enter a description of up to 400 characters.");
  return s.trim();
}
const depot = (p: Party) => "store/" + p.id;
function routes(
  book: TradeBook,
  p: Party,
  network: MarketNetwork,
  today: number,
) {
  if (!network.graph) return [];
  const paths = outboundRoutes(network.graph, p.code);
  const used = book.shipments.reduce(
    (sum, { value: s }) =>
      s.seller?.id === p.id && s.buyer && s.result !== "returned"
        ? sum +
          s.loads.reduce(
            (n, [day, , qty, cap]) =>
              day === today && cap ? n + qty / cap : n,
            0,
          )
        : sum,
    0,
  );
  const result: (StoreRoute & { daily: number })[] = [];
  for (const [hub, route] of paths)
    result.push({
      hub,
      name: hub,
      daily: route.daily,
      days: route.days,
      rate: route.freightPerUnit,
      via: route.modes.join(" → ") || "Local",
      room: route.days ? Math.max(0, (1 - used) * route.daily) : 100000000,
    });
  return result;
}
export async function storeView(
  db: D1Database,
  book: TradeBook,
  p: Party,
  network: MarketNetwork,
  today: number,
  reports: MineReport[] = [],
  dm = false,
): Promise<StoreView> {
  const stock = inventory(book, p),
    entries = stock.entries ?? [];
  const lines: StoredLine[] = harvestGoods
    .filter((g) => g !== "fruit")
    .map((good) => ({
      good,
      location: p.name,
      available: stock.goods[good],
      reserve: stock.reserves?.[good] ?? 0,
      stockpilePercent: stock.stockpilePercent?.[good],
      committed: 0,
    }));
  for (const r of reports) {
    for (const ore of [
      ...r.opening,
      ...(r.depot ? [] : [r.deposit]),
      ...(r.reserves ?? []),
    ]) {
      const ref = { good: ore.mineral, mine: r.id, grade: ore.grade };
      if (lines.some((l) => sameLot(l, ref))) continue;
      const rule = r.reserves?.find((s) => sameOre(s, ore));
      lines.push({
        ...ref,
        location: r.depot ? p.name : "Mine · " + r.cell,
        available: r.opening.find((s) => sameOre(s, ore))?.lb ?? 0,
        committed: 0,
        reserve: rule?.lb ?? 0,
        projectLb: rule?.projectLb,
      });
    }
  }
  for (const a of entries)
    if (a.used == null) {
      let row = lines.find((l) => sameLot(l, a));
      if (!row) {
        row = {
          ...lotRef(a),
          location: a.location,
          available: 0,
          committed: 0,
          reserve: 0,
        };
        lines.push(row);
      }
      row.committed = roundStock(row.committed + a.amount);
    }
  const chats = dm
    ? []
    : (
        await db
          .prepare(
            "SELECT thread,place||' · '||speaker label FROM geo_dialogue_latest WHERE character_id=? AND player_id=? AND kind NOT IN ('end','resolve') ORDER BY id DESC",
          )
          .bind(p.pc, p.player)
          .all<{ thread: string; label: string }>()
      ).results;
  return {
    lines,
    entries: entries.slice().reverse(),
    chats,
    routes: dm ? [] : routes(book, p, network, today),
  };
}

// Custody moves out of the saleable inventory in the same transaction as the
// allocation, gift or dispatch. A released lot keeps its original grade.
export async function changeStock(
  db: D1Database,
  book: TradeBook,
  p: Party,
  actor: string,
  lot: LotRef,
  delta: number,
  guard: Guard,
  batch: Batch,
  stock = inventory(book, p),
  warehouse = false,
) {
  const good = lot.good;
  if (isMineral(good)) {
    if (!lot.mine || !lot.grade) throw refreshTrade();
    let id = lot.mine;
    let location = p.name;
    if (id !== depot(p) && !warehouse) {
      const site = await db
        .prepare(
          `SELECT m.cell_key cell FROM geo_land_current m JOIN geo_holding_control g USING(character_id,territory_id,hex_id,cell_key)
       WHERE m.project=? AND m.character_id=? AND m.territory_id=? AND m.hex_id=? AND json_extract(data,'$.kind')='mine' AND json_extract(data,'$.status')='done'`,
        )
        .bind(id, p.pc, p.id, p.hex)
        .first<{ cell: string }>();
      if (!site && delta < 0) throw refreshTrade();
      if (!site) warehouse = true;
      else location = "Mine · " + site.cell;
    }
    if (warehouse) id = depot(p);
    // A neighboring lord can close first and claim a buyer for this mine.
    // Never spend those pounds again while our close is still pending.
    if (delta < 0)
      guard(
        `NOT EXISTS(SELECT 1 FROM settings s,json_each(s.value,'$.waiting') w
     WHERE s.key GLOB 'jobs.oreSales.*' AND json_extract(w.value,'$.report.id')=?
     AND json_extract(w.value,'$.owner')=? AND json_extract(w.value,'$.territory')=?)`,
        id,
        p.pc,
        p.id,
      );
    const key = "jobs.ore." + id;
    const raw =
      (
        await db
          .prepare("SELECT value FROM settings WHERE key=?")
          .bind(key)
          .first<{ value: string }>()
      )?.value ?? null;
    const lots: OreLot[] = raw ? JSON.parse(raw) : [];
    const ore = { mineral: good, grade: lot.grade };
    let row = lots.find((l) => sameOre(l, ore));
    if (!row) {
      row = { ...ore, lb: 0 };
      lots.push(row);
    }
    if (row.lb + delta < 0) throw refreshTrade();
    row.lb = roundStock(row.lb + delta);
    guard("(SELECT value FROM settings WHERE key=?) IS ?", key, raw);
    batch.push(
      db
        .prepare(
          "INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        )
        .bind(key, JSON.stringify(lots.filter((l) => l.lb > 0))),
    );
    if (warehouse) {
      const policies = (stock.depotReserves ??= []);
      if (!policies.some((r) => sameOre(r, ore)))
        policies.push({ ...ore, lb: "all" });
    }
    return location;
  }
  if (
    !harvestGoods.includes(good) ||
    good === "fruit" ||
    lot.mine != null ||
    lot.grade != null ||
    stock.goods[good] + delta < 0
  )
    throw refreshTrade();
  stock.goods[good] = roundStock(stock.goods[good] + delta);
  return p.name;
}

async function postMaterial(
  db: D1Database,
  batch: Batch,
  guard: Guard,
  p: Party,
  actor: string,
  entry: Allocation,
  body: string,
) {
  const thread = entry.thread!;
  const head = await db
    .prepare(
      "SELECT revision,kind FROM geo_dialogue_latest WHERE thread=? AND character_id=? AND player_id=?",
    )
    .bind(thread, p.pc, p.player)
    .first<{ revision: number; kind: string }>();
  if (!head || head.kind === "end" || head.kind === "resolve") {
    if (entry.used != null) return;
    invalid("Choose an open conversation with the proprietor.");
  }
  guard(
    "EXISTS(SELECT 1 FROM geo_dialogue_latest WHERE thread=? AND character_id=? AND player_id=? AND revision=?)",
    thread,
    p.pc,
    p.player,
    head.revision,
  );
  batch.push(
    db
      .prepare(
        `INSERT INTO geo_dialogue_lines(thread,encounter,revision,character_id,player_id,visit,site_id,directory_version,service_id,place,speaker,actor_id,kind,body,zone)
 SELECT thread,encounter,revision+1,character_id,player_id,visit,site_id,directory_version,service_id,place,speaker,?,?,?,coalesce((SELECT value FROM settings WHERE key='campaignTimeZone'),'UTC')
 FROM geo_dialogue_latest WHERE thread=? AND revision=?`,
      )
      .bind(
        actor,
        entry.used == null ? "say" : "reply",
        body,
        thread,
        head.revision,
      ),
  );
}
export async function storeOrder(
  db: D1Database,
  book: TradeBook,
  p: Party,
  actor: string,
  dm: boolean,
  at: number,
  calendar: WorldCalendar,
  o: StoreAction,
  guard: Guard,
) {
  if (p.held != null) throw refreshTrade();
  if (dm !== (o.action === "resolveStock"))
    throw new ApiError(
      403,
      "Only the lord assigns goods and only the DM resolves projects.",
    );
  const batch: Batch = [],
    stock = inventory(book, p),
    entries = (stock.entries ??= []);
  const today = harvestWindow(calendar, at)!.today,
    day = harvestLabel(calendar, today);
  if (o.action === "resolveStock") {
    const a = entries.find((e) => e.id === o.id && e.used == null);
    if (!a) throw refreshTrade();
    if (!validAmount(a.good, o.used) || o.used > a.amount)
      invalid("Enter the amount actually used, up to the committed quantity.");
    a.used = o.used;
    a.closed = day;
    a.ruling = text(o.note);
    const left = roundStock(a.amount - o.used);
    if (left)
      await changeStock(db, book, p, actor, a, left, guard, batch, stock);
    if (a.thread)
      await postMaterial(
        db,
        batch,
        guard,
        p,
        actor,
        a,
        "Materials · " +
          p.name +
          " · Used " +
          material(a, a.used) +
          " · Released " +
          material(a, left) +
          "\n" +
          a.ruling,
      );
  } else {
    if (!o.lot || typeof o.lot.good !== "string") throw refreshTrade();
    const lot = lotRef(o.lot),
      good = lot.good;
    if (
      isMineral(good) &&
      (typeof lot.mine !== "string" ||
        !Number.isInteger(lot.grade) ||
        lot.grade! < 1 ||
        lot.grade! > 100)
    )
      throw refreshTrade();
    if (o.action === "stockPolicy") {
      if (typeof o.keep === "object" && o.keep !== null) {
        if (isMineral(good) || !harvestGoods.includes(good) || good === "fruit")
          throw refreshTrade();
        const { percent } = o.keep;
        if (!Number.isInteger(percent) || percent < 0 || percent > 100)
          invalid("Enter a stockpile percentage from 0 to 100.");
        (stock.stockpilePercent ??= {})[good] = percent;
        if (stock.reserves) delete stock.reserves[good];
      } else {
        if (o.keep !== "all" && !validAmount(good, o.keep))
          invalid("Choose a valid reserve.");
        if (isMineral(good)) {
          if (lot.mine !== depot(p)) invalid("Set mine reserves on the mine.");
          const ore = { mineral: good, grade: lot.grade! };
          const policies = stock.depotReserves ?? [];
          const lb = o.keep;
          if (!policies.some((r) => sameOre(r, ore))) throw refreshTrade();
          stock.depotReserves = policies.map((r) =>
            sameOre(r, ore) ? { ...ore, lb } : r,
          );
        } else {
          if (!harvestGoods.includes(good) || good === "fruit")
            throw refreshTrade();
          (stock.reserves ??= {})[good] = o.keep;
          if (stock.stockpilePercent) delete stock.stockpilePercent[good];
        }
      }
    } else {
      if (!validAmount(good, o.amount) || !o.amount)
        invalid("Choose an available quantity.");
      const amount = o.amount,
        id = crypto.randomUUID();
      const location = await changeStock(
        db,
        book,
        p,
        actor,
        lot,
        -amount,
        guard,
        batch,
        stock,
      );
      const base = { ...lot, id, amount, day, location };
      if (o.action === "allocateStock") {
        if (
          !Object.hasOwn(purposes, o.purpose) ||
          typeof o.purpose !== "string"
        )
          throw refreshTrade();
        if (
          o.projectLb != null &&
          (!lot.grade || projectAmount(lot, o.projectLb) !== amount)
        )
          invalid("Check the weight required at full quality.");
        const a: Allocation = {
          ...base,
          purpose: o.purpose,
          note: text(o.note),
          projectLb: o.projectLb,
        };
        if (o.purpose === "artisan") {
          if (typeof o.thread !== "string" || !o.thread)
            invalid("Choose a proprietor conversation.");
          a.thread = o.thread;
          await postMaterial(
            db,
            batch,
            guard,
            p,
            actor,
            a,
            "Materials offered · " +
              p.name +
              " · " +
              location +
              " · " +
              material(a, amount) +
              "\n" +
              a.note,
          );
        }
        entries.push(a);
      } else if (o.action === "giveStock") {
        const name = text(o.name),
          note = text(o.note, false);
        if (
          !["npc", "character", "institution"].includes(o.recipient) ||
          name.length > 120
        )
          throw refreshTrade();
        if (o.recipient === "character") {
          const sql =
            "SELECT o.character_id pc FROM notice_owners o JOIN players u ON u.id=o.player_id WHERE u.role='player' AND o.name=? COLLATE BINARY";
          const rows = (
            await db
              .prepare(sql + " LIMIT 2")
              .bind(name)
              .all<{ pc: string }>()
          ).results;
          if (rows.length !== 1)
            invalid("Enter the character’s unique, exact name.");
          const pc = rows[0].pc;
          guard(
            "(SELECT count(*) FROM (" + sql + "))=1 AND (" + sql + ")=?",
            name,
            name,
            pc,
          );
          batch.push(
            writeTrade(db, pc, actor, giftKey(id), {
              ...lot,
              id,
              pc,
              amount,
              from: p.name,
              note,
              origin: p.hex,
              hub: p.code,
              location: p.name,
            }),
          );
        }
        entries.push({
          ...base,
          purpose: "gift",
          note: name + (note ? " · " + note : ""),
          used: amount,
          closed: day,
        });
      } else {
        const name = text(o.name);
        const peers = [...book.all.values()].filter(
          (b) =>
            b.id !== p.id &&
            b.code === o.hub &&
            b.name.toLowerCase() === name.toLowerCase(),
        );
        if (peers.length !== 1)
          invalid("Check the exact holding name and regional hex.");
        const peer = checkOwner(book, guard, peers[0]);
        const network = await marketNetwork(db, p.hex, at, false, true);
        const path =
          network &&
          routes(book, p, network, today).find((r) => r.hub === peer.code);
        if (
          !path ||
          o.days !== path.days ||
          o.freight !== freightFor(path, good, amount) ||
          o.today !== today ||
          amount * lotWeight(good) > path.room + 1e-8
        )
          throw refreshTrade();
        const arrival = today + Math.max(0, Math.ceil(path.days - 1e-9) - 1);
        await post(
          db,
          batch,
          p,
          actor,
          id,
          "Transfer freight",
          p.name + " → " + peer.name + " · " + material(lot, amount),
          -o.freight,
        );
        batch.push(
          writeTrade(db, p.pc, actor, shipmentKey(id), {
            id,
            cycle: today,
            stored: true,
            transfer: lot,
            seller: stamp(p),
            buyer: stamp(peer),
            from: p.name,
            to: peer.name,
            hub: peer.code,
            actor,
            good,
            amount,
            rent: false,
            via: path.via,
            price: 0,
            freight: o.freight,
            included: true,
            loads: [
              [
                today,
                arrival,
                amount,
                path.days ? path.daily / lotWeight(good) : 0,
              ],
            ],
            sent: 0,
            received: 0,
          }),
        );
        entries.push({
          ...base,
          purpose: "transfer",
          note: peer.name + " · " + peer.code,
          used: amount,
          closed: day,
        });
      }
    }
  }
  batch.push(saveStores(db, p, actor, stock));
  return batch;
}
