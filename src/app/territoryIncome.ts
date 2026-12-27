import type { LandCapacity } from "../../shared/capacity";
import { production, usualPlan } from "../../shared/harvest";
import type { HoldingRecord } from "../../shared/holding";
import {
  assessRent,
  netRentDelivery,
  monthlyGoodsValueSp,
} from "../../shared/rent";

export type FarmFields = LandCapacity["fields"];

export function monthlyDuesSp(taxable: number | undefined, rateSp: number) {
  return !rateSp ? 0 : taxable == null ? undefined : taxable * rateSp;
}
export function silver(sp: number | undefined) {
  return sp == null
    ? "Unknown"
    : sp.toLocaleString(undefined, { maximumFractionDigits: 3 }) + " sp";
}

// Use the same yields and assessment on the register and the older territory
// overview. The cash forecast is never increased by the value of goods.
export function projectIncome(
  fields: FarmFields | undefined,
  taxable: number | undefined,
  rateSp: number,
  tithe: boolean,
  holding?: Pick<HoldingRecord, "harvest" | "rentRoll">,
  share?: number,
) {
  const harvest = holding?.harvest;
  const crop = harvest ?? (fields && production(fields, usualPlan));
  const dues = monthlyDuesSp(taxable, rateSp);
  if (!crop || dues == null) return { dues };
  const rent = assessRent(
    crop.goods,
    taxable,
    rateSp,
    share ?? harvest?.rent?.share,
    holding?.rentRoll,
  );
  if (!rent) return { dues };
  const netSilver = rent.silverSp * (tithe ? 0.9 : 1);
  const netGoods = monthlyGoodsValueSp(netRentDelivery(rent.delivery, tithe));
  const food = crop.goods.grain + crop.goods.pastureFood - rent.food;
  return {
    dues,
    rent,
    netSilver,
    netGoods,
    production: crop.goods,
    church: tithe ? rent.silverSp - netSilver + (rent.goodsSp - netGoods) : 0,
    supported: Math.floor(
      food / (harvest ? harvest.following - harvest.next : 365),
    ),
  };
}
