import { waterRate, type Vessel, type Channel } from "./travelRates";
import type { WorldCalendar } from "./worldClock";
import { marchingStart, nextSunset, dayEffort } from "./travelTime";

export type Craft = {
  vessel: Vessel;
  propulsion: "Oars" | "Sail";
  capacity: number;
  mounts: boolean;
  wagons: boolean;
};
export type Passage = {
  name: string;
  from: string;
  to: string;
  channel: Channel;
  openSea?: boolean;
  dangerous?: boolean;
  miles: number;
  currentMph: number;
  cleared: Vessel[];
  restrictions?: { name: string; blocked: Vessel[] }[];
  service?: Craft & { hour: number };
  open: boolean;
};
export type ShipOrder = {
  characterId: string;
  id: string;
  expectedVersion: number;
  operation: "hire" | "send" | "land";
  to?: string;
  visit?: number;
  hexId?: string;
  key?: string;
  serviceId?: string;
  wage?: number;
  count?: number;
};
export const shipCrew: Record<Vessel, number> = {
  Raft: 1,
  "Small boat": 2,
  Barge: 4,
  "Small galley": 60,
  "Large galley": 120,
  "Small merchant": 15,
  "Large merchant": 20,
  Warship: 15,
};
export type Course = {
  from: string;
  to: string;
  path: string[];
  start: number;
  arrival: number;
  walk?: number;
};
export type OwnedBoat = Craft & {
  name: string;
  owner: string;
  port: string;
  crew?: { id: string; count: number; wage: number };
  course?: Course;
};
export function clearedFor(route: Passage) {
  return route.cleared.filter(
    (v) => !route.restrictions?.some((c) => c.blocked.includes(v)),
  );
}
type Saved = { id: string; revision: number };
export type WaterBoard = {
  routes: (Passage & Saved)[];
  boats: (OwnedBoat & Saved & { underway: boolean })[];
  proposal?: Boarding;
};
export type WaterEdit = { id: string; expectedVersion: number } & (
  { kind: "route"; details: Passage } | { kind: "boat"; details: OwnedBoat }
);
export const berthRates = {
  Deck: 4,
  "Shared berth": 10,
  "Private cabin": 60,
} as const;
export type Berth = keyof typeof berthRates;
export type Passenger = { token: string; berth: Berth; shareSp: number };
export type Boarding = {
  route: string;
  boat?: string;
  passengers?: Passenger[];
};
export type PassageFare = {
  days: number;
  openSea: boolean;
  dangerous: boolean;
  soldiers: number;
  animals: number;
  wagons: number;
  passengers: (Passenger & { name: string; leader: boolean })[];
  totalSp: number;
};
export function smallCraft(vessel: Vessel) {
  return vessel === "Raft" || vessel === "Small boat";
}
export function passagePrice(
  {
    days,
    openSea,
    dangerous,
    soldiers,
    animals,
    wagons,
  }: Omit<PassageFare, "passengers" | "totalSp">,
  passengers: readonly { berth: Berth }[],
) {
  const daily =
    passengers.reduce((n, p) => n + berthRates[p.berth], 0) +
    soldiers * berthRates.Deck +
    (animals + wagons) * 10;
  return daily * days * (openSea ? 1.5 : 1) * (dangerous ? 2 : 1);
}
export type Forecast = Craft & {
  fare?: PassageFare;
  route: string;
  name: string;
  channel: Channel;
  currentMph: number;
  aboard: number;
  booked: number;
  scheduled: boolean;
  speed: number;
  latest: number;
  earliest: number;
};
export type Voyage = Pick<
  Forecast,
  | "route"
  | "name"
  | "channel"
  | "currentMph"
  | "scheduled"
  | "aboard"
  | "vessel"
  | "propulsion"
  | "speed"
> & {
  weather: string;
  fareSp?: number;
  billedDays?: number;
  bookedFor: number;
  departure: number;
};

// One weather roll per sailing. Keep river flow independent of the wind.
export function sailingRate(
  craft: Craft,
  channel: Channel,
  currentMph: number,
  roll: number,
) {
  const base = waterRate({ ...craft, channel, currentMph: 0, navigable: true });
  if ("reason" in base) throw Error(base.reason);
  const storm = roll <= 5,
    light = roll <= 25,
    fair = roll > 80;
  const weather = storm
    ? "Storm · delayed a day"
    : light
      ? "Light wind"
      : fair
        ? "Fair wind"
        : "Steady wind";
  const { minimum, maximum } = base;
  const middle = (minimum + maximum) / 2;
  const wind =
    craft.propulsion === "Oars" || storm
      ? middle
      : minimum !== maximum
        ? light
          ? minimum
          : fair
            ? maximum
            : middle
        : middle * (light ? 0.75 : fair ? 1.25 : 1);
  // Use the same eight-hour flow allowance as the published rate table.
  const speed = wind + currentMph * 8;
  return { weather, speed, storm };
}

export function sailingTime(
  calendar: WorldCalendar,
  now: number,
  hour?: number,
) {
  const start = marchingStart(calendar, now).departure;
  if (hour === undefined) return start;
  const end = nextSunset(calendar, start);
  const offset = (hour - 8) * 3600000;
  const today = end - dayEffort + offset;
  return today > now ? today : marchingStart(calendar, end).departure + offset;
}

export function delayedStart(calendar: WorldCalendar, slot: number) {
  const end = nextSunset(calendar, slot);
  return marchingStart(calendar, end).departure + (slot + dayEffort - end);
}
