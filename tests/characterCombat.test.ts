import { describe, expect, it } from "vitest";
import { abilityModifiers } from "../shared/abilityModifiers";
import {
  attackTarget,
  characterCombat,
  targetClasses,
} from "../shared/characterCombat";
import { assessCharacter } from "../shared/characterRules";
import { planClasses, type SheetFields } from "../shared/characterSheet";
import {
  armorTypes,
  sheetWeapons,
  weapons,
  weaponAttack,
} from "../shared/weaponCard";

const combat = (
  labels: string,
  levels: number[] = [],
  fields: SheetFields = {},
  sequential = false,
) => {
  const classes = planClasses({
    sequential,
    classes: labels
      .split("/")
      .map((label, i) => ({ label, level: levels[i] ?? 1 })),
  });
  return characterCombat(assessCharacter(fields, classes), fields.constitution);
};
describe("04.7 attack and saving throw matrices", () => {
  it.each(["Fighter", "Paladin", "Ranger"])(
    "uses the campaign progression for %s and stops at level 17",
    (label) => {
      for (let level = 1; level <= 22; level++) {
        const { attack, saves } = combat(label, [level]);
        expect(attack?.baseThac0).toBe(Math.max(4, 21 - level));
        expect(attack?.thac0).toBe(Math.max(4, 21 - level));
        const extra = level <= 16 && level % 2 === 0;
        expect(attack?.targets.every((t) => t.bonus === Number(extra))).toBe(
          true,
        );
        if (extra) {
          const prior = combat(label, [level - 1]);
          expect(attack?.row).toEqual(prior.attack?.row.map((n) => n - 1));
          expect(saves.map((s) => s.base)).toEqual(
            prior.saves.map((s) => s.base),
          );
        }
      }
      expect(combat(label, [100]).attack?.row).toEqual(
        combat(label, [17]).attack?.row,
      );
    },
  );
  it("keeps repeated 20s, high and negative targets, and every AC boundary", () => {
    const first = combat("Fighter").attack!.row;
    expect(targetClasses.map((ac) => attackTarget(first, ac))).toEqual([
      10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 20, 20, 20, 20, 20, 21, 22,
      23, 24, 25,
    ]);
    expect(attackTarget(combat("Fighter", [2]).attack!.row, -5)).toBe(19);
    expect(attackTarget(combat("Fighter", [17]).attack!.row, 10)).toBe(-6);
    for (const n of [-11, 11, 2.5, NaN])
      expect(attackTarget(first, n)).toBeUndefined();
    expect(attackTarget(undefined, 0)).toBeUndefined();
  });
  it("uses every level band for casters, thieves and their subclasses", () => {
    const bands: [string[], number[], number[]][] = [
      [
        ["Cleric", "Druid"],
        [1, 4, 7, 10, 13, 16, 19],
        [20, 18, 16, 14, 12, 10, 9],
      ],
      [
        ["Magic User", "Illusionist"],
        [1, 6, 11, 16, 21],
        [20, 19, 16, 13, 11],
      ],
      [
        ["Thief", "Assassin"],
        [1, 5, 9, 13, 17, 21],
        [20, 19, 16, 14, 12, 10],
      ],
    ];
    for (const [names, starts, thac0] of bands)
      for (const name of names) {
        starts.forEach((level, i) => {
          const result = combat(name, [level]);
          expect(result.attack?.thac0).toBe(thac0[i]);
          const end = combat(name, [(starts[i + 1] ?? 101) - 1]);
          expect(end.attack?.row).toEqual(result.attack?.row);
          expect(end.saves.map((s) => s.base)).toEqual(
            result.saves.map((s) => s.base),
          );
        });
      }
  });
  it("chooses attacks by target AC and each save independently for multiple careers", () => {
    const triple = combat("Fighter/Cleric/Magic-User", [5, 3, 4]);
    expect(triple.saves.map((s) => s.base)).toEqual([10, 12, 11, 13, 12]);
    expect(triple.saves.map((s) => s.source)).toEqual([
      "Cleric 3",
      "Fighter 5",
      "Magic-User 4",
      "Fighter 5",
      "Magic-User 4",
    ]);
    expect(triple.attack?.source).toBe("Fighter 5");
    const mixed = combat("Magic-User/Fighter", [11, 4]).attack!;
    expect(mixed.thac0).toBe(16);
    expect(attackTarget(mixed.row, -4)).toBe(19);
    expect(mixed.targets.find((t) => t.ac === -4)?.source).toBe("Fighter 4");
    expect(attackTarget(combat("Magic-User/Fighter").attack?.row, 10)).toBe(10);
  });
  it("requires the new class to exceed the former level, with the special bard path", () => {
    const tied = combat("Fighter/Magic-User", [6, 6], {}, true);
    expect(tied.attack?.thac0).toBe(19);
    expect(tied.saves.every((s) => s.source === "Magic-User 6")).toBe(true);
    expect(combat("Fighter/Magic-User", [6, 7], {}, true).attack?.thac0).toBe(
      15,
    );
    const bard = combat("Fighter/Thief/Bard", [6, 8, 19], {}, true);
    expect(bard.attack?.thac0).toBe(15);
    expect(bard.saves.map((s) => s.base)).toEqual([2, 5, 6, 8, 7]);
    expect(bard.druid).toBe(false);
    expect(
      combat("Fighter/Thief/Bard", [5, 8, 1], {}, true).saves.map(
        (s) => s.base,
      ),
    ).toEqual([10, 11, 12, 13, 13]);
  });
  it("uses cleric attacks and thief saves for monks, and preserves the two different THAC0 20 rows", () => {
    const monk = combat("Monk", [4]);
    expect(monk.attack?.thac0).toBe(18);
    expect(monk.saves.map((s) => s.base)).toEqual([13, 12, 14, 16, 15]);
    expect(attackTarget(combat("Monk").attack?.row, 1)).toBe(19);
    expect(attackTarget(combat("Thief").attack?.row, 1)).toBe(20);
  });
  it("separates poison, device, spell, and situational bonuses from the base targets", () => {
    for (const race of ["Dwarf", "Halfling", "Gnome"]) {
      const { saves } = combat("Fighter", [3], {
        race,
        constitution: 14,
        dexterity: 18,
        wisdom: 18,
      });
      expect(saves.map((s) => s.target)).toEqual([13, 14, 11, 16, 12]);
      expect(saves[0].poison).toBe(race === "Gnome" ? undefined : 9);
    }
    expect(
      combat("Cleric", [16], { race: "Dwarf", constitution: 14 }).saves[0]
        .poison,
    ).toBe(2);
    expect(combat("Paladin", [17]).saves.map((s) => s.target)).toEqual([
      2, 2, 3, 2, 4,
    ]);
    const druid = combat("Druid");
    expect(druid.druid).toBe(true);
    expect(druid.saves.map((s) => s.bonus)).toEqual([0, 0, 0, 0, 0]);
  });
  it("never fabricates a level, class, bard history or racial adjustment", () => {
    for (const label of ["Other", "Witch", "Bard"]) {
      expect(combat(label)).toMatchObject({
        incomplete: true,
        saves: [],
        attack: undefined,
      });
    }
    const missing = characterCombat(
      assessCharacter({}, [
        { label: "Fighter", level: null, slot: 1, xp: null, kind: "legacy" },
      ]),
    );
    expect(missing.attack).toBeUndefined();
    expect(
      combat("Cleric", [], { race: "Dwarf" }).racial?.magic,
    ).toBeUndefined();
  });
});

describe("04.7 weapon card", () => {
  const modifiers = abilityModifiers(
    { strength: 18, exceptionalStrength: 100, dexterity: 17 },
    [{ label: "Fighter", level: 2 }],
  );
  const find = (name: string) => weapons.find((w) => w.name === name)!;
  it("has one complete row per weapon and use, in the campaign's column order", () => {
    expect(armorTypes).toEqual([
      "Full Plate",
      "Field Plate",
      "Splint Mail",
      "Chain Mail",
      "Scale Mail",
      "Ring Mail",
      "Leather",
      "Shield Only",
      "Unarmored",
    ]);
    expect(new Set(weapons.map((w) => w.name)).size).toBe(59);
    expect(weapons.filter((w) => w.missile)).toHaveLength(15);
    for (const w of weapons) {
      expect(w.values).toHaveLength(9);
      expect(sheetWeapons(w.name).matched).toContain(w);
      expect(
        armorTypes.map(
          (a) => weaponAttack(w, a, "Short", "Human", modifiers).adjustment,
        ),
      ).toEqual(w.values);
    }
  });
  it("distinguishes an omitted adjustment, explicit unarmored and DM-designated plate independently of AC", () => {
    const long = find("Longsword");
    expect(
      weaponAttack(long, undefined, "Short", "Human", modifiers),
    ).toMatchObject({ adjustment: 0, total: 3 });
    expect(
      weaponAttack(long, "Unarmored", "Short", "Human", modifiers).adjustment,
    ).toBe(2);
    expect(
      weaponAttack(long, "Full Plate", "Short", "Human", modifiers),
    ).toMatchObject({ adjustment: -2, total: 1 });
    expect(
      weaponAttack(long, "Field Plate", "Short", "Human", modifiers).adjustment,
    ).toBe(-1);
    expect(
      weaponAttack(
        find("Footman’s mace"),
        "Full Plate",
        "Short",
        "Human",
        modifiers,
      ).adjustment,
    ).toBe(1);
  });
  it("uses different hand and thrown values, range, ability and elf weapon bonuses", () => {
    const hit = (name: string) =>
      weaponAttack(find(name), "Full Plate", "Long", "Elf", modifiers);
    expect(hit("Dagger")).toMatchObject({
      adjustment: -3,
      distance: 0,
      ability: 3,
      elf: 0,
      total: 0,
    });
    expect(hit("Thrown dagger")).toMatchObject({
      adjustment: -5,
      distance: -5,
      ability: 2,
      elf: 0,
      total: -8,
    });
    expect(hit("Longbow").elf).toBe(1);
    expect(hit("Heavy crossbow").elf).toBe(0);
    expect(hit("Short sword").elf).toBe(1);
    expect(
      weaponAttack(find("Longbow"), undefined, "Medium", "Half-Elf", modifiers)
        .total,
    ).toBe(0);
    expect(
      weaponAttack(
        find("Club"),
        undefined,
        "Short",
        undefined,
        abilityModifiers({}, []),
      ).total,
    ).toBeUndefined();
  });
  it("recognizes paper names and duplicate rows, preserving ambiguous weapons for manual lookup", () => {
    const rows = sheetWeapons(
      "Long sword +1, Dagger\n+1 Longsword\nMace, footman's\nSling\nBow\nMace\nOne-handed bastard sword",
    );
    expect(rows.matched.map((w) => w.name)).toEqual([
      "Longsword",
      "Dagger",
      "Thrown dagger",
      "Footman’s mace",
      "Sling (bullet)",
      "Sling (stone)",
    ]);
    expect(rows.unmatched).toEqual(["Bow", "Mace"]);
  });
});
