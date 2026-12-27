export const feedLimit = 10;
export const reviewLimit = 20;
export function validPauseId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
      value,
    )
  );
}
export type BotReview = {
  grantRevision: number;
  id: number;
  through: number;
  sheetRevision: number;
  result: "clear" | "flag";
};
export type CampaignEvent = {
  id: string;
  revision: number;
  title: string;
  day: string;
  worldDay: string;
  summary: string;
  outcomes: { name: string; outcome: string }[];
};
export type EventPage = {
  events: CampaignEvent[];
  next: number;
  more: boolean;
};
export type EventPosition = { after: number; checkpoint: string };
export type MemoryPage = EventPage & EventPosition & { ok: true };
export type BotWork = {
  ok: true;
  grantRevision: number;
  approvedThrough: number;
  confirmedThrough: number;
  changesPending: boolean;
  repliesPending?: true;
  pauseId?: string;
  retryAt?: number;
};
export type SyncReceipt = EventPosition & { grantRevision: number };
export type Delegation = { enabled: boolean; revision: number };
export const activityLimit = 12;
export const botActivityKinds = [
  "chat",
  "letter",
  "map",
  "enabled",
  "disabled",
  "clear",
  "flag",
  "proposed",
  "edited",
  "approved",
  "discarded",
  "accepted",
  "failed",
  "limited",
  "timeout",
  "resumed",
  "confirmed",
] as const;
export type BotActivity = {
  at: number;
  kind: (typeof botActivityKinds)[number];
};
export const wakeResults = [
  "sending",
  "accepted",
  "failed",
  "limited",
  "timeout",
] as const;
export type BotHealth = {
  asOf: number;
  wakeConfigured: boolean;
  personalConfigured: boolean;
  reviews: number;
  flagged: number;
  drafts: number;
  sync: {
    events: number;
    confirmedAt?: number;
    wake?: { at: number; result: (typeof wakeResults)[number] };
    nextAttemptAt?: number;
    paused?: true;
    retryAt?: number;
  } | null;
  activity: BotActivity[];
};
export type BotStatus = Delegation & {
  configured: boolean;
  pairing: "unassigned" | "self" | "other";
  granted: boolean;
  health?: BotHealth | null;
  preview?: EventPage;
};
export type SetDelegation = {
  commandId: string;
  expectedRevision: number;
  enabled: boolean;
};
