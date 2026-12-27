import type { Mineral, Commodity } from "./commodities";
export type Mix = { cereal: number; cotton: number; pasture: number };
export const defaultMix: Mix = { cereal: 60, cotton: 10, pasture: 30 };
export function validMix(m: Mix) {
  return (
    !!m &&
    [m.cereal, m.cotton, m.pasture].every(
      (n) => Number.isInteger(n) && n >= 0 && n <= 100,
    ) &&
    m.cereal + m.cotton + m.pasture === 100
  );
}
// A field contains 10,000 units of area. Even a 1% crop on 1% of a
// subhex can be represented exactly. Convert only for display.
export const fieldUnit = 10000;
export const fieldsPerCell = 8;
export const areaUnits = (percent: number) =>
  (percent * fieldsPerCell * fieldUnit) / 100;
export const asFields = (units: number) =>
  (units / fieldUnit).toLocaleString(undefined, { maximumFractionDigits: 4 });
export type Deposit = { mineral: Mineral; grade: number };
export type SiteKind = "field" | "pasture" | "orchard" | "timber" | "mine";
export const orchardPolicies = {
  feed: "Feed residents first, sell surplus",
  sell: "Sell to buyers first",
  cash: "Cash crop only",
} as const;
export type OrchardPolicy = keyof typeof orchardPolicies;
export const defaultOrchardPolicy: OrchardPolicy = "feed";
export function validOrchardPolicy(p: unknown): p is OrchardPolicy {
  return typeof p === "string" && Object.hasOwn(orchardPolicies, p);
}
export const siteLabels: Record<SiteKind, string> = {
  field: "Prepared fields",
  pasture: "Pasture",
  orchard: "Orchard",
  timber: "Logging camp",
  mine: "Mine",
};
export type CapacitySite = {
  id: string;
  cell: string;
  mapped?: true;
  kind: SiteKind;
  area: number;
  editable: boolean;
  mix?: Mix;
  deposit?: Deposit;
  match?: string;
  closedAt?: number;
  firstCropYear?: number;
  orchardPolicy?: OrchardPolicy;
};
export type Provisional = {
  id?: string;
  label: string;
  unit: "farms" | "fields" | "mines" | "camps";
  quantity: number;
  matched: number;
};
export function compatible(site: SiteKind, unit: Provisional["unit"]) {
  return unit === "mines"
    ? site === "mine"
    : unit === "camps"
      ? site === "timber"
      : ["field", "pasture", "orchard"].includes(site);
}
export type LandCapacity = {
  revision: number;
  // Values in field units, except area percentages, counts and grades.
  fields: Mix & { orchard: number; idle: number };
  sites: CapacitySite[];
  provisional: Provisional[];
  goods: Commodity[];
  inProgress: number;
  timberArea: number;
  legacyFields: number;
};
export type CapacityOrder =
  | { op: "recordVein"; cell: string; deposit: Deposit }
  | { op: "orchardPolicy"; id: string; policy: OrchardPolicy }
  | { op: "plant"; id: string; mix: Mix }
  | { op: "deposit"; id: string; deposit: Deposit }
  | { op: "match"; id: string; source: string | null };
