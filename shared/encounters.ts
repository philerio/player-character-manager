export type Disposition = "friendly" | "neutral" | "hostile";
export type EncounterRef = { characterId: string; encounter: string };
export type EncounterTurn = EncounterRef & {
  operation: "pass" | "contact" | "message" | "roll" | "end";
  revision: number;
  description?: string;
  quantity?: number;
  disposition?: Disposition;
  needsReply?: boolean;
  body?: string;
  dice?: string;
  private?: boolean;
};
export type EncounterLine = {
  revision: number | null;
  speaker: string;
  mine?: boolean;
  at: number;
  body: string;
  kind: "contact" | "message" | "roll" | "end";
  assistant?: true;
};
export type EncounterPage = EncounterRef & {
  leader: string;
  due?: number;
  fled?: number;
  voices?: { characterId: string; name: string }[];
  state: "waiting" | "contact" | "closed" | "passed" | "expired" | "replaced";
  at: number;
  place: string;
  revision: number;
  travelers: string[];
  lines: EncounterLine[];
  more: boolean;
  before?: number;
  referee?: {
    odds: number;
    terrain: string;
    strength: number;
    deadline: number;
    description?: string;
    quantity?: number;
    disposition?: Disposition;
  };
};
export function diceExpression(input: unknown) {
  if (typeof input !== "string" || input.length > 24) return;
  const m = /^(\d{1,2})?d(4|6|8|10|12|20|100)([+-]\d{1,3})?$/i.exec(
    input.replace(/ /g, ""),
  );
  if (!m) return;
  const count = Number(m[1] ?? 1);
  if (count < 1 || count > 50) return;
  const modifier = Number(m[3] ?? 0);
  return {
    count,
    sides: Number(m[2]),
    modifier,
    label: count + "d" + m[2] + (modifier > 0 ? "+" : "") + (modifier || ""),
  };
}
