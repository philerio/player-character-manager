import type { ShipmentView } from "../shared/supply";
import { harvestLabel } from "../shared/harvest";
import type { WorldCalendar } from "../shared/worldClock";
import type { Shipment, Party, TradeBook } from "./tradeBook";

export const charge = (s: Shipment) => s.price + (s.included ? 0 : s.freight);
export const proceeds = (s: Shipment) =>
  Math.max(0, s.price - (s.included ? s.freight : 0));
// Settle only the difference of cumulative amounts. The final load always
// settles the last copper even after missed runs or partial returns.
export const share = (total: number, amount: number, whole: number) =>
  Number((BigInt(total) * BigInt(amount)) / BigInt(whole));
export function belongs(s: Shipment, id: string) {
  return s.buyer?.id === id || s.seller?.id === id;
}
export function frozen(ledger: TradeBook, s: Shipment) {
  return [s.buyer, s.seller].some(
    (p) => p && ledger.all.get(p.id)?.held != null,
  );
}
export function cargoView(
  s: Shipment,
  me: Party,
  calendar: WorldCalendar,
): ShipmentView {
  const buying = me.id === s.buyer?.id;
  return {
    id: s.id,
    buying,
    partner: buying ? s.from : s.to,
    good: s.good,
    ...(s.transfer ? { transfer: s.transfer } : {}),
    amount: s.amount,
    rent: s.rent,
    price: s.price,
    freight: s.included && !s.transfer ? 0 : s.freight,
    paid: s.transfer
      ? 0
      : s.result === "returned" || s.ruling === "refund"
        ? share(charge(s), s.received, s.amount)
        : charge(s),
    proceeds: s.transfer
      ? 0
      : s.ruling === "paySeller"
        ? proceeds(s)
        : share(proceeds(s), s.received, s.amount),
    via: s.via,
    dispatched: s.sent,
    arrived: s.received,
    ...(!buying && s.textileShareCp != null
      ? { textileShareCp: s.textileShareCp }
      : {}),
    reason: s.reason,
    status:
      s.result ??
      (s.stopped != null ? "interrupted" : s.sent ? "in transit" : "reserved"),
    start: harvestLabel(calendar, s.loads[0][0]),
    end: harvestLabel(calendar, s.loads.at(-1)![1]),
  };
}
export function shiftCargo(s: Shipment, by: number, today: number) {
  let end = 0;
  for (const load of s.loads) {
    end += load[2];
    if (end <= s.received) continue;
    if (end > s.sent) load[0] += by;
    load[1] += by;
    if (load[1] < today) load[1] = today;
  }
}
