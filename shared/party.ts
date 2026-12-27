import type { ScoutUnit } from "./knowledge";

export type PartySummary = {
  leader?: string;
  leading?: boolean;
  size: number;
  invitations: number;
  soldiers: number;
  stamp: string;
};
export type Squad = ScoutUnit & { armor: string; inches: number };
export type PartyBoard = {
  characterId: string;
  stamp: string;
  members: {
    name: string;
    token: string;
    self: boolean;
    leader: boolean;
    soldiers: number;
    here: boolean;
  }[];
  invitations: { id: string; leader: string; region?: string; here: boolean }[];
  nearby?: {
    id: string;
    name: string;
    characterClass?: string;
    hint?: string;
  }[];
  sent: { id: string; name: string }[];
  units: (Squad & { assigned: number })[];
};
export type PartyCommand = { characterId: string; stamp: string } & (
  | { operation: "invite"; name: string; targetId?: string }
  | { operation: "accept" | "decline" | "cancel"; invite: string }
  | { operation: "remove" | "promote"; token: string }
  | { operation: "leave" | "disband" }
  | { operation: "squads"; allocations: ScoutUnit[]; wholeGroups?: boolean }
);
export type MarchSummary = {
  modes?: string[];
  names: string[];
  soldiers: number;
  inches: number;
  normal: number;
  reduction: number;
};
export function marchRate(rate: number, count: number) {
  const hundreds = Math.max(0, Math.ceil((count - 100) / 100));
  return Math.max(rate / 2, (rate * 100 - hundreds * 90) / 100);
}
