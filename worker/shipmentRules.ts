import { harvestWindow } from "../shared/harvest";
import { staple, type ShipmentAction } from "../shared/supply";
import { type WorldCalendar } from "../shared/worldClock";
import {
  type Shipment,
  type TradeBook,
  refreshTrade,
  writeTrade,
  contractKey,
  shipmentKey,
  type Deal,
} from "./tradeBook";
import { ApiError } from "./errors";
import {
  checkOwner,
  post,
  routeNote,
  foodMovement,
  changeReserves,
  inventory,
  saveStores,
  type Guard,
  type Batch,
  alert,
} from "./shipmentPostings";
import { share, charge, proceeds, shiftCargo } from "./shipmentCargo";
import { changeStock } from "./stores";

export async function requireDecision(
  db: D1Database,
  batch: Batch,
  book: TradeBook,
  d: Deal,
  reason: string,
  actor: string,
) {
  const row = book.deals.find((x) => x.value.id === d.id);
  if (!row || !d.auto || d.auto.issue || d.status !== "active") return;
  const issue = {
    ...d,
    auto: { ...d.auto, issue: reason },
    priority: d.priority ?? row.version,
  };
  batch.push(writeTrade(db, d.initiator.pc, actor, contractKey(d.id), issue));
  for (const party of [d.initiator, d.other]) {
    if (!party) continue;
    const name = book.all.get(party.id)!.name;
    const partner = d.other
      ? book.all.get(party === d.other ? d.initiator.id : d.other.id)!.name
      : d.hub;
    await alert(
      db,
      batch,
      party,
      "Trade needs a decision · " + name,
      name +
        " · " +
        partner +
        "\n" +
        reason +
        "\nAutomatic orders are paused. Open the holding’s supply plan to review the revised quote, stop trade or negotiate new terms.",
    );
  }
}

export async function ruleShipment(
  db: D1Database,
  book: TradeBook,
  input: Shipment,
  actor: string,
  calendar: WorldCalendar,
  at: number,
  ruling: Extract<ShipmentAction, { action: "rule" }>["ruling"],
  guard: Guard,
  reason = "The DM interrupted this shipment.",
) {
  const s = structuredClone(input);
  const today = harvestWindow(calendar, at)!.today;
  const buyer = s.buyer && checkOwner(book, guard, s.buyer);
  const seller = s.seller && checkOwner(book, guard, s.seller);
  if (s.result || s.paused != null) throw refreshTrade();
  const batch: Batch = [];
  if (s.period && buyer)
    await changeReserves(db, batch, guard, buyer, (rows) => {
      const i = rows.findIndex((r) => r.shipment === s.id);
      if (i < 0) return;
      if (ruling === "interrupt") rows[i].paused = true;
      else if (ruling === "resume") delete rows[i].paused;
      else rows.splice(i, 1);
    });
  const note = routeNote(s);
  const d = book.deals.find((x) => x.value.id === s.agreement)?.value;
  if (ruling === "interrupt") {
    if (s.stopped != null) throw refreshTrade();
    s.stopped = today;
    s.reason = reason;
    if (d)
      await requireDecision(db, batch, book, d, reason + " " + note, actor);
  } else {
    if (s.stopped == null) throw refreshTrade();
    if (ruling === "resume") {
      shiftCargo(s, Math.max(0, today - s.stopped), today);
      s.cleared = true;
      delete s.stopped;
      delete s.reason;
    } else {
      if (!["return", "lost", "refund", "paySeller"].includes(ruling))
        throw new ApiError(400, "Choose who bears the loss.");
      s.ruling = ruling;
      s.result = ruling === "return" ? "returned" : "lost";
      s.reason =
        ruling === "return"
          ? "Remaining cargo returned and buyer refunded."
          : ruling === "refund"
            ? "Cargo lost. Buyer refunded."
            : ruling === "paySeller"
              ? "Cargo lost. Seller paid."
              : "Cargo and payment lost.";
      if (s.transfer) {
        if (ruling === "paySeller" || ruling === "refund")
          throw new ApiError(400, "Choose return or loss for a transfer.");
        s.reason =
          ruling === "return"
            ? "Cargo returned to stores. Freight was paid."
            : "Cargo lost. Freight was paid.";
      }
      if (!s.transfer && (ruling === "refund" || ruling === "return") && buyer)
        await post(
          db,
          batch,
          buyer,
          actor,
          s.id + "/refund",
          "Shipment refund",
          note,
          charge(s) - share(charge(s), s.received, s.amount),
        );
      if (ruling === "paySeller" && seller && s.rent)
        await post(
          db,
          batch,
          seller,
          actor,
          s.id + "/award",
          "Shipment award",
          note,
          proceeds(s) - share(proceeds(s), s.received, s.amount),
        );
      if (ruling === "return" && seller) {
        const left = s.amount - s.received;
        if (s.transfer) {
          const stock = inventory(book, seller);
          await changeStock(
            db,
            book,
            seller,
            actor,
            s.transfer,
            left,
            guard,
            batch,
            stock,
          );
          batch.push(saveStores(db, seller, actor, stock));
        } else if (s.rent) {
          const stock = inventory(book, seller);
          if (s.stored || stock.through >= s.cycle) {
            stock.goods[s.good] += left;
            batch.push(saveStores(db, seller, actor, stock));
          }
        } else if (staple(s.good) && s.sent) {
          await foodMovement(db, batch, guard, seller, calendar, at, [
            { day: today, amount: left },
          ]);
        }
      }
    }
  }
  if (
    ruling !== "interrupt" ||
    !d?.auto ||
    d.auto.issue ||
    d.status !== "active"
  )
    for (const owner of [buyer, seller])
      if (owner)
        await alert(
          db,
          batch,
          owner,
          "Shipment update · " + owner.name,
          note + "\n" + (s.reason ?? "The shipment has resumed."),
        );
  batch.push(
    writeTrade(db, (buyer ?? seller)!.pc, actor, shipmentKey(s.id), s),
  );
  return batch;
}
