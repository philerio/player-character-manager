import type { CoinBalances } from "./coins";

export const accountKinds = [
  "character",
  "territory",
  "settlement",
  "faction",
  "enterprise",
  "military",
  "npc",
  "escrow",
] as const;
export type AccountKind = (typeof accountKinds)[number];
export type AccountIdentity = {
  id: string;
  kind: AccountKind;
  entityId: string;
  slot: string;
  label: string;
};
export type AccountSummary = AccountIdentity & {
  onPerson?: CoinBalances;
  access?: TreasuryAccess;
  revision: number;
  balance: CoinBalances;
};

export const grantPermissions = [
  "view",
  "deposit",
  "withdraw",
  "both",
  "none",
] as const;
export type GrantPermission = (typeof grantPermissions)[number];
export type TreasuryPermission = Exclude<GrantPermission, "none"> | "owner";
export type TreasuryAccess = {
  onHold?: boolean;
  name: string;
  permission: TreasuryPermission;
  revision?: number;
  grants?: {
    characterId: string;
    name: string;
    permission: Exclude<TreasuryPermission, "owner">;
  }[];
};
export function permitsTransfer(
  permission: TreasuryPermission | undefined,
  direction: "deposit" | "withdraw",
) {
  return (
    permission === "owner" || permission === "both" || permission === direction
  );
}

export function acceptsDelivery(access: TreasuryAccess) {
  return !access.onHold && permitsTransfer(access.permission, "deposit");
}

export type PurseMatch = PaymentRecipient & { hint?: string };
export type PaymentRecipient = { id: string; name: string };
export type TransferRequest = {
  category?: string;
  sourceId: string;
  sourceRevision: number;
  destinationId: string;
  destinationName: string;
  delivery?: { feeCp: number; destinationRevision: number };
  coins: CoinBalances;
  note: string;
};
