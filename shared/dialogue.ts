import type { ShopVisit } from "./provisioner";
export type ChatKind =
  | "say"
  | "request"
  | "reply"
  | "clarify"
  | "defer"
  | "resolve"
  | "end"
  | "reopen";
export const chatLabels: Record<ChatKind, string> = {
  say: "Speak",
  request: "Request a service",
  reply: "Reply",
  clarify: "Ask for details",
  defer: "Defer to the table",
  resolve: "Resolve and close",
  end: "End chat",
  reopen: "Reopen discussion",
};
export type ChatRef = { characterId: string; thread: string };
export type ResearchTerms = { gp: number; days: number };
export type ResearchOrder = ResearchTerms & {
  quote: number;
  started?: number;
  due?: number;
};
export type ResearchAction =
  | ({ action: "quote" } & ResearchTerms)
  | { action: "accept" | "decline" | "result"; quote: number };
export const researchTerms = ({ gp, days }: ResearchTerms) =>
  gp.toLocaleString("en-US") +
  " gp · " +
  days +
  (days === 1 ? " day" : " days");
export type ServiceRequest =
  "Custom order" | "Research" | "Seek information" | "Request audience";
export type ChatAddress = {
  encounter?: boolean;
  characterId: string;
  thread?: string;
  at?: Omit<ShopVisit, "characterId">;
};
export type ChatLine = {
  npcName?: string;
  dice?: import("./adventureDice").AdventureDice;
  sceneTurn?: import("./adventure").SceneTurn;
  declaration?: true;
  privateWith?: string;
  characterId?: string;
  mine?: boolean;
  bot?: true;
  revision: number;
  kind: ChatKind;
  body: string;
  fromPlayer: boolean;
  at: number;
  zone: string;
  note?: string;
};
export type ChatHeader = ChatRef & {
  responses?: import("./adventure").ResponseSummary;
  leader?: string;
  due?: number;
  fled?: number;
  encounter?: boolean;
  bot?: true;
  name: string;
  place: string;
  speaker: string;
  npc?: string;
  revision: number;
  kind?: ChatKind;
};
export type ChatPage = ChatHeader & {
  conclusion?: import("./adventure").AdventureConclusion;
  returnOptions?: string[];
  refereeNotes?: import("./adventure").RefereeNotes;
  rollRequests?: import("./adventureDice").RollRequest[];
  scene?: import("./adventure").SceneProgress;
  adventure?: true;
  participants?: import("./adventure").Participant[];
  preparation?: Pick<import("./adventure").Scene, "location" | "cue" | "notes">;
  audience?: true;
  order?: {
    proposal: string;
    project: string;
    held: boolean;
    status: "requested" | "done" | "cancelled";
  };
  library?: true;
  research?: ResearchOrder;
  meeting?: string;
  lines: ChatLine[];
  more: boolean;
  profile?: import("./settlement").Proprietor;
  location?: string;
  answeredByOther?: true;
};
export type ChatList = {
  requests?: number;
  waiting?: number;
  unread: number;
  pastUnread: number;
  latest: number;
  active: number;
  items: (ChatHeader & { unread: boolean; id: number; routing?: string })[];
  more: boolean;
};
export type SendChat = ChatAddress & {
  npcName?: string;
  dice?: import("./adventureDice").DiceCommand;
  sceneTurn?: import("./adventure").SceneInstruction;
  research?: ResearchAction;
  thread: string;
  expectedRevision: number;
  kind: ChatKind | "declare" | "whisper";
  body: string;
  note?: string;
};
export function ended(kind?: ChatKind) {
  return kind === "end" || kind === "resolve";
}
export const orderThread = (thread: unknown): thread is `order:${string}` =>
  typeof thread === "string" && thread.startsWith("order:");
export const directEvent = (thread: unknown) =>
  typeof thread === "string" && thread.startsWith("dm-event:");
export function chatStatus(kind?: ChatKind, dm = false, thread?: string) {
  if (directEvent(thread) && kind === "reply")
    return dm ? "Active" : "DM message";
  switch (kind) {
    case "reopen":
      return "Reopened";
    case "say":
      return dm ? "Needs a reply" : "Awaiting reply";
    case "request":
      return dm ? "Service request" : "Request sent";
    case "clarify":
      return dm ? "Asked for details" : "Details requested";
    case "defer":
      return "Deferred to the table";
    case "resolve":
      return "Resolved";
    case "end":
      return "Ended";
    case "reply":
      return dm ? "Answered" : "NPC reply";
    default:
      return "In person";
  }
}
