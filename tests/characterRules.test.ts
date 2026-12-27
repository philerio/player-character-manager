import { describe, expect, it } from "vitest";
import { thiefSkills } from "../shared/thiefSkills";
import { assessCharacter, reviewRules } from "../shared/characterRules";
import { classAbilities, racialAbilities } from "../shared/characterAbilities";
import { abilityModifiers } from "../shared/abilityModifiers";
import { planClasses, type SheetFields } from "../shared/characterSheet";

const scores: SheetFields = {
  strength: 15,
  intelligence: 14,
  wisdom: 13,
  dexterity: 16,
  constitution: 14,
  charisma: 11,
  race: "Human",
  alignment: "Neutral",
};
const plan = (labels: string, levels: number[] = [], sequential = false) =>
  planClasses({
    sequential,
    classes: labels
      .split("/")
      .map((label, i) => ({ label, level: levels[i] ?? 1 })),
  });
const assess = (label: string, f: SheetFields = {}, level = 1) =>
  assessCharacter({ ...scores, ...f }, plan(label, [level]));
const codes = (label: string, f: SheetFields = {}, level = 1) =>
  assess(label, f, level).pending.map((i) => i.code);
describe("04.6 First Edition restrictions", () => {
  it("breaks down thief chances and keeps a monk's six applicable skills", () => {
    const skills = thiefSkills("Thief", 12, "Half-Elf", 18)?.rows;
    expect(skills?.[0]).toEqual({
      label: "Pick pockets",
      base: 100,
      ancestry: 10,
      ability: 10,
      total: 120,
    });
    expect(skills?.[6].total).toBe(99.2);
    expect(thiefSkills("Assassin", 2, "Human", 14)).toBeUndefined();
    expect(thiefSkills("Assassin", 3, "Half-Orc", 16)?.rows?.[1].total).toBe(
      35,
    );
    expect(thiefSkills("Thief", 3, "Dwarf", 10)?.rows).toHaveLength(7);
    expect(thiefSkills("Monk", 10, "Human", 15)?.rows).toHaveLength(6);
    expect(
      thiefSkills("Thief", 1, undefined, 18)?.rows?.[0].total,
    ).toBeUndefined();
    expect(thiefSkills("Thief", 1, "Elf", 19)?.rows?.[0].total).toBeUndefined();
    expect(thiefSkills("Thief", 18, "Human", 18)?.rows).toBeUndefined();
  });
  it("defers missing facts and leaves paper scores untouched", () => {
    const p = plan("Fighter");
    expect(assessCharacter({}, p).pending).toEqual([]);
    expect(assessCharacter({}, p).progress[0].limit).toBeUndefined();
    const f = Object.freeze({
      ...scores,
      race: "Elf",
      dexterity: 19,
      constitution: 7,
    });
    expect(assessCharacter(f, p).pending).toEqual([]);
    expect(codes("Fighter", { race: "Dwarf", constitution: 11 })).toContain(
      "race-constitution",
    );
    expect(codes("Thief", { race: "Half Orc", wisdom: 15 })).toContain(
      "race-wisdom",
    );
    expect(codes("Fighter", { race: "Custom" })).toContain("race");
    expect(
      assessCharacter(scores, [
        { ...p[0], label: "Fighter / Thief", kind: "legacy" },
      ]).pending[0].code,
    ).toBe("label-0");
  });
  it("checks sex-specific limits only when the two Strength rows differ", () => {
    const f = { race: "Elf", strength: 18, exceptionalStrength: 75 };
    expect(codes("Fighter", f)).toEqual(["strength-table"]);
    expect(codes("Fighter", { ...f, strengthProfile: "Male" })).toEqual([]);
    expect(codes("Fighter", { ...f, strengthProfile: "Female" })).toEqual([
      "strength-maximum",
    ]);
    expect(codes("Fighter", { ...f, exceptionalStrength: 76 })).toEqual([
      "strength-maximum",
    ]);
    expect(
      codes("Fighter", {
        strength: 18,
        exceptionalStrength: 100,
        strengthProfile: "Male",
      }),
    ).toEqual([]);
    expect(codes("Thief", { strength: 18, exceptionalStrength: 50 })).toEqual([
      "percentile",
    ]);
  });
  it("uses PC eligibility, class minima, alignment and absolute level limits", () => {
    expect(codes("Cleric", { race: "Dwarf", alignment: "LG" })).toEqual([
      "class-0",
    ]);
    expect(codes("Cleric")).toEqual(["alignment-0"]);
    expect(codes("Druid", { charisma: 15 }, 14)).toEqual([]);
    expect(codes("Druid", { charisma: 15 }, 15)).toEqual(["level-0"]);
    expect(codes("Paladin", { alignment: "LG", charisma: 16 })).toEqual([
      "entry-0-charisma",
    ]);
    expect(codes("Ranger", { alignment: "NG", wisdom: 14 })).toEqual([]);
    expect(codes("Magic-User", { intelligence: 9, dexterity: 6 }, 18)).toEqual(
      [],
    );
    expect(codes("Illusionist", { intelligence: 15, dexterity: 15 })).toEqual([
      "entry-0-dexterity",
    ]);
    expect(codes("Thief", { alignment: "Neutral Good" })).toEqual([]);
    expect(codes("Thief", { alignment: "LG" })).toEqual(["alignment-0"]);
    expect(codes("Assassin", { alignment: "NE" }, 15)).toEqual([]);
    expect(codes("Monk", { alignment: "LN", wisdom: 15 }, 18)).toEqual([
      "level-0",
    ]);
    expect(codes("Fighter", { intelligence: 5 })).toEqual([]);
    expect(codes("Fighter", { wisdom: 5 })).toContain("entry-0-wisdom");
  });
  it("uses the racial class level footnotes, preserving a reached but legal cap", () => {
    const cap = (label: string, race: string, f: SheetFields) =>
      assess(label, { race, ...f }).progress[0].limit;
    for (const [race, expected] of [
      ["Dwarf", [7, 8, 9]],
      ["Elf", [5, 6, 7]],
      ["Half-Elf", [6, 7, 8]],
      ["Gnome", [5, 5, 6]],
      ["Hairfoot Halfling", [4, 4, 4]],
      ["Tallfellow Halfling", [4, 5, 6]],
      ["Stout Halfling", [4, 4, 5]],
    ] as const)
      expect(
        [16, 17, 18].map((strength) => cap("Fighter", race, { strength })),
      ).toEqual(expected);
    expect(
      codes(
        "Fighter",
        { race: "Halfling", strength: 17, strengthProfile: "Male" },
        5,
      ),
    ).toEqual(["branch"]);
    expect(
      [16, 17, 18].map((dexterity) => cap("Thief", "half-orc", { dexterity })),
    ).toEqual([6, 7, 8]);
    expect(
      [16, 17, 18].map((intelligence) =>
        cap("Illusionist", "Gnome", { intelligence, dexterity: 17 }),
      ),
    ).toEqual([5, 6, 7]);
    expect(
      [16, 17, 18].map((intelligence) =>
        cap("Magic-User", "Elf", { intelligence }),
      ),
    ).toEqual([9, 10, 11]);
    expect(assess("Fighter", { race: "Dwarf" }, 7).progress[0].atLimit).toBe(
      true,
    );
    expect(codes("Fighter", { race: "Dwarf" }, 7)).toEqual([]);
    expect(codes("Fighter", { race: "Dwarf" }, 8)).toEqual(["level-0"]);
  });
  it("validates simultaneous careers independent of order", () => {
    for (const [race, label] of [
      ["Dwarf", "Thief/Fighter"],
      ["Elf", "Magic-User/Thief/Fighter"],
      ["Half-Elf", "Magic-User/Cleric/Fighter"],
      ["Half-Orc", "Assassin/Cleric"],
      ["Gnome", "Thief/Illusionist"],
      ["Halfling", "Thief/Fighter"],
    ])
      expect(codes(label, { race })).not.toContain("combination");
    expect(
      codes("Cleric/Fighter", {
        race: "Half-Elf",
        wisdom: 12,
        alignment: "LG",
      }),
    ).toEqual(["entry-0-wisdom"]);
    expect(codes("Fighter/Thief")).toEqual(["combination"]);
    expect(
      codes("Fighter/Assassin", { race: "Elf", alignment: "CE" }),
    ).toContain("combination");
  });
  it("retains the old profession at a tie and restores earlier abilities only after passing it", () => {
    const f = { ...scores, intelligence: 17, constitution: 18 };
    for (const level of [4, 5, 6]) {
      const r = assessCharacter(
        f,
        plan("Fighter/Magic-User", [5, level], true),
      );
      expect(r.pending).toEqual([]);
      expect(r.progress[0].active).toBe(level > 5);
      expect(
        abilityModifiers(f, r.active).constitution?.dice.map(
          (d) => d.adjustment,
        ),
      ).toEqual(level > 5 ? [4, 2] : [2]);
    }
    const stages = plan("Fighter/Magic-User", [5, 1], true);
    expect(
      assessCharacter(
        { ...scores, strength: 14, race: "Elf" },
        stages,
      ).pending.map((i) => i.code),
    ).toEqual(["dual-race", "entry-0-strength", "entry-1-intelligence"]);
    const bard = assessCharacter(
      { ...scores, wisdom: 15, charisma: 15, race: "Half-Elf" },
      plan("Fighter/Thief/Bard", [5, 7, 2], true),
    );
    expect(bard.pending).toEqual([]);
    expect(bard.active).toHaveLength(3);
    expect(codes("Bard")).toContain("bard-path");
  });
  it("narrows exceptions to the relevant facts and rejects invented decisions", () => {
    const f = { ...scores, race: "Dwarf" };
    const c = plan("Fighter", [8]);
    const id = assessCharacter(f, c).pending[0].id;
    const approved = reviewRules(f, c, [], { id, grant: true });
    expect(reviewRules({ ...f, armorClass: 4 }, c, approved)).toEqual([id]);
    expect(reviewRules(f, plan("Fighter", [9]), approved)).toEqual([]);
    expect(reviewRules({ ...f, race: "Elf" }, c, approved)).toEqual([]);
    expect(() =>
      reviewRules(f, c, approved, { id: "wildcard", grant: true }),
    ).toThrow();
  });
  it("shows gained traits and limits class features to their unlocked levels", () => {
    expect(racialAbilities("Elf", 12).join(" ")).toContain("90%");
    expect(racialAbilities("Dwarf", 14).join(" ")).toContain("+4 on saves");
    expect(classAbilities("Druid", 6).join(" ")).not.toContain("Change into");
    expect(classAbilities("Druid", 7).join(" ")).toContain("Change into");
    expect(classAbilities("Ranger", 8).join(" ")).toContain("Druidic");
    expect(classAbilities("Thief", 5).join(" ")).toContain("×3");
    expect(classAbilities("Assassin", 3).join(" ")).toContain(
      "skills at level 1",
    );
    expect(classAbilities("Paladin", 5).join(" ")).toContain("10 HP");
    expect(classAbilities("Monk", 13).join(" ")).toContain("Quivering palm");
  });
});
