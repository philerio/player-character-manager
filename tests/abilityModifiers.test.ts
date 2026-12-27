import { describe, it, expect } from "vitest";
import { abilityModifiers } from "../shared/abilityModifiers";

const career = (label: string, level: number | null = 1) => ({ label, level });
const fighter = career("Fighter");
const mage = career("Magic-User");
const thief = career("Thief");
const cleric = career("Cleric");
const normal = Array.from({ length: 16 }, (_, i) => i + 3);

describe("04.5 First Edition ability modifiers", () => {
  it("keeps plain 18 separate and observes both ends of every percentile range", () => {
    const strength = (p?: number) =>
      abilityModifiers({ strength: 18, exceptionalStrength: p }, [fighter])
        .strength;
    expect(strength()).toMatchObject({
      hit: 1,
      damage: 2,
      weight: 750,
      doors: [3, 6],
      bend: 16,
      band: undefined,
    });
    const cases = [
      [1, 50, 1, 3, 1000, 3, 20, 0],
      [51, 75, 2, 3, 1250, 4, 25, 0],
      [76, 90, 2, 4, 1500, 4, 30, 0],
      [91, 99, 2, 5, 2000, 4, 35, 1],
      [100, 100, 3, 6, 3000, 5, 40, 2],
    ];
    for (const [low, high, hit, damage, weight, doors, bend, locked] of cases) {
      for (let n = low; n <= high; n++) {
        expect(strength(n)).toMatchObject({
          hit,
          damage,
          weight,
          doors: [doors, 6],
          bend,
          locked: locked ? [locked, 6] : undefined,
        });
      }
    }
    for (const invalid of [0, 1.5, 101])
      expect(strength(invalid)).toBeUndefined();
  });
  it("uses the ordinary and giant door dice and the signed weight allowance", () => {
    const lookup = (strength: number) =>
      abilityModifiers({ strength }, [fighter]).strength;
    expect(normal.map((n) => lookup(n)?.weight)).toEqual([
      -350, -250, -250, -150, -150, 0, 0, 0, 0, 100, 100, 200, 200, 350, 500,
      750,
    ]);
    expect(normal.map((n) => lookup(n)?.bend)).toEqual([
      0, 0, 0, 0, 0, 1, 1, 2, 2, 4, 4, 7, 7, 10, 13, 16,
    ]);
    expect(lookup(3)).toMatchObject({ hit: -3, damage: -1, doors: [1, 6] });
    expect(lookup(17)).toMatchObject({ hit: 1, damage: 1, doors: [3, 6] });
    expect([19, 20, 21, 22, 23, 24].map((n) => lookup(n)?.doors)).toEqual([
      [7, 8],
      [7, 8],
      [9, 10],
      [11, 12],
      [11, 12],
      [19, 20],
    ]);
    expect(lookup(24)).toMatchObject({
      giant: true,
      hit: 6,
      damage: 12,
      weight: 12000,
      bend: 100,
      locked: [7, 8],
    });
    expect(lookup(25)).toBeUndefined();
  });
  it("respects each career without reapplying paper adjustments or assigning one level to a legacy combination", () => {
    const fields = Object.freeze({
      strength: 18,
      exceptionalStrength: 100,
      constitution: 18,
      dexterity: 18,
      intelligence: 18,
      race: "Elf",
      armorClass: 0,
      currentHp: 0,
      maximumHp: 21,
    });
    for (const label of ["Fighter", "Ranger", "Paladin"]) {
      const m = abilityModifiers(fields, [
        thief,
        career(label, 11),
        career(" magic user ", 3),
      ]);
      expect(m.strength?.damage).toBe(6);
      expect(m.constitution?.dice.map((d) => [d.adjustment, d.flat])).toEqual([
        [2, false],
        [4, true],
        [2, false],
      ]);
      expect(
        m.intelligence.arcane.find((c) => c.name === "Magic-User")?.spells
          ?.current,
      ).toBe(2);
      expect(m.dexterity?.skills?.openLocks).toBe(15);
    }
    const unknown = abilityModifiers(fields, [
      career("Fighter / Magic-User", 11),
    ]);
    expect(unknown.unknownClass).toBe(true);
    expect(unknown.constitution?.dice).toEqual([]);
    expect(unknown.intelligence.arcane).toEqual([]);
    for (const c of [thief, mage, cleric])
      expect(abilityModifiers(fields, [c]).strength).toMatchObject({
        hit: 1,
        damage: 2,
        checkPercentile: true,
      });
    expect(fields).toMatchObject({
      strength: 18,
      exceptionalStrength: 100,
      dexterity: 18,
      constitution: 18,
      currentHp: 0,
      maximumHp: 21,
      armorClass: 0,
    });
  });
  it("distinguishes extra languages from racial tongues and spell limits", () => {
    const languages = (intelligence: number, race?: string) =>
      abilityModifiers({ intelligence, race }, [mage]).intelligence.languages;
    expect(normal.map((n) => languages(n)?.base)).toEqual([
      0, 0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 6, 7,
    ]);
    expect(languages(18)?.count).toBeUndefined();
    expect(languages(18, "Human")?.count).toBe(7);
    for (const r of ["Dwarf", "Gnome", "half orc"])
      expect(languages(16, r)?.count).toBe(2);
    expect(languages(18, "elf")).toEqual({ base: 7, count: 3 });
    for (const r of ["Half-Elf", "halfling"])
      expect([16, 17, 18].map((n) => languages(n, r)?.count)).toEqual([
        0, 1, 2,
      ]);
    expect(languages(19)).toBeUndefined();
  });
  it("keeps arcane spell access independent of Intelligence", () => {
    const spells = (
      intelligence: number,
      label = "Magic-User",
      level: number | null = 18,
    ) =>
      abilityModifiers({ intelligence }, [career(label, level)]).intelligence
        .arcane[0]?.spells;
    expect(spells(8)?.learn).toBeUndefined();
    for (const n of [1, ...normal, 19, 25]) expect(spells(n)?.current).toBe(9);
    for (const [intelligence, learn, minimum, maximum] of [
      [9, 35, 4, 6],
      [10, 45, 5, 7],
      [12, 45, 5, 7],
      [13, 55, 6, 9],
      [14, 55, 6, 9],
      [15, 65, 7, 11],
      [16, 65, 7, 11],
      [17, 75, 8, 14],
      [18, 85, 9, 18],
    ])
      expect(spells(intelligence)).toMatchObject({ learn, minimum, maximum });
    for (const n of [19, 25])
      expect(spells(n)).toMatchObject({
        learn: 95,
        minimum: 10,
        maximum: "all",
      });
    expect(spells(18, "Cleric")).toBeUndefined();
    expect(spells(18, "Magic–User", null)?.current).toBeUndefined();
    expect(
      [11, 12, 13, 14, 15, 16, 17, 18].map(
        (l) => spells(18, "Magic-User", l)?.current,
      ),
    ).toEqual([5, 6, 6, 7, 7, 8, 8, 9]);
    expect(
      [7, 8, 9, 14].map((l) => spells(18, "Illusionist", l)?.current),
    ).toEqual([3, 4, 5, 7]);
    expect([8, 9, 11, 12].map((l) => spells(18, "Ranger", l)?.current)).toEqual(
      [0, 1, 1, 2],
    );
  });
  it("unlocks cumulative Wisdom bonuses only at the proper spell levels", () => {
    const wis = (wisdom: number, level: number | null = 1, label = "Cleric") =>
      abilityModifiers({ wisdom }, [career(label, level)]).wisdom;
    const divine = (n: number, l: number | null, cls?: string) =>
      wis(n, l, cls).divine[0]?.spells;
    const slots = (score: number, l: number | null, cls?: string) =>
      divine(score, l, cls)
        ?.bonuses.filter((b) => b.active)
        .map((b) => b.slots);
    expect(normal.map((n) => wis(n).mental)).toEqual([
      -3, -2, -1, -1, -1, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3, 4,
    ]);
    expect([9, 10, 11, 12, 13].map((n) => divine(n, 1)?.failure)).toEqual([
      20, 15, 10, 5, 0,
    ]);
    expect([12, 13, 14, 15, 16, 17, 18].map((n) => slots(n, 7))).toEqual([
      [],
      [1],
      [2],
      [2, 1],
      [2, 2],
      [2, 2, 1],
      [2, 2, 1, 1],
    ]);
    expect([null, 1, 2, 3, 5, 7].map((l) => slots(18, l))).toEqual([
      [],
      [2],
      [2],
      [2, 2],
      [2, 2, 1],
      [2, 2, 1, 1],
    ]);
    expect(slots(18, 3, "Druid")).toEqual([2, 2, 1]);
    expect(slots(18, 6, "Druid")).toEqual([2, 2, 1, 1]);
    for (const n of [1, ...normal, 19, 25]) {
      expect(divine(n, 16)?.current).toBe(n >= 18 ? 7 : n >= 17 ? 6 : 5);
      expect(divine(n, 12, "Druid")?.current).toBe(7);
    }
    for (const c of ["Paladin", "Ranger", "Bard", "Fighter"])
      expect(wis(18, 15, c).divine).toEqual([]);
  });
  it("keeps personal surprise distinct from attack rolls, descending AC and thief percentages", () => {
    const dex = (dexterity: number, c = thief) =>
      abilityModifiers({ dexterity }, [c]).dexterity!;
    expect(normal.map((n) => dex(n).armorClass)).toEqual([
      4, 3, 2, 1, 0, 0, 0, 0, 0, 0, 0, 0, -1, -2, -3, -4,
    ]);
    expect(normal.map((n) => dex(n).missile)).toEqual([
      -3, -2, -1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3,
    ]);
    expect(dex(3).surpriseSegments).toBe(3);
    expect(dex(18).surpriseSegments).toBe(-3);
    expect(dex(3).dodgeSave).toBe(-4);
    expect(dex(14).dodgeSave).toBe(0);
    expect(dex(18).dodgeSave).toBe(4);
    expect(dex(9).skills).toEqual({
      pickPockets: -15,
      openLocks: -10,
      findTraps: -10,
      moveSilently: -20,
      hide: -10,
    });
    expect(normal.slice(6).map((n) => dex(n).skills?.moveSilently)).toEqual([
      -20, -15, -10, -5, 0, 0, 0, 0, 5, 10,
    ]);
    expect(dex(18, career("Assassin", 2)).skills).toBeUndefined();
    expect(dex(18, career("Assassin", 3)).skills).toEqual({
      pickPockets: 10,
      openLocks: 15,
      findTraps: 5,
      moveSilently: 10,
      hide: 10,
    });
    expect(dex(18, career("Bard")).skills?.pickPockets).toBe(10);
    expect(dex(18, fighter).skills).toBeUndefined();
    const monk = abilityModifiers({ strength: 18, dexterity: 18 }, [
      career("Monk"),
    ]);
    expect(monk.strength).toMatchObject({ hit: 0, damage: 0 });
    expect(monk.dexterity).toMatchObject({
      missile: 3,
      armorClass: 0,
      skills: { pickPockets: undefined, hide: 10 },
    });
  });
  it("uses constitution per Hit Die and identifies flat gains for each class", () => {
    const con = (constitution: number) =>
      abilityModifiers({ constitution }, [fighter, mage]).constitution!;
    expect(normal.map((n) => con(n).shock)).toEqual([
      35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 85, 88, 91, 95, 97, 99,
    ]);
    expect(normal.map((n) => con(n).resurrection)).toEqual([
      40, 45, 50, 55, 60, 65, 70, 75, 80, 85, 90, 92, 94, 96, 98, 100,
    ]);
    expect(normal.map((n) => con(n).dice[0].adjustment)).toEqual([
      -2, -1, -1, -1, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3, 4,
    ]);
    expect([16, 17, 18].map((n) => con(n).dice[1].adjustment)).toEqual([
      2, 2, 2,
    ]);
    const cutoffs = {
      Fighter: 9,
      Paladin: 9,
      Ranger: 10,
      Cleric: 9,
      Druid: 14,
      "Magic-User": 11,
      Illusionist: 10,
      Thief: 10,
      Assassin: 15,
      Monk: 17,
      Bard: 11,
    };
    for (const [label, level] of Object.entries(cutoffs)) {
      expect(
        [level, level + 1].map(
          (l) =>
            abilityModifiers({ constitution: 18 }, [career(label, l)])
              .constitution?.dice[0].flat,
        ),
      ).toEqual([false, true]);
    }
  });
  it("shows only public Charisma factors and accounts for class limits", () => {
    const cha = (charisma: number, label = "Fighter", level = 1) =>
      abilityModifiers({ charisma }, [career(label, level)]).charisma!;
    expect(normal.map((n) => cha(n).limit)).toEqual([
      1, 1, 2, 2, 3, 3, 4, 4, 4, 5, 5, 6, 7, 8, 10, 15,
    ]);
    expect(normal.map((n) => cha(n).loyalty)).toEqual([
      -30, -25, -20, -15, -10, -5, 0, 0, 0, 0, 0, 5, 15, 20, 30, 40,
    ]);
    expect(normal.map((n) => cha(n).reaction)).toEqual([
      -25, -20, -15, -10, -5, 0, 0, 0, 0, 0, 5, 10, 15, 25, 30, 35,
    ]);
    expect([7, 8].map((l) => cha(18, "Ranger", l).limit)).toEqual([0, 15]);
    expect([5, 6, 7].map((l) => cha(18, "Monk", l).limit)).toEqual([0, 2, 3]);
    expect([4, 5, 8, 20, 23].map((l) => cha(18, "Bard", l).limit)).toEqual([
      0, 1, 2, 6, 15,
    ]);
  });
  it("does not infer zeroes or extend a missing table row", () => {
    for (const n of [null, undefined, 1, 2, 3.5, 19, 25]) {
      const m = abilityModifiers(
        {
          intelligence: n,
          wisdom: n,
          dexterity: n,
          constitution: n,
          charisma: n,
        },
        [],
      );
      expect(m.strength).toBeUndefined();
      expect(m.intelligence.languages).toBeUndefined();
      expect(m.wisdom.mental).toBeUndefined();
      expect(m.dexterity).toBeUndefined();
      expect(m.constitution).toBeUndefined();
      expect(m.charisma).toBeUndefined();
    }
  });
});
