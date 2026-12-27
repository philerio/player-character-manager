import { horseLoads, loadFactor } from "./horseLoads";

// Campaign miles per full travel day. The 9/10 conversion is already applied.
// Keep these independent of the tactical movement and combat rules.
export const grades = ["Normal", "Rugged", "Very rugged"] as const;
export type Ground = (typeof grades)[number];
export type WalkingRates = readonly [number, number, number];
export type PaceReport = {
  characterId: string;
  asOf: number;
  movement: string;
  daily?: WalkingRates;
  issue?: string;
  origin?: string;
  selected?: string;
  terrain?: string;
  directMiles?: number;
  step?: {
    via: string;
    days?: number;
    arrival?: number;
    reason?: string;
  };
};
export const walkingRows = {
  3: [4.5, 2.25, 0.9],
  6: [9, 4.5, 1.8],
  9: [18, 9, 4.5],
  12: [27, 18, 9],
} as const;
export function walkingRates(inches?: number): WalkingRates | undefined {
  if (inches === undefined || !Number.isSafeInteger(inches) || inches <= 0)
    return;
  if (inches > 12) return [inches * 2.25, inches * 1.5, inches * 0.75];
  if (inches === 3 || inches === 6 || inches === 9 || inches === 12)
    return walkingRows[inches];
  // A temporary effect might give a rating with no agreed row.
}
export const transportRows = {
  "Light horse": [54, 22.5, 4.5],
  "Medium horse": [36, 18, 4.5],
  "Heavy horse": [27, 13.5, 4.5],
  "Draft horse": [27, 13.5, 4.5],
  Pony: [27, 13.5, 4.5],
  Cart: [22.5, 13.5, null],
  Wagon: [22.5, 9, null],
} as const;
export type LandTraveler =
  | { mode: "Foot"; inches?: number }
  | {
      mode: Exclude<keyof typeof transportRows, "Cart" | "Wagon">;
      load: number;
    }
  | { mode: "Cart" | "Wagon"; load: number };
export type RateResult = { milesPerDay: number } | { reason: string };

export function groundRate(traveler: LandTraveler, grade: Ground): RateResult {
  const index = grades.indexOf(grade);
  if (index < 0) return { reason: "Check the terrain." };
  if (traveler.mode === "Foot") {
    const rate = walkingRates(traveler.inches)?.[index];
    return rate
      ? { milesPerDay: rate }
      : {
          reason:
            traveler.inches === 0
              ? "No walking movement available."
              : "Check the sheet movement or ask the DM for a travel rate.",
        };
  }
  const { mode, load } = traveler;
  const base = transportRows[mode]?.[index];
  if (!base) return { reason: mode + " cannot cross this ground." };
  if (!Number.isFinite(load) || load < 0) return { reason: "Check the load." };
  if (mode === "Wagon" || mode === "Cart") {
    if (mode === "Wagon" && load > 15000)
      return { reason: "Unload the wagon to 15,000 coin-weight or less." };
    return { milesPerDay: base };
  }
  const factor = loadFactor(load, horseLoads[mode]);
  return factor
    ? { milesPerDay: base * factor }
    : { reason: "Unload the horse before travelling." };
}

// DMG p. 58, campaign scale. Blank entries are impassable. Preserve the
// published ranges until conditions determine which speed actually applies.
export const channels = ["Lake", "Marsh", "River", "Sea", "Stream"] as const;
export type Channel = (typeof channels)[number];
export const vessels = [
  "Raft",
  "Small boat",
  "Barge",
  "Small galley",
  "Large galley",
  "Small merchant",
  "Large merchant",
  "Warship",
] as const;
export type Vessel = (typeof vessels)[number];
type Row = readonly (number | null | readonly [number, number])[];
export const waterRows = {
  Oars: [
    [13.5, 4.5, 13.5, null, 9],
    [27, 13.5, 31.5, null, 22.5],
    [18, 4.5, 18, null, null],
    [36, 4.5, 36, 27, null],
    [27, null, 27, 27, null],
    [9, null, 13.5, 18, null],
    [9, null, 9, 13.5, null],
    [9, null, 9, 18, null],
  ],
  Sail: [
    [27, 9, 27, null, 13.5],
    [72, 18, 54, null, 36],
    [45, 9, 36, null, null],
    [[63, 72], null, 54, 45, null],
    [[45, 54], null, 45, 45, null],
    [[45, 54], null, 45, 45, null],
    [[22.5, 31.5], null, 31.5, 31.5, null],
    [[36, 45], null, 36, 45, null],
  ],
} as const satisfies Record<string, readonly Row[]>;
export type WaterLeg = {
  vessel: Vessel;
  propulsion: keyof typeof waterRows;
  channel: Channel;
  navigable: boolean;
  currentMph?: number;
  flowHours?: number;
};
export function waterRate({
  vessel,
  propulsion,
  channel,
  navigable,
  currentMph = 0,
  flowHours = 8,
}: WaterLeg) {
  const entry =
    waterRows[propulsion]?.[vessels.indexOf(vessel)]?.[
      channels.indexOf(channel)
    ];
  if (navigable !== true || !entry)
    return {
      reason: "No confirmed navigable passage for this vessel.",
    } as const;
  if (
    !Number.isFinite(currentMph) ||
    !Number.isFinite(flowHours) ||
    flowHours < 0 ||
    flowHours > 8 ||
    (currentMph !== 0 && channel !== "River" && channel !== "Stream")
  )
    return { reason: "Check the current and channel." } as const;
  const [low, high] = typeof entry === "number" ? [entry, entry] : entry;
  const adjustment = currentMph * flowHours;
  if (low + adjustment <= 0 || !Number.isFinite(adjustment))
    return {
      reason: "No upstream progress. Change course or ask the DM.",
    } as const;
  return { minimum: low + adjustment, maximum: high + adjustment };
}
