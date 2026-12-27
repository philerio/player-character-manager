import type { CoinBalances } from "./coins";

export const overviewPageSize = 24;

// Query-only DM data. Never persist this on the shared login roster.
export type CharacterOverview = {
  characterId: string;
  playerId: string;
  position?: import("./presence").MapPosition;
  sheetRevision: number;
  race: string | null;
  alignment: string | null;
  currentHp: number | null;
  maximumHp: number | null;
  armorClass: number | null;
  classes: { label: string; level: number | null; xp: number | null }[];
  conditions: string[];
  wallet: CoinBalances | null;
  openObligations: number;
  hirelings: number;
  forces: number;
  territories: { name: string; hex: string; population: number | null }[];
};
