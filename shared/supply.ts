import type { HarvestGood } from "./harvest";
import { marketQuote, type MarketForecast } from "./market";

export const usualSupply = { reserveDays: 0, sellSurplus: true };
export type SupplyPolicy = typeof usualSupply;
export type TradeTerms = {
  good: HarvestGood;
  rent?: boolean;
  amount: number;
  priceCp: number;
  included: boolean;
  harvests: number | null;
};
export type ShipmentAction =
  | {
      action: "sellStock";
      hub: string;
      good: HarvestGood;
      amount: number;
      priceCp: number;
      today: number;
      days: number;
    }
  | { action: "useStock"; good: HarvestGood; amount: number }
  | { action: "startTrade"; id: string; quote: string }
  | { action: "fundOffer"; period: "year" | "before"; quote: string }
  | { action: "coverShortfall"; period: "year" | "before"; quote: string }
  | { action: "haltTrade"; id: string }
  | { action: "continueTrade"; id: string }
  | {
      action: "rule";
      id: string;
      ruling:
        "interrupt" | "resume" | "return" | "lost" | "refund" | "paySeller";
    };
export type ShipmentView = {
  transfer?: import("./stores").LotRef;
  id: string;
  partner: string;
  good: import("./stores").StoreGood;
  buying: boolean;
  amount: number;
  rent: boolean;
  price: number;
  freight: number;
  paid: number;
  proceeds: number;
  textileShareCp?: number;
  status:
    | "reserved"
    | "in transit"
    | "interrupted"
    | "returned"
    | "lost"
    | "delivered";
  dispatched: number;
  arrived: number;
  start: string;
  end: string;
  via: string;
  reason?: string;
};
export type TradeAction = { op: "supply"; version: number; harvest: number } & (
  | ShipmentAction
  | import("./stores").StoreAction
  | { action: "policy"; policy: SupplyPolicy }
  | {
      action: "backup";
      period: "before" | "year";
      quote: string;
      accept: boolean;
    }
  | {
      action: "offer";
      hub: string;
      partner?: string;
      buying: boolean;
      custom: boolean;
      terms: TradeTerms;
    }
  | { action: "counter"; id: string; terms: TradeTerms }
  | { action: "accept" | "decline" | "cancel"; id: string }
);
export type TradePartner = {
  name: string;
  hub: string;
  quotes: Pick<MarketForecast["quotes"], HarvestGood>;
  inbound?: { days: number; rate: number };
  outbound?: { days: number; rate: number; room?: number };
  express?: { days: number; rate: number };
};
export type AgreementView = TradeTerms & {
  id: string;
  buying: boolean;
  partner: string;
  hub: string;
  status: "active" | "pending" | "declined" | "canceled" | "expired";
  remaining: number | null;
  custom: boolean;
  direct: boolean;
  respond: boolean;
  rent?: boolean;
  authorized?: boolean;
  funded?: boolean;
  needsSeller?: boolean;
  quote?: string;
  issueFunding?: string;
  canContinue?: boolean;
  planned: number;
  issue?: string;
  first?: string;
  last?: string;
  freightCp: number;
  via?: string;
};
export type SupplyPlan = {
  version: number;
  policy: SupplyPolicy;
  partners: TradePartner[];
  shipments?: ShipmentView[];
  stores?: Record<HarvestGood, number>;
  commodities?: import("./stores").StoreView;
  rentStock?: Record<HarvestGood, number>;
  own: { name: string; hub: string }[];
  agreements: AgreementView[];
  available: Record<HarvestGood, number>;
};

// The holding receives one tenth of the net price of residents' delivered
// cotton and wool. Work in whole copper, rounding once across all loads.
export const residentTextile = (good: ShipmentView["good"]) =>
  good === "cotton" || good === "wool";
export const textileShareCp = (netCp: number) => Math.floor(netCp / 10);

export const staple = (good: import("./stores").StoreGood) =>
  good === "grain" || good === "pastureFood";
// Negotiated hundredths of a copper round once per lot for both parties.
export const lotCost = (amount: number, priceCp: number) =>
  Math.ceil((amount * Math.round(priceCp * 100)) / 100);
export function tradeQuote(
  partner: TradePartner,
  good: HarvestGood,
  buying: boolean,
  amount: number,
) {
  const q = marketQuote(
    good,
    partner.quotes[good],
    [],
    buying ? 0 : amount,
    buying ? amount : 0,
  );
  return { priceCp: q.priceCp, limit: buying ? q.selling : q.buying };
}
