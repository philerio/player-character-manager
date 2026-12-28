import type { FoodReport } from "./harvest";
import { saleTotal, paidExpenses, type Statement } from "./holdingAccounts";
import { coinValueInCopper } from "./coins";

export type EconomyRow = {
  territoryId: string;
  name: string;
  code: string;
  character: string;
  held: boolean;
  treasuryCp?: number;
  residents?: number;
  date?: string;
  netCp?: number;
  issues: string[];
};
export type EconomyPage = {
  rows: EconomyRow[];
  total: number;
  issues: number;
  held: number;
  matches: number;
  page: number;
  pages: number;
};
export type MonthlyResult = { statement?: Statement; food?: FoodReport };

// Show the value of a posting without exchanging the coins in the treasury.
const number = (n: number) => n.toLocaleString("en-US");
export function amount(cp: number) {
  const value = Math.abs(cp);
  const { gp, sp } = coinValueInCopper;
  const parts = [
    Math.floor(value / gp),
    Math.floor((value % gp) / sp),
    value % sp,
  ];
  const text = parts
    .map((n, i) => (n ? number(n) + " " + ["gp", "sp", "cp"][i] : ""))
    .filter(Boolean)
    .join(" ");
  return (cp < 0 ? "−" : "") + (text || "0 gp");
}

export function netAtClose(
  s: Pick<
    Statement,
    | "silverSp"
    | "mineSalesCp"
    | "paidCp"
    | "recruitEquipmentCp"
    | "foodImportsCp"
    | "foodPurchasesCp"
    | "earlyFoodCp"
    | "foodRefundCp"
    | "sales"
    | "localTextiles"
  >,
  settlersGp = 0,
) {
  return (
    s.silverSp * coinValueInCopper.sp +
    (s.mineSalesCp ?? 0) +
    saleTotal(s) -
    s.paidCp -
    paidExpenses(s).reduce((sum, line) => sum + line.cp, 0) -
    settlersGp * coinValueInCopper.gp
  );
}

// The DM and player see the same owner-visible figures for this close.
// Avoid combining a current account with a stale food count (or vice versa).
export function monthlyLines({ statement: s, food: f }: MonthlyResult) {
  const lines: string[] = [];
  if (s) {
    const net = netAtClose(s, f?.paid);
    lines.push("Net at month end · " + (net > 0 ? "+" : "") + amount(net));
    if (s.unpaidCp)
      lines.push(
        "Unpaid upkeep · " +
          amount(s.unpaidCp) +
          " carried forward. Fund the holding treasury.",
      );
    if (s.ineligible)
      lines.push(
        "Domain dues · 0 sp. The lord’s class and level did not qualify this month.",
      );
    else
      lines.push(
        "Domain dues · " +
          number(s.silverSp) +
          " sp" +
          (s.taxable == null
            ? ""
            : " from " +
              number(s.taxable) +
              (s.taxable === 1 ? " taxable resident" : " taxable residents")),
      );
    if (s.titheCp)
      lines.push(
        "Church tithe · " + amount(s.titheCp) + " withheld from coin rent",
      );
    if (s.mineSalesCp || s.mines?.length)
      lines.push("Mine sales · " + amount(s.mineSalesCp ?? 0));
    lines.push(
      "New upkeep · " +
        amount(s.dueCp - s.priorCp) +
        (s.priorCp ? " plus " + amount(s.priorCp) + " previously owed" : ""),
    );
    lines.push("Upkeep paid · " + amount(s.paidCp));
    for (const line of s.localTextiles ?? [])
      lines.push(
        (line.good === "cotton" ? "Cotton" : "Wool") +
          " textiles · 10% of local sales · " +
          amount(line.cp),
      );
    for (const line of s.sales ?? [])
      if (line.cp) lines.push(line.label + " · " + amount(line.cp));
    for (const line of paidExpenses(s))
      lines.push(line.label + " · " + amount(line.cp));
  } else lines.push("No treasury statement for this month.");
  if (f) {
    if (f.paid)
      lines.push(
        "Attract settlers · " +
          number(f.paid) +
          " gp paid for a " +
          number(f.bonus) +
          "% growth bonus",
      );
    if (f.skipped)
      lines.push(
        "Attract settlers skipped this month. " + f.skipped + " No charge.",
      );
    const change = f.growth - f.departures;
    lines.push(
      "Known residents · " +
        number(f.residents) +
        " → " +
        number(f.residents + change),
    );
    if (f.departures)
      lines.push(
        number(f.departures) +
          " left because of hunger. Review the supply plan.",
      );
    const units = (n: number) => number(n) + (n === 1 ? " unit" : " units");
    lines.push("Food delivered · " + units(f.delivered));
    if (f.reserveAdded)
      lines.push("Added to household reserves · " + units(f.reserveAdded));
    lines.push("Food remaining · " + units(f.closing));
    if (f.missing)
      lines.push("Food ran short by " + units(f.missing) + " this month.");
  } else lines.push("No food count for this month.");
  return lines;
}
