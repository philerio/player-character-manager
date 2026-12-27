// Stable commodity identifiers for land, later harvests, stores and shipments.
// These are potential outputs. Holdings and cargo do not gain stock on inspection.
export const minerals = {
  iron: "Iron",
  copper: "Copper",
  silver: "Silver",
  gold: "Gold",
  platinum: "Platinum",
  coldIron: "Cold iron",
  adamantite: "Adamantite",
  mithral: "Mithral",
} as const;
export type Mineral = keyof typeof minerals;
export function isMineral(value: unknown): value is Mineral {
  return typeof value === "string" && Object.hasOwn(minerals, value);
}

export type Commodity =
  "grain" | "cotton" | "pastureFood" | "wool" | "fruit" | "timber" | Mineral;
type Good = { name: string; unit: "person-day" | "lb"; source: string };
const ore = (mineral: Mineral): Good => ({
  name: minerals[mineral] + " ore",
  unit: "lb",
  source: "Mine",
});
export const commodities: Record<Commodity, Good> = {
  grain: { name: "Grain", unit: "person-day", source: "Cereal fields" },
  cotton: { name: "Raw cotton", unit: "lb", source: "Cotton fields" },
  pastureFood: { name: "Pasture food", unit: "person-day", source: "Pasture" },
  wool: { name: "Raw wool", unit: "lb", source: "Pasture" },
  fruit: { name: "Fruit", unit: "lb", source: "Orchard" },
  timber: { name: "Timber", unit: "lb", source: "Logging camp" },
  iron: ore("iron"),
  copper: ore("copper"),
  silver: ore("silver"),
  gold: ore("gold"),
  platinum: ore("platinum"),
  coldIron: ore("coldIron"),
  adamantite: ore("adamantite"),
  mithral: ore("mithral"),
};
