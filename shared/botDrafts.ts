import type { Recipient } from "./rulings";

export type ProposalRecipient = Omit<Recipient, "preview" | "billStatus">;
export type BotDraft =
  | {
      kind: "ruling";
      title: string;
      matter?: { id: string; revision: number; answerId: number | null };
      recipients: ProposalRecipient[];
    }
  | {
      kind: "letter";
      characterId: string;
      playerId: string;
      subject: string;
      body: string;
      from:
        | { voice: "dm" }
        | { voice: "npc"; npcId: string }
        | { voice: "mask"; name: string; title?: string };
    }
  | { kind: "reply"; threadId: string; replyTo: number; body: string }
  | {
      kind: "announcement";
      audience: { all: true } | { playerIds: string[] };
      subject: string;
      body: string;
    };
export type DraftAudience = {
  from: string;
  targets: { id: string; label: string }[];
  subject?: string;
};
export type DraftSummary = {
  id: string;
  revision: number;
  kind: BotDraft["kind"];
  title: string;
  to: string;
  at: number;
};
export type DraftPage = { items: DraftSummary[]; next?: number };
export type PendingDraft = {
  id: string;
  revision: number;
  draft: BotDraft;
  audience: DraftAudience;
};
export type DraftPreview = {
  id: string;
  revision: number;
  reviewKey: string;
  subject: string;
  from: string;
  messages: { to: string; body: string }[];
};
export type DraftChange = {
  id: string;
  expectedRevision: number;
  commandId: string;
} & (
  | { operation: "edit"; draft: BotDraft }
  | { operation: "approve"; reviewKey: string }
  | { operation: "discard" }
);
export type DraftReceipt = {
  id: string;
  revision: number;
  state: "pending" | "approved" | "discarded";
};
