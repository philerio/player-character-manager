export type Named = { id: string; name: string };
export type Member = { pc: string; rank: string; represent: boolean };
export type Faction = {
  name: string;
  description: string;
  leader: string;
  headquarters: string;
  hex: string; // public regional code, no site access
  office: string;
  secret: boolean;
  members: Member[];
  lands: string[];
  notes: string;
};
export const endings = ["Active", "Ended", "Broken", "Expired"] as const;
export type Source = {
  kind: "letter" | "chat" | "encounter";
  thread: string;
  characterId?: string;
  messageId?: number;
};
export type Terms = {
  title: string;
  parties: string;
  body: string;
  start: string;
  expires: string;
  remind: boolean;
  status: (typeof endings)[number];
  pcs: string[];
  factions: string[];
  lands: string[];
  npcs: string[];
  readers: string[];
  groups: string[];
  source?: Source;
  notes: string;
};
export const mandates = ["Messenger", "Negotiator", "Plenipotentiary"] as const;
export type Request = {
  faction: string;
  capacity: string;
  retainer?: string;
  authority?: (typeof mandates)[number];
  instructions?: string;
  body: string;
};
export type Leg = {
  origin: string;
  destination: string;
  arrival: number;
  miles: number;
};
export type Mission = Request &
  Leg & {
    character: string;
    name: string;
    recipient: string;
    place: string;
    as: string;
    departed?: number;
    opened?: boolean;
    back?: number;
    result?: string;
    report?: string;
    checks?: string[];
  };
export type Entry<T> = T & { id: string; version: number; updated: number };
export type Registry = {
  today: string;
  now: number;
  characters: Named[];
  lands: Named[];
  npcs: Named[];
  places: Named[];
  factions: Entry<Faction>[];
  terms: Entry<Terms>[];
  missions: Entry<Mission>[];
  envoys: (Named & {
    origin: string;
    busy: string;
    role?: string;
    home?: string;
  })[];
  forces?: { id: string; home?: string; free: number }[];
  present: string[];
  capacities: Named[];
  changes: { subject: string; version: number; at: number; label: string }[];
};
export type Edit =
  | { kind: "faction"; value: Faction }
  | { kind: "terms"; value: Terms }
  | {
      kind: "mission";
      op: "grant" | "decline" | "finish" | "release";
      message: string;
    };
export const stage = (m: Mission, now: number) =>
  m.back !== undefined
    ? now < m.back
      ? "Returning"
      : m.result === "decline"
        ? "Declined"
        : "Report"
    : now < m.arrival
      ? "Outbound"
      : m.opened
        ? "In audience"
        : "Awaiting audience";
export function statusOf(t: Terms, today: string) {
  if (t.status !== "Active") return t.status;
  if (t.start > today) return "Upcoming";
  return t.expires && t.expires < today ? "Expired" : t.status;
}
export const diplomacyThread = (id: unknown): id is `audience:${string}` =>
  typeof id === "string" && id.startsWith("audience:");
export type Launch = {
  action?: "envoy" | "visit" | "history" | "letter" | "relations";
  faction?: string;
  capacity?: string;
  letter?: { authority: string; office?: string; intro: string };
  trade?: { territoryId: string; agreement?: string };
  characterId?: string;
  hex?: string;
  retainer?: string;
  source?: Source;
  mission?: string;
};
