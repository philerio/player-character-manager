import { coinValueInCopper } from "./coins";
import {
  populationName,
  populationTotals,
  type PopulationGroup,
} from "./population";

export const standardShare = 10;
// Settlement size uses residents. Only taxable people owe either portion.
export const rentBands = [
  { minimum: 10_000, tier: "City", silver: 90 },
  { minimum: 1_500, tier: "Town", silver: 75 },
  { minimum: 600, tier: "Village", silver: 60 },
  { minimum: 100, tier: "Hamlet", silver: 40 },
  { minimum: 20, tier: "Thorp", silver: 30 },
  { minimum: 1, tier: "Single dwelling", silver: 20 },
] as const;

export function rentBand(residents: number) {
  return rentBands.find((band) => residents >= band.minimum);
}

// Keep private names and individual group counts out of the rent roll.
// The live census wins over a worksheet that no longer matches it.
export function rentRow(
  key: string,
  residents: number,
  taxable: number,
  groups?: PopulationGroup[],
) {
  const sites = new Map<string, { residents: number; taxable: number }>();
  if (groups?.length) {
    const totals = populationTotals(groups);
    if (
      totals.hexPopulation === residents &&
      totals.taxablePopulation === taxable
    ) {
      for (const g of groups) {
        if (g.kind !== "Taxable residents" && g.kind !== "Tax-exempt residents")
          continue;
        const id = g.siteName
          ? "site:" + populationName(g.siteName)
          : "group:" + populationName(g.group);
        const site = sites.get(id) ?? { residents: 0, taxable: 0 };
        site.residents += g.count;
        if (g.kind === "Taxable residents") site.taxable += g.count;
        sites.set(id, site);
      }
    }
  }
  if (!sites.size) sites.set(key, { residents, taxable });
  const tiers = new Set<string>();
  let silverWeight = 0;
  for (const site of sites.values()) {
    const band = rentBand(site.residents);
    if (!site.taxable || !band) continue;
    tiers.add(band.tier);
    silverWeight += site.taxable * band.silver;
  }
  return {
    key,
    taxable,
    tier: tiers.size === 1 ? [...tiers][0] : "Mixed",
    silverWeight,
  };
}
export type RentRow = ReturnType<typeof rentRow>;

// Illustrative farm-gate values, in copper per person-day or pound.
// A market quote for fruit does not change the four assessed crops.
// A common pasture yields 9,125 food units and 140 lb of wool.
// Meat at 2 cp/unit matches a cereal field's 18,250 cp before wool.
export const trialPrices = { grain: 1, pastureFood: 2, cotton: 100, wool: 65 };
type Produce = Record<keyof typeof trialPrices, number>;

// Use the same annual allowance for the weavers and the export book.
// Count hundredths of a pound before separating local use from surplus.
export function textileBalance(
  good: "wool" | "cotton",
  residents: number,
  produced: number,
  owed: number,
) {
  const supply = Math.max(
    0,
    Math.round(produced * 100) - Math.round(owed * 100),
  );
  const perResident = good === "wool" ? 100 : 25;
  const demand = residents * perResident;
  return {
    localHundredths: Math.min(supply, demand),
    perResident,
    surplus: (supply - demand) / 100,
  };
}
export type RentOrder = {
  op: "rent";
  today: number;
  harvest: number;
  share: number;
};

// Hundredths of a copper piece keep fractional pounds exact.
function value(q: Produce) {
  return Math.round(
    (q.grain * trialPrices.grain + q.pastureFood * trialPrices.pastureFood) *
      100 +
      Math.round(q.cotton * 100) * trialPrices.cotton +
      Math.round(q.wool * 100) * trialPrices.wool,
  );
}

// The household owes the full basket. Only the owner's portion is tradable.
export function netRentDelivery(gross: Produce, tithe = false): Produce {
  if (!tithe) return gross;
  const keep = (n: number, precision = 1) =>
    Math.floor((Math.round(n * precision) * 9) / 10) / precision;
  return {
    grain: keep(gross.grain),
    pastureFood: keep(gross.pastureFood),
    wool: keep(gross.wool, 100),
    cotton: keep(gross.cotton, 100),
  };
}

export function annualGoodsValueSp(goods: Produce) {
  return value(goods) / (coinValueInCopper.sp * 100);
}

export function monthlyGoodsValueSp(delivered: Produce) {
  return annualGoodsValueSp(delivered) / 12;
}

export function silverAssessment(
  taxable: number,
  rateSp: number,
  roll?: RentRow[],
) {
  const duesSp = taxable * rateSp;
  // Proportional control limits preserve the community mix.
  const counted = roll?.reduce((n, row) => n + row.taxable, 0) ?? 0;
  const weight = roll?.reduce((n, row) => n + row.silverWeight, 0) ?? 0;
  const silverPercent = counted
    ? weight / counted
    : (rentBand(taxable)?.silver ?? 0);
  const silverSp =
    counted === taxable
      ? (weight * rateSp) / 100
      : (duesSp * silverPercent) / 100;
  return { duesSp, silverPercent, silverSp };
}

// Assess one year's production against twelve months of dues. All silver
// amounts are monthly averages. Crop quantities are taken at All-Harvest.
// Round physical quantities down, never collect more than was grown or owed.
export function assessRent(
  goods: Produce,
  taxable: number | undefined,
  rateSp: number,
  share = standardShare,
  roll?: RentRow[],
) {
  if (taxable == null && rateSp > 0) return;
  const {
    duesSp,
    silverPercent,
    silverSp: baseSilverSp,
  } = silverAssessment(taxable ?? 0, rateSp, roll);
  const targetGoodsSp = duesSp - baseSilverSp;
  const annualUnitsPerSp = coinValueInCopper.sp * 12 * 100;
  const gross = value(goods);
  // Farms cover any gap at the standard share with coin. Intentionally
  // reducing the share grants relief, so never charge silver for that part.
  const annualTarget = Math.round(targetGoodsSp * annualUnitsPerSp);
  const capped = gross * standardShare > annualTarget * 100;
  function basket(percent: number) {
    const portion = (n: number, precision = 1) => {
      if (!gross) return 0;
      const units = Math.round(n * precision) * percent;
      if (!capped) return Math.floor(units / 100) / precision;
      // The dues cap may fall between two whole units. Round the basket
      // conservatively in hundredths of copper to keep it below the cap.
      return (
        Math.floor((units * annualTarget) / (standardShare * gross)) / precision
      );
    };
    return {
      grain: portion(goods.grain),
      pastureFood: portion(goods.pastureFood),
      cotton: portion(goods.cotton, 100),
      wool: portion(goods.wool, 100),
    };
  }
  const normal = basket(standardShare);
  const delivery = share === standardShare ? normal : basket(share);
  const standardValue = value(normal);
  const goodsValue = value(delivery);
  return {
    share,
    duesSp,
    delivery,
    silverPercent,
    baseSilverSp,
    silverSp: (duesSp * annualUnitsPerSp - standardValue) / annualUnitsPerSp,
    targetGoodsSp,
    shortfallSp: (annualTarget - standardValue) / annualUnitsPerSp,
    goodsSp: goodsValue / annualUnitsPerSp,
    reliefSp: (standardValue - goodsValue) / annualUnitsPerSp,
    food: delivery.grain + delivery.pastureFood,
    left:
      normal.grain + normal.pastureFood - delivery.grain - delivery.pastureFood,
    capped,
  };
}
export type Rent = NonNullable<ReturnType<typeof assessRent>>;

// Share the actual harvest in proportion to goods owed, separately from
// silver. The per-subhex figures add up to the same pre-tithe forecast.
export function rentLines(roll: RentRow[], rent: Rent) {
  const silver = roll.reduce((n, row) => n + row.silverWeight, 0);
  const goods = roll.reduce(
    (n, row) => n + row.taxable * 100 - row.silverWeight,
    0,
  );
  return roll.map((row) => ({
    ...row,
    silverPercent: row.silverWeight / row.taxable,
    // Apportion replacement coin like the goods it replaces.
    silverSp:
      (silver ? (rent.baseSilverSp * row.silverWeight) / silver : 0) +
      (goods
        ? (rent.shortfallSp * (row.taxable * 100 - row.silverWeight)) / goods
        : 0),
    goodsSp: goods
      ? (rent.goodsSp * (row.taxable * 100 - row.silverWeight)) / goods
      : 0,
  }));
}
