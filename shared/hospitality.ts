import type { ShopVisit } from "./provisioner";

export const serviceNames = {
  room: "Common room",
  privateRoom: "Private room",
  cityPoor: "City inn · poor",
  cityAverage: "City inn · average",
  cityRich: "City inn · rich",
  board: "Boarding house",
  stable: "Stable and feed horse",
  slop: "Slop",
  poor: "Poor meal",
  meal: "Good meal",
  feast: "Rich meal",
  ale: "Ale",
  beer: "Small beer",
  mead: "Mead",
  wine: "Good wine",
  watered: "Watered wine",
};
export type ServiceChoice = keyof typeof serviceNames;
export const choices = Object.keys(serviceNames) as ServiceChoice[];
export const rooms: ServiceChoice[] = [
  "room",
  "privateRoom",
  "cityPoor",
  "cityAverage",
  "cityRich",
];
export const isRoom = (choice: ServiceChoice) => rooms.includes(choice);
export function offerings(type: Menu["type"], city: boolean): ServiceChoice[] {
  if (type === "Inn")
    return [
      ...(city ? rooms.slice(2) : rooms.slice(0, 2)),
      "board",
      "slop",
      "poor",
      "meal",
      "feast",
    ];
  return [
    "slop",
    "poor",
    "meal",
    "feast",
    "ale",
    "beer",
    "mead",
    "wine",
    "watered",
  ];
}
export type Prices = Record<ServiceChoice, number>;
export const defaultPrices: Prices = {
  board: 5,
  room: 10,
  privateRoom: 200,
  cityPoor: 80,
  cityAverage: 600,
  cityRich: 1000,
  stable: 50,
  slop: 1,
  poor: 5,
  meal: 50,
  feast: 90,
  ale: 10,
  beer: 5,
  mead: 50,
  wine: 100,
  watered: 50,
};
export type RateBook = { version: number; prices: Prices };
// Rest is compulsory before any deliberate push past double distance.
export function hunger(previous: number, marched: boolean) {
  const prior = previous === 10 ? 0 : previous;
  const tenths = Math.min(10, prior + (prior && marched ? 2 : 1));
  return { tenths, hours: forcedRestHours(tenths) - forcedRestHours(prior) };
}
export function forcedRestHours(tenths: number) {
  if (!Number.isInteger(tenths) || tenths < 0 || tenths > 10)
    throw RangeError("Rest is mandatory at double movement.");
  return tenths * (tenths <= 3 ? 1 : tenths <= 6 ? 2 : 3);
}
export type Stay = {
  choice: ServiceChoice;
  quantity: number;
  cost: number;
  start: string;
  end: string;
};
export type Menu = {
  day: string;
  type: "Inn" | "Tavern";
  city: boolean;
  prices: Prices;
  balance: number;
  history: Stay[];
  starts: Record<"room" | "board", string>;
  quoteId: string;
};
export type ServiceOrder = ShopVisit & {
  choice: ServiceChoice;
  quantity: number;
  quoteId: string;
  commandId: string;
  bedrest?: boolean;
};
export type Bedrest = {
  id: number;
  days: number;
  completed: number;
  started: number;
  next: number;
};
export type Need = {
  animal?: string;
  id: number;
  own: boolean;
  asked: boolean;
  traveler: string;
  place: string;
  deadline: number;
  price: number | null;
};
export type Care = {
  good: boolean;
  needs: Need[];
  until?: number;
  bedrest?: Bedrest;
};
export type CareCommand = {
  characterId: string;
  commandId: string;
  operation: "good" | "poor" | "end" | "ask" | "give";
  id?: number;
  gift?: "iron" | "standard" | "coins" | "grain";
  quantity?: number;
};
export function recovery(days: number, adjustment: number) {
  const weeks = Math.floor(days / 7),
    partial = days % 7;
  if (adjustment < 0)
    return (
      weeks * Math.max(0, 7 + adjustment) + Math.max(0, partial + adjustment)
    );
  return days + Math.max(0, weeks - 1) * adjustment;
}
export function rateLabel(cp: number) {
  if (!cp) return "Free";
  return [
    cp >= 200 ? Math.floor(cp / 200) + " gp" : "",
    cp % 200 >= 10 ? Math.floor((cp % 200) / 10) + " sp" : "",
    cp % 10 ? (cp % 10) + " cp" : "",
  ]
    .filter(Boolean)
    .join(" ");
}
export function plusDays(day: string, days: number) {
  return new Date(Date.parse(day + "T12:00:00Z") + days * 86400000)
    .toISOString()
    .slice(0, 10);
}
export function serviceTerms(
  menu: Menu,
  choice: ServiceChoice,
  quantity: number,
): Stay {
  const stay = isRoom(choice) || choice === "board";
  const start = stay
    ? menu.starts[choice === "board" ? "board" : "room"]
    : menu.day;
  return {
    choice,
    quantity,
    cost: quantity * menu.prices[choice],
    start,
    end: stay ? plusDays(start, quantity - 1) : start,
  };
}
