import { coinValueInCopper } from "./coins";
import { pricedGoods } from "./provisioner";
import { civilDayMs } from "./worldClock";
import { campaignMonth } from "./harvest";
import {
  assessRent,
  silverAssessment,
  rentBands,
  standardShare,
  textileBalance,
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
export type LocalTextile = {
  good: "wool" | "cotton";
  annualHundredths: number;
  clothing: { name: string; priceCp: number }[];
  monthlySalesCp: number;
  cp: number;
  remainder: number;
};
export type Statement = {
  date: string;
  // Preserve the reason for zero dues even if the owner levels up later.
  ineligible?: true;
  taxable?: number;
  silverSp: number;
  // Withheld before the silver reaches the treasury.
  titheCp?: number;
  carrySp: number;
  mines?: MineReport[];
  mineSalesCp?: number;
  localTextiles?: LocalTextile[];
  rentSources?: { label: string; cp: number }[];
  // Already posted to the treasury. Never add these movements to upkeep due.
  sales?: { label: string; cp: number }[];
  recruitEquipmentCp?: number;
  foodImportsCp?: number;
  earlyFoodCp?: number;
  foodPurchasesCp?: number;
  foodRefundCp?: number;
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
  // The final day can have more postings after the scheduled close.
  tradeClose?: { month: number; revision: number };
};
export type HoldingAccounts = AccountTerms & {
  crewEstimates?: Record<string, number[]>;
  dwarvenEstimates?: Record<string, number[]>;
  archive?: { month: number; statement: Statement; settlersGp: number }[];
  available: Station[];
  last?: Statement;
  next: Statement;
};

// Use the live roll's settlement weights even when control limits reduce
// the taxable count. Freeze the sources at close, like the total itself.
function rentSources(
  roll: RentRow[],
  baseSp: number,
  replacementSp: number,
  creditedCp: number,
) {
  const weights = new Map<string, number>();
  for (const row of roll) {
    if (row.silverWeight)
      weights.set(row.tier, (weights.get(row.tier) ?? 0) + row.silverWeight);
  }
  const total = [...weights.values()].reduce((s, w) => s + w, 0);
  const lines: NonNullable<Statement["rentSources"]> = [];
  let cumulative = 0,
    counted = 0;
  const line = (label: string, sp: number) => {
    cumulative += sp;
    const rounded = Math.round(cumulative * coinValueInCopper.sp);
    if (rounded !== counted) lines.push({ label, cp: rounded - counted });
    counted = rounded;
  };
  if (total) {
    for (const tier of [...rentBands.map((b) => b.tier), "Mixed"]) {
      const weight = weights.get(tier);
      if (weight)
        line(
          tier === "Mixed" ? "Mixed settlement rent" : tier + " rent",
          (baseSp * weight) / total,
        );
    }
  } else line("Settlement rent", baseSp);
  line("Farm rent · coin in place of goods", replacementSp);
  const carry = creditedCp - counted;
  if (carry)
    lines.push({
      label: "Fractional silver carried " + (carry > 0 ? "in" : "forward"),
      cp: carry,
    });
  return lines;
}

export function saleLabel(name: string, rent: boolean) {
  return name + (rent ? " · manor sales" : " · 10% of residents’ sales");
}

export function localTextileTotal(s: Pick<Statement, "localTextiles">) {
  return s.localTextiles?.reduce((sum, line) => sum + line.cp, 0) ?? 0;
}

export function saleTotal(s: Pick<Statement, "sales" | "localTextiles">) {
  return (
    (s.sales?.reduce((sum, line) => sum + line.cp, 0) ?? 0) +
    localTextileTotal(s)
  );
}

// At full local supply model one annual purchase of each garment per
// resident. Scale sales by the share of demand supplied by local farms.
// These are spending estimates, not crafting recipes or gear weights.
function clothingPrices(ids: string[]) {
  return ids.map((id) => {
    const item = pricedGoods.find(
      (g) => g.id === id && g.category === "Clothing",
    )!;
    return {
      name: item.name,
      priceCp: item.amount * coinValueInCopper[item.coin],
    };
  });
}
const clothing = {
  cotton: clothingPrices(["e078", "e073"]), // robe and cap
  wool: clothingPrices(["e074", "e077"]), // cloak and hat
};

// Save the prices with the statement so old months survive catalogue changes.
function localSales(
  prior: Statement | undefined,
  residents: number,
  goods?: Rent["delivery"],
  rent?: Rent,
) {
  const lines: LocalTextile[] = [];
  const divisor = 100 * 12 * 10; // hundredths of a purchase, months, one tenth
  for (const good of ["cotton", "wool"] as const) {
    const carry =
      prior?.localTextiles?.find((line) => line.good === good)?.remainder ?? 0;
    if (!goods?.[good] && !carry) continue;
    const { localHundredths, perResident } = textileBalance(
      good,
      residents,
      goods?.[good] ?? 0,
      rent?.delivery[good] ?? 0,
    );
    const items = clothing[good];
    const outfitCp = items.reduce((sum, item) => sum + item.priceCp, 0);
    const annualSalesHundredthsCp =
      localHundredths * (100 / perResident) * outfitCp;
    const due = annualSalesHundredthsCp + carry;
    lines.push({
      good,
      annualHundredths: localHundredths,
      clothing: items,
      monthlySalesCp: annualSalesHundredthsCp / 1200,
      cp: Math.floor(due / divisor),
      remainder: due % divisor,
    });
  }
  return lines;
}

export function paidExpenses(
  s: Pick<
    Statement,
    | "recruitEquipmentCp"
    | "foodImportsCp"
    | "earlyFoodCp"
    | "foodPurchasesCp"
    | "foodRefundCp"
  >,
) {
  return [
    { label: "Recruit equipment", cp: s.recruitEquipmentCp ?? 0 },
    { label: "Food imports · annual transport", cp: s.foodImportsCp ?? 0 },
    { label: "Food imports · before harvest", cp: s.earlyFoodCp ?? 0 },
    { label: "Food purchases · trade agreements", cp: s.foodPurchasesCp ?? 0 },
    { label: "Food import refunds", cp: -(s.foodRefundCp ?? 0) },
  ].filter((line) => line.cp);
}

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
  local?: { residents: number; share?: number },
) {
  const month = campaignMonth(lastDay);
  const taxable = Math.min(
    limit ?? Infinity,
    roll.reduce((n, r) => n + r.taxable, 0),
  );
  // Use the same harvest as the forecast. A known zero harvest is all
  // silver. If the crop data is unavailable, keep the base assessment.
  const basket =
    goods &&
    assessRent(goods, taxable, rateSp, local?.share ?? standardShare, roll);
  const localTextiles = localSales(
    state.last,
    local?.residents ?? 0,
    goods,
    basket,
  );
  const rent = basket ?? silverAssessment(taxable, rateSp, roll);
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
    openingCp +
      silverSp * coinValueInCopper.sp +
      mineSalesCp +
      localTextileTotal({ localTextiles }),
    dueCp,
  );
  const titheCp = tithe
    ? Math.round((rent.silverSp * coinValueInCopper.sp) / 10)
    : 0;
  const report: Statement = {
    date,
    ...(rateSp === 0 ? { ineligible: true } : {}),
    taxable: roll.length ? taxable : undefined,
    silverSp,
    ...(titheCp ? { titheCp } : {}),
    rentSources: rentSources(
      roll,
      basket?.baseSilverSp ?? rent.silverSp,
      basket?.shortfallSp ?? 0,
      silverSp * coinValueInCopper.sp + titheCp,
    ),
    carrySp: (thousandths % 1000) / 1000,
    ...(mines.length ? { mines, mineSalesCp } : {}),
    ...(localTextiles.length ? { localTextiles } : {}),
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
