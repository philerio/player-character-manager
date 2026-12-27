import { equipmentCatalog, type EquipmentItem } from "./equipment";
import type { CoinBalances, CoinType } from "./coins";

// PHB pp. 36 and 123. A vehicle is delivered to the visit, never to a
// portable gear stack or through an unlocated Wallet purchase.
export const wagonItem: EquipmentItem = {
  id: "wagon",
  category: "Transport",
  name: "Wagon",
  amount: 150,
  coin: "gp",
  encumbrance: "15,000 cn cargo · draft horse sold separately",
};
export const pricedGoods = [
  ...equipmentCatalog.filter((e) => e.amount > 0),
  wagonItem,
];
const goods = (include: (item: EquipmentItem) => boolean) =>
  pricedGoods.filter(include).map((item) => item.id);
// Bows, crossbows, slings and ammunition travel with expedition supplies.
const ranged = [
  "e015",
  "e016",
  "e017",
  "e024",
  "e025",
  "e026",
  "e027",
  "e028",
  "e029",
  "e053",
  "e054",
  "e057",
  "e058",
];
const ironwork = ["e104", "e105", "e114", "e128"];
const mounts = ["e090", "e091", "e092", "e093", "e094", "e100"];
// The full priced catalogue stays available for shop-specific overrides.
// Prepared meals and drinks use inn and tavern service menus.
export const basicStock = goods(
  ({ category, id }) =>
    category === "Clothing" ||
    category === "Herbs" ||
    ranged.includes(id) ||
    (category === "Miscellaneous" && !ironwork.includes(id) && id !== "e129") ||
    id === "e138" ||
    id === "e139",
);
const priced = new Set(pricedGoods.map((e) => e.id));
// Stable PHB catalogue IDs. The general smith sells light armor through
// chain mail, shields, basic weapons and everyday ironwork.
const stockByTrade = {
  Provisioner: basicStock,
  Stable: goods(
    ({ id, category }) =>
      mounts.includes(id) ||
      id === "e136" ||
      category === "Tack and Harness" ||
      id === wagonItem.id,
  ),
  Smithy: [
    "e002",
    "e004",
    "e005",
    "e006",
    "e008",
    "e009",
    "e010",
    "e011",
    "e012",
    "e014",
    "e018",
    "e019",
    "e030",
    "e043",
    "e046",
    "e059",
    "e064",
    ...ironwork,
  ],
  Armorer: goods(({ category }) => category === "Armor"),
  Weaponsmith: goods(
    ({ category, id }) => category === "Arms" && !ranged.includes(id),
  ),
  Temple: goods(({ category }) => category === "Religious"),
  "Thieves’ guild": ["e129"],
};
export type ShopType = keyof typeof stockByTrade;
export const shopTypes = Object.keys(stockByTrade) as ShopType[];
export function sellsEquipment(type: string): type is ShopType {
  return Object.hasOwn(stockByTrade, type);
}
type LocalTrade = {
  type: string;
  characters?: readonly string[];
  thiefOnly?: boolean;
};

// Use the public directory. Private listings must never be detectable through
// another shop. A closed shop or a deliberate stock edit still counts.
export function fallbackStock(entries: readonly LocalTrade[]) {
  const publicTrades = new Set(
    entries
      .filter((entry) => entry.characters === undefined && !entry.thiefOnly)
      .map((entry) => entry.type),
  );
  const items: string[] = [];
  if (!publicTrades.has("Smithy")) {
    if (!publicTrades.has("Weaponsmith")) items.push("e019", "e030", "e059");
    if (!publicTrades.has("Armorer")) items.push("e005", "e011");
    items.push("e128");
  }
  if (!publicTrades.has("Stable")) items.push("e136");
  return items;
}
export function defaultStock(type: ShopType, entries?: readonly LocalTrade[]) {
  if (type === "Provisioner" && entries)
    return [...basicStock, ...fallbackStock(entries)];
  return stockByTrade[type];
}
export function validStock(ids: unknown): ids is string[] {
  return (
    Array.isArray(ids) &&
    ids.length <= priced.size &&
    new Set(ids).size === ids.length &&
    ids.every((id) => priced.has(id))
  );
}
export type ShopVisit = {
  characterId: string;
  hexId: string;
  visit: number;
  key: string;
  serviceId: string;
};
export type Shop = {
  characterId: string;
  name: string;
  stock: EquipmentItem[];
  accountId: string;
  balance: CoinBalances;
  opened: boolean;
};
export type CartLine = { itemId: string; quantity: number };
export type Selection = ShopVisit & {
  additional?: CartLine[];
  equip?: string[];
  itemId: string;
  quantity: number;
  accountId: string;
};
export type Checkout = Selection & { quoteId: string };
export type LoadSummary = {
  armorClass?: number;
  weight: number;
  pending: boolean;
  movement: string;
  overloaded: boolean;
};
export type Quote = {
  characterId: string;
  quoteId: string;
  itemId: string;
  quantity: number;
  amount: number;
  coin: CoinType;
  balance: CoinBalances;
  remaining: CoinBalances;
  before: LoadSummary;
  after: LoadSummary;
  delivery: string;
  stored: boolean;
};
export type Purchase = {
  characterId: string;
  quoteId: string;
  entry: number;
  transactionId: string;
};
