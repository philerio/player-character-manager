export const startingRate = 100; // basis points per year, assessed in twelfths
export type Workforce = {
  residents?: number;
  controlled: number;
  taxable?: number;
  pending: boolean;
  labor: number;
  farmland: number;
  miners?: number;
  projects: number;
  available: number;
  shortfall: number;
};
export type PopulationChange = {
  date: string;
  cell: string;
  kind:
    | "Growth"
    | "Food shortage"
    | "Correction"
    | "Arrival"
    | "Departure"
    | "Migration"
    | "Event"
    | "Census";
  delta: number;
  reason?: string;
};
export type ParcelCounts = Record<
  string,
  { residents: number; taxable?: number }
>;
export type CellCount = {
  residents?: number;
  taxable?: number;
  opening?: number;
  opened?: string;
  changes: PopulationChange[];
};
export type CensusReview = {
  visible: boolean;
  confirmed: boolean;
  conflict: boolean;
  source?: string;
  incoming?: number;
  incomingTaxable?: number;
};
export type CensusOrder =
  | { op: "growth"; basisPoints: number }
  | {
      op: "count";
      cell: string;
      residents: number;
      taxable: number;
      confirmed: boolean;
      reason: string;
    }
  | {
      op: "change";
      cell: string;
      delta: number;
      reason: string;
      taxable?: number;
    }
  | {
      op: "move";
      cell: string;
      destination: string;
      people: number;
      reason: string;
      toHolding?: {
        territoryId: string;
        characterId: string;
        hexId: string;
        revision: number;
      };
    };
export function workforce(
  residents: number | undefined,
  controlled: number,
  taxable: number | undefined,
  pending: boolean,
  farmland: number,
  projects: number,
  miners = 0,
): Workforce {
  const eligible =
    taxable === undefined ? undefined : Math.min(controlled, taxable);
  const labor = Math.floor((eligible ?? 0) / 2);
  const balance = labor - farmland - projects - miners;
  return {
    residents,
    controlled,
    taxable: eligible,
    pending,
    labor,
    farmland,
    ...(miners ? { miners } : {}),
    projects,
    available: Math.max(0, balance),
    shortfall: Math.max(0, -balance),
  };
}
