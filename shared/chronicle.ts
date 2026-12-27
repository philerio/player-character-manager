export const logSections = [
  "log",
  "drafts",
  "dismissed",
  "notes",
  "history",
] as const;
export type LogSection = (typeof logSections)[number];
export const historyAreas = [
  "travel",
  "characters",
  "advancement",
  "finance",
  "roster",
  "events",
  "campaign",
  "log",
] as const;
export type HistoryArea = (typeof historyAreas)[number];
export const subjectKinds = ["character", "npc", "territory", "event"] as const;
export type SubjectKind = (typeof subjectKinds)[number];
export type Subject = { kind: SubjectKind; id: string; name: string };
export const logLimit = 12;
export const logStates = ["draft", "approved", "dismissed"] as const;
export type LogState = (typeof logStates)[number];
export type LogCursor = { at: number; key: string };
export type HistoryItem = LogCursor & {
  kind: "history";
  area: HistoryArea;
  actor: string;
  actorId: string;
  title: string;
  target: string;
  detail: string;
  reason?: string;
  reference: string;
};
type Revision = LogCursor & {
  id: string;
  revision: number;
  actor: string;
  actorId: string;
  title: string;
  body: string;
  savedMs: number;
};
export type LogPerson = { id: string; name: string; outcome: string };
export type LogEntry = Revision & {
  kind: "entry";
  day: string;
  worldDay: string;
  state: LogState;
  sourceId?: string;
  people: LogPerson[];
};
export type PrivateNote = Revision & {
  kind: "note";
  subject?: Subject;
  archived: boolean;
};
export type ChronicleItem = LogEntry | PrivateNote | HistoryItem;
export type LogQuery = {
  section: LogSection;
  includeResolved?: boolean;
  search?: string;
  area?: HistoryArea;
  after?: LogCursor;
  versions?: string;
  subject?: Pick<Subject, "kind" | "id">;
  archived?: boolean;
};
export type ThreadRecord = LogCursor & {
  kind: "thread";
  title: string;
  people: string;
  link:
    | { kind: "chat"; thread: string; characterId: string; encounter: boolean }
    | { kind: "letter"; threadId: string; messageId: number; count: number };
};
export type LogPage = {
  items: (ChronicleItem | ThreadRecord)[];
  more: boolean;
  drafts: number;
};
export type RecordChange = {
  id: string;
  expectedRevision: number;
  commandId: string;
  title: string;
  body: string;
} & (
  | {
      kind: "entry";
      day: string;
      worldDay: string;
      state: LogState;
      people: LogPerson[];
    }
  | { kind: "note"; subject?: Subject; archived: boolean }
);
