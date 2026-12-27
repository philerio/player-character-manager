import {
  calendarDay,
  ordinalDay,
  worldMoment,
  type WorldCalendar,
} from "./worldClock";
export type AdventureRequest = {
  id: string;
  ownerId?: string;
  characterId: string;
  name: string;
  title: string;
  proposal: string;
  participants: string[];
  group: boolean;
  status: "pending" | "declined";
  reason?: string;
};
export type EventBoard = {
  characters: {
    id: string;
    name: string;
    party?: { stamp: string; names: string[] };
  }[];
  requests: AdventureRequest[];
};
export type Scene = {
  title: string;
  body: string;
  prompt: string;
  location: string;
  cue: string;
  notes: string;
};
export const sceneLimits = {
  title: 100,
  body: 1700,
  prompt: 298,
  location: 160,
  cue: 500,
  notes: 4000,
};
export const openingText = ({ body, prompt }: Scene) =>
  [body.trim(), prompt.trim()].filter(Boolean).join("\n\n");
export type SceneEdit = { id: string; expectedVersion: number; scene: Scene };
export type AdventureParty = {
  id: string;
  revision: number;
  members: { id: string; ownerId: string }[];
};
export type Participant = { id: string; name: string; mine?: true };
export const npcNameLimit = 80;
export type RefereeNotes = { version: number; notes: string };
export type AdventureTotals = {
  date: string;
  ending: string;
  xp: number;
  coins: import("./coins").CoinBalances;
  treasure: string;
};
export type AdventureConclusion = AdventureTotals & {
  label: string;
  days: number;
  shares: { characterId: string; name: string; xp: number }[];
};
export type EndingRequest = {
  characterId: string;
  thread: string;
  expectedRevision: number;
  totals: AdventureTotals;
};
export const awardCoins = ["pp", "gp", "sp", "cp"] as const;
export function endingDate(
  calendar: WorldCalendar,
  openedMs: number,
  date: string,
) {
  const start = worldMoment(calendar, openedMs);
  const first = ordinalDay(calendar, start.year, start.month, start.day);
  const end = calendarDay(calendar, date);
  if (!end || end.index < first) return;
  return { label: end.label, days: end.index - first, index: end.index };
}
export function adventureLoot({ xp, coins, treasure }: AdventureTotals) {
  return [
    xp ? xp.toLocaleString("en-US") + " XP" : "",
    ...awardCoins.map((c) =>
      coins[c] ? coins[c].toLocaleString("en-US") + " " + c : "",
    ),
    treasure.trim(),
  ]
    .filter(Boolean)
    .join(" · ");
}
export type SceneTurn = { operation: "ask" | "rule"; targets: string[] };
export type SceneInstruction =
  { operation: "ask" } | { operation: "rule"; askNext?: boolean };
export type ResponseSummary = {
  due: number;
  lastPostAt: number | null;
};
export type SceneProgress = {
  number: number;
  leaderId: string;
  clock?: ResponseSummary & { question: string };
};
export type AdventureDesk = {
  drafts: { id: string; version: number; scene: Scene }[];
  characters: {
    id: string;
    name: string;
    ownerId: string;
    owner: string;
    hex: string | null;
    partyId: string | null;
    partyRevision: number | null;
    leader: string | null;
  }[];
  active: {
    responses?: ResponseSummary;
    pendingRolls: number;
    reviewRoll: boolean;
    playerPosted: boolean;
    openedMs: number;
    thread: string;
    characterId: string;
    title: string;
    name: string;
  }[];
};
export const adventureThread = (id: unknown): id is `adventure:${string}` =>
  typeof id === "string" && id.startsWith("adventure:");
