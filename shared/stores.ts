import { commodities, isMineral, type Mineral } from "./commodities";
import type { HarvestGood } from "./harvest";
import { fullGradeLb, oreForProject } from "./mining";

export type StoreGood = HarvestGood | Mineral;
export type LotRef = { good: StoreGood; mine?: string; grade?: number };
export type Purpose = "construction" | "military" | "custom" | "artisan";
export const purposes: Record<Purpose, string> = {
  construction: "Construction",
  military: "Military supplies",
  custom: "Custom order",
  artisan: "Artisan commission",
};
export type Allocation = LotRef & {
  id: string;
  amount: number;
  day: string;
  purpose: Purpose | "gift" | "transfer";
  note: string;
  thread?: string;
  projectLb?: number;
  used?: number;
  ruling?: string;
  closed?: string;
  location: string;
};
export type StoredLine = LotRef & {
  location: string;
  available: number;
  committed: number;
  reserve: number | "all";
  stockpilePercent?: number;
  projectLb?: number;
};
export type StoreView = {
  lines: StoredLine[];
  entries: Allocation[];
  chats: { thread: string; label: string }[];
  routes: StoreRoute[];
};
export type StoreRoute = {
  hub: string;
  name: string;
  days: number;
  rate: number;
  room: number;
  via: string;
};
export type StoreAction =
  | {
      action: "stockPolicy";
      lot: LotRef;
      keep: number | "all" | { percent: number };
    }
  | { action: "resolveStock"; id: string; used: number; note: string }
  | ({ lot: LotRef; amount: number } & (
      | {
          action: "allocateStock";
          purpose: Purpose;
          note: string;
          thread?: string;
          projectLb?: number;
        }
      | {
          action: "giveStock";
          recipient: "npc" | "institution" | "character";
          name: string;
          note: string;
        }
      | {
          action: "moveStock";
          hub: string;
          name: string;
          days: number;
          freight: number;
          today: number;
        }
    ));
export type Parcel = LotRef & {
  id: string;
  amount: number;
  from: string;
  note: string;
  hub: string;
  location: string;
  arrival?: string;
  here: boolean;
  routes: StoreRoute[];
};
export function lotName(lot: LotRef) {
  return (
    commodities[lot.good].name + (lot.grade ? " · " + lot.grade + "%" : "")
  );
}
export const lotUnit = (good: StoreGood) =>
  commodities[good].unit === "lb" ? "lb" : "food units";
export const lotWeight = (good: StoreGood) =>
  lotUnit(good) === "lb" ? 0.5 : 1;
export const lotStep = (good: StoreGood) => (isMineral(good) ? 0.2 : 1);
export function validAmount(good: StoreGood, n: number) {
  return (
    typeof n === "number" &&
    n >= 0 &&
    n <= 100000000 &&
    Number.isSafeInteger(n * (isMineral(good) ? 5 : 1))
  );
}
// Only unallocated goods are in the trade inventory. Sell whole units,
// leaving fractional remainders with the manor.
export function saleQuantity(
  available: number,
  reserve: number | "all",
  percent?: number,
) {
  const amount =
    percent != null
      ? (available * (100 - percent)) / 100
      : reserve === "all"
        ? 0
        : available - reserve;
  return Math.max(0, Math.floor(amount + 1e-8));
}
export const roundStock = (n: number) => Math.round(n * 100) / 100;
export function sameLot(a: LotRef, b: LotRef) {
  return a.good === b.good && a.mine === b.mine && a.grade === b.grade;
}
export function lotRef(lot: LotRef): LotRef {
  return isMineral(lot.good)
    ? { good: lot.good, grade: lot.grade, mine: lot.mine }
    : { good: lot.good };
}
export function material(lot: LotRef, amount: number) {
  return (
    amount.toLocaleString("en-US") +
    " " +
    lotUnit(lot.good) +
    " " +
    lotName(lot) +
    (lot.grade
      ? " (" +
        fullGradeLb(amount, lot.grade).toLocaleString("en-US") +
        " lb at 100%)"
      : "")
  );
}
export const freightFor = (route: StoreRoute, good: StoreGood, n: number) =>
  Math.ceil(route.rate * n * lotWeight(good) - 1e-8) || 0;
export function projectAmount(lot: LotRef, required: number) {
  return lot.grade ? oreForProject(required, lot.grade) : required;
}
