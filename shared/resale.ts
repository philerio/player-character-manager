import { coinValueInCopper, type CoinBalances } from "./coins";
import { catalogById, catalogGear, type GearItem } from "./gear";
import { defaultStock, type LoadSummary, type ShopType } from "./provisioner";

export type ResaleRates = { version: number; percent: number };
export type SaleItem = {
  id: string;
  name: string;
  quantity: number;
  catalogId: string;
  // Some older ration stacks still count unopened weeks.
  units: number;
};
export type ResaleList = {
  characterId: string;
  accountId: string;
  opened: boolean;
  percent: number;
  items: SaleItem[];
};
export type SaleQuote = {
  characterId: string;
  quoteId: string;
  itemId: string;
  name: string;
  quantity: number;
  available: number;
  percent: number;
  proceeds: CoinBalances;
  balance: CoinBalances;
  after: CoinBalances;
  load: LoadSummary;
};
export type SaleReceipt = {
  characterId: string;
  quoteId: string;
  itemId: string;
  name: string;
  quantity: number;
  percent: number;
  proceeds: CoinBalances;
  entry: number;
  transactionId: string;
  revision: number;
};
export type Smith = "Smithy" | "Weaponsmith" | "Armorer";
export function isSmith(type: string): type is Smith {
  return type === "Smithy" || type === "Weaponsmith" || type === "Armorer";
}
export function buysEquipment(type: string): type is Smith | "Provisioner" {
  return type === "Provisioner" || isSmith(type);
}
export function carrying(items: GearItem[], worn: boolean) {
  const byId = new Map(items.map((i) => [i.id, i]));
  return items.filter((i) => {
    if (
      i.kind === "Mount" ||
      i.location === "stored" ||
      (!worn && i.location === "equipped")
    )
      return false;
    let root = i;
    for (let depth = 0; depth < items.length; depth++) {
      if (root.location === "carried" || root.location === "equipped")
        return true;
      const parent = byId.get(root.location);
      if (!parent || parent.kind !== "Container") return false;
      root = parent;
    }
    return false;
  });
}
export function repairItems(items: GearItem[], trade: Smith) {
  const basic = defaultStock("Smithy");
  return carrying(items, true).filter((item) => {
    const entry = catalogById.get(item.catalogId ?? "");
    const kind = entry ? catalogGear(entry).kind : item.kind;
    const weapon = kind === "Weapon";
    const armor = kind === "Armor" || kind === "Helmet" || kind === "Shield";
    if (trade === "Weaponsmith") return weapon;
    if (trade === "Armorer") return armor;
    return (weapon || armor) && !!entry && basic.includes(entry.id);
  });
}
export function saleItems(
  items: GearItem[],
  type: ShopType,
  stock: string[],
): SaleItem[] {
  if (!buysEquipment(type)) return [];
  const filled = new Set(items.map((i) => i.location)),
    available = new Set(stock);
  return carrying(items, false).flatMap((i) => {
    const e = catalogById.get(i.catalogId ?? "");
    if (
      !e ||
      !available.has(e.id) ||
      !e.amount ||
      i.magic !== 0 ||
      e.category === "Livestock" ||
      filled.has(i.id)
    )
      return [];
    const defaults = catalogGear(e);
    const units = defaults.rationDays && !i.rationDays ? 1 : defaults.quantity;
    return [
      { id: i.id, name: i.name, quantity: i.quantity, catalogId: e.id, units },
    ];
  });
}
// Price the selected stack as a whole before rounding down to copper.
// A dozen arrows is one catalog purchase. Selling them singly cannot mint money.
export function resaleCopper(i: SaleItem, quantity: number, percent: number) {
  const e = catalogById.get(i.catalogId)!;
  return Math.floor(
    (quantity * e.amount * coinValueInCopper[e.coin] * percent) /
      (100 * i.units),
  );
}
export function proceedsFor(cp: number): CoinBalances {
  return {
    pp: 0,
    gp: Math.floor(cp / coinValueInCopper.gp),
    sp: Math.floor((cp % coinValueInCopper.gp) / coinValueInCopper.sp),
    cp: cp % coinValueInCopper.sp,
  };
}
