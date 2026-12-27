import type { Deposit } from "./capacity";
import { minerals, type Mineral } from "./commodities";
import { coinValueInCopper } from "./coins";

// Index zero is face one. Quality is a separate d100, never a second yield roll.
const faces: Mineral[] = [
  "iron",
  "iron",
  "iron",
  "iron",
  "adamantite",
  "mithral",
  "copper",
  "copper",
  "coldIron",
  "silver",
  "gold",
  "platinum",
];
export function discoverOre(random = Math.random): Deposit {
  return {
    mineral: faces[Math.floor(random() * 12)],
    grade: 1 + Math.floor(random() * 100),
  };
}
export function quality(grade: number) {
  return grade <= 10
    ? "Poor"
    : grade <= 25
      ? "Low grade"
      : grade <= 40
        ? "Common"
        : grade <= 60
          ? "Rich"
          : grade <= 80
            ? "Exceptional"
            : "Legendary";
}
export const describeDeposit = (d: Deposit) =>
  minerals[d.mineral] + " · " + d.grade + "% · " + quality(d.grade);
export const discoveryReport = (d: Deposit) =>
  "Ore vein discovered. " + describeDeposit(d);

// Monthly saleable weight per worker. Precious ores travel as sorted concentrates.
// All grades have identical extraction weight. Only their unit value changes.
export type MarketOre = Mineral;
export const mineYield: Record<MarketOre, number> = {
  iron: 600,
  copper: 300,
  silver: 35,
  gold: 7,
  platinum: 5,
  coldIron: 24,
  adamantite: 7,
  mithral: 5,
};
export const minePrices: Record<MarketOre, number> = {
  iron: 10,
  copper: 40,
  silver: 500,
  gold: 5000,
  platinum: 5000 * (coinValueInCopper.pp / coinValueInCopper.gp),
  coldIron: 1250,
  adamantite: 7500,
  mithral: 12500,
};
export const marketOres = Object.keys(minePrices) as MarketOre[];
// Copper also has ordinary industrial and dwarven guild buyers.
export const mintOnly = (good: string) =>
  good === "gold" || good === "silver" || good === "platinum";
export const mintMetal = (good: string) => good === "copper" || mintOnly(good);
// Annual pounds per 10,000 in the market profile. Each metal has equal
// value at the default prices. A town or keep buys 30, 5 and 3 lb/month.
export const specialistOrders = {
  coldIron: 1440,
  adamantite: 240,
  mithral: 144,
};
// Additional annual guild orders per 10,000 city residents. The guild
// offers the undersupplied price for contracted ore at the current DM rate.
export const guildOrders: Partial<Record<MarketOre, number>> = {
  iron: 12000,
  copper: 3000,
  coldIron: specialistOrders.coldIron / 2,
  adamantite: specialistOrders.adamantite / 2,
  mithral: specialistOrders.mithral / 2,
};
export const guildPriceFactor = 1.25;
export const mineLimits = { yield: 10000, price: 100000 };
export const defaultMineRates = {
  yields: mineYield,
  prices: minePrices,
  commissionPercent: 10,
};
export type MineRates = typeof defaultMineRates;
export type MineSettings = MineRates & { version: number };
export const maxMiners = 30;
// AD&D 1e DMG, pp. 29–30. The engineer supervises the resident crew.
export const engineerWageCp = 150 * coinValueInCopper.gp;
export type Engineer = "standard" | "dwarven";
export const engineerCost = (engineer: Engineer) =>
  engineer === "dwarven" ? 2 * engineerWageCp : engineerWageCp;
export const minerWageCp = 4 * coinValueInCopper.gp;
export const mineMaintenanceCp = 10 * coinValueInCopper.gp;
export function mineOutput(lb: number, miners: number, engineer?: Engineer) {
  return (miners * lb * (engineer === "dwarven" ? 6 : 5)) / 5;
}
export type OreLot = Deposit & { lb: number };
// Zero releases a reserve. "all" also protects future production of this grade.
export type OreReserve = Deposit & { lb: number | "all"; projectLb?: number };
export function sameOre(a: Deposit, b: Deposit) {
  return a.mineral === b.mineral && a.grade === b.grade;
}
// Production can include fifths of a pound from a dwarven crew.
export function validOreWeight(lb: number) {
  return typeof lb === "number" && lb >= 0 && Number.isSafeInteger(lb * 5);
}
// A fifth of a pound at 1% quality supplies 0.002 lb at full grade.
// Use thousandths for requirements and round physical stock up just once.
export function oreForProject(requiredLb: number, grade: number) {
  if (
    !Number.isFinite(requiredLb) ||
    requiredLb <= 0 ||
    !Number.isInteger(grade) ||
    grade < 1 ||
    grade > 100
  )
    return;
  const units = Math.round(requiredLb * 1000);
  if (!Number.isSafeInteger(units) || units / 1000 !== requiredLb) return;
  return Math.ceil(units / (grade * 2)) / 5;
}
export function fullGradeLb(lb: number, grade: number) {
  return (Math.round(lb * 5) * grade) / 500;
}
export function reservedOre(
  lots: OreLot[],
  reserves: OreReserve[] = [],
): OreLot[] {
  return reserves.flatMap((reserve) => {
    const available =
      lots.reduce(
        (sum, lot) =>
          sameOre(lot, reserve) ? sum + Math.round(lot.lb * 5) : sum,
        0,
      ) / 5;
    const lb =
      reserve.lb === "all" ? available : Math.min(available, reserve.lb);
    return lb ? [{ mineral: reserve.mineral, grade: reserve.grade, lb }] : [];
  });
}
export type MineSale = OreLot & {
  buyer: string;
  grossCp: number;
  freightCp: number;
  commissionCp?: number;
  // Older statements only recorded the amount paid for freight.
  miles?: number;
  premiumPercent?: number;
  longHaul?: boolean;
};
export type MineReport = {
  depot?: boolean;
  id: string;
  cell: string;
  deposit: Deposit;
  miners: number;
  engineer?: Engineer;
  longHaul?: boolean;
  dwarfAvailable?: boolean;
  recruiting?: string;
  extractedLb: number;
  opening: OreLot[];
  stock: OreLot[];
  reserves?: OreReserve[];
  sales: MineSale[];
  grossCp: number;
  wagesCp: number;
  // Absent on statements closed before engineer costs were introduced.
  engineerCp?: number;
  maintenanceCp: number;
  freightCp: number;
  // Saved statements from before guarded caravans have no commission.
  commissionPercent?: number;
  commissionCp?: number;
  netCp: number;
};

export function mineExpenses(mine: MineReport) {
  return (
    mine.wagesCp +
    (mine.engineerCp ?? 0) +
    mine.maintenanceCp +
    mine.freightCp +
    (mine.commissionCp ?? 0)
  );
}
