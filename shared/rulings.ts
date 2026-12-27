import type { CoinBalances } from "./coins";
export type RulingState = "needs" | "waiting" | "resolved";
export type RulingFee = {
  coins: CoinBalances;
  destination: string | null;
  payee: string;
};
export type SheetEffect = { hp: number; xp: number; slot: number };
export type EffectPreview = {
  sheetRevision: number;
  progressRevision: number;
  summary: string;
};
export type Recipient = {
  characterId: string;
  playerId: string;
  outcome: string;
  fee: RulingFee | null;
  effect?: SheetEffect;
  preview?: EffectPreview;
  billStatus?: string | null;
};
export type RulingForm = Recipient & {
  id: string;
  revision: number;
  answerId: number | null;
  title: string;
  situation: string;
  location: string;
  notes: string;
  others?: Recipient[];
};
export type Ruling = RulingForm & {
  state: RulingState;
  response: string | null;
  billStatus: string | null;
};
export type QueuePage = {
  items: Ruling[];
  counts: Record<RulingState, number>;
  more: boolean;
};
export const rulingLimit = 12;
export function publishedText(
  outcome: string,
  fee: RulingFee | null,
  preview?: EffectPreview,
) {
  const text = outcome.trim() + (preview ? "\n\n" + preview.summary : "");
  if (!fee) return text;
  const amount = Object.entries(fee.coins)
    .filter(([, v]) => v > 0)
    .map(([k, n]) => n.toLocaleString("en-US") + " " + k)
    .join(", ");
  return (
    text +
    "\n\nPayment due · " +
    amount +
    (fee.destination ? " to " + fee.payee : ". These coins leave play") +
    ". Choose Pay to review and confirm."
  );
}
