import type { CoinBalances } from "./coins";
import type { Project } from "./land";

// The territory ID survives a change of owner. A parcel key is local to hexId.
export type HoldingParcel = {
  key: string;
  count?: import("./census").CellCount;
  legacy?: {
    residents?: number;
    settlement?: string;
    fields?: {
      cereal: number;
      cotton: number;
      pasture: number;
      capacity?: number;
    };
    farmland?: { target?: string; completed: boolean };
    expanded?: boolean;
  };
  work: (Pick<
    Project,
    "id" | "kind" | "status" | "area" | "closedAt" | "progress"
  > & {
    revision: number;
    discovered?: boolean;
    deposit?: Project["deposit"];
  })[];
  // Kept entirely out of the owner's response, including missing-value flags.
  review?: {
    census?: import("./census").CensusReview;
    populationGroups?: import("./population").PopulationGroup[];
    legacyGroups?: import("./population").PopulationGroup[];
    legacyTaxable?: number;
    residents?: number;
    taxable?: number;
    sites: { id?: string; name: string; kind: string }[];
  };
};

export type HoldingRecord = {
  campaignId: string;
  characterId: string;
  character: string;
  territoryId: string;
  name: string;
  hexId?: string;
  region?: string;
  code?: string;
  controlled: boolean;
  npc?: boolean;
  heldAt?: number;
  treasury?: { accountId: string; balance: CoinBalances };
  assets: { name: string; type: string; quantity: number }[];
  knownResidents?: number;
  workforce?: import("./census").Workforce;
  taxRateSp?: number;
  monthlyAccounts?: import("./holdingAccounts").HoldingAccounts;
  rentRoll?: import("./rent").RentRow[];
  payChurchTithe?: boolean;
  capacity?: import("./capacity").LandCapacity;
  harvest?: import("./harvest").HarvestForecast;
  market?: import("./market").MarketForecast | null;
  freight?: import("./freight").FreightForecast;
  supplyPlan?: import("./supply").SupplyPlan;
  parcels: HoldingParcel[];
  review?: {
    revision?: number;
    mineRates?: import("./mining").MineSettings;
    minePreview?: {
      month: number;
      sources: import("./mineSales").MineSource[];
    };
    basisPoints?: number;
    current?: number;
    currentTaxable?: number;
    issues: { cell?: string; reason: string }[];
    legacyPopulation?: number;
    controlledResidents?: number;
    census: { sum: number; recorded: number };
    taxable: { sum: number; recorded: number };
    regionalSites: { id: string; name: string; kind: string }[];
  };
};
