import type { AccountSummary } from "./accounts";
import type { CoinBalances } from "./coins";

// Wire records retain their historical names so the Sheets and demo adapters
// can share the same types without importing UI or Worker code.
export type SheetCharacter = {
  availability?: import("./availability").Availability;
  sheetRevision?: number;
  classLevels?: number[];
  characterId: string;
  version?: number;
  playerId: string;
  name: string;
  class: string;
  level: number;
  discordThreadId?: string;
  discordConfigured?: boolean;
  portraitFileId?: string;
  portraitUrl?: string;
  portraitFileName?: string;
};

export type SheetPlayer = {
  /** Returned on the current DM account so administration needs no PC bootstrap. */
  campaignName?: string;
  playerId: string;
  displayName: string;
  email?: string;
  role: "dm" | "player";
  isSiteAdmin?: boolean;
  isReferee?: boolean;
  active: boolean;
  territoriesEnabled: boolean;
  retainersEnabled: boolean;
  discordWebhookConfigured?: boolean;
};

export type SheetTransaction = {
  transactionId: string;
  characterId: string;
  timestamp: string;
  type: "income" | "expense";
  label: string;
  pp: number;
  gp: number;
  sp: number;
  cp: number;
  note?: string;
  clientMutationId?: string;
  deleted?: boolean;
};

export type SheetJournalEntry = {
  syncPending?: boolean;
  clientMutationId?: string;
  entryId: string;
  characterId: string;
  title: string;
  category: string;
  notes: string;
  playerId: string;
  createdAt: string;
  updatedAt: string;
};

export type SheetRecurringExpense = {
  scheduleId: string;
  characterId: string;
  label: string;
  pp: number;
  gp: number;
  sp: number;
  cp: number;
  note?: string;
  frequency: "weekly" | "monthly" | "annually";
  startDate: string;
  occurrenceCount: number;
  active: boolean;
  sourceType?: "retainer" | "";
  sourceId?: string;
};

export type SheetRetainer = {
  clientMutationId?: string;
  retainerId: string;
  characterId: string;
  name: string;
  type: "individual" | "force";
  role: string;
  level?: number | "";
  wageGp: number;
  costCoin: "pp" | "gp" | "sp" | "cp";
  wageFrequency: "weekly" | "monthly" | "annually";
  hiringDate?: string;
  men?: number | "";
  roster?: FightingForceGroup[];
  status?: string;
  createdAt: string;
  updatedAt?: string;
  scheduleId?: string;
  clericFightingForce?: boolean;
  landService?: import("./land").Service;
};

export type FightingForceWeapon = {
  name: string;
  damageSmallMedium: string;
  damageLarge: string;
};

export type FightingForceGroup = {
  rosterGroupId?: string;
  soldierType: string;
  men: number;
  armor?: string;
  shield?: boolean;
  armorClass?: number;
  weapons?: FightingForceWeapon[];
  weaponNames?: string[];
  missingSerjeants?: number;
};

export type SheetTerritory = {
  workforce?: import("./census").Workforce;
  territoryId: string;
  characterId: string;
  name: string;
  hexNumber?: string;
  mapFileId?: string;
  mapUrl?: string;
  mapFileName?: string;
  poiMapFileId?: string;
  poiMapUrl?: string;
  poiMapFileName?: string;
  workbookFileId?: string;
  workbookFileName?: string;
  scoutingWebhookConfigured?: boolean;
  payChurchTithe?: boolean;
  population?: number;
  assets?: Array<{
    type: string;
    name: string;
    quantity: number;
    notes?: string;
  }>;
  active: boolean;
  createdAt: string;
  updatedAt?: string;
};

export type TerritoryRecruitmentOffer = {
  offerId: string;
  territoryId: string;
  characterId: string;
  rollDate: string;
  percentileRoll: number;
  quantityRoll: number;
  soldierType: string;
  quantity: number;
  wageGpPerSoldier?: number;
  status: "available" | "recruited" | "denied" | "reset";
};

export type SheetScoutingMission = {
  trip?: import("./scouting").ScoutTrip;
  scoutPhase?: string;
  milesOut?: number;
  missionId: string;
  clientMissionId?: string;
  characterId: string;
  territoryId: string;
  hexNumber: string;
  mapX: number;
  mapY: number;
  allocations: Array<{
    retainerId: string;
    forceName: string;
    rosterGroupId?: string;
    soldierType: string;
    men: number;
    armorClass?: number;
    strandedMen?: number;
  }>;
  men: number;
  status:
    | "active"
    | "completed"
    | "failed"
    | "cancelled"
    | "review"
    | "reported"
    | "closed";
  startedAt?: string;
  durationDays?: number;
  completesAt?: string;
  completedAt?: string;
  resultsViewedAt?: string;
  dismissedAt?: string;
  encounterRoll?: number;
  encounterOccurred?: boolean;
  reactionDisposition?: "Friendly" | "Neutral" | "Hostile" | "";
  reactionModifier?: number;
  reactionRoll?: number;
  adjustedReactionRoll?: number;
  reactionResult?: string;
  attackerCount?: number;
  attackThac0?: number;
  attackRoll?: number;
  attackNeeded?: number;
  attackHit?: boolean;
  attackTargetArmorClass?: number;
  attackTargetSoldierType?: string;
  scoutMoraleRoll?: number;
  scoutMoraleBonus?: number;
  scoutMoralePassed?: boolean;
  attackerMoraleRoll?: number;
  attackerMoraleBonus?: number;
  attackerMoralePassed?: boolean;
  missionOutcome?: string;
  casualtyRoll?: number;
  scoutsKilled?: number;
  serjeantsChecked?: number;
  serjeantsKilled?: number;
  survivors?: number;
  encounterKnownToPlayer?: boolean;
  encounteredInhabitants?: string;
  populationAdded?: number;
  strandedMen?: number;
  promotionFeeGp?: number;
  promotionPaidAt?: string;
  resolvedAt?: string;
};

export type SheetCustomMission = {
  clientMutationId?: string;
  missionId: string;
  characterId: string;
  territoryId: string;
  objective: string;
  missionLocation: string;
  startDate: string;
  durationDays: number;
  startsAt?: string;
  completesAt?: string;
  allocations: Array<{
    retainerId: string;
    forceName: string;
    soldierType: string;
    men: number;
  }>;
  men: number;
  officerRetainerId?: string;
  officerName?: string;
  officerRole?: string;
  additionalNotes?: string;
  status: "scheduled" | "active" | "completed" | "cancelled";
  createdAt?: string;
  startedAt?: string;
  completedAt?: string;
  discordSentAt?: string;
};

export type SheetTerritoryHex = {
  hexId: string;
  characterId: string;
  territoryId: string;
  hexNumber: string;
  mapX: number;
  mapY: number;
  title?: string;
  contents?: string;
  terrain?: string;
  inhabitants?: string;
  dungeon?: string;
  settlement?: string;
  settlementName?: string;
  details?: string;
  potentialHostileEncounterPopulation?: number;
  reaction?: "Friendly" | "Neutral" | "Hostile" | "";
  hexPopulationValue?: number;
  cerealFields?: number;
  cottonFields?: number;
  pastureFields?: number;
  fieldsInitializedAt?: string;
  fieldCapacity?: number;
  fieldExpansionStartedAt?: string;
  fieldExpansionCompletesAt?: string;
  fieldExpansionCompletedAt?: string;
  farmlandSettlementHexId?: string;
  farmlandStartedAt?: string;
  farmlandCompletesAt?: string;
  farmlandCompletedAt?: string;
  lastPopulationUpdateMonth?: string;
  dmOnlyInformation?: string;
  createdAt: string;
  updatedAt?: string;
  isDiscovered?: boolean;
  dmRevealed?: boolean;
};

export type SheetWalletData = {
  ok: boolean;
  error?: string;
  characterId: string;
  balance: { pp: number; gp: number; sp: number; cp: number };
  transactions: SheetTransaction[];
  recurringExpenses: SheetRecurringExpense[];
};

export type SheetTerritoryStatus = {
  ok: boolean;
  error?: string;
  characterId: string;
  retainers: SheetRetainer[];
  territories: SheetTerritory[];
  scoutingMissions: SheetScoutingMission[];
  customMissions: SheetCustomMission[];
  territoryHexes: SheetTerritoryHex[];
};

export type SheetSyncTab = "wallet" | "journal" | "retainers" | "territories";

export type SheetTabSyncRevisions = {
  sheet?: number;
  wallet: number;
  journal: number;
  retainers: number;
  territories: number;
};

export type SheetBootstrap = {
  loadedTabs?: SheetSyncTab[];
  ok: boolean;
  error?: string;
  campaignName: string;
  campaignTimeZone?: string;
  coinWeightPerPound: number;
  discordWebhookConfigured: boolean;
  currentPlayer: SheetPlayer;
  players: SheetPlayer[];
  permissions: {
    isDm: boolean;
    territories: boolean;
    retainers: boolean;
    playerManagement: boolean;
  };
  customMissions?: SheetCustomMission[];
  characters: SheetCharacter[];
  selectedCharacterId: string;
  balance: { pp: number; gp: number; sp: number; cp: number };
  transactions: SheetTransaction[];
  territories: SheetTerritory[];
  managedTerritories?: SheetTerritory[];
  retainers: SheetRetainer[];
  scoutingMissions: SheetScoutingMission[];
  territoryHexes: SheetTerritoryHex[];
  journal: SheetJournalEntry[];
  recurringExpenses: SheetRecurringExpense[];
};

export type LoginOption = { playerId: string; displayName: string };
export type LoginResult = {
  ok: true;
  mustChangePassword: boolean;
  passwordChangeToken?: string;
  sessionToken?: string;
  currentPlayer?: SheetPlayer;
  players?: SheetPlayer[];
  characters?: SheetCharacter[];
};

export type RegistrationResult = {
  ok: true;
  mustChangePassword: true;
  passwordChangeToken: string;
};

export type TerritoryWorkbookRow = {
  hexNumber: string;
  terrain: string;
  establishedFields?: boolean;
  inhabitants: string;
  dungeon: string;
  settlement: string;
  settlementName: string;
  details: string;
  potentialHostileEncounterPopulation: number;
  reaction: string;
  hexPopulationValue: number | null;
  taxablePopulation?: number;
  populationGroups?: import("./population").PopulationGroup[];
  dmOnlyInformation: string;
};

export type AccountRoster = {
  ok: true;
  currentPlayer: SheetPlayer;
  players: SheetPlayer[];
  characters: SheetCharacter[];
};

export type Transaction = {
  trace?: import("./ledger").Trace;
  transferId?: string;
  runningBalance?: CoinBalances;
  reversed?: boolean;
  gameAction?: boolean;
  reverses?: number;
  treasuryId?: string;
  id: number;
  label: string;
  coins: CoinBalances;
  kind: "income" | "expense";
  note?: string;
  timestamp: string;
  source?: "pending" | "sheet" | "local";
  transactionId?: string;
  clientId?: string;
};

export type WalletBook = {
  obligationId?: string;
  openObligations?: number;
  obligationWaiting?: boolean;
  transferId?: string;
  page: number;
  pageSize: number;
  total: number;
  accountId: string;
  accounts: AccountSummary[];
  characterId: string;
  version: number;
  balance: CoinBalances;
  transactions: Transaction[];
  recurringExpenses: SheetRecurringExpense[];
  treasuries: Record<string, CoinBalances>;
  unpaid?: boolean;
  recurringWaiting?: boolean;
};
