import { it, expect } from "vitest";
import {
  advance,
  minimum,
  progressRows,
  initialProgress,
  type ProgressChange,
  type Advancement,
} from "../shared/progression";
import type { Career } from "../shared/characterSheet";
const build = (labels: string[], xp = 0, level = 1): Career[] =>
  labels.map((label, i) => ({
    label,
    xp,
    level,
    kind: labels.length === 1 ? "single" : "simultaneous",
    slot: i + 1,
  }));
const act = (
  classes: Career[],
  change: ProgressChange,
  state: Advancement = initialProgress(),
  fields = {},
  role: "player" | "dm" | "scheduler" = "player",
) =>
  advance(
    { classes, fields, name: "Test" },
    state,
    change,
    { id: "person", role },
    "event",
  );
const fighter = (xp: number, level: number) => build(["Fighter"], xp, level);
it("04.10 uses exact class thresholds, continued levels and fixed endpoints", () => {
  const values = [
    ["Cleric", 1501, 2025001],
    ["Druid", 2001, null],
    ["Fighter", 2001, 2250001],
    ["Paladin", 2751, 3150001],
    ["Ranger", 2251, 2600001],
    ["Magic-User", 2501, 2625001],
    ["Illusionist", 2251, 1760001],
    ["Thief", 1251, 1540001],
    ["Assassin", 1501, null],
    ["Monk", 2251, 3250001],
    ["Bard", 2001, 1200001],
  ] as const;
  for (const [label, second, seventeenth] of values) {
    expect(minimum(label, 1)).toBe(0);
    expect(minimum(label, 2), label).toBe(second);
    expect(minimum(label, 17), label).toBe(seventeenth);
    let last = -1;
    for (let i = 1; i <= 100; i++) {
      const n = minimum(label, i);
      if (n === null) break;
      expect(n).toBeGreaterThan(last);
      last = n;
    }
  }
  expect(minimum("Bard", 20)).toBe(1800001);
  expect(minimum("Monk", 18)).toBeNull();
  expect(minimum("Druid", 15)).toBeNull();
  expect(minimum("Other", 1)).toBeNull();
});
it("04.10 keeps the exact minimum and recalculates a one-point or multi-level loss for only the selected class", () => {
  const start = build(["Fighter", "Thief"], 18002, 5);
  for (const [amount, level] of [
    [1, 5],
    [2, 4],
    [16001, 2],
    [16002, 1],
    [18002, 1],
  ]) {
    const r = act(start, { kind: "remove", slot: 1, amount });
    expect(r.classes[0]).toMatchObject({ xp: 18002 - amount, level });
    expect(r.classes[1]).toEqual(start[1]);
  }
  expect(() => act(start, { kind: "remove", amount: 18003, slot: 1 })).toThrow(
    /zero/,
  );
  expect(() =>
    act([{ ...start[0], xp: null }], { kind: "award", amount: 1 }),
  ).toThrow(/starting/);
});
it("04.10 splits whole XP with every combination of capped or open careers and discards remainders", () => {
  for (const count of [1, 2, 3]) {
    const labels = ["Fighter", "Magic-User", "Thief"].slice(0, count);
    for (let mask = 0; mask < 1 << count; mask++) {
      const classes = build(labels);
      for (let i = 0; i < count; i++)
        if (mask & (1 << i)) classes[i].xp = minimum(labels[i], 2);
      for (const amount of [1, 2, 100, 101, 600, 10000]) {
        const result = act(classes, { kind: "award", amount });
        const gains = result.allocation.map((a) => a.gain);
        expect(gains).toEqual(
          labels.map((label, i) =>
            mask & (1 << i)
              ? 0
              : Math.min(minimum(label, 2)!, Math.floor(amount / count)),
          ),
        );
        expect(gains.reduce((n, v) => n + v, result.lost)).toBe(amount);
        expect(result.classes.every((c) => c.level === 1)).toBe(true);
      }
    }
  }
});
it("04.10 keeps simultaneous caps through training, and awards only the latest sequential career", () => {
  const both = act(build(["Fighter", "Thief"]), {
    kind: "award",
    amount: 9000,
  });
  const request = act(both.classes, { kind: "request", slot: 1 }, both.state);
  const approval = act(
    both.classes,
    { kind: "approve", id: "event", payee: "", day: "2027-01-02", fee: 0 },
    request.state,
    {},
    "dm",
  );
  const end = act(
    both.classes,
    { kind: "complete", id: "event" },
    approval.state,
    {},
    "scheduler",
  );
  expect(end.classes.map((c) => c.level)).toEqual([2, 1]);
  expect(end.state.locks).toEqual({ 2: 1 });
  const award = act(end.classes, { kind: "award", amount: 101 }, end.state);
  expect(award.classes.map((c) => c.xp)).toEqual([2051, 1251]);
  expect(award.lost).toBe(51);
  const sequence = build(["Fighter", "Magic-User"]).map((c) => ({
    ...c,
    kind: "single" as const,
  }));
  expect(
    act(sequence, { kind: "award", amount: 101 }).classes.map((c) => c.xp),
  ).toEqual([0, 101]);
});
it("04.10 checks racial limits before splitting, permits a specific DM exception and records the resulting ruling", () => {
  const fields = { race: "Dwarf", strength: 12 };
  const classes = fighter(70001, 7);
  const rows = progressRows(
    { classes, name: "Test", fields },
    initialProgress(),
  );
  expect(rows[0].restricted).toBe(true);
  const award = { kind: "award" as const, amount: 55000 };
  expect(act(classes, award, initialProgress(), fields).lost).toBe(55000);
  const permit = { kind: "permit" as const, slot: 1 };
  expect(() => act(classes, permit, initialProgress(), fields)).toThrow(/DM/);
  const allowed = act(classes, permit, initialProgress(), fields, "dm");
  const earned = act(classes, award, allowed.state, fields);
  expect(earned.lost).toBe(0);
  const request = act(
    earned.classes,
    { kind: "request", slot: 1 },
    earned.state,
    fields,
  );
  const approval = act(
    earned.classes,
    { kind: "approve", id: "event", payee: "", day: "2027-01-03", fee: 0 },
    request.state,
    fields,
    "dm",
  );
  const completed = act(
    earned.classes,
    { kind: "complete", id: "event" },
    approval.state,
    fields,
    "scheduler",
  );
  expect(completed.exceptions).toContain(rows[0].problem!.id);
  expect(completed.state.permissions).toEqual({});
});
