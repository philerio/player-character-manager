import { describe, it, expect } from "vitest";
import {
  catalogGear,
  catalogById,
  afterGear,
  gearEvent,
  validateHoldings,
  type GearBook,
  type GearItem,
} from "../shared/gear";
import { equipmentCatalog } from "../shared/equipment";
import { equippedStats } from "../shared/defense";
import { movement } from "../shared/movement";
import { proficiencies, weaponProfile } from "../shared/weaponProfiles";
import { weapons, sheetWeapons } from "../shared/weaponCard";
import type { Career } from "../shared/characterSheet";

function row(
  id: string,
  catalogId: string,
  location?: string,
  changes: Partial<GearItem> = {},
): GearItem {
  return {
    id,
    ...catalogGear(catalogById.get(catalogId)!),
    ...(location ? { location } : {}),
    ...changes,
  };
}
function book(
  items: GearItem[],
  purse: number | null = 0,
  carried: number | null = null,
): GearBook {
  validateHoldings(items);
  return { characterId: "hero", items, purse, carried, revision: 0 };
}
function career(label: string, level: number): Career {
  return { label, level, slot: 1, kind: "single", xp: null };
}
describe("04.8 inventory", () => {
  it("binds all stable catalog ids and the agreed plate barding price", () => {
    expect(catalogById.size).toBe(equipmentCatalog.length);
    expect(catalogById.get("e144")).toMatchObject({
      name: "Barding, plate",
      coin: "gp",
      amount: 500,
    });
    for (const e of equipmentCatalog) {
      const item = catalogGear(e);
      book([{ ...item, id: "x" }]);
      if (item.kind === "Weapon" && e.id !== "e045")
        expect(
          sheetWeapons(item.weapon).matched.length,
          e.name,
        ).toBeGreaterThan(0);
    }
  });
  it("unpacks ammunition once and keeps the original receipt while consuming", () => {
    const ammo = {
      id: "ammo",
      ...catalogGear(catalogById.get("e054")!, 2),
      purchase: { entry: 12, price: 4, coin: "gp", quantity: 2 },
    };
    const before = book([ammo]);
    expect(movement(before, 0).personal.known).toBe(80);
    const used = afterGear(
      before,
      gearEvent(before, { kind: "use", id: "ammo", quantity: 1 }, "never"),
    );
    expect(used.items[0]).toMatchObject({
      quantity: 39,
      weight: 2,
      purchase: ammo.purchase,
    });
    expect(movement(used, 0).personal.known).toBe(78);
    expect(used.revision).toBe(1);
    expect(before.items[0].quantity).toBe(40);
  });
  it("moves nested contents once between pack, storage and mount, refusing broken graphs", () => {
    const pack = row("pack", "e103"),
      bag = row("bag", "e125", "pack"),
      rope = row("rope", "e124", "bag"),
      horse = row("horse", "e091");
    const baggage = [bag, rope, horse];
    const walk = movement(book([pack, ...baggage], 30), 0);
    expect(walk.personal.known).toBe(145);
    expect(
      movement(book([{ ...pack, location: "stored" }, ...baggage], 30), 0)
        .personal.known,
    ).toBe(30);
    const riding = movement(
      book([{ ...pack, location: "horse" }, ...baggage], 30),
      0,
    );
    expect(riding.personal.known).toBe(30);
    expect(riding.mounts[0]).toMatchObject({ known: 115, speed: 15 });
    expect(() => book([{ ...pack, location: "bag" }, ...baggage])).toThrow(
      /itself/,
    );
    expect(() => book([{ ...pack, quantity: 2 }, ...baggage])).toThrow(
      /contents/,
    );
    expect(() => book([rope])).toThrow(/contents/);
    expect(() => book([pack, { ...bag, location: "rope" }, rope])).toThrow(
      /contents/,
    );
    const b = book([pack, ...baggage]);
    expect(() =>
      afterGear(b, gearEvent(b, { kind: "remove", id: "pack" }, "x")),
    ).toThrow(/contents/);
  });
  it("holds unresolved cargo off the rider and halves a heavy warhorse's movement", () => {
    const horse = row("horse", "e091");
    const load = (weight: number | null) =>
      movement(book([horse, row("chest", "e110", "horse", { weight })]), 0);
    expect(load(null).speed).toBe(12);
    expect(load(null).mounts[0].speed).toBeUndefined();
    expect(load(5000).mounts[0].speed).toBe(15);
    expect(load(5001).mounts[0].speed).toBe(7.5);
    expect(load(7501).mounts[0].speed).toBe(0);
  });
  it("ignores unlisted weight and riding tack, while counting the bags, cargo and explicit weights", () => {
    const horse = row("horse", "e093");
    const items = [
      horse,
      row("bridle", "e145", "horse", { weight: 40 }),
      row("saddle", "e147", "horse", { weight: 500 }),
      row("harness", "e146", "horse"),
      row("bags", "e148", "horse"),
      row("food", "e138", "bags"),
      row("grain", "e136", "horse"),
      row("beads", "e151", "carried"),
      row("symbol", "e153", "carried", { weight: 25 }),
    ];
    const load = movement(book(items), 0);
    expect(load.mounts[0]).toMatchObject({ known: 225, missing: [] });
    expect(load.personal).toMatchObject({ known: 25, missing: [] });
    expect(
      movement(book([horse, row("bare", "e147", "horse")]), 0).mounts[0],
    ).toMatchObject({ known: 0, missing: [] });
  });
  it("uses plate mail on the sheet and counts a small helmet only when packed or worn alone", () => {
    const plate = row("mail", "e007", "equipped");
    const helm = row("helmet", "e004", "equipped");
    const worn = [plate, helm];
    const stats = (items: GearItem[]) =>
      equippedStats({ dexterity: 14, armorClass: 10 }, [], 0, items, [
        career("Fighter", 9),
      ]).fields.armorClass;
    expect(stats(worn)).toBe(3);
    expect(stats([plate])).toBe(3);
    expect(stats([helm])).toBe(10);
    expect(movement(book(worn), 0).personal.known).toBe(450);
    expect(
      movement(book([plate, { ...helm, location: "carried" }]), 0).personal
        .known,
    ).toBe(495);
    expect(movement(book([helm]), 0).personal.known).toBe(45);
  });
  it("keeps unknown, zero and case-dependent weights distinct", () => {
    const water = row("water", "e127");
    const cloak = row("cloak", "e074");
    expect(movement(book([water, cloak], 20), 0)).toMatchObject({
      personal: { known: 70, missing: [water.name] },
      speed: undefined,
    });
    expect(
      movement(
        book(
          [
            { ...water, weight: 0 },
            { ...cloak, location: "equipped" },
          ],
          20,
        ),
        0,
      ).personal.known,
    ).toBe(20);
    expect(
      movement(
        book([row("lance", "e045", "equipped", { weapon: "Heavy lance" })]),
        0,
      ).personal.known,
    ).toBe(150);
    expect(movement(book([row("sp", "e059")]), 0).speed).toBeUndefined();
  });
  it("uses physical coins and applies Strength at every band, including the maximum", () => {
    const speeds = [350, 351, 700, 701, 1050, 1051, 1500, 1501].map(
      (n) => movement(book([], n), 0).speed,
    );
    expect(speeds).toEqual([12, 9, 9, 6, 6, 3, 3, 0]);
    expect(movement(book([], 1350), 1000).speed).toBe(12);
    expect(movement(book([], 500), -350).speed).toBe(6);
    expect(movement(book([], 3000, 100), 0).speed).toBe(0);
    expect(movement(book([], 80, 100), 0).speed).toBe(12);
    expect(movement(book([], null), 0).speed).toBeUndefined();
    expect(movement(book([], null, 0), 0).speed).toBeUndefined();
    expect(movement(book([]), undefined).speed).toBeUndefined();
    expect(movement(book([]), 0, [career("Monk", 17)]).speed).toBe(32);
  });
  it("uses the slowest limit, reduces only worn magic armor weight and keeps shield weight", () => {
    const mail = row("armor", "e007", "equipped");
    const shield = row("shield", "e010", "equipped");
    expect(movement(book([mail]), 1000)).toMatchObject({ speed: 6, gearAC: 3 });
    const magic = { ...mail, magic: 1 };
    expect(movement(book([magic]), 1000)).toMatchObject({
      speed: 9,
      gearAC: 2,
      personal: { known: 225 },
    });
    expect(
      movement(book([{ ...magic, location: "carried" }]), 1000),
    ).toMatchObject({ speed: 12, personal: { known: 450 } });
    expect(movement(book([magic, shield]), 1000).speed).toBe(6);
    expect(
      movement(book([magic, { ...shield, magic: 1 }]), 1000),
    ).toMatchObject({ personal: { known: 325 }, gearAC: 0, speed: 9 });
    expect(
      movement(book([magic, row("gear", "e103", "carried", { bulk: 3 })]), 1000)
        .speed,
    ).toBe(3);
    expect(() => book([mail, row("another", "e005", "equipped")])).toThrow(
      /Unequip/,
    );
  });
  it("requires a separate helmet and handles aimed head blows, carried helmets and great helm limits", () => {
    const armor = row("armor", "e002", "equipped");
    const bare = { ...armor, includedHelmet: false };
    const regular = row("helmet", "e004", "equipped");
    const great = row("great", "e003", "equipped");
    const gear = (...items: GearItem[]) => movement(book(items), 0);
    expect(gear(armor)).toMatchObject({
      personal: { known: 300 },
      head: { kind: "uncovered", ac: 10 },
      gearAC: 5,
    });
    expect(gear(bare)).toMatchObject({
      head: { kind: "uncovered", ac: 10, ordinary: 1, intelligent: 3 },
      gearAC: 5,
    });
    expect(gear(bare, regular)).toMatchObject({
      personal: { known: 300 },
      head: { kind: "ordinary" },
    });
    expect(gear(regular)).toMatchObject({
      personal: { known: 45 },
      head: { kind: "ordinary" },
    });
    expect(gear(bare, { ...regular, location: "carried" })).toMatchObject({
      personal: { known: 345 },
      head: { kind: "uncovered" },
    });
    expect(gear(armor, great)).toMatchObject({
      personal: { known: 400 },
      head: { kind: "great", ac: 1, vision: 60 },
      gearAC: 5,
    });
    for (const ac of [-4, 0, 1, 3]) {
      const load = movement(book([armor, great]), 0, [], ac);
      expect(load.personal.known).toBe(400);
      expect(load.head).toEqual(
        ac < 1
          ? { kind: "great", vision: 60 }
          : { kind: "great", vision: 60, ac: 1 },
      );
      expect(movement(book([bare]), 0, [], ac).head).toMatchObject({
        kind: "uncovered",
        ac: 10,
      });
    }
    expect(() => gear(armor, great, regular)).toThrow(/helmet/);
  });
  it("looks up all 59 combat rows and grants class slots only at the printed intervals", () => {
    for (const w of weapons)
      expect(weaponProfile(w.name), w.name).toBeDefined();
    expect(weaponProfile("Heavy crossbow")).toMatchObject({
      small: "2–5",
      large: "2–7",
      details: expect.stringContaining("8 / 16 / 24"),
    });
    expect(weaponProfile("Heavy lance")?.details).toContain("Speed factor 8");
    expect(
      proficiencies([
        career("Cleric", 4),
        career("Cleric", 5),
        career("Fighter", 7),
        career("Magic-User", 7),
      ]).map((t) => [t.slots, t.penalty]),
    ).toEqual([
      [2, -3],
      [3, -3],
      [6, -2],
      [2, -5],
    ]);
  });
});
