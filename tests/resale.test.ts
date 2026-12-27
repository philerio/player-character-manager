import { expect, it } from "vitest";
import { catalogGear, catalogById, type GearItem } from "../shared/gear";
import { defaultStock, type ShopType } from "../shared/provisioner";
import {
  carrying,
  repairItems,
  proceedsFor,
  resaleCopper,
  saleItems,
} from "../shared/resale";
function item(id: string, props: Partial<GearItem> = {}): GearItem {
  return { id, ...catalogGear(catalogById.get(id)!), ...props };
}
const list = (
  items: GearItem[],
  trade: ShopType = "Provisioner",
  stock = defaultStock(trade),
) => saleItems(items, trade, stock);

it("only trades ordinary catalogue gear at a matching open line of business", () => {
  const gear = [
    item("e030"),
    item("e007"),
    item("e063"),
    item("e124"),
    item("e090", { location: "carried" }),
    item("e030", { id: "magic", magic: 1 }),
    item("e030", { id: "custom", catalogId: undefined }),
    item("e030", { id: "curse", magic: -1 }),
  ];
  const ids = (shop: ShopType) => list(gear, shop).map((i) => i.id);
  expect(ids("Smithy")).toEqual(["e030"]);
  expect(ids("Armorer")).toEqual(["e007"]);
  expect(ids("Weaponsmith")).toEqual(["e030", "e063"]);
  expect(ids("Provisioner")).toEqual(["e124"]);
  expect(list(gear, "Stable", ["e030"])).toEqual([]);
  expect(list(gear, "Smithy", ["e124"]).map((i) => i.id)).toEqual(["e124"]);
  expect(list(gear, "Provisioner", [])).toEqual([]);
});
it("keeps stored items, full bags, and equipped equipment safe while allowing carried contents", () => {
  const gear = [
    item("e103", { id: "pack", location: "equipped" }),
    item("e103", { id: "bag", location: "pack" }),
    item("e030", { location: "bag" }),
    item("e007", { location: "equipped" }),
    item("e103", { id: "chest", location: "stored" }),
    item("e124", { location: "chest" }),
  ];
  expect(list(gear, "Smithy").map((i) => i.id)).toEqual(["e030"]);
  expect(carrying(gear, true).map((i) => i.id)).toEqual([
    "pack",
    "bag",
    "e030",
    "e007",
  ]);
  expect(list([item("e103")])).toHaveLength(1);
});
it("offers carried repairs according to the smith’s trade, including worn gear", () => {
  const gear = [
    item("e138"),
    item("e030"),
    item("e016"),
    item("e005"),
    item("e007", { location: "equipped" }),
    item("e003"),
    item("e011"),
    item("e063"),
    item("e128"),
    item("e019", { location: "stored" }),
    item("e030", { id: "special", catalogId: undefined }),
  ];
  const ids = (type: Parameters<typeof repairItems>[1]) =>
    repairItems(gear, type).map((i) => i.id);
  expect(ids("Weaponsmith")).toEqual(["e030", "e063", "special"]);
  expect(ids("Armorer")).toEqual(["e005", "e007", "e003", "e011"]);
  expect(ids("Smithy")).toEqual(["e030", "e005", "e011"]);
});

it("rounds down once per sale and values open packets by remaining uses", () => {
  const [arrows, days, week] = list([
    item("e016"),
    item("e138"),
    item("e138", { id: "old", rationDays: undefined, quantity: 1 }),
  ]);
  expect(resaleCopper(arrows, 1, 50)).toBe(8);
  expect(resaleCopper(arrows, 12, 50)).toBe(100);
  expect(resaleCopper(days, 1, 50)).toBe(71);
  expect(resaleCopper(days, 7, 50)).toBe(500);
  expect(resaleCopper(week, 1, 50)).toBe(500);
  expect(resaleCopper(week, 1, 0)).toBe(0);
  expect(proceedsFor(571)).toEqual({ pp: 0, gp: 2, sp: 17, cp: 1 });
});
