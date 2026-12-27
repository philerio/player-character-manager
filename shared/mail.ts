// A mailbox belongs to the signed-in account, independent of character selection.
export type MailIdentity =
  | { voice: "account" | "dm" }
  | { voice: "character"; characterId: string }
  | { voice: "npc"; npcId: string };
export type MailContact = { name: string; confirmation: string };
// Prices for every delivery method are denominated in silver pieces.
export type CourierRates = {
  version: number;
  foot: number;
  mounted: number;
  magic: number;
};
export type Postage = { method: "foot" | "mounted" | "magic"; price: number };
export type PostageQuote = {
  options: (Postage & { arrival: number | null; fallback?: boolean })[];
};
export type PostalQuery =
  Pick<LetterInput, "from" | "to"> | Pick<ReplyInput, "threadId" | "replyTo">;
export type LetterInput = {
  postage?: Postage;
  releaseMs?: number;
  commandId: string;
  from: MailIdentity | { voice: "mask"; name: string; title?: string };
  choices?: string[];
  to:
    | MailContact
    | { npcId: string }
    | { dm: true }
    | { characterId: string; playerId: string };
  subject: string;
  body: string;
};
export type AnnouncementInput = {
  releaseMs?: number;
  commandId: string;
  audience: { all: true } | { playerIds: string[] };
  subject: string;
  body: string;
};
export type ReplyInput = {
  postage?: Postage;
  releaseMs?: number;
  commandId: string;
  threadId: string;
  replyTo: number;
  body: string;
};
export type MailReceipt = {
  arrival?: number;
  commandId: string;
  messageId: number;
  threadId: string;
};
export type MailCursor = { time: number; messageId: number };
export type MailFolder =
  "inbox" | "archived" | "sent" | "decisions" | "scheduled" | "replies";
export type DmMailTarget =
  | { kind: "thread"; entry: { messageId: number; threadId: string } }
  | { kind: "letter"; to?: { playerId: string; characterId: string } }
  | { kind: "scheduled"; entry?: { messageId: number; threadId: string } }
  | { kind: "announcement" | "directory" | "replies" };
export type MailSchedule = {
  earliestMs?: number;
  version: number;
  dueMs: number;
  changedMs: number;
} & (
  | { state: "scheduled" | "canceled" }
  | { state: "released"; deliveredCount: number }
);
export type ScheduleChange = { messageId: number; expectedVersion: number } & (
  | { operation: "cancel" | "now" }
  | { operation: "reschedule"; releaseMs: number }
);
export type MailQuery = {
  folder?: MailFolder;
  category?: "letters" | "reports";
  unreadOnly?: boolean;
  search?: string;
  forCharacter?: string;
  before?: MailCursor;
};
export type MailCounts = {
  letters?: number;
  reports?: number;
  unread: number;
  version: number;
  alerts?: import("./mailAlerts").AlertSignal;
};
export type NoticeQuery = { threadId: string; messageId: number };
export type NoticeStatus =
  | { kind: "info"; label?: string }
  | {
      kind: "bill";
      characterId: string;
      bill: import("./obligations").Obligation;
    }
  | {
      kind: "training";
      characterId: string;
      courseId: string;
      state:
        | "pending"
        | "active"
        | "declined"
        | "withdrawn"
        | "canceled"
        | "completed";
      day?: string;
      bill?: import("./obligations").Obligation;
    }
  | { kind: "xp"; characterId: string }
  | { kind: "review"; characterId: string; through: number };
export type DeliveryChange = {
  messageId: number;
  expectedVersion: number;
  field: "read" | "archived";
  on: boolean;
};
type Signature = { name: string; title?: string; portraitRef?: string };
// A sender sees the other participant's current public signature on a
// two-person letter, or a count for an announcement. Never expose the roster.
export type MailDestination = { name: string } | { count: number };
type Delivery = {
  deliveredMs: number;
  version: number;
  read: boolean;
  archived: boolean;
};
export type MailEntry = {
  messageId: number;
  threadId: string;
  kind: "letter" | "announcement" | "notice";
  subject: string;
  identity: MailIdentity;
  npcName?: string;
  pendingDecision?: boolean;
  schedule?: MailSchedule;
  sender: Signature;
  destination?: MailDestination;
  sentMs: number;
  delivery?: Delivery;
};
export type MailPage = {
  folder: MailFolder;
  items: MailEntry[];
  next?: MailCursor;
};
export type ThreadQuery = { threadId: string; beforeId?: number };
export type ThreadPage = Pick<
  MailEntry,
  "threadId" | "subject" | "kind" | "identity"
> & {
  npcName?: string;
  needsReply?: number;
  npcMail?: true;
  decision?: {
    messageId: number;
    choices: string[];
    outcome?: number | "withdrawn";
    ruling?: "needs" | "resolved";
  };
  messages: {
    messageId: number;
    sentMs: number;
    sender: Signature;
    mine: boolean;
    bot?: true;
    botAnswered?: true;
    schedule?: MailSchedule;
    destination?: MailDestination;
    body: string;
    replyTo?: number;
    delivery?: Delivery;
  }[];
  next?: number;
};
export type DecisionInput = NoticeQuery & {
  commandId: string;
  choice: number | "withdraw";
};
export type ContactMode = "hidden" | "known" | "contact";
export type ContactInput = {
  npcId: string;
  characterId: string;
  playerId: string;
  expectedVersion: number;
  mode: ContactMode;
};
export type NpcCard = Signature & { npcId: string };
export type NpcSuggestion = NpcCard & { category?: string; location?: string };
export type NpcDirectory = {
  rates?: CourierRates;
  npcs: (NpcCard & {
    service?: string;
    address?: { version: number; code: string };
    category?: string;
    location?: string;
    missing?: boolean;
    grants: Omit<ContactInput, "npcId">[];
  })[];
  sync: { source: "fictional" | "google"; syncedMs?: number; issue?: string };
};
export type NpcContacts = {
  characterId: string;
  contacts: (NpcCard & { mode: "known" | "contact" })[];
};
export type NpcInput = {
  commandId: string;
  name: string;
  title: string;
  portraitRef?: string;
};
