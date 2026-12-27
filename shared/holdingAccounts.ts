import { coinValueInCopper } from "./coins";
import { civilDayMs } from "./worldClock";
import { campaignMonth } from "./harvest";
import {
  assessRent,
  silverAssessment,
  standardShare,
  type Rent,
  type RentRow,
} from "./rent";
import { mineExpenses, type MineReport } from "./mining";

export type UpkeepOrder =
  | { op: "seat"; cell: string; valueGp: number | null }
  | { op: "upkeep"; action: "station"; retainerId: string }
  | { op: "upkeep"; action: "bill"; label: string; cp: number }
  | { op: "upkeep"; action: "stop"; id: string };

export type Seat = { cell: string; valueGp: number; since: number };
export type Station = {
  id: string;
  name: string;
  cp: number;
  frequency: "weekly" | "monthly" | "annually";
  unavailable?: string;
};
export type Expense = {
  id: string;
  label: string;
  cp: number;
  since: number;
  retainerId?: string;
  frequency?: Station["frequency"];
  warning?: string;
};
export type AccountTerms = { seat?: Seat; expenses: Expense[] };
export type Statement = {
  date: string;
  // Preserve the reason for zero dues even if the owner levels up later.
  ineligible?: true;
  taxable?: number;
  silverSp: number;
  carrySp: number;
  mines?: MineReport[];
  mineSalesCp?: number;
  costs: { label: string; cp: number }[];
  priorCp: number;
  dueCp: number;
  paidCp: number;
  unpaidCp: number;
};
export type AccountState = {
  start: number;
  last?: Statement;
  periods?: Record<string, number>;
};
export type HoldingAccounts = AccountTerms & {
  crewEstimates?: Record<string, number[]>;
  dwarvenEstimates?: Record<string, number[]>;
  available: Station[];
  last?: Statement;
  next: Statement;
};

// Assess the known, controlled roll before growth. A whole sp goes into
// the treasury. Fractional silver carries into the next active month.
export function closeAccounts(
  state: AccountState,
  terms: AccountTerms,
  lastDay: number,
  date: string,
  roll: RentRow[],
  limit: number | undefined,
  rateSp: number,
  tithe: boolean,
  openingCp: number,
  goods?: Rent["delivery"],
  mines: MineReport[] = [],
) {
  const month = campaignMonth(lastDay);
  const taxable = Math.min(
    limit ?? Infinity,
    roll.reduce((n, r) => n + r.taxable, 0),
  );
  // Use the same harvest as the forecast. A known zero harvest is all
  // silver. If the crop data is unavailable, keep the base assessment.
  const rent = goods
    ? assessRent(goods, taxable, rateSp, standardShare, roll)!
    : silverAssessment(taxable, rateSp, roll);
  const thousandths = Math.round(
    (rent.silverSp * (tithe ? 0.9 : 1) + (state.last?.carrySp ?? 0)) * 1000,
  );
  const silverSp = Math.floor(thousandths / 1000);
  const costs: Statement["costs"] = [];
  const periods: Record<string, number> = {};
  const seat = terms.seat;
  if (seat && campaignMonth(seat.since + 1) <= month)
    costs.push({
      label: "Ruling seat · " + seat.cell,
      cp: (seat.valueGp * coinValueInCopper.gp) / 100,
    });
  for (const item of terms.expenses) {
    if (campaignMonth(item.since + 1) > month || item.warning) continue;
    let units = 1;
    const prior = state.periods?.[item.id] ?? 0;
    if (item.frequency === "weekly") {
      const days = Math.min(
        lastDay - item.since + 1,
        new Date(lastDay * civilDayMs).getUTCDate(),
      );
      units = Math.floor((prior + days) / 7);
      periods[item.id] = (prior + days) % 7;
    } else if (item.frequency === "annually") {
      units = prior === 0 ? 1 : 0;
      periods[item.id] = (prior + 1) % 12;
    }
    if (units && item.cp)
      costs.push({ label: item.label, cp: item.cp * units });
  }
  let mineSalesCp = 0;
  for (const mine of mines) {
    mineSalesCp += mine.grossCp;
    const cp = mineExpenses(mine);
    if (cp) costs.push({ label: "Mine · " + mine.cell, cp });
  }
  const priorCp = state.last?.unpaidCp ?? 0;
  const dueCp = costs.reduce((n, r) => n + r.cp, priorCp);
  const paidCp = Math.min(
    openingCp + silverSp * coinValueInCopper.sp + mineSalesCp,
    dueCp,
  );
  const report: Statement = {
    date,
    ...(rateSp === 0 ? { ineligible: true } : {}),
    taxable: roll.length ? taxable : undefined,
    silverSp,
    carrySp: (thousandths % 1000) / 1000,
    ...(mines.length ? { mines, mineSalesCp } : {}),
    costs,
    priorCp,
    dueCp,
    paidCp,
    unpaidCp: dueCp - paidCp,
  };
  state.periods = periods;
  state.last = report;
  return report;
}
