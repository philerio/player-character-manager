import type { UpcomingEvent } from "./eventTiming";

export function deliveryLabel(ms: number) {
  return new Date(ms).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
}

export const dateFilters = [
  "all",
  "attention",
  "events",
  "travel",
  "characters",
  "missions",
  "projects",
  "mail",
  "reminders",
] as const;
export type DateFilter = (typeof dateFilters)[number];
export const datePageSize = 12;
export type DateCursor = { at: number; key: string };
export type DateQuery = { filter: DateFilter; after?: DateCursor };
export type Reminder = {
  id: string;
  version: number;
  title: string;
  note: string;
  dueMs: number;
};
export type ReminderChange = {
  id: string;
  expectedVersion: number;
  commandId: string;
} & (
  | { operation: "save"; title: string; note: string; dueMs: number }
  | { operation: "done" }
);
type Target = {
  characterId: string;
  playerId: string;
  name: string;
  owner: string;
};
export type TravelMember = {
  characterId: string;
  name: string;
  departure: number;
  revision: number;
};
export type TravelInfo = {
  state: "walking" | "paused" | "legacy" | "release" | "conflict";
  origin: string;
  destination: string;
  path: string[];
  mode: "local" | "region" | "water";
  crew: TravelMember[];
  issue: boolean;
  waiting: boolean;
  weather?: string;
  started: number;
  departureMs?: number;
  edited: boolean;
};
export type TravelRequest = {
  resume?: boolean;
  characterId: string;
  crew: TravelMember[];
  arrival: number;
  route?: { via: string[]; destination: string; prefer: boolean };
};
export type TravelPreview = {
  path: string[];
  destination: string;
  arrival: number;
  signature: string;
  waiting: boolean;
};
export type DateItem = DateCursor &
  (
    | { kind: "event"; event: UpcomingEvent }
    | (Target & { kind: "travel"; trip: TravelInfo })
    | {
        kind: "mail";
        threadId: string;
        messageId: number;
        subject: string;
        announcement: boolean;
      }
    | { kind: "reminder"; reminder: Reminder }
    | (Target & { kind: "training" | "adventure" })
    | (Target & { kind: "condition"; title: string; starts: boolean })
    | (Target & {
        kind: "project";
        title: string;
        location: string;
        review: boolean;
      })
    | (Target & {
        kind: "scouting" | "order";
        title: string;
        territory: string;
        location: string;
        men: number;
        starts: boolean;
        returnMs?: number;
      })
  );
export type DatePage = {
  asOf: number;
  attention: number;
  items: DateItem[];
  more: boolean;
};
