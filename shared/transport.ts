import type { CoinBalances } from "./coins";
import type { GearItem } from "./gear";
import type { LandTraveler } from "./travelRates";
import { weight } from "./gearWeight.ts";

export const wagonLimit = 15000;
export const denominations = ["pp", "gp", "sp", "cp"] as const;
export const coinCount = (b: CoinBalances) => b.pp + b.gp + b.sp + b.cp;
export const mounts: Record<
  string,
  Exclude<LandTraveler["mode"], "Foot" | "Cart" | "Wagon">
> = {
  e090: "Draft horse",
  e091: "Heavy horse",
  e092: "Light horse",
  e093: "Medium horse",
  e094: "Light horse",
  e100: "Pony",
};
export type TravelChoice =
  | { mode: "Foot" }
  | { mode: "Ride" | "Lead"; mount: string }
  | { mode: "Drive"; wagon: string; team: string[] };
export type Animal = {
  boarding?: { label: string; through: string; due: number; nearby: boolean };
  location?: string;
  here?: boolean;
  id: string;
  name: string;
  breed: (typeof mounts)[string];
  quantity: number;
  pack: number;
  missing: boolean;
  normal: number;
  maximum: number;
};
export type Bundle = {
  id: string;
  name: string;
  quantity: number;
  contents: number;
  weight: number | null;
  divisible: boolean;
};
export type Wagon = {
  nearby?: boolean;
  id: string;
  name: string;
  owner: boolean;
  driver: string;
  here: boolean;
  location?: string;
  grants: { name: string; token: string }[];
  used?: number;
  balance?: CoinBalances;
  cargo?: Bundle[];
  history?: { at: number; name: string; detail: string }[];
};
export type Hold = Pick<
  Wagon,
  "id" | "name" | "here" | "cargo" | "balance" | "used"
> & { ship?: string; mount?: string; location?: string; limit: number };
export type TransportBoard = {
  available?: CoinBalances;
  gearRevision?: number;
  holds?: Hold[];
  tack?: {
    id: string;
    name: string;
    mount?: string;
  }[];
  parcels?: import("./stores").Parcel[];
  saddlebags?: { id: string; name: string }[];
  characterId: string;
  stamp: string;
  balance: CoinBalances;
  opened: boolean;
  weightLb?: number;
  personal: number;
  missing: boolean;
  animals: Animal[];
  gear: Bundle[];
  wagons: Wagon[];
  choice: TravelChoice;
  travelling: boolean;
  request?: {
    passage?: {
      boarding: import("./water").Boarding;
      departure: number;
      shareSp: number;
      totalSp: number;
      berth: import("./water").Berth;
      wagon: boolean;
    };
    leader: string;
    path: string[];
    label: string;
    approved: boolean;
    signature: string;
  };
};
export type TransportChange =
  | { operation: "fit"; item: string; mount: string }
  | ({ operation: "pack" | "unpack"; hold: string } & (
      { coins: CoinBalances } | { item: string; quantity: number }
    ))
  | { operation: "pickup"; mount: string; ride?: boolean; weightLb?: number }
  | { operation: "bringWagon"; wagon: string }
  | { operation: "park"; mount: string }
  | {
      operation: "collect";
      parcel: string;
      amount: number;
      destination: string;
    }
  | {
      operation: "deliver";
      parcel: string;
      hub: string;
      location: string;
      freight: number;
      days: number;
    }
  | { operation: "select"; choice: TravelChoice; weightLb?: number }
  | { operation: "approve" | "decline"; signature: string; shareSp?: number }
  | { operation: "grant" | "rename"; wagon: string; name: string }
  | { operation: "revoke"; wagon: string; token: string }
  | { operation: "load" | "unload"; wagon: string; coins: CoinBalances }
  | {
      operation: "load" | "unload";
      wagon: string;
      item: string;
      quantity: number;
    };
export type TransportCommand = {
  characterId: string;
  stamp: string;
} & TransportChange;
export function cargoWeight(items: GearItem[]) {
  let sum = 0;
  for (const i of items) {
    const w = weight(i, false).total;
    if (w === null) return null;
    sum += w;
  }
  return sum;
}
// Walk child links only. Nested containers travel with all their contents.
function childrenByParent(items: GearItem[]) {
  const children = new Map<string, GearItem[]>();
  for (const item of items) {
    if (!children.has(item.location)) children.set(item.location, []);
    children.get(item.location)!.push(item);
  }
  return children;
}
export function bundleItems(
  items: GearItem[],
  root: GearItem,
  children = childrenByParent(items),
) {
  const group = [root];
  for (const item of group) {
    group.push(...(children.get(item.id) ?? []));
    children.delete(item.id);
  }
  return group;
}
export function bundles(items: GearItem[]): Bundle[] {
  const children = childrenByParent(items);
  return items
    .filter((i) => i.location === "carried")
    .map((i) => {
      const group = bundleItems(items, i, children);
      return {
        id: i.id,
        name: i.name,
        quantity: i.quantity,
        contents: group.length - 1,
        weight: cargoWeight(group),
        divisible: group.length === 1 && i.quantity > 1,
      };
    });
}
