import { localPosition } from "./geography";

export type Place = { hexId: string; cellKey?: string; siteId?: string };
// DM atlas only. A marker never grants travel or local map access.
export type MapHolding = {
  territoryId: string;
  hexId: string;
  owner: string;
  name: string;
  held: boolean;
};
// Do not expose inventory or gear IDs in map markers.
export type MapTravelMode = "Ride" | "Drive" | "Sail";
export type MapPosition = {
  travelMode?: MapTravelMode;
  characterId: string;
  name: string;
  class: string;
  hexId: string;
  cellKey?: string;
  transit?: {
    local: boolean;
    from: string;
    to: string;
    fraction: number;
    state: "walking" | "paused" | "sailing" | "travelling";
  };
};
export type TablePlacement = {
  characterId: string;
  ownerId: string;
  expectedVersion: number;
  expectedRevision: number;
  target: Place;
  arrived: string;
  available: string;
  note: string;
};
export type TableRecord = Pick<TablePlacement, "arrived" | "available"> & {
  revision: number;
  until: number;
  label: string;
  savedMs: number;
  note?: string;
};
export type Journey = { departure: number; origin: Place; startedMs: number };
export type LocationChange = {
  knownSite?: string;
  characterId: string;
  expectedVersion: number;
  operation: "place" | "depart" | "arrive";
  target?: Place;
};
export type LocationRecord = {
  travelMode?: MapTravelMode;
  care?: import("./hospitality").Care;
  party?: import("./party").PartySummary;
  parcelCount?: number;
  walk?: import("./journey").WalkStatus;
  tabletop?: TableRecord;
  journey?: Journey;
  characterId: string;
  version: number;
  blockers: string[];
} & (
  | { state: "unplaced"; current: null; destination: null }
  | { state: "present"; current: Place; destination: null }
  | { state: "travelling"; current: null; destination: Place }
);

function id(v: unknown): v is string {
  return typeof v === "string" && !!v && v.trim() === v && v.length <= 120;
}
export function validPlace(value: unknown): value is Place {
  const p = value as Place;
  return (
    !!p &&
    typeof p === "object" &&
    !Array.isArray(p) &&
    Object.keys(p).every((k) => ["hexId", "cellKey", "siteId"].includes(k)) &&
    id(p.hexId) &&
    (p.cellKey === undefined ||
      (typeof p.cellKey === "string" && !!localPosition(p.cellKey))) &&
    (p.siteId === undefined || (p.cellKey === undefined && id(p.siteId)))
  );
}
export function samePlace(a: Place, b: Place) {
  return (
    a.hexId === b.hexId && a.cellKey === b.cellKey && a.siteId === b.siteId
  );
}
export function validLocation(record: LocationRecord, characterId: string) {
  if (
    !record ||
    record.characterId !== characterId ||
    (record.tabletop !== undefined &&
      (!record.tabletop ||
        record.state !== "present" ||
        !Number.isSafeInteger(record.tabletop.revision) ||
        !Number.isSafeInteger(record.tabletop.until) ||
        !record.tabletop.label ||
        typeof record.tabletop.arrived !== "string" ||
        typeof record.tabletop.available !== "string")) ||
    (record.journey !== undefined &&
      (!record.journey ||
        record.state !== "travelling" ||
        record.journey.departure !== record.version ||
        !validPlace(record.journey.origin))) ||
    !Number.isSafeInteger(record.version) ||
    !Array.isArray(record.blockers) ||
    !record.blockers.every((b) => typeof b === "string" && b)
  )
    return false;
  switch (record.state) {
    case "unplaced":
      return (
        record.version === 0 &&
        record.current === null &&
        record.destination === null
      );
    case "present":
      return (
        record.version > 0 &&
        validPlace(record.current) &&
        record.destination === null
      );
    case "travelling":
      return (
        record.version > 1 &&
        record.current === null &&
        validPlace(record.destination)
      );
    default:
      return false;
  }
}
