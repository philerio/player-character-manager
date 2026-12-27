export const decisionLimit = 6;
export const decisionKinds = [
  "review",
  "correction",
  "training",
  "ruling",
  "land",
  "scout",
  "exploration",
  "chat",
  "audience",
  "encounter",
] as const;
export type DecisionKind = (typeof decisionKinds)[number];
export type DecisionFilter = "all" | DecisionKind;
export type DecisionCursor = { at: number; key: string };
export type DmDecision = DecisionCursor & {
  characterId: string;
  playerId: string;
  name: string;
  owner: string;
} & (
    | { kind: "review"; through: number; changes: number; followUp: boolean }
    | { kind: "correction"; revision: number }
    | { kind: "training"; courseId: string; label: string; level: number }
    | { kind: "exploration"; hexId: string; code: string }
    | { kind: "ruling"; matterId: string; title: string }
    | { kind: "chat"; thread: string; title: string }
    | { kind: "audience"; mission: string; title: string }
    | { kind: "encounter"; thread: string; title: string }
    | {
        kind: "scout";
        orderId: string;
        title: string;
        hexId: string;
        code: string;
        cellKey: string;
      }
    | {
        kind: "land";
        project: string;
        discussion?: string;
        title: string;
        hexId: string;
        territoryId: string;
      }
  );
export type DecisionPage = {
  asOf: number;
  botPaused?: true;
  items: DmDecision[];
  counts: Record<
    | Exclude<
        DecisionKind,
        "exploration" | "land" | "chat" | "scout" | "encounter" | "audience"
      >
    | "waiting"
    | "replies",
    number
  > & {
    land?: number;
    scout?: number;
    exploration?: number;
    chat?: number;
    audience?: number;
    encounter?: number;
    drafts?: number;
  };
  more: boolean;
};
