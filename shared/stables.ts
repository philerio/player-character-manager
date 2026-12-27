import type { ShopVisit } from "./provisioner";

export type StableMenu = {
  day: string;
  daily: number;
  balance: number;
  quoteId: string;
  mounts: { id: string; name: string; pack: number; active: boolean }[];
};
export type Booking = ShopVisit & {
  mount: string;
  quoteId: string;
  days: number;
  commandId: string;
};
export function extraFees(paidThrough: string, day: string, daily: number) {
  // Calendar dates prevent daylight-saving changes from creating partial days.
  return (
    Math.max(0, (Date.parse(day) - Date.parse(paidThrough)) / 86400000) * daily
  );
}
