import type { Place } from "./presence";
import type { MapWork } from "./land";

// The first nine entries follow the generic terrain sheets in row-major
// order. Woodland and relief tiles also have dedicated artwork.
export const terrains = [
  "Plain",
  "Depression",
  "Hills",
  "Pond",
  "Forest",
  "Marsh",
  "Rough",
  "Scrub",
  "Ocean",
  "Pine forest",
  "Mountains",
  "Valley",
] as const;
// Frame order in the second four-by-four local atlas.
export const locationSprites = [
  "Druid Circle",
  "Shire",
  "Local Fair",
  "Caravan",
  "Mine",
  "Barn",
  "Granary",
  "Warehouse",
  "Stables",
  "Well",
  "Mill",
  "Smithy",
  "Orchard",
  "Pasture",
  "Logging camp",
  "Manor",
] as const;
const singleSprites = [
  "Travel inn",
  "Barracks",
  "Watchtower",
  "Monster Nest",
  "Monster Community",
] as const;
export const monsterSite = (name?: string) =>
  name === "Monster Nest" || name === "Monster Community";
export const landmarks = [
  "Dwelling",
  "Thorp",
  "Hamlet",
  "Village",
  "Town",
  "City",
  "Tower",
  "Keep",
  "Castle",
  "Fort",
  "Ruins",
  "Tomb",
  "Cave",
  "Dungeon",
  "Camp",
  "Shrine",
  ...singleSprites,
  ...locationSprites,
] as const;
export type ExtraLandmark =
  (typeof singleSprites)[number] | (typeof locationSprites)[number];
export function separateSprite(name?: string): name is ExtraLandmark {
  return (
    singleSprites.some((s) => s === name) ||
    locationSprites.some((s) => s === name)
  );
}
export const projectSymbols: Partial<
  Record<import("./land").ProjectKind, (typeof landmarks)[number]>
> = {
  inn: "Travel inn",
  barracks: "Barracks",
  tower: "Watchtower",
  house: "Dwelling",
  fort: "Fort",
  keep: "Keep",
  shrine: "Shrine",
};
export type MapSymbols = import("./routes").Marks & {
  routeReport?: boolean;
  drawing?: number;
  terrain?: (typeof terrains)[number];
  landmark?: (typeof landmarks)[number];
};

// Regional accounts deliberately omit exact addresses, operational IDs and activity.
export type AccountOfPlace = {
  level?: import("./disclosures").DiscoveryLevel;
  description: string;
  source: string;
  date: string;
  kind: "observation" | "report" | "scouting";
};
export type RegionalKnowledge = {
  hexId: string;
  characterId: string;
  accounts: AccountOfPlace[];
};
export type CurrentDetail = MapSymbols & {
  siteCount?: number;
  place: Place;
  description: string;
  activity: string;
};
export type WorldFact = CurrentDetail & {
  discovery?: Discovery;
  version: number;
  observable: boolean;
  choice?: { version: number; enabled: boolean };
};
export type ScoutUnit = {
  retainerId: string;
  rosterGroupId?: string;
  soldierType: string;
  forceName: string;
  men: number;
};
export type LocalOrder = {
  trip?: import("./scouting").ScoutTrip;
  status?: "active" | "review";
  searchDate?: string;
  // DM response only. Never stored on the order shared with its player.
  searchFact?: WorldFact | null;
  id: string;
  characterId: string;
  hexId: string;
  cellKey: string;
  personal: boolean;
  allocations: ScoutUnit[];
};
export type LocalKnowledge =
  | {
      role: "player";
      parcelCounts?: import("./census").ParcelCounts;
      mapped?: boolean;
      requested?: boolean;
      settlements?: import("./settlement").Door[];
      circle?: string;
      work?: MapWork[];
      orders?: LocalOrder[];
      forces?: ScoutUnit[];
      hexId: string;
      characterId: string;
      visit: number;
      observed: CurrentDetail[];
      charted?: CurrentDetail[];
      remembered: (AccountOfPlace & MapSymbols & { place: Place })[];
      scouted?: string[];
      scoutedDates?: Record<string, string>;
    }
  | {
      role: "dm";
      estates?: { territoryId: string; cells: string[] }[];
      parcelCounts?: import("./census").ParcelCounts;
      hexId: string;
      characterId?: string;
      facts: WorldFact[];
      draftCells?: CurrentDetail[];
      work?: MapWork[];
      orders?: LocalOrder[];
    };
export type FactChange = CurrentDetail & {
  expectedVersion: number;
  observable: boolean;
};
export type VisibilityChoice = {
  characterId: string;
  hexId: string;
  visit: number;
  factId: number;
  enabled: boolean;
  expectedVersion: number;
};
export type CharacterReport = {
  reveal?: import("./disclosures").RevealRequest;
  routeVersion?: number;
  orderId?: string;
  art?: MapSymbols;
  characterId: string;
  place: Place;
  description: string;
  source: string;
  date: string;
};
export type Site = {
  directoryId?: string;
  landmark: NonNullable<MapSymbols["landmark"]>;
  siteName?: string;
  ruled?: boolean;
  access?: "scout" | "private";
};
export type Discovery = {
  ways?: import("./routes").WayFact[];
  mode: "mapped" | "passage" | "scout" | "hidden" | "visit" | "private";
  access?: Site["access"];
  sites?: Site[];
  fullSight?: boolean;
  forestType?: "pine";
  landform?: "Mountains" | "Valley";
  sprite?: ExtraLandmark;
  landmark?: MapSymbols["landmark"];
  siteName?: string;
  inhabitants?: string;
};
export function stronghold(site?: string) {
  return ["Tower", "Castle", "Fort", "Keep", "Watchtower"].includes(site ?? "");
}
export function siteMode(
  { landmark, ruled, access }: Partial<Site>,
  observable = false,
): Discovery["mode"] {
  if (access) return access;
  if (
    ["Village", "Town", "City"].includes(landmark ?? "") ||
    (stronghold(landmark) && ruled)
  )
    return "mapped";
  if (["Dwelling", "Thorp", "Hamlet", "Shire"].includes(landmark ?? ""))
    return observable ? "visit" : "passage";
  if (landmark === "Druid Circle" || monsterSite(landmark)) return "private";
  if (
    landmark === "Dungeon" ||
    landmark === "Camp" ||
    landmark === "Caravan" ||
    landmark === "Local Fair"
  )
    return "scout";
  if (
    stronghold(landmark) &&
    (ruled === false || landmark === "Castle" || landmark === "Tower")
  )
    return "hidden";
  return "visit";
}
export function siteLabel(s: Partial<Site>) {
  return [s.landmark, s.siteName].filter(Boolean).join(" · ");
}
// Always filter the immutable version before forming any player label.
export function discoverySites(d: Discovery) {
  return [
    ...(d.landmark
      ? [{ landmark: d.landmark, siteName: d.siteName, mode: d.mode }]
      : []),
    ...(d.sites ?? []).map((site) => ({
      landmark: site.landmark,
      siteName: site.siteName,
      mode: siteMode(site),
    })),
  ];
}
export function hasPassage(d?: Discovery) {
  return !!d && discoverySites(d).some((s) => s.mode === "passage");
}
export function chartedSite(
  place: Place,
  d: Discovery,
  atSite = false,
): CurrentDetail | undefined {
  const known = discoverySites(d).filter(
    (s) => s.mode === "mapped" || (atSite && s.mode === "passage"),
  );
  if (!known.length) return;
  return {
    place,
    landmark: known[0].landmark,
    ...(known.length > 1 ? { siteCount: known.length } : {}),
    description: known.map(siteLabel).join(" / "),
    activity: "",
  };
}
