import { netRentDelivery } from "../shared/rent";
import { harvestGoods, harvestWindow } from "../shared/harvest";
import {
  residentTextile,
  textileShareCp,
  staple,
  tradeQuote,
  lotCost,
} from "../shared/supply";
import { lotWeight, saleQuantity } from "../shared/stores";
import { marketNetwork } from "./market";
import { supplyOutlook } from "./supply";
import { stamp } from "./tradeBook";
import { civilDayMs, type WorldCalendar } from "../shared/worldClock";
import { readWorldCalendar } from "./worldCalendar";
import { ApiError } from "./errors";
import {
  readTrade,
  type Shipment,
  type TradeBook,
  type Party,
  type Deal,
} from "./tradeBook";
import {
  protect,
  jobGuard,
  checkOwner,
  post,
  routeNote,
  inventory,
  saveStores,
  localRecord,
  foodMovement,
  type Batch,
} from "./shipmentPostings";
import { frozen, share, proceeds } from "./shipmentCargo";
import { requireDecision, ruleShipment } from "./shipmentRules";
import { saveCargo, shipmentOrder } from "./shipmentOrders";
import { tradeStock } from "./supply";
import { changeStock } from "./stores";

function session(db: D1Database, book: TradeBook) {
  const batch: Batch = [];
  const guard = jobGuard(db, batch);
  protect(book, guard);
  return { batch, guard };
}
async function advanceCargo(
  db: D1Database,
  book: TradeBook,
  s: Shipment,
  calendar: WorldCalendar,
  at: number,
  today: number,
) {
  const { batch, guard } = session(db, book);
  const buyer = s.buyer && checkOwner(book, guard, s.buyer);
  const seller = s.seller && checkOwner(book, guard, s.seller);
  const actor = s.actor;
  async function stop(reason: string) {
    batch.push(
      ...(await ruleShipment(
        db,
        book,
        s,
        actor,
        calendar,
        at,
        "interrupt",
        guard,
        reason,
      )),
    );
    await db.batch(batch);
  }
  const before = s.received;
  let dispatch = 0,
    arrived = 0;
  const receipts: { day: number; amount: number }[] = [];
  for (const [start, end, amount] of s.loads) {
    if (start <= today) dispatch += amount;
    if (end <= today) {
      arrived += amount;
      if (arrived > before) receipts.push({ day: end, amount });
    }
  }
  if (dispatch === s.sent && arrived === before) return;
  if (!s.sent) {
    if (!s.transfer && (!buyer || !seller) && !s.cleared) {
      const key = "market.condition.damocles/" + s.hub;
      const row = await db
        .prepare("SELECT value FROM settings WHERE key=?")
        .bind(key)
        .first<{ value: string }>();
      if (row && JSON.parse(row.value).condition === "closed")
        return stop("The county market closed before dispatch.");
      guard(
        "(SELECT value FROM settings WHERE key=?) IS ?",
        key,
        row?.value ?? null,
      );
    }
    if (!s.transfer && seller && !s.stored) {
      const cropAt = s.cycle * civilDayMs + 12 * 3600000;
      const record = await localRecord(db, seller, cropAt);
      const available = tradeStock(
        record,
        book.plan(seller).policy.reserveDays,
      );
      const other = book.shipments
        .map((r) => r.value)
        .filter(
          (t) =>
            t.id !== s.id &&
            t.cycle === s.cycle &&
            t.seller?.id === seller.id &&
            t.sent &&
            !t.stored &&
            t.rent === s.rent,
        );
      const promised = other.reduce(
        (n, t) =>
          n +
          (t.good === s.good
            ? t.result === "returned"
              ? t.received
              : t.amount
            : 0),
        0,
      );
      const food = other.reduce(
        (n, t) =>
          n +
          (staple(t.good)
            ? t.result === "returned"
              ? t.received
              : t.amount
            : 0),
        0,
      );
      if (
        promised + s.amount >
          (s.rent ? available.rent : available.sell)[s.good] ||
        (!s.rent && staple(s.good) && food + s.amount > available.extra)
      )
        return stop("The harvest no longer covers the promised goods.");
      if (staple(s.good) && !s.rent)
        await foodMovement(
          db,
          batch,
          guard,
          seller,
          calendar,
          cropAt,
          [],
          s.amount,
        );
    }
  }
  if (arrived > before) {
    if (s.transfer) {
      if (!buyer)
        return stop("Choose a receiving holding before resuming delivery.");
      const stock = inventory(book, buyer);
      await changeStock(
        db,
        book,
        buyer,
        actor,
        s.transfer,
        arrived - before,
        guard,
        batch,
        stock,
        true,
      );
      batch.push(saveStores(db, buyer, actor, stock));
    } else if (buyer && staple(s.good)) {
      await foodMovement(
        db,
        batch,
        guard,
        buyer,
        calendar,
        at,
        receipts,
        0,
        true,
      );
    }
    if (
      seller &&
      !s.transfer &&
      (s.rent || (!s.stored && residentTextile(s.good)))
    ) {
      const paid = proceeds(s);
      const earned = (quantity: number) => {
        const net = share(paid, quantity, s.amount);
        return s.rent ? net : textileShareCp(net);
      };
      const due = earned(arrived) - earned(before);
      // Store only actual payments. Prior sales, refunds and undelivered
      // cargo never earn a share by being opened in shipment history.
      if (!s.rent) s.textileShareCp = (s.textileShareCp ?? 0) + due;
      await post(
        db,
        batch,
        seller,
        actor,
        s.id + "/" + arrived,
        s.rent ? "Rent goods sold" : "Resident textile sales · 10% share",
        routeNote(s),
        due,
      );
    }
  }
  s.sent = dispatch;
  s.received = arrived;
  if (arrived === s.amount) s.result = "delivered";
  batch.push(saveCargo(db, s, actor));
  await db.batch(batch);
}
async function renew(
  db: D1Database,
  book: TradeBook,
  d: Deal,
  calendar: WorldCalendar,
  at: number,
  today: number,
) {
  const auto = d.auto!;
  const me = book.all.get(
    (d.buying ? d.initiator : (d.other ?? d.initiator)).id,
  )!;
  const { batch, guard } = session(db, book);
  checkOwner(book, guard, me);
  try {
    if (today !== auto.next)
      throw new ApiError(
        409,
        "The harvest dispatch was missed. Review the next shipment.",
      );
    batch.push(
      ...(await shipmentOrder(
        db,
        book,
        me,
        auto.actor,
        false,
        calendar,
        at,
        { action: "startTrade", id: d.id, quote: "" },
        guard,
        true,
      )),
    );
  } catch (err) {
    if (!(err instanceof ApiError)) throw err;
    const decision = session(db, book);
    await requireDecision(db, decision.batch, book, d, err.message, auto.actor);
    await db.batch(decision.batch);
    return;
  }
  await db.batch(batch);
}
async function collect(
  db: D1Database,
  book: TradeBook,
  p: Party,
  at: number,
  today: number,
  saved?: { key: string; snapshot: string },
) {
  const { batch, guard } = session(db, book);
  checkOwner(book, guard, p);
  let delivered: ReturnType<typeof netRentDelivery>;
  if (saved) {
    guard(
      "(SELECT json_extract(value,'$.rentSnapshot') FROM settings WHERE key=?) IS ?",
      saved.key,
      saved.snapshot,
    );
    delivered = JSON.parse(saved.snapshot).delivery;
  } else {
    const record = await localRecord(db, p, at);
    const rent = record.harvest?.rent;
    if (!rent) return;
    delivered = netRentDelivery(rent.delivery, record.payChurchTithe);
  }
  const stock = inventory(book, p);
  for (const good of harvestGoods) {
    if (good === "fruit") continue;
    const reserved = book.shipments.reduce(
      (n, { value: s }) =>
        s.cycle === today &&
        !s.stored &&
        s.rent &&
        s.seller?.id === p.id &&
        s.good === good
          ? n + (s.result === "returned" ? s.received : s.amount)
          : n,
      0,
    );
    stock.goods[good] =
      Math.round(
        100 * (stock.goods[good] + Math.max(0, delivered[good] - reserved)),
      ) / 100;
  }
  stock.through = today;
  batch.push(saveStores(db, p, p.player, stock));
  await db.batch(batch);
}

// Offer only the lord's uncommitted stock at month end. County buyers pay
// carriage as on manual sales. Do not book uneconomic journeys.
async function offerStores(
  db: D1Database,
  book: TradeBook,
  p: Party,
  calendar: WorldCalendar,
  at: number,
  today: number,
) {
  const { batch, guard } = session(db, book);
  checkOwner(book, guard, p);
  const stock = inventory(book, p);
  const network = await marketNetwork(db, p.hex, at, false, true);
  if (!network?.graph) return;
  const record = await localRecord(db, p, at);
  if (!record.harvest) return;
  const { supplyPlan } = await supplyOutlook(
    db,
    network,
    record,
    calendar,
    at,
    false,
    book,
  );
  for (const good of harvestGoods) {
    const reserve = stock.reserves?.[good] ?? 0;
    if (good === "fruit") continue;
    const left = saleQuantity(
      stock.goods[good],
      reserve,
      stock.stockpilePercent?.[good],
    );
    if (left <= 0) continue;
    const weight = lotWeight(good);
    const best = supplyPlan.partners
      .flatMap((partner) => {
        const path = partner.outbound;
        if (!path) return [];
        const n = Math.min(
          left,
          tradeQuote(partner, good, false, 0).limit,
          Math.floor((path.room ?? 0) / weight),
        );
        if (n < 1) return [];
        const price = lotCost(n, tradeQuote(partner, good, false, n).priceCp);
        const freight = Math.ceil(n * weight * path.rate - 1e-8) || 0;
        return price > freight ? [{ partner, path, n, price, freight }] : [];
      })
      .sort((a, b) => b.price - b.freight - (a.price - a.freight))[0];
    if (!best) continue;
    const { partner, path, n, price, freight } = best;
    const source = network.sources.find((s) => s.book.hub === partner.hub)!;
    guard(
      "coalesce((SELECT json_extract(value,'$.version') FROM settings WHERE key=?),0)=?",
      "market.condition.damocles/" + partner.hub,
      network.versions.get(partner.hub),
    );
    const end = today + Math.max(0, Math.ceil(path.days - 1e-9) - 1);
    batch.push(
      saveCargo(
        db,
        {
          id: crypto.randomUUID(),
          cycle: today,
          stored: true,
          seller: stamp(p),
          from: p.name,
          to: partner.name,
          hub: partner.hub,
          actor: p.player,
          good,
          amount: n,
          rent: true,
          via: source.outbound!.modes.join(" → ") || "Local",
          price,
          freight,
          included: false,
          loads: [
            [
              today,
              end,
              n,
              path.days
                ? (source.outbound!.daily * source.loadsPerDay!) / weight
                : 0,
            ],
          ],
          sent: 0,
          received: 0,
        },
        p.player,
      ),
    );
    path.room = path.room! - n * weight;
    stock.goods[good] = Math.round((stock.goods[good] - n) * 100) / 100;
  }
  stock.offered = today;
  batch.push(saveStores(db, p, p.player, stock));
  await db.batch(batch);
}

// Bound the amount of work per run. Re-read between operations so every
// treasury version and every shared carrier reservation is current.
export async function advanceShipments(
  db: D1Database,
  at = Date.now(),
  pending?: Set<string>,
) {
  const { calendar } = await readWorldCalendar(db);
  const window = harvestWindow(calendar, at);
  if (!window) return 0;
  const { today, next } = window;
  let book = await readTrade(db, calendar, at);
  let failures = 0,
    processed = 0;
  const run = async (
    task: () => Promise<void>,
    ...owners: (string | undefined)[]
  ) => {
    const defer = () =>
      owners.forEach((pc) => {
        if (pc) pending?.add(pc);
      });
    if (processed++ >= 12) return defer();
    try {
      await task();
    } catch {
      defer();
      failures++;
    }
    book = await readTrade(db, calendar, at);
  };
  for (const { value: d, remaining } of book.deals) {
    if (
      d.status !== "active" ||
      remaining === 0 ||
      !d.auto ||
      d.auto.issue ||
      d.auto.next > today ||
      book.all.get(d.initiator.id)?.held != null ||
      (d.other && book.all.get(d.other.id)?.held != null)
    )
      continue;
    await run(
      () => renew(db, book, d, calendar, at, today),
      d.initiator.pc,
      d.other?.pc,
    );
  }
  if (new Date((today + 1) * civilDayMs).getUTCDate() === 1) {
    for (const { value: v } of book.stores.values()) {
      const p = book.all.get(v.owner.id);
      if (
        !p ||
        p.held != null ||
        v.offered === today ||
        !harvestGoods.some(
          (g) =>
            g !== "fruit" &&
            saleQuantity(
              v.goods[g],
              v.reserves?.[g] ?? 0,
              v.stockpilePercent?.[g],
            ) > 0,
        )
      )
        continue;
      await run(() => offerStores(db, book, p, calendar, at, today), p.pc);
    }
  }
  for (const { value: s } of book.shipments) {
    if (s.result || s.stopped != null || s.paused != null || frozen(book, s))
      continue;
    if (
      ![s.buyer, s.seller].every((p) => !p || book.all.get(p.id)?.pc === p.pc)
    )
      continue;
    let sent = 0,
      received = 0;
    for (const [a, b, n] of s.loads) {
      if (a <= today) sent += n;
      if (b <= today) received += n;
    }
    if (sent !== s.sent || received !== s.received)
      await run(
        () => advanceCargo(db, book, s, calendar, at, today),
        s.seller?.pc,
        s.buyer?.pc,
      );
  }
  // If the local app was offline on All-Harvest, use only a dated
  // assessment from before that harvest. Never project today's fields
  // backwards or reissue a basket already collected or sold.
  const missed = await db
    .prepare(
      `SELECT key,json_extract(value,'$.rentSnapshot') snapshot
    FROM settings WHERE key GLOB 'jobs.household.*' AND json_extract(value,'$.active')=1
    AND json_extract(value,'$.rentSnapshot.day')<?`,
    )
    .bind(today)
    .all<{ key: string; snapshot: string }>();
  const byKey = new Map(missed.results.map((r) => [r.key, r]));
  for (const p of book.all.values()) {
    const saved = byKey.get(
      "jobs.household." + JSON.stringify([p.pc, p.id, p.hex]),
    );
    if (p.held != null || !saved) continue;
    const date = JSON.parse(saved.snapshot).day;
    if ((book.stores.get(p.id)?.value.through ?? -1) >= date) continue;
    await run(() => collect(db, book, p, at, date, saved), p.pc);
  }
  if (today === next)
    for (const p of book.all.values()) {
      if (
        p.held != null ||
        (book.stores.get(p.id)?.value.through ?? -1) >= today
      )
        continue;
      await run(() => collect(db, book, p, at, today), p.pc);
    }
  return failures;
}
