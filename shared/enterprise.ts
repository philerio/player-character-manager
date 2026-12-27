import type { ChatRef } from "./dialogue";
export type EventVisit = ChatRef & { revision: number };
export type PropertyOptions = {
  business?: {
    name: string;
    trade: string;
    settlement: string;
    owner?: string;
    mine: boolean;
    monthly: number;
    balance: number;
    rate: BusinessRate;
  };
  land: {
    id: string;
    name: string;
    code: string;
    owner: string;
    cells: string[];
  }[];
  vacant: string[];
};
export type GrantPlan =
  | {
      kind: "custom";
      terms: string;
      code: string;
      name: string;
      place: string;
      monthly: number;
    }
  | {
      kind: "business";
      terms: string;
      rate: BusinessRate;
      includeBalance?: boolean;
    }
  | { kind: "land"; terms: string; code: string; name: string };
export type GrantRequest = EventVisit & { plan: GrantPlan };
export type GrantPreview = {
  stamp: string;
  summary: string;
  recipient: string;
  effect: string;
  terms: string;
};
export type Business = {
  id: number;
  name: string;
  place: string;
  code: string;
  cell?: string;
  monthly: number;
  balance: number;
  revision: number;
  terms: string;
  here: boolean;
  former: boolean;
};
export type BusinessDestination = { id: string; name: string };
export type BusinessList = {
  characterId: string;
  businesses: Business[];
  treasuries: BusinessDestination[];
};
export function businessFee(amount: number) {
  return Math.ceil(amount / 10);
}
export type BusinessRate = {
  gross: number;
  costs: number;
  share: number;
  net?: number;
};
export type BusinessRecord = {
  id: number;
  characterId: string;
  owner: string;
  name: string;
  place: string;
  trade: string;
  settlement: string;
  rate: BusinessRate;
  revision: number;
  balance: number;
};
export type RateUpdate = Pick<
  BusinessRecord,
  "id" | "characterId" | "revision" | "rate"
> & { commandId: string };

// Suggested ordinary takings in gp. Running costs include supplies, wages and dues.
export function defaultRate(settlement: string, trade: string): BusinessRate {
  const base: Record<string, number> = {
    Dwelling: 10,
    Thorp: 20,
    Hamlet: 40,
    Village: 80,
    Town: 200,
    City: 400,
    Keep: 120,
    Castle: 160,
  };
  const gross = (base[settlement] ?? 80) * 200 * (trade === "Inn" ? 1.25 : 1);
  return { gross, costs: Math.round(gross * 0.75), share: 100 };
}
export function monthlyNet(rate: BusinessRate) {
  return (
    rate.net ??
    Math.floor((Math.max(0, rate.gross - rate.costs) * rate.share) / 100)
  );
}

// Financial values cross the API as whole copper pieces.
export function businessMoney(cp: number) {
  return (
    [
      Math.floor(cp / 200) &&
        Math.floor(cp / 200).toLocaleString("en-US") + " gp",
      Math.floor((cp % 200) / 10) && Math.floor((cp % 200) / 10) + " sp",
      cp % 10 && (cp % 10) + " cp",
    ]
      .filter(Boolean)
      .join(" ") || "0 gp"
  );
}
