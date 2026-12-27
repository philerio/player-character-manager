// All scores are the adjusted values copied from the player's paper sheet.
export const abilities = [
  "strength",
  "intelligence",
  "wisdom",
  "dexterity",
  "constitution",
  "charisma",
] as const;
export type Scores = Record<(typeof abilities)[number], number>;
// Optional paper lists. These do not represent purchases or calculated loads.
export const equipmentFields = [
  "weapons",
  "armorAndShields",
  "carriedGear",
  "otherEquipment",
] as const;
export const skillFields = ["weaponProficiencies", "secondarySkills"] as const;
const lists: readonly string[] = [...equipmentFields, ...skillFields];
type ListKey = (typeof equipmentFields)[number] | (typeof skillFields)[number];
export const sheetListLimit = 4000;
export function isSheetList(key: string): key is ListKey {
  return lists.includes(key);
}
// Preserve line breaks and spaces in progress across automatic saves.
export function savedSheetValue(key: string, value: unknown) {
  return typeof value === "string" && !isSheetList(key) ? value.trim() : value;
}
export type SheetFields = Partial<Scores> &
  Partial<Record<ListKey, string>> & {
    exceptionalStrength?: number;
    strengthProfile?: string;
    race?: string;
    alignment?: string;
    heightInches?: number;
    weightLb?: number;
    currentHp?: number;
    maximumHp?: number;
    armorClass?: number;
  };
export const fieldNames: Record<keyof SheetFields, string> = {
  strength: "Strength",
  intelligence: "Intelligence",
  wisdom: "Wisdom",
  dexterity: "Dexterity",
  constitution: "Constitution",
  charisma: "Charisma",
  exceptionalStrength: "Exceptional Strength",
  strengthProfile: "Strength table",
  race: "Race",
  alignment: "Alignment",
  heightInches: "Height (inches)",
  weightLb: "Body weight (lb)",
  currentHp: "Current HP",
  maximumHp: "Maximum HP",
  armorClass: "AC",
  weapons: "Weapons",
  armorAndShields: "Armor and shields",
  carriedGear: "Carried gear",
  otherEquipment: "Other equipment",
  weaponProficiencies: "Weapon proficiencies",
  secondarySkills: "Secondary skills",
};
export type FieldKey = keyof SheetFields;
export type SheetPatch = { [K in FieldKey]?: SheetFields[K] | null };
export type CareerInput = { label: string; level: number };
export type CareerPlan = { sequential: boolean; classes: CareerInput[] };
export type RuleDecision = { id: string; grant: boolean };
export type Registration = {
  name: string;
  confirmedSameNameIds?: string[];
  targetPlayerId?: string;
  classes: CareerInput[];
  scores: Scores;
  exceptionalStrength?: number;
  clientMutationId?: string;
};
// Compare names only within a single owner's active roster. Keep the spelling
// from the paper sheet for display, including accents and punctuation.
export function registrationName(name: string) {
  return name.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase();
}
export function matchesConfirmed(ids: string[], confirmed: unknown = []) {
  return (
    Array.isArray(confirmed) &&
    confirmed.length === ids.length &&
    confirmed.every((id) => typeof id === "string") &&
    new Set(confirmed).size === ids.length &&
    ids.every((id) => confirmed.includes(id))
  );
}
export type Career = {
  slot: number;
  label: string;
  level: number | null;
  kind: "legacy" | "single" | "simultaneous";
  xp: number | null;
};
export type Review = "approved" | "correction";
export type CharacterSheet = {
  characterId: string;
  revision: number;
  name: string;
  fields: SheetFields;
  classes: Career[];
  missing: string[];
  review: Review | null;
  reviewMessage?: import("./sheetReviews").ReviewMessage;
  exceptions?: string[];
  identityVersion?: number;
  rulesVersion: number;
  scoresAdjusted: true;
};
export const requiredSheetFields = [
  ...abilities,
  "race",
  "alignment",
  "currentHp",
  "maximumHp",
  "armorClass",
] as const;
export function missingInputs(
  fields: SheetFields,
  classes: Career[],
  name: string,
) {
  const missing: string[] = [];
  if (!name.trim()) missing.push("Character name");
  if (!classes.length || classes.some((c) => !c.label.trim()))
    missing.push("Class");
  if (!classes.length || classes.some((c) => c.level === null))
    missing.push("Level");
  for (const k of requiredSheetFields)
    if (fields[k] === undefined) missing.push(fieldNames[k]);
  return missing;
}
export function objectKeys(value: unknown, allowed: readonly string[]) {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw Error("Expected named fields.");
  for (const key of Object.keys(value))
    if (!allowed.includes(key))
      throw Error("Unsupported field: " + key.slice(0, 60) + ".");
}
function integer(value: unknown, label: string, min: number, max: number) {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < min ||
    value > max
  )
    throw Error(
      label + " must be a whole number from " + min + " to " + max + ".",
    );
  return value;
}
function label(value: unknown, title: string, max = 80) {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.length > max ||
    /[\x00-\x1f]/.test(value)
  )
    throw Error("Enter " + title + " (up to " + max + " characters).");
  return value.trim();
}
// These bounds protect the data format. Rulebook eligibility is a separate
// decision and must never be inferred from a syntactically valid sheet.
export function applyFields(current: SheetFields, patch: SheetPatch) {
  objectKeys(patch, Object.keys(fieldNames));
  const next = { ...current };
  for (const key of Object.keys(patch) as FieldKey[]) {
    const value = patch[key];
    if (value === null) {
      if (abilities.some((k) => k === key))
        throw Error(fieldNames[key] + " is required.");
      delete next[key];
    } else if (key === "strengthProfile") {
      if (value !== "Male" && value !== "Female")
        throw Error("Choose a Strength table.");
      next[key] = value;
    } else if (key === "race" || key === "alignment") {
      next[key] = label(value, fieldNames[key]);
    } else if (isSheetList(key)) {
      if (
        typeof value !== "string" ||
        !value.trim() ||
        value.length > sheetListLimit ||
        /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value)
      )
        throw Error(
          fieldNames[key] +
            " must be text up to " +
            sheetListLimit +
            " characters.",
        );
      next[key] = value;
    } else {
      const [lo, hi] =
        key === "weightLb"
          ? [1, 9999]
          : key === "heightInches"
            ? [1, 999]
            : key === "exceptionalStrength"
              ? [1, 100]
              : key === "armorClass"
                ? [-100, 100]
                : key === "maximumHp"
                  ? [1, 99999]
                  : key === "currentHp"
                    ? [-99999, 99999]
                    : [1, 25];
      next[key] = integer(value, fieldNames[key], lo, hi);
    }
  }
  if (next.exceptionalStrength !== undefined && next.strength !== 18)
    throw Error(
      "Exceptional Strength requires Strength 18. Clear the percentile if Strength changed.",
    );
  if (
    next.maximumHp !== undefined &&
    next.currentHp !== undefined &&
    next.currentHp > next.maximumHp
  )
    throw Error("Current HP cannot exceed maximum HP.");
  return next;
}
export function registration(input: Registration) {
  const name = label(input.name, "a character name", 120);
  objectKeys(input.scores, abilities);
  const missing = abilities.filter((k) => input.scores[k] == null);
  if (missing.length)
    throw Error(
      name + " needs " + missing.map((k) => fieldNames[k]).join(", ") + ".",
    );
  const fields = applyFields(
    {},
    {
      ...input.scores,
      ...(input.exceptionalStrength === undefined
        ? {}
        : {
            exceptionalStrength: integer(
              input.exceptionalStrength,
              "Exceptional Strength",
              1,
              100,
            ),
          }),
    },
  );
  const classes = planClasses({ classes: input.classes, sequential: false });
  return { summary: { name, ...classSummary(classes) }, fields, classes };
}

// Multiple single-class stages are ordered from oldest to current. The
// original class rows and all their levels remain in the revision history.
export function sequential(classes: readonly Career[]) {
  return classes.length > 1 && classes.every((c) => c.kind === "single");
}
export function classSummary(classes: Career[]) {
  return {
    class: classes.map((c) => c.label).join(" / "),
    level: classes[0].level!,
    ...(classes.length > 1
      ? { classLevels: classes.map((c) => c.level!) }
      : {}),
  };
}
export function planClasses(
  input: CareerPlan,
  previous: Career[] = [],
): Career[] {
  objectKeys(input, ["classes", "sequential"]);
  if (
    typeof input.sequential !== "boolean" ||
    (input.sequential && input.classes?.length === 1)
  )
    throw Error("A change of profession requires at least two classes.");
  if (
    !Array.isArray(input.classes) ||
    !input.classes.length ||
    input.classes.length > 3
  )
    throw Error("Choose one to three classes.");
  const classes: Career[] = input.classes.map((c, i) => {
    objectKeys(c, ["label", "level"]);
    const title = label(c.label, "a class", 80);
    if (title.includes("/"))
      throw Error("Enter each class and level separately.");
    return {
      slot: i + 1,
      label: title,
      level: integer(c.level, "Level", 1, 100),
      kind:
        input.classes.length === 1 || input.sequential
          ? "single"
          : "simultaneous",
      xp: previous[i]?.xp ?? null,
    };
  });
  if (
    new Set(classes.map((c) => c.label.toLowerCase().replace(/[ -]/g, "")))
      .size !== classes.length
  )
    throw Error("Choose a different class for each progression.");
  if (
    previous.some((c) => c.xp != null) &&
    (!input.sequential ||
      classes.length <= previous.length ||
      previous.some(
        (c, i) =>
          c.kind === "simultaneous" ||
          c.label !== classes[i].label ||
          c.level !== classes[i].level,
      ))
  )
    throw Error(
      "Keep recorded careers in order. Use Experience and training to change levels.",
    );
  return classes;
}
