import {
  abilities,
  fieldNames,
  objectKeys,
  type SheetFields,
} from "./characterSheet.ts";

export const categories = [
  "Injury",
  "Poison",
  "Disease",
  "Spell",
  "Curse",
  "Item",
  "Other",
] as const;
export const targets = [
  ...abilities,
  "armorClass",
  "currentHp",
  "maximumHp",
  "attack",
  "damage",
  "saves",
  "save0",
  "save1",
  "save2",
  "save3",
  "save4",
  "movement",
] as const;
export type Target = (typeof targets)[number];
export type Adjustment = { target: Target; mode: "add" | "set"; value: number };
const extra = {
  attack: "Attack rolls",
  damage: "Damage",
  saves: "All saving throws",
  save0: "Save vs. paralysis, poison or death magic",
  save1: "Save vs. petrification or polymorph",
  save2: "Save vs. rod, staff or wand",
  save3: "Save vs. breath weapon",
  save4: "Save vs. spell",
  movement: "Movement (inches)",
};
export const targetLabel = (t: Target) => ({ ...fieldNames, ...extra })[t];
export type EffectInput = {
  name: string;
  category: (typeof categories)[number];
  source: string;
  notes: string;
  privateNote?: string;
  scope: string;
  blocks: boolean;
  combine: boolean;
  adjustments: Adjustment[];
  delay: number;
  duration: number | null;
};
export type ConditionChange =
  ({ kind: "add" } & EffectInput) | { kind: "end"; id: string };
export type Condition = Omit<EffectInput, "delay" | "duration" | "combine"> & {
  id: string;
  by: "dm" | "player";
  start: number;
  until: number | null;
  ended: number | null;
  endedBy?: "dm" | "player";
};
export type ConditionBook = {
  characterId: string;
  revision: number;
  sheetRevision: number;
  now: number;
  entries: Condition[];
};
export function phase(c: Condition, now: number) {
  if (c.ended !== null) return c.ended < c.start ? "Canceled" : "Ended";
  if (c.start > now) return "Scheduled";
  return c.until !== null && now >= c.until ? "Expired" : "Active";
}
export function nextBoundary(entries: Condition[], now: number) {
  let next = Infinity;
  for (const c of entries) {
    if (c.ended !== null) continue;
    if (c.start > now) next = Math.min(next, c.start);
    if (c.until !== null && c.until > now) next = Math.min(next, c.until);
  }
  return next;
}
export const canEnd = (c: Condition, dm: boolean) => dm || c.by === "player";
// Career eligibility is always based on the permanent paper record.
export function castingSheet<T extends { fields: SheetFields }>(
  sheet: T,
  entries: Condition[],
  now: number,
): T {
  const { wisdom } = effectiveStats(sheet.fields, entries, now).fields;
  return { ...sheet, fields: { ...sheet.fields, wisdom } };
}
const isAbility = (t: Target) => abilities.some((k) => k === t);
export function bounds(t: Target): [number, number] {
  if (isAbility(t)) return [1, 25];
  if (t === "currentHp") return [-99999, 99999];
  if (t === "maximumHp") return [1, 99999];
  if (t === "armorClass") return [-100, 100];
  return [0, 100];
}
export const canSet = (t: Target) =>
  !["attack", "damage"].includes(t) && !t.startsWith("save");
function check(value: unknown, reason: string): asserts value {
  if (!value) throw Error(reason);
}
function clean(value: string, max: number, required = false) {
  check(
    typeof value === "string" &&
      value.length <= max &&
      (!required || !!value.trim()),
    "Check the condition name, source and note lengths.",
  );
  return value.trim();
}
function minutes(n: number, min: number) {
  check(
    Number.isSafeInteger(n) && n >= min && n <= 5256000,
    "Use whole minutes up to ten years.",
  );
  return n * 60000;
}
function overlaps(a: Target, b: Target) {
  return (
    a === b ||
    (a === "saves" && b.startsWith("save")) ||
    (b === "saves" && a.startsWith("save"))
  );
}
export function changeCondition(
  entries: Condition[],
  input: ConditionChange,
  by: "player" | "dm",
  id: string,
  now: number,
): Condition {
  if (input.kind === "end") {
    objectKeys(input, ["kind", "id"]);
    const old = entries.find((c) => c.id === input.id);
    check(
      old && old.ended === null && (old.until === null || old.until > now),
      "This condition already ended or expired.",
    );
    check(canEnd(old, by === "dm"), "Only the DM can end this condition.");
    return { ...old, ended: now, endedBy: by };
  }
  check(input.kind === "add", "Choose an operation.");
  objectKeys(input, [
    "kind",
    "name",
    "category",
    "source",
    "notes",
    "privateNote",
    "scope",
    "blocks",
    "combine",
    "adjustments",
    "delay",
    "duration",
  ]);
  check(
    categories.includes(input.category) &&
      typeof input.blocks === "boolean" &&
      typeof input.combine === "boolean",
    "Check category and condition options.",
  );
  check(
    by === "dm" || (!input.blocks && input.privateNote === undefined),
    "Only the DM can restrict play or write a private ruling.",
  );
  const start = now + minutes(input.delay, 0);
  const until =
    input.duration === null ? null : start + minutes(input.duration, 1);
  const scope = clean(input.scope, 160);
  check(
    !scope || !input.blocks,
    "Only an unconditional restriction can block map adventures.",
  );
  const adjustments: Adjustment[] = [];
  check(
    Array.isArray(input.adjustments) &&
      input.adjustments.length <= targets.length,
    "Check the list of effects.",
  );
  for (const a of input.adjustments) {
    objectKeys(a, ["target", "mode", "value"]);
    const { target, mode, value } = a;
    check(
      targets.includes(target) && Number.isSafeInteger(value),
      "Choose a statistic and whole number.",
    );
    check(
      !adjustments.some((b) => overlaps(target, b.target)),
      "Use only one change for the same statistic.",
    );
    if (mode === "set") {
      const [low, high] = bounds(target);
      check(
        canSet(target) && value >= low && value <= high,
        "Choose a valid replacement value.",
      );
    } else
      check(
        mode === "add" &&
          value !== 0 &&
          Math.abs(value) <=
            (target === "currentHp" || target === "maximumHp" ? 99999 : 100),
        "Use a nonzero adjustment within range.",
      );
    if (!scope)
      for (const old of entries) {
        if (
          old.ended !== null ||
          old.scope ||
          (old.until !== null && old.until <= start) ||
          (until !== null && until <= old.start)
        )
          continue;
        for (const b of old.adjustments) {
          if (!overlaps(b.target, target)) continue;
          check(
            mode === "add" && b.mode === "add",
            "End the overlapping effect or record this as situational. Replacement values cannot stack.",
          );
          check(
            input.combine,
            "Overlaps " +
              old.name +
              ". Confirm that these adjustments stack or record a situation.",
          );
        }
      }
    adjustments.push({ target, mode, value });
  }
  return {
    id,
    by,
    name: clean(input.name, 80, true),
    category: input.category,
    source: clean(input.source, 120, true),
    notes: clean(input.notes, 500),
    ...(input.privateNote !== undefined
      ? { privateNote: clean(input.privateNote, 500) }
      : {}),
    blocks: input.blocks,
    scope,
    adjustments,
    start,
    until,
    ended: null,
  };
}
export function visibleCondition(c: Condition, dm: boolean) {
  if (dm) return c;
  const { privateNote, ...publicFields } = c;
  return publicFields;
}
export function effectText(a: Adjustment) {
  return (
    targetLabel(a.target) +
    " " +
    (a.mode === "set" ? "= " : a.value > 0 ? "+" : "") +
    a.value
  );
}
// Always derive from the latest permanent record. No reversal arithmetic,
// inferred damage, automatic stacking decision, or ability-based HP/AC edit.
export function effectiveStats(
  base: SheetFields,
  entries: Condition[],
  now: number,
) {
  const active = entries.filter((c) => phase(c, now) === "Active");
  const effects = active.filter((c) => !c.scope).flatMap((c) => c.adjustments);
  const fields = { ...base };
  const warnings: string[] = [];
  function adjusted(target: Target, value: number | undefined) {
    const matching = effects.filter((a) => a.target === target);
    if (!matching.length) return value;
    const set = matching.find((a) => a.mode === "set");
    const result = set
      ? set.value
      : value === undefined
        ? undefined
        : value + matching.reduce((n, a) => n + a.value, 0);
    const [lo, hi] = bounds(target);
    if (result === undefined || result < lo || result > hi) {
      warnings.push(
        targetLabel(target) +
          " needs a DM ruling. The base value is missing or the result is outside the supported range.",
      );
      return undefined;
    }
    return result;
  }
  for (const key of [
    ...abilities,
    "currentHp",
    "maximumHp",
    "armorClass",
  ] as const) {
    if (effects.some((a) => a.target === key)) {
      const next = adjusted(key, base[key]);
      if (next === undefined) delete fields[key];
      else fields[key] = next;
    }
  }
  if (fields.strength !== 18 || base.strength !== 18)
    delete fields.exceptionalStrength;
  if (
    fields.currentHp != null &&
    fields.maximumHp != null &&
    fields.currentHp > fields.maximumHp
  )
    warnings.push(
      "Current HP exceeds the adjusted maximum. Check temporary HP with the DM.",
    );
  const roll = (key: Target) =>
    effects.filter((a) => a.target === key).reduce((n, a) => n + a.value, 0);
  return {
    fields,
    active,
    warnings,
    attack: roll("attack"),
    damage: roll("damage"),
    saves: (["save0", "save1", "save2", "save3", "save4"] as const).map(
      (t) => roll("saves") + roll(t),
    ),
    movement: (speed: number | undefined) => adjusted("movement", speed),
    movementMode: effects.find((a) => a.target === "movement")?.mode,
  };
}
