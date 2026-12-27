import { describe, it, expect } from "vitest";
import {
  changeCondition,
  effectiveStats,
  phase,
  nextBoundary,
  visibleCondition,
  type EffectInput,
  type Condition,
  type Target,
  type Adjustment,
} from "../shared/conditions";
import { characterCombat } from "../shared/characterCombat";
import { assessCharacter } from "../shared/characterRules";
import { planClasses } from "../shared/characterSheet";
const adjust = (
  target: Target,
  value: number,
  mode: Adjustment["mode"] = "add",
) => ({ target, value, mode });
const effect = (
  input: Partial<EffectInput> = {},
  existing: Condition[] = [],
  by: "player" | "dm" = "dm",
) =>
  changeCondition(
    existing,
    {
      kind: "add",
      name: "Weakness",
      category: "Disease",
      source: "Bog",
      notes: "",
      scope: "",
      adjustments: [adjust("strength", -2)],
      blocks: false,
      delay: 0,
      duration: null,
      combine: false,
      ...input,
    },
    by,
    "rec" + existing.length,
    1000,
  );
const base = {
  strength: 18,
  exceptionalStrength: 100,
  currentHp: 0,
  maximumHp: 12,
  armorClass: 0,
};
describe("04.11 temporary conditions", () => {
  it("begins at the start instant and expires at the end instant, restoring the latest permanent record", () => {
    const c = effect({ delay: 1, duration: 1 });
    expect(phase(c, 60999)).toBe("Scheduled");
    expect(nextBoundary([c], 60999)).toBe(61000);
    expect(effectiveStats(base, [c], 60999).fields).toEqual(base);
    expect(phase(c, 61000)).toBe("Active");
    expect(nextBoundary([c], 61000)).toBe(121000);
    const reduced = effectiveStats(base, [c], 61000);
    expect(reduced.fields.strength).toBe(16);
    expect(reduced.fields).not.toHaveProperty("exceptionalStrength");
    expect(effectiveStats(base, [c], 121000).fields).toEqual(base);
    expect(effectiveStats({ strength: 15 }, [c], 120999).fields.strength).toBe(
      13,
    );
    expect(effectiveStats({ strength: 15 }, [c], 121000).fields.strength).toBe(
      15,
    );
    expect(phase(c, 121000)).toBe("Expired");
    expect(nextBoundary([c], 121000)).toBe(Infinity);
    expect(() =>
      changeCondition([c], { kind: "end", id: c.id }, "dm", "end", 121000),
    ).toThrow(/expired/);
  });
  it("allows cancellation before start and protects private rulings even after cancellation", () => {
    const c = effect({ privateNote: "Secret", delay: 2 });
    const end = { kind: "end" as const, id: c.id };
    expect(() => changeCondition([c], end, "player", "end", 2000)).toThrow(
      /DM/,
    );
    const canceled = changeCondition([c], end, "dm", "end", 2000);
    expect(phase(canceled, 200000)).toBe("Canceled");
    expect(visibleCondition(canceled, false)).not.toHaveProperty("privateNote");
    expect(nextBoundary([canceled], 2010)).toBe(Infinity);
    expect(effectiveStats(base, [canceled], 200000).fields).toEqual(base);
  });
  it("derives negative HP and AC, speed and damage without altering a permanent total", () => {
    const c = effect({
      category: "Poison",
      adjustments: [
        adjust("currentHp", -2),
        adjust("maximumHp", -2),
        adjust("armorClass", -3),
        adjust("damage", -1),
        adjust("movement", 0, "set"),
      ],
    });
    const stats = effectiveStats(base, [c], 1000);
    expect(stats.fields).toEqual({
      ...base,
      currentHp: -2,
      maximumHp: 10,
      armorClass: -3,
    });
    expect(stats.damage).toBe(-1);
    expect(stats.movement(12)).toBe(0);
    expect(base.currentHp).toBe(0);
  });
  it("requires explicit stacking only for intersecting intervals and never stacks replacements", () => {
    const c = effect({ duration: 2 });
    expect(() => effect({ delay: 1 }, [c])).toThrow(/stack/);
    expect(effect({ delay: 2 }, [c]).start).toBe(c.until);
    const stacked = effect({ combine: true }, [c]);
    expect(effectiveStats(base, [c, stacked], 2000).fields.strength).toBe(14);
    expect(() =>
      effect({ combine: true, adjustments: [adjust("strength", 19, "set")] }, [
        c,
      ]),
    ).toThrow(/Replacement/);
    const scoped = effect({ scope: "versus giants" }, [c]);
    expect(effectiveStats(base, [scoped, c], 2000).fields.strength).toBe(16);
  });
  it("applies attack bonuses to the entire matrix and save bonuses once", () => {
    const all = effect({
      adjustments: [adjust("saves", 1), adjust("attack", 2)],
    });
    const poison = { adjustments: [adjust("save0", -2)] };
    expect(() => effect(poison, [all])).toThrow(/stack/);
    const both = effectiveStats(
      base,
      [all, effect({ ...poison, combine: true }, [all])],
      2000,
    );
    const rules = assessCharacter(
      base,
      planClasses({
        sequential: false,
        classes: [{ label: "Fighter", level: 2 }],
      }),
    );
    const before = characterCombat(rules),
      after = characterCombat(rules, undefined, both);
    expect(before.attack?.thac0).toBe(19);
    expect(after.attack?.thac0).toBe(17);
    expect(after.attack?.row).toEqual(before.attack?.row.map((n) => n - 2));
    expect(after.saves.map((s) => s.target)).toEqual(
      before.saves.map((s, i) => s.target + (i === 0 ? 1 : -1)),
    );
  });
  it("flags missing and unsupported results without inventing base values", () => {
    const c = effect({
      adjustments: [adjust("strength", 9), adjust("armorClass", -1)],
    });
    const stats = effectiveStats({ strength: 18 }, [c], 1000);
    expect(stats.warnings).toHaveLength(2);
    expect(stats.fields).toEqual({});
    expect(() => effect({ source: " " })).toThrow();
    expect(() => effect({ duration: 0 })).toThrow();
    expect(() => effect({ delay: -1 })).toThrow();
    expect(() => effect({ scope: "in combat", blocks: true })).toThrow();
    expect(() =>
      effect({ adjustments: [adjust("saves", 1), adjust("save3", 2)] }),
    ).toThrow();
    expect(() =>
      effect({ adjustments: [adjust("attack", 2, "set")] }),
    ).toThrow();
    expect(() => effect({ blocks: true }, [], "player")).toThrow();
    expect(() => effect({ privateNote: "x" }, [], "player")).toThrow();
  });
});
