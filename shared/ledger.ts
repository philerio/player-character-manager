export const selectableCategories = {
  purchase: "Purchase",
  gift: "Gift",
  loan: "Loan",
  wages: "Wages",
  taxes: "Taxes",
  dues: "Dues",
  treasure: "Treasure",
  travel: "Travel",
  other: "Other",
};
export const categories = {
  income: "Income",
  expense: "Expense",
  transfer: "Transfer",
  ...selectableCategories,
  payment: "Debt payment",
  development: "Development",
  personnel: "Personnel",
  game: "Game cost",
  correction: "Correction",
  adjustment: "DM adjustment",
  opening: "Opening balance",
  unclassified: "Unclassified",
};
export const origins = {
  manual: "Manual",
  transfer: "Transfer",
  obligation: "Obligation",
  scheduled: "Scheduled payment",
  recurring: "Recurring expense",
  game: "Game action",
  reversal: "Reversal",
  import: "Import",
  opening: "Opening ledger",
  legacy: "Legacy",
};
export const initiators = {
  player: "Player",
  dm: "DM",
  system: "System",
  unknown: "Role unavailable",
};
export type LedgerFilter = {
  query?: string;
  category?: string;
  origin?: string;
  initiator?: string;
  direction?: string;
};
export type TreasuryOverview = {
  accountId: string;
  territoryId: string;
  name: string;
  revision: number;
  total: number;
  balance: import("./coins").CoinBalances;
};
export type WalletOverview = {
  characterId: string;
  name: string;
  playerId: string;
  playerName: string;
  accountId: string;
  version: number;
  total: number;
  balance: import("./coins").CoinBalances | null;
  openObligations: number;
  treasuries: TreasuryOverview[];
};
export type Trace = {
  category: keyof typeof categories;
  origin: keyof typeof origins;
  initiator: keyof typeof initiators;
  name?: string;
  actorId?: string;
  operationId: string;
  postedAt: string;
  sequence: number;
  action?: string;
  recordId?: string;
  obligationId?: string;
  scheduleId?: string;
  territoryId?: string;
  reverses?: number;
};
