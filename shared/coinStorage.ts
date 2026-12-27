import type { CoinBalances } from "./coins";
export type CoinStorage = {
  characterId: string;
  accountId: string;
  revision: number;
  balance: CoinBalances;
  locations: { location: string; balance: CoinBalances }[];
  deposits?: { location: string; account: string; balance: CoinBalances }[];
};
export type CoinMove = Pick<
  CoinStorage,
  "characterId" | "accountId" | "revision"
> &
  import("./provisioner").ShopVisit & {
    location: string;
    direction: "store" | "retrieve";
    coins: CoinBalances;
  };
export const locationSlot = (location: string) =>
  "storage:" + location.trim().normalize("NFC").toLowerCase();
