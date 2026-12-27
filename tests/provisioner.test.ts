import { describe, it, expect } from "vitest";
import {
  basicStock,
  defaultStock,
  fallbackStock,
  pricedGoods,
  shopTypes,
  validStock,
} from "../shared/provisioner";
import { presets, services } from "../shared/settlement";
import { mounts } from "../shared/transport";
import { buysEquipment } from "../shared/resale";

describe("10.12i trade inventories", () => {
  it("accounts for every priced item without adding prepared meals or unmodeled livestock to default gear", () => {
    for (const trade of shopTypes) {
      expect(services).toContain(trade);
      expect(validStock(defaultStock(trade))).toBe(true);
    }
    const inventory = new Set(shopTypes.flatMap((type) => defaultStock(type)));
    const manual = pricedGoods.filter((item) => !inventory.has(item.id));
    expect(manual.map((e) => e.id)).toEqual(
      pricedGoods
        .filter(
          ({ category, id }) =>
            (category === "Livestock" && !Object.hasOwn(mounts, id)) ||
            ["e132", "e133", "e134", "e135", "e137", "e140", "e141"].includes(
              id,
            ),
        )
        .map((e) => e.id),
    );
    expect(validStock([...inventory, ...manual.map((e) => e.id)])).toBe(true);
    expect([...inventory]).not.toContain("e020");
  });
  it("keeps ranged gear, quivers and travel necessities together", () => {
    for (const id of [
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
      "e120",
      "e121",
      "e122",
      "e123",
      "e074",
      "e079",
      "e103",
      "e124",
      "e130",
      "e138",
      "e139",
    ]) {
      expect(shopTypes.filter((t) => defaultStock(t).includes(id))).toEqual([
        "Provisioner",
      ]);
    }
    expect(defaultStock("Thieves’ guild")).toEqual(["e129"]);
    expect(defaultStock("Temple")).toEqual(
      pricedGoods.filter((e) => e.category === "Religious").map((e) => e.id),
    );
    expect(defaultStock("Stable")).toEqual([
      ...Object.keys(mounts),
      "e136",
      ...pricedGoods
        .filter((e) => e.category === "Tack and Harness")
        .map((e) => e.id),
      "wagon",
    ]);
    expect(shopTypes.filter(buysEquipment).sort()).toEqual([
      "Armorer",
      "Provisioner",
      "Smithy",
      "Weaponsmith",
    ]);
    for (const item of [
      "e129",
      "e151",
      "e156",
      "e007",
      "e063",
      "e090",
      "e147",
      "wagon",
    ])
      expect(defaultStock("Provisioner", [])).not.toContain(item);
  });
  it("adds only missing local specialties and does not reveal restricted shops", () => {
    const local = (types: string[]) => types.map((type) => ({ type }));
    const hamlet = ["e019", "e030", "e059", "e005", "e011", "e128", "e136"];
    expect(fallbackStock(local(presets.Hamlet))).toEqual(hamlet);
    expect(
      fallbackStock([
        { type: "Smithy", characters: [] },
        { type: "Stable", thiefOnly: true },
      ]),
    ).toEqual(hamlet);
    expect(fallbackStock(local(["Smithy"]))).toEqual(["e136"]);
    expect(fallbackStock(local(["Weaponsmith", "Stable"]))).toEqual([
      "e005",
      "e011",
      "e128",
    ]);
    expect(fallbackStock(local(["Armorer", "Stable"]))).toEqual([
      "e019",
      "e030",
      "e059",
      "e128",
    ]);
    const saved = [
      { type: "Smithy", stock: [] },
      { type: "Stable", closed: true },
    ];
    expect(defaultStock("Provisioner", saved)).toEqual(basicStock);
    for (const kind of ["Village", "Town", "City", "Castle"] as const)
      expect(defaultStock("Provisioner", local(presets[kind]))).toEqual(
        basicStock,
      );
  });
});
