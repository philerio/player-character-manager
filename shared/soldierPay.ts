export const SOLDIER_MONTHLY_WAGES_GP: Record<string, number> = {
  "archer (longbow)": 4,
  "archer (shortbow)": 2,
  artillerist: 5,
  crossbowman: 2,
  "footman, heavy": 2,
  "footman, light": 1,
  "footman, pikeman": 3,
  "hobilar, heavy": 3,
  "hobilar, light": 2,
  "horseman, archer": 6,
  "horseman, crossbowman": 4,
  "horseman, heavy": 6,
  "horseman, light": 3,
  "horseman, medium": 4,
  "sapper/miner": 4,
  slinger: 3,
};

export function soldierWageBreakdown(
  soldierType: string,
  menValue: string | number,
) {
  const men = Math.max(0, Math.floor(Number(menValue) || 0));
  const normalizedType = soldierType.trim().toLowerCase();
  const baseWage = SOLDIER_MONTHLY_WAGES_GP[normalizedType];
  if (!men || baseWage === undefined) return null;
  const serjeants = Math.ceil(men / 10);
  const ordinary = men - serjeants;
  const monthlyTotal = ordinary * baseWage + serjeants * baseWage * 10;
  return { men, ordinary, serjeants, baseWage, monthlyTotal };
}
