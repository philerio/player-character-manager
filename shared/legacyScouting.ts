import type { AccountOfPlace, MapSymbols } from "./knowledge";

export type Holding = {
  territoryId: string;
  characterId: string;
  name: string;
  hexId: string;
  code: string;
  cells: string[];
};

// No visit, live observation, or exploration capabilities on this screen.
export type PropertyMap = Holding & {
  tradeRequests?: number;
  land: import("./land").LandBoard;
  balance?: import("./coins").CoinBalances;
  assetCount: number;
  region: string;
  memories: (AccountOfPlace &
    MapSymbols & { cellKey: string; siteLabels?: string[] })[];
  scouted: string[];
  scoutedDates: Record<string, string>;
};

export type LegacyTerritory = {
  materialRequests?: number;
  tradeRequests?: number;
  territoryId: string;
  name: string;
  active: boolean;
  controlled: boolean;
  cellCount?: number;
  npc?: boolean;
  canLink: boolean;
  characterId: string;
  character: string;
  label: string;
  hexId?: string;
  candidate?: string;
  problem?: string;
  missions: number;
  cards: number;
};

export type LegacyRecord = {
  id: string;
  kind: "hex" | "scouting" | "custom";
  characterId: string;
  territoryId: string;
  original: string;
  cellKey?: string;
  updated: string;
  completed: string;
  opened: string;
  status: string;
  issue?: string;
  canReview?: boolean;
  awaitingLink?: boolean;
  center?: boolean;
  manual?: boolean;
  previouslyVisible?: boolean;
  state:
    | "Card"
    | "Order"
    | "Check"
    | "Pending"
    | "Failed"
    | "Other"
    | "Snapshot"
    | "Reviewed"
    | "Opened";
  reviewed?: string;
};

export type LegacyAudit = {
  campaignId: string;
  territories: LegacyTerritory[];
  rows: LegacyRecord[];
};
export type LinkHolding = {
  territoryId: string;
  characterId: string;
  hexId: string;
  label: string;
};
export type OldReport = Pick<
  Holding,
  "characterId" | "territoryId" | "hexId"
> & {
  cellKey: string;
  mission: string;
  opened: string;
  source: string;
  date: string;
  description: string;
  terrain?: MapSymbols["terrain"];
  landmark?: MapSymbols["landmark"];
};

// No current occupants or current card details are evidence of a past sighting.
export function surveyCount(rows: LegacyRecord[]) {
  const opened = rows.filter((r) =>
    ["Opened", "Reviewed", "Snapshot"].includes(r.state),
  );
  const unique = new Set(
    opened.map((r) =>
      JSON.stringify([r.characterId, r.territoryId, r.cellKey]),
    ),
  );
  return {
    surveyed: unique.size,
    repeated: opened.length - unique.size,
    pending: rows.filter((r) => r.state === "Pending").length,
    failed: rows.filter((r) => r.state === "Failed").length,
    manual: rows.filter((r) => r.manual).length,
    visible: rows.filter((r) => r.previouslyVisible).length,
    issues: rows.filter((r) => r.issue).length,
  };
}
