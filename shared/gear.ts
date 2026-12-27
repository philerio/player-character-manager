import { equipmentCatalog, type EquipmentItem } from "./equipment.ts";
import { objectKeys } from "./characterSheet.ts";

export const gearKinds = [
  "Gear",
  "Weapon",
  "Armor",
  "Helmet",
  "Shield",
  "Container",
  "Mount",
  "Ammunition",
  "Supplies",
  "Valuable",
] as const;
export type GearKind = (typeof gearKinds)[number];
export type GearInput = {
  name: string;
  catalogId?: string;
  kind: GearKind;
  quantity: number;
  // Ration stacks count days. Older stacks without this flag count weeks.
  rationDays?: true;
  // "carried", "equipped", "stored", or the ID of a container or mount.
  location: string;
  weight: number | null;
  bulk: 0 | 1 | 2 | 3;
  magic: number;
  notes: string;
  weapon?: string;
  armorRate?: 6 | 9 | 12;
  // Legacy inventory metadata only. Head protection always requires a worn helmet.
  includedHelmet?: boolean;
};
export type GearItem = GearInput & {
  id: string;
  purchase?: { entry: number; price: number; coin: string; quantity: number };
};
export type GearBook = {
  characterId: string;
  revision: number;
  items: GearItem[];
  purse: number | null;
  carried: number | null;
};
export type GearChange =
  | { kind: "add"; item: GearInput }
  | { kind: "edit"; id: string; item: GearInput }
  | { kind: "use"; id: string; quantity: number }
  | { kind: "remove"; id: string }
  | { kind: "coins"; carried: number | null };
export type GearEvent = {
  kind: GearChange["kind"] | "purchase";
  id: string;
  state: GearItem | number | null;
};
export const catalogById = new Map(equipmentCatalog.map((e) => [e.id, e]));
export const rationCode = (id?: string) => id === "e139" || id === "e138";
// Resolve nested containers only to a carried stack or the selected mount.
export function grainSource(
  stack: GearItem,
  items: GearItem[],
  mount?: string,
) {
  if (stack.catalogId !== "e136" || stack.kind !== "Supplies") return;
  let item = stack;
  for (let depth = 0; depth < items.length; depth++) {
    if (item.location === "carried" || item.location === "equipped")
      return "gear";
    if (mount && item.location === mount) return "pack";
    const parent = items.find((i) => i.id === item.location);
    if (!parent || parent.kind !== "Container") return;
    item = parent;
  }
}
export function grainDays(items: GearItem[], mount?: string) {
  return items.reduce(
    (n, i) => n + (grainSource(i, items, mount) ? i.quantity : 0),
    0,
  );
}
export function unpackRations<T extends GearInput>(item: T): T {
  if (!rationCode(item.catalogId) || item.rationDays) return item;
  return {
    ...item,
    rationDays: true,
    quantity: item.quantity * 7,
    name: item.name.replace(/\(1 week\)$/, "(daily)"),
  };
}

// Follow nested packs to their root. A parked horse, a wagon and stored gear
// are never personal provisions, even if their owner is nearby.
export function carriedRations(items: GearItem[]) {
  const byId = new Map(items.map((i) => [i.id, i]));
  return items
    .filter((item) => {
      if (!rationCode(item.catalogId)) return false;
      let root = item;
      for (let n = 0; n < items.length; n++) {
        if (root.location === "carried" || root.location === "equipped")
          return true;
        const parent = byId.get(root.location);
        if (!parent || parent.kind !== "Container") return false;
        root = parent;
      }
      return false;
    })
    .sort(
      (a, b) => Number(a.catalogId === "e138") - Number(b.catalogId === "e138"),
    )
    .map(unpackRations);
}
export const armorInfo: Record<string, [ac: number, rate: number]> = {
  e001: [4, 9],
  e002: [5, 9],
  e005: [8, 12],
  e006: [8, 9],
  e007: [3, 6],
  e008: [7, 9],
  e009: [6, 6],
  e013: [4, 6],
  e014: [7, 9],
};
export function personallyHeld(item: GearItem, items: GearItem[]) {
  for (let i = 0; i < items.length; i++) {
    if (item.location === "equipped" || item.location === "carried")
      return true;
    const parent = items.find((g) => g.id === item.location);
    if (parent?.kind !== "Container") return false;
    item = parent;
  }
  return false;
}
export function canEquip(kind: GearKind) {
  return (
    kind === "Weapon" ||
    kind === "Armor" ||
    kind === "Helmet" ||
    kind === "Shield"
  );
}
export function wornGear(items: GearItem[]) {
  const inSlot = (kind: GearKind) =>
    items.find((i) => i.kind === kind && i.location === "equipped");
  const armor = inSlot("Armor"),
    shield = inSlot("Shield"),
    helmet = inSlot("Helmet");
  const profile = armor?.catalogId ? armorInfo[armor.catalogId] : undefined;
  const armorAC = profile ? profile[0] - armor!.magic : armor ? undefined : 10;
  const gearAC =
    armorAC == null ? undefined : armorAC - (shield ? 1 + shield.magic : 0);
  return { armor, shield, helmet, profile, gearAC };
}
const ammo = ["e015", "e016", "e017", "e053", "e054", "e058"];
const packs = [
  "e103",
  "e104",
  "e105",
  "e108",
  "e109",
  "e110",
  "e111",
  "e118",
  "e119",
  "e120",
  "e121",
  "e122",
  "e123",
  "e125",
  "e126",
  "e148",
  "e149",
];
const mounts = ["e086", "e090", "e091", "e092", "e093", "e094", "e095", "e100"];
function kindOf({ id, category }: EquipmentItem): GearKind {
  if (Object.hasOwn(armorInfo, id)) return "Armor";
  if (id === "e003" || id === "e004") return "Helmet";
  if (["e010", "e011", "e012"].includes(id)) return "Shield";
  if (ammo.includes(id)) return "Ammunition";
  if (category === "Arms") return "Weapon";
  if (mounts.includes(id)) return "Mount";
  if (packs.includes(id)) return "Container";
  if (
    ["Provisions", "Herbs"].includes(category) ||
    ["e106", "e107", "e116", "e131"].includes(id)
  )
    return "Supplies";
  return "Gear";
}
// Unpack consumable ammunition. The receipt retains the number of packages.
const loose: Record<string, [number, string]> = {
  e016: [12, "Arrow, normal"],
  e054: [20, "Quarrel (bolt), heavy"],
  e058: [20, "Sling bullet"],
};
export function catalogGear(e: EquipmentItem, quantity = 1): GearInput {
  const kind = kindOf(e);
  const match = /^(\d+) coin$/.exec(e.encumbrance);
  const [count, name] = loose[e.id] ?? [1, e.name];
  return unpackRations<GearInput>({
    catalogId: e.id,
    name,
    kind,
    quantity: quantity * count,
    location:
      e.category === "Livestock" || e.category === "Tack and Harness"
        ? "stored"
        : "carried",
    weight: match ? Number(match[1]) / count : null,
    magic: 0,
    bulk: e.id === "e010" ? 2 : 0,
    notes: "",
    ...(kind === "Weapon" && e.id !== "e045"
      ? {
          weapon:
            e.id === "e019"
              ? "Hand axe"
              : e.id === "e057"
                ? "Sling"
                : e.name.replace(" and scabbard", ""),
        }
      : {}),
  });
}
function whole(n: number, max: number, low = 0) {
  if (!Number.isSafeInteger(n) || n < low || n > max)
    throw Error("Use a whole number from " + low + " to " + max + ".");
}
function text(value: string, max: number) {
  if (typeof value !== "string" || value.length > max)
    throw Error("Use up to " + max + " characters.");
}
export function validateGear(input: GearInput) {
  objectKeys(input, [
    "name",
    "catalogId",
    "kind",
    "quantity",
    "rationDays",
    "location",
    "weight",
    "bulk",
    "magic",
    "notes",
    "weapon",
    "armorRate",
    "includedHelmet",
  ]);
  if (
    input.includedHelmet !== undefined &&
    (input.kind !== "Armor" || typeof input.includedHelmet !== "boolean")
  )
    throw Error("Only a suit of armor can include a helmet.");
  if (
    input.armorRate !== undefined &&
    (input.kind !== "Armor" ||
      input.catalogId ||
      ![6, 9, 12].includes(input.armorRate))
  )
    throw Error("Check the custom armor movement rate.");
  text(input.name, 100);
  text(input.notes, 400);
  text(input.location, 80);
  if (!input.name.trim() || !input.location || !gearKinds.includes(input.kind))
    throw Error("Enter an item name, type and location.");
  if (input.weapon !== undefined) {
    text(input.weapon, 80);
    if (input.kind !== "Weapon")
      throw Error("Only weapons can have a weapon type.");
  }
  if (input.catalogId !== undefined) {
    const e = catalogById.get(input.catalogId);
    if (!e || kindOf(e) !== input.kind)
      throw Error("Check the catalog item and type.");
  }
  if (
    input.rationDays !== undefined &&
    (!rationCode(input.catalogId) || input.rationDays !== true)
  )
    throw Error("Check the ration units.");
  whole(input.quantity, input.rationDays ? 13999860 : 1999980, 1);
  if (input.weight !== null) whole(input.weight, 1000000);
  whole(input.magic, 10, -10);
  whole(input.bulk, 3);
  if (
    input.location === "equipped" &&
    input.quantity !== 1 &&
    (["Armor", "Shield", "Helmet", "Container"].includes(input.kind) ||
      catalogById.get(input.catalogId ?? "")?.category === "Clothing")
  )
    throw Error("Equip one at a time.");
  if (input.kind === "Mount" && input.location !== "stored")
    throw Error("Track a mount separately from personal gear.");
}
function outfitSlot(code?: string) {
  if (!code) return;
  if (catalogById.get(code)?.category !== "Clothing") return;
  if (["e069", "e070", "e071", "e072"].includes(code)) return "pair of boots";
  if (["e068", "e075", "e076"].includes(code)) return "belt";
  if (["e073", "e077"].includes(code)) return "hat";
  return code === "e074" ? "cloak" : "robe";
}
export function validateHoldings(items: GearItem[]) {
  const all = new Map(items.map((i) => [i.id, i]));
  if (all.size !== items.length) throw Error("Duplicate item.");
  const worn = new Set<string>();
  for (const item of items) {
    if (
      !item.id ||
      typeof item.id !== "string" ||
      item.id.length > 80 ||
      ["coins", "stored", "carried", "equipped"].includes(item.id)
    )
      throw Error("Invalid item ID.");
    const { id, purchase, ...input } = item;
    validateGear(input);
    if (purchase !== undefined) {
      objectKeys(purchase, ["entry", "price", "coin", "quantity"]);
      whole(purchase.entry, Number.MAX_SAFE_INTEGER, 1);
      whole(purchase.quantity, 99999, 1);
      whole(purchase.price, Number.MAX_SAFE_INTEGER, 1);
      if (!input.catalogId || !["gp", "sp", "cp", "pp"].includes(purchase.coin))
        throw Error("Invalid purchase.");
    }
    if (item.location === "equipped") {
      const slot = ["Armor", "Shield", "Helmet"].includes(item.kind)
        ? item.kind
        : outfitSlot(item.catalogId);
      if (slot && worn.has(slot))
        throw Error("Unequip the other " + slot.toLowerCase() + " first.");
      if (slot) worn.add(slot);
    }
    let parent = item.location;
    const visited = new Set([id]);
    while (!["carried", "stored", "equipped"].includes(parent)) {
      if (visited.has(parent))
        throw Error("A container cannot hold itself, even indirectly.");
      const next = all.get(parent);
      if (
        !next ||
        !["Container", "Mount"].includes(next.kind) ||
        next.quantity !== 1
      )
        throw Error(
          "Move the contents out first or choose a single container or mount.",
        );
      visited.add(parent);
      parent = next.location;
    }
  }
}
export function afterGear(book: GearBook, event: GearEvent): GearBook {
  const next = { ...book, revision: book.revision + 1 };
  if (event.kind === "coins") {
    if (event.state !== null)
      whole(event.state as number, Number.MAX_SAFE_INTEGER);
    next.carried = event.state as number | null;
  } else {
    const item = event.state as GearItem | null;
    next.items = book.items.filter((i) => i.id !== event.id);
    if (item) next.items.push(item);
    validateHoldings(next.items);
  }
  return next;
}
export function gearEvent(
  book: GearBook,
  change: GearChange,
  id: string,
): GearEvent {
  const { kind } = change;
  if (kind === "coins") {
    objectKeys(change, ["kind", "carried"]);
    if (change.carried !== null) whole(change.carried, book.purse ?? 0);
    return { kind, id: "coins", state: change.carried };
  }
  if (kind === "add") {
    objectKeys(change, ["kind", "item"]);
    validateGear(change.item);
    return { kind, id, state: { ...change.item, id } };
  }
  const old = book.items.find((i) => i.id === change.id);
  if (!old) throw Error("This item is no longer in the inventory.");
  if (kind === "edit") {
    objectKeys(change, ["kind", "item", "id"]);
    validateGear(change.item);
    if (
      old.catalogId !== change.item.catalogId ||
      (old.rationDays !== change.item.rationDays &&
        !(change.item.rationDays && change.item.quantity === old.quantity * 7))
    )
      throw Error("Keep the original catalog item.");
    return {
      kind,
      id: old.id,
      state: {
        ...change.item,
        id: old.id,
        ...(old.purchase ? { purchase: old.purchase } : {}),
      },
    };
  }
  if (kind === "use") {
    objectKeys(change, ["kind", "quantity", "id"]);
    whole(change.quantity, old.quantity, 1);
    return {
      kind,
      id: old.id,
      state:
        change.quantity === old.quantity
          ? null
          : { ...old, quantity: old.quantity - change.quantity },
    };
  }
  if (kind !== "remove") throw Error("Unknown inventory operation.");
  objectKeys(change, ["kind", "id"]);
  return { kind, id: old.id, state: null };
}
