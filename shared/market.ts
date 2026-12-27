import type { Commodity } from "./commodities";
import { capitalMarket } from "./capitals";
import { minePrices } from "./mining";
import { trialPrices } from "./rent";
import type { HarvestForecast } from "./harvest";

// Producer prices in copper per food unit or pound. Keep the assessment
// schedule fixed even when the market moves. Ore quotes are for 100% grade.
export const marketPrices = {
  ...trialPrices,
  fruit: 12.5,
  timber: 0.5,
  ...minePrices,
} satisfies Partial<Record<Commodity, number>>;
export type MarketGood = keyof typeof marketPrices;
export const marketGoods = Object.keys(marketPrices) as MarketGood[];
export const marketConditions = {
  normal: "Automatic",
  poor: "Poor harvest · half surplus",
  depleted: "No food surplus",
  bumper: "Good harvest · 50% more surplus",
  closed: "Market closed",
};
type Condition = keyof typeof marketConditions;
// Net annual offer after ordinary county consumption, in people fed for a year.
const surplusMultiplier = {
  normal: 1,
  poor: 0.5,
  depleted: 0,
  bumper: 1.5,
  closed: 0,
} satisfies Record<Condition, number>;
export function capitalSurplus(code: string, condition: Condition) {
  return capitalMarket(code).surplus * surplusMultiplier[condition];
}
export type MarketRule = {
  version: number;
  condition: Condition;
};
export type MarketOrder = MarketRule & {
  op: "market";
  hub: string;
  targetHub?: string;
};
export type MarketForecast = {
  hub: string;
  name: string;
  miles: number;
  closed: boolean;
  quotes: Record<
    MarketGood,
    { supply: number; demand: number; reserved?: number; baseCp?: number }
  >;
  override?: MarketRule;
  otherMarkets?: (MarketRule & { hub: string; name: string })[];
};

// Volumes are annualized. An allocated delivery consumes the same opening
// as its agreement. Use the commitment ID across direct and hub routes.
export function marketQuote(
  good: MarketGood,
  {
    supply,
    demand,
    reserved: taken = 0,
    baseCp = marketPrices[good],
  }: MarketForecast["quotes"][MarketGood],
  commitments: readonly { id: string; amount: number }[] = [],
  offer = 0,
  request = 0,
) {
  const booked = new Map<string, number>();
  for (const { id, amount } of commitments)
    booked.set(id, Math.max(0, amount, booked.get(id) ?? 0));
  let reserved = taken;
  for (const amount of booked.values()) reserved += amount;
  const offered = supply + offer;
  const wanted = demand + request;
  const [band, percent] =
    !wanted && !offered
      ? (["No market", 0] as const)
      : offered * 2 < wanted
        ? (["Severe shortage", 150] as const)
        : offered * 10 < wanted * 9
          ? (["Undersupplied", 125] as const)
          : offered * 10 <= wanted * 11
            ? (["Balanced", 100] as const)
            : offered * 2 < wanted * 3
              ? (["Oversupplied", 75] as const)
              : (["Saturated", 50] as const);
  return {
    band,
    percent,
    priceCp: (baseCp * percent) / 100,
    // Price pressure from an offer cannot create a buyer for that offer.
    buying: Math.max(0, demand - supply - reserved),
    selling: Math.max(0, supply - demand - reserved),
  };
}

export function fruitDemand(residents: number) {
  return (
    residents *
    (residents >= 10000
      ? 8
      : residents >= 1500
        ? 4
        : residents >= 600
          ? 1
          : 0.5)
  );
}

// A single holding's what-if against the same county book. No commitment,
// income, harvest, or change to the dated forecast results from this read.
export function harvestTrade(market: MarketForecast, f: HarvestForecast) {
  if (!f.supply || f.residents == null || !f.rent) return;
  const { delivery } = f.rent;
  const gap = f.supply.year.missing;
  let need = gap;
  // Protect enough of this crop through next harvest. Never auction old stores.
  let extra = Math.max(0, f.food - f.supply.year.need);
  function exchange(good: MarketGood, amount: number, buying: boolean) {
    const pool = market.quotes[good];
    const quote = marketQuote(
      good,
      pool,
      [],
      buying ? 0 : amount,
      buying ? amount : 0,
    );
    const matched = market.closed
      ? 0
      : Math.min(amount, buying ? quote.selling : quote.buying);
    return {
      good,
      amount,
      matched,
      priceCp: quote.priceCp,
      valueCp: matched * quote.priceCp,
    };
  }
  const imports = [],
    exports = [];
  for (const id of ["grain", "pastureFood"] as const) {
    const purchase = exchange(id, need, true);
    need -= purchase.matched;
    if (purchase.matched) imports.push(purchase);
    const offer = Math.min(extra, f.goods[id] - delivery[id]);
    extra -= offer;
    if (offer) exports.push(exchange(id, offer, false));
  }
  for (const id of ["fruit", "cotton", "wool"] as const) {
    if (id === "fruit" && f.fruit) {
      if (f.fruit.offer) exports.push(exchange(id, f.fruit.offer, false));
      continue;
    }
    const local =
      id === "fruit"
        ? fruitDemand(f.residents)
        : f.residents * (id === "cotton" ? 0.25 : 1);
    const surplus = Math.floor(
      f.goods[id] - (id === "fruit" ? 0 : delivery[id]) - local,
    );
    if (surplus > 0) exports.push(exchange(id, surplus, false));
  }
  return { gap, need, imports, exports };
}
