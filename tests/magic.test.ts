import { it, expect, describe } from "vitest";
import {
  classSlots,
  progressions,
  slotsFor,
  sourcesFor,
  unlocks,
  type Source,
} from "../shared/spellSlots";
import {
  changeSpell,
  usage,
  spellLimits,
  validateSpells,
  type MagicChange,
  type Spell,
} from "../shared/magic";
import { spellCatalog } from "../shared/spellCatalog";
import type { Career } from "../shared/characterSheet";
const career = (label: string, level: number | null, slot = 1): Career => ({
  label,
  level,
  slot,
  xp: null,
  kind: "single",
});
const sheet = (label: string, level: number, wisdom = 15) => ({
  classes: [career(label, level)],
  fields: { wisdom },
});
const mage = sheet("Magic-User", 5);
const learn = {
  kind: "add",
  source: "Magic-User",
  rank: 1,
  name: "Magic Missile",
  book: "Travelling book",
  notes: "p. 10",
  prepare: true,
} as const;
const missile = changeSpell(mage, [], learn, "first", false)!;
const cast = { kind: "cast", id: "first" } as const;
const prepared = (n: number) => ({ ...missile, ready: n });
describe("04.9 spell slots and class access", () => {
  it("uses the physical Cleric table across the Wisdom and class thresholds", () => {
    const options = (level: number, wisdom?: number) =>
      slotsFor("Cleric", level, wisdom)
        .slice(4)
        .map((s) => s.capacity);
    expect(options(8, 18)).toEqual([0, 0, 0]);
    expect(options(9, 9)).toEqual([1, 0, 0]);
    expect(options(10, 18)).toEqual([2, 0, 0]);
    expect(options(11, 16)).toEqual([2, 0, 0]);
    expect(options(11, 17)).toEqual([2, 1, 0]);
    expect(options(15, 18)).toEqual([4, 2, 0]);
    expect(options(16, 16)).toEqual([5, 0, 0]);
    expect(options(16, 17)).toEqual([5, 3, 0]);
    expect(options(16, 18)).toEqual([5, 3, 1]);
    expect(options(29, 17)).toEqual([9, 9, 0]);
    expect(options(29, 19)).toEqual([9, 9, 7]);
    expect(options(29)).toEqual([9, 0, 0]);
    expect(options(29, 18)).toEqual([9, 9, 7]);
    expect(slotsFor("Druid", 12, 12)[6].capacity).toBe(1);
    expect(slotsFor("Magic-User", 18, 1)[8].capacity).toBe(1);
    expect(slotsFor("Illusionist", 14, 1)[6].capacity).toBe(1);
  });
  it("awards earned bonus slots only to Clerics and Druids, never Ranger, Bard or Paladin", () => {
    const slots = (s: Source, n: number) =>
      slotsFor(s, n, 18).map((r) => r.capacity);
    expect(slots("Cleric", 1)).toEqual([3, 0, 0, 0, 0, 0, 0]);
    expect(slots("Druid", 2)).toEqual([4, 3, 0, 0, 0, 0, 0]);
    expect(slots("Paladin", 8)).toEqual([0, 0, 0, 0]);
    expect(slots("Paladin", 9)).toEqual([1, 0, 0, 0]);
    expect(slots("Paladin", 23)).toEqual([3, 3, 3, 3]);
    expect(slots("Bard", 16)).toEqual([4, 3, 3, 3, 3]);
    expect(slots("Ranger · Druid", 12)).toEqual([2, 1, 0]);
    expect(slots("Ranger · Magic-User", 12)).toEqual([2, 1]);
    expect(slots("Ranger · Magic-User", 21)).toEqual([2, 2]);
    expect(slots("Magic-User", 12)).toEqual([4, 4, 4, 4, 4, 1, 0, 0, 0]);
    expect(slots("Illusionist", 26)).toEqual([7, 7, 7, 7, 6, 6, 6]);
    expect(unlocks("Bard")).toEqual([1, 4, 7, 10, 13]);
    expect(sourcesFor([career("Ranger", 10)])).toEqual([
      "Ranger · Druid",
      "Ranger · Magic-User",
    ]);
    expect(sourcesFor([career("Fighter", 8)])).toEqual([]);
  });
  it("indexes the printed lists at the right levels", () => {
    expect(
      Object.values(spellCatalog).map((list) => list.flat().length),
    ).toEqual([76, 78, 194, 66]);
    for (const list of Object.values(spellCatalog))
      for (const rank of list) {
        expect(new Set(rank).size).toBe(rank.length);
        expect(rank.every((n) => n.trim().length > 0)).toBe(true);
      }
    for (const profile of Object.values(progressions)) {
      const sizes = profile.rows.map((s) => s.length);
      expect(sizes).toEqual([...sizes].sort((a, b) => a - b));
    }
  });
  it("treats a dual class as inactive until the new class is higher and never pools simultaneous slots", () => {
    const first = career("Magic-User", 5);
    const dual = { classes: [first, career("Fighter", 5, 2)], fields: {} };
    expect(spellLimits(dual, "Magic-User")[0].capacity).toBe(0);
    expect(() => changeSpell(dual, [missile], cast, "first", false)).toThrow(
      /active/,
    );
    dual.classes[1].level = 6;
    expect(spellLimits(dual, "Magic-User")[0].capacity).toBe(4);
    expect(classSlots("Cleric", [first], 18)[0].capacity).toBe(0);
    const simultaneous = {
      classes: [
        { ...first, kind: "simultaneous" as const },
        career("Cleric", 5, 2),
      ],
      fields: { wisdom: 13 },
    };
    const prayer = changeSpell(
      simultaneous,
      [missile],
      { ...learn, source: "Cleric", name: "Light", book: "" },
      "second",
      false,
    )!;
    expect(
      usage(
        [missile, prayer],
        "Cleric",
        spellLimits(simultaneous, "Cleric")[0],
      ),
    ).toMatchObject({ ready: 1, remaining: 3 });
  });
});
describe("04.9 spell records", () => {
  const op = (
    spell: Spell,
    kind: "prepare" | "release" | "cast" | "clear" | "recover" | "remove",
  ) => changeSpell(mage, [spell], { kind, id: spell.id }, spell.id, false)!;
  it("preserves the book, notes and allocation on a single cast and prevents unearned refills", () => {
    const spent = op(prepared(4), "cast");
    expect(spent).toMatchObject({
      ready: 3,
      spent: 1,
      name: "Magic Missile",
      book: learn.book,
      notes: learn.notes,
    });
    expect(() => op(spent, "prepare")).toThrow(/free slots/);
    expect(() => op(spent, "remove")).toThrow();
    expect(op(spent, "recover")).toEqual(prepared(4));
    expect(op(spent, "clear")).toEqual(prepared(3));
    expect(op(spent, "release")).toMatchObject({ ready: 2, spent: 1 });
    expect(op(op(missile, "release"), "remove")).toBeNull();
    expect(() => op(op(missile, "cast"), "cast")).toThrow();
    expect(() => op(op(missile, "cast"), "release")).toThrow();
    expect(missile.ready).toBe(1);
  });
  it("separates learned spells from available books, divine access and DM-added spells", () => {
    const known = changeSpell(
      mage,
      [],
      { ...learn, prepare: false, book: "" },
      "first",
      false,
    )!;
    expect(() => op(known, "prepare")).toThrow(/book/);
    const recorded = changeSpell(
      mage,
      [known],
      { kind: "edit", id: "first", book: "Blue", notes: "" },
      "first",
      false,
    )!;
    expect(op(recorded, "prepare")).toMatchObject({ book: "Blue", ready: 1 });
    expect(() =>
      changeSpell(mage, [], { ...learn, name: "Fireball" }, "z", false),
    ).toThrow(/listed/);
    expect(
      changeSpell(mage, [], { ...learn, name: "Frost Orb" }, "z", true)?.custom,
    ).toBe(true);
    expect(() => changeSpell(mage, [missile], learn, "z", false)).toThrow(
      /Already/,
    );
    expect(() =>
      changeSpell(
        sheet("Druid", 3),
        [],
        { ...learn, source: "Druid", name: "Entangle" },
        "z",
        false,
      ),
    ).toThrow(/book/);
    expect(() =>
      changeSpell(
        mage,
        [missile],
        { ...cast, ready: 9 } as MagicChange,
        "first",
        false,
      ),
    ).toThrow();
    expect(() => validateSpells([known, known])).toThrow();
  });
  it("retains excess preparations after a level loss and allows releasing the excess", () => {
    const lower = sheet("Magic-User", 1);
    const previous = prepared(2);
    expect(() => changeSpell(lower, [previous], cast, "first", false)).toThrow(
      /capacity/,
    );
    const repaired = changeSpell(
      lower,
      [previous],
      { kind: "release", id: "first" },
      "first",
      false,
    )!;
    expect(changeSpell(lower, [repaired], cast, "first", false)).toMatchObject({
      ready: 0,
      spent: 1,
    });
    expect(previous.ready).toBe(2);
  });
});
