import type { CoinBalances } from "./coins";
import type { ProjectKind } from "./land";

export type ControlPlan = {
  event?: { thread: string; revision: number; terms: string };
  mode?: "raid" | "transfer" | "place";
  cells?: string[];
  target?: string;
  destroy?: string[];
  take?: Partial<CoinBalances>;
  remove?: Partial<CoinBalances>;
  reason?: string;
  message?: string;
  kind?: ProjectKind;
};
export type ControlRequest = { territoryId: string; plan: ControlPlan };
export type DamageItem = {
  id: string;
  cell: string;
  title: string;
  unfinished: boolean;
  workers: number;
  soldiers: number;
};
export type ControlEffect = {
  summary: string;
  before: string;
  after: string;
  cells: string[];
  destroyed: string[];
  cancelled: string[];
  workers: number;
  soldiers: number;
  residents: number;
  support?: [number, number];
  take: CoinBalances;
  remove: CoinBalances;
  left: CoinBalances;
  reason: string;
  message?: string;
  recipient?: string;
};
export type ControlPreview = {
  stamp: string;
  players: { id: string; name: string }[];
  items: DamageItem[];
  history: (ControlEffect & { at: number; dm: string })[];
  effect?: ControlEffect;
};
