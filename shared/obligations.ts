import type { CoinBalances } from "./coins";
export const decisions = [
  "request",
  "approve",
  "reject",
  "cancel",
  "release",
  "schedule",
  "unschedule",
  "pay",
  "scheduled",
] as const;
export const obligationStatuses = [
  "pending",
  "open",
  "rejected",
  "cancelled",
  "released",
  "settled",
] as const;
export type Obligation = {
  id: string;
  owed: boolean;
  training?: boolean;
  ruling?: boolean;
  removed?: boolean;
  party: string;
  description: string;
  requested: CoinBalances;
  remaining: CoinBalances;
  status: (typeof obligationStatuses)[number];
  revision: number;
  createdAt: string;
  dueDate: string | null;
  scheduledFor: string | null;
};
export type ObligationEvent = {
  revision: number;
  kind: (typeof decisions)[number];
  createdAt: string;
  paid: CoinBalances | null;
  transferId: string | null;
  scheduledFor: string | null;
};
export type ObligationList = {
  canSchedule: boolean;
  page: number;
  more: boolean;
  items: Obligation[];
};
export type ObligationHistory = {
  page: number;
  more: boolean;
  events: ObligationEvent[];
};
export const denominations = ["pp", "gp", "sp", "cp"] as const;
export const utcToday = () => new Date().toISOString().slice(0, 10);
export const validDay = (day: unknown): day is string =>
  typeof day === "string" &&
  /^\d{4}-\d{2}-\d{2}$/.test(day) &&
  Number.isFinite(Date.parse(day)) &&
  new Date(day).toISOString().slice(0, 10) === day;
