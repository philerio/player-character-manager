import {
  abilities,
  fieldNames,
  objectKeys,
  sequential,
  type Career,
  type SheetPatch,
  type RuleDecision,
} from "./characterSheet.ts";
import { canonicalCharacterClass } from "./characterClasses.ts";

type Score = (typeof abilities)[number];
type ClassName = ReturnType<typeof canonicalCharacterClass>;
export const raceNames = [
  "Human",
  "Dwarf",
  "Elf",
  "Gnome",
  "Half-Elf",
  "Halfling",
  "Half-Orc",
] as const;
export type Race = (typeof raceNames)[number];
export const raceOptions = [
  ...raceNames,
  "Hairfoot Halfling",
  "Stout Halfling",
  "Tallfellow Halfling",
];
export const alignments = [
  "Lawful Good",
  "Neutral Good",
  "Chaotic Good",
  "Lawful Neutral",
  "True Neutral",
  "Chaotic Neutral",
  "Lawful Evil",
  "Neutral Evil",
  "Chaotic Evil",
];
function normal(s?: string | null) {
  return (s ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\s–—()-]/g, "");
}
export function ancestry(value: SheetPatch["race"]) {
  const key = normal(value);
  const branch = ["Hairfoot", "Tallfellow", "Stout"].find((b) =>
    [normal(b), normal(b) + "halfling", "halfling" + normal(b)].includes(key),
  );
  const aliases: Record<string, Race> = {
    dwarven: "Dwarf",
    elven: "Elf",
    gnomish: "Gnome",
    halfelven: "Half-Elf",
    halforcish: "Half-Orc",
  };
  const race: Race | undefined = branch
    ? "Halfling"
    : (raceNames.find((r) => normal(r) === key) ??
      (Object.hasOwn(aliases, key) ? aliases[key] : undefined));
  return { race, branch };
}
function alignment(value: SheetPatch["alignment"]) {
  const key = normal(value);
  if (["n", "tn", "neutral", "trueneutral"].includes(key))
    return "True Neutral";
  return alignments.find(
    (a) =>
      normal(a) === key ||
      a
        .split(" ")
        .map((w) => w[0])
        .join("")
        .toLowerCase() === key,
  );
}

// PHB pp. 9, 13–17. Bounds apply to adjusted paper scores. Strength is
// encoded as score × 100 + percentile for comparisons (18/00 = 1900).
const ranges: Record<
  Race,
  { min: number[]; max: number[]; str: [male: number, female: number] }
> = {
  Human: {
    min: [3, 3, 3, 3, 3, 3],
    max: [18, 18, 18, 18, 18, 18],
    str: [1900, 1850],
  },
  Dwarf: {
    min: [8, 3, 3, 3, 12, 3],
    max: [18, 18, 18, 17, 19, 16],
    str: [1899, 1700],
  },
  Elf: {
    min: [3, 8, 3, 7, 6, 8],
    max: [18, 18, 18, 19, 18, 18],
    str: [1875, 1600],
  },
  Gnome: {
    min: [6, 7, 3, 3, 8, 3],
    max: [18, 18, 18, 18, 18, 18],
    str: [1850, 1500],
  },
  "Half-Elf": {
    min: [3, 4, 3, 6, 6, 3],
    max: [18, 18, 18, 18, 18, 18],
    str: [1890, 1700],
  },
  Halfling: {
    min: [6, 6, 3, 8, 10, 3],
    max: [17, 18, 17, 18, 19, 18],
    str: [1700, 1400],
  },
  "Half-Orc": {
    min: [6, 3, 3, 3, 13, 3],
    max: [18, 17, 14, 17, 19, 12],
    str: [1899, 1875],
  },
};
function bound(n: number) {
  if (n === 1900) return "18/00";
  return n > 1800 ? "18/" + (n - 1800) : String(n / 100);
}
// PHB pp. 18–33, 117–118. Class entry and dual-class requirements
// are independent of any spell selection or preparation rules.
type Requirement = {
  min: Partial<Record<Score, number>>;
  prime: Score[];
  align?: string[];
  limit?: number;
};
const requirements: Record<ClassName, Requirement> = {
  Fighter: { min: { strength: 9, constitution: 7 }, prime: ["strength"] },
  Paladin: {
    min: {
      strength: 12,
      intelligence: 9,
      wisdom: 13,
      constitution: 9,
      charisma: 17,
    },
    prime: ["strength", "wisdom"],
    align: ["Lawful Good"],
  },
  Ranger: {
    min: { strength: 13, intelligence: 13, wisdom: 14, constitution: 14 },
    prime: ["strength", "intelligence", "wisdom"],
    align: alignments.slice(0, 3),
  },
  Cleric: {
    min: { wisdom: 9 },
    prime: ["wisdom"],
    align: alignments.filter((a) => a !== "True Neutral"),
  },
  Druid: {
    min: { wisdom: 12, charisma: 15 },
    prime: ["wisdom", "charisma"],
    align: ["True Neutral"],
    limit: 14,
  },
  "Magic-User": {
    min: { intelligence: 9, dexterity: 6 },
    prime: ["intelligence"],
  },
  Illusionist: {
    min: { intelligence: 15, dexterity: 16 },
    prime: ["intelligence", "dexterity"],
  },
  Thief: {
    min: { dexterity: 9 },
    prime: ["dexterity"],
    align: alignments.filter(
      (a) => a !== "Lawful Good" && a !== "Chaotic Good",
    ),
  },
  Assassin: {
    min: { strength: 12, intelligence: 11, dexterity: 12 },
    prime: ["strength", "intelligence", "dexterity"],
    align: alignments.slice(6),
    limit: 15,
  },
  Monk: {
    min: { strength: 15, wisdom: 15, dexterity: 15, constitution: 11 },
    prime: ["strength", "wisdom", "dexterity"],
    align: alignments.filter((a) => a.startsWith("Lawful")),
    limit: 17,
  },
  Bard: {
    min: {
      strength: 15,
      intelligence: 12,
      wisdom: 15,
      dexterity: 15,
      constitution: 10,
      charisma: 15,
    },
    prime: ["strength", "wisdom", "dexterity", "charisma"],
    align: alignments.filter((a) => a.includes("Neutral")),
    limit: 23,
  },
  Other: { min: {}, prime: [] },
};
const lowScoreOnly: Record<Score, ClassName> = {
  strength: "Magic-User",
  intelligence: "Fighter",
  wisdom: "Thief",
  dexterity: "Cleric",
  constitution: "Illusionist",
  charisma: "Assassin",
};
// PHB pp. 13–14, 32–33. NPC-only classes do not appear here.
const permitted: Record<Race, ClassName[]> = {
  Dwarf: ["Fighter", "Thief", "Assassin"],
  Elf: ["Fighter", "Magic-User", "Thief", "Assassin"],
  Gnome: ["Fighter", "Illusionist", "Thief", "Assassin"],
  "Half-Elf": [
    "Cleric",
    "Druid",
    "Fighter",
    "Ranger",
    "Magic-User",
    "Thief",
    "Assassin",
    "Bard",
  ],
  Halfling: ["Fighter", "Thief"],
  "Half-Orc": ["Cleric", "Fighter", "Thief", "Assassin"],
  Human: Object.keys(requirements).filter((n) => n !== "Other") as ClassName[],
};
const elven = [
  "Fighter/Magic-User",
  "Fighter/Thief",
  "Magic-User/Thief",
  "Fighter/Magic-User/Thief",
];
const combinations: Record<Race, string[]> = {
  Dwarf: ["Fighter/Thief"],
  Elf: elven,
  Gnome: ["Fighter/Illusionist", "Fighter/Thief", "Illusionist/Thief"],
  "Half-Elf": [
    ...elven,
    "Cleric/Fighter",
    "Cleric/Ranger",
    "Cleric/Magic-User",
    "Cleric/Fighter/Magic-User",
  ],
  Halfling: ["Fighter/Thief"],
  "Half-Orc": [
    "Cleric/Fighter",
    "Cleric/Thief",
    "Assassin/Cleric",
    "Fighter/Thief",
    "Assassin/Fighter",
  ],
  Human: [],
};
// undefined = unresolved, null = no printed limit.
function racialLimit(
  r: Race,
  name: ClassName,
  f: SheetPatch,
  branch?: string,
): number | null | undefined {
  function tier(score: number | null | undefined, base: number) {
    return score == null
      ? undefined
      : base + (score >= 18 ? 2 : score === 17 ? 1 : 0);
  }
  switch (r) {
    case "Human":
      return null;
    case "Dwarf":
      return name === "Fighter"
        ? tier(f.strength, 7)
        : name === "Assassin"
          ? 9
          : null;
    case "Elf":
      return name === "Fighter"
        ? tier(f.strength, 5)
        : name === "Magic-User"
          ? tier(f.intelligence, 9)
          : name === "Assassin"
            ? 10
            : null;
    case "Half-Elf":
      return name === "Fighter" || name === "Ranger"
        ? tier(f.strength, 6)
        : name === "Magic-User"
          ? tier(f.intelligence, 6)
          : name === "Cleric"
            ? 5
            : name === "Assassin"
              ? 11
              : null;
    case "Half-Orc":
      return name === "Fighter"
        ? 10
        : name === "Cleric"
          ? 4
          : name === "Thief"
            ? tier(f.dexterity, 6)
            : null;
    case "Gnome":
      if (name === "Fighter")
        return f.strength == null ? undefined : f.strength >= 18 ? 6 : 5;
      if (name === "Illusionist") {
        if (f.intelligence == null || f.dexterity == null) return;
        if (Math.min(f.intelligence, f.dexterity) < 17) return 5;
        return f.intelligence === 17 && f.dexterity === 17 ? 6 : 7;
      }
      return name === "Assassin" ? 8 : null;
    case "Halfling":
      if (name !== "Fighter") return null;
      if (f.strength == null) return;
      if (f.strength < 17 || branch === "Hairfoot") return 4;
      if (branch === "Tallfellow") return f.strength >= 18 ? 6 : 5;
      if (branch === "Stout") return f.strength >= 18 ? 5 : 4;
      return;
  }
}

export type RuleIssue = {
  id: string;
  code: string;
  message: string;
  page: string;
  approved: boolean;
};
export function assessCharacter(
  fields: SheetPatch,
  classes: Career[],
  exceptions: readonly string[] = [],
) {
  const { race, branch } = ancestry(fields.race);
  const ethic = alignment(fields.alignment);
  const names = classes.map((c) => canonicalCharacterClass(c.label));
  const sequence = sequential(classes);
  const combo = names.join("/");
  const bard = sequence && combo === "Fighter/Thief/Bard";
  const issues: RuleIssue[] = [];
  // Bind each decision to its own inputs. A changed violation must never
  // inherit a waiver for another race, class path or magnitude.
  function issue(
    code: string,
    message: string,
    page: string,
    ...values: unknown[]
  ) {
    const id = JSON.stringify([
      1,
      normal(fields.race),
      sequence,
      classes.map((c) => normal(c.label)),
      code,
      ...values,
    ]);
    issues.push({ id, code, message, page, approved: exceptions.includes(id) });
  }
  if (fields.race && !race)
    issue(
      "race",
      "Choose a standard race or ask the DM about " + fields.race + ".",
      "13–17",
    );
  if (fields.alignment && !ethic)
    issue(
      "alignment",
      "Choose a standard alignment or ask the DM about " +
        fields.alignment +
        ".",
      "33",
      fields.alignment,
    );
  let profileNeeded = false;
  if (race) {
    const rule = ranges[race];
    for (const [i, k] of abilities.entries()) {
      const n = fields[k];
      if (n == null) continue;
      if (n < rule.min[i] || n > rule.max[i])
        issue(
          "race-" + k,
          race +
            " " +
            fieldNames[k] +
            " must be " +
            rule.min[i] +
            "–" +
            rule.max[i] +
            ". Recorded " +
            n +
            ".",
          "15",
          n,
        );
      else if (k === "strength") {
        const [male, female] = rule.str;
        const value =
          n * 100 + (n === 18 ? (fields.exceptionalStrength ?? 0) : 0);
        profileNeeded = value > female && value <= male;
        if (
          value > male ||
          (value > female && fields.strengthProfile === "Female")
        )
          issue(
            "strength-maximum",
            race +
              " Strength exceeds the " +
              (fields.strengthProfile === "Female"
                ? bound(female)
                : bound(male)) +
              " maximum.",
            "9, 15",
            value,
            fields.strengthProfile,
          );
        else if (value > female && !fields.strengthProfile)
          issue(
            "strength-table",
            "Choose the character’s Strength table in Edit Sheet. The limits differ (" +
              bound(male) +
              " male, " +
              bound(female) +
              " female).",
            "9, 15",
            value,
          );
      }
    }
  }
  const fighter = names.some((n) =>
    ["Fighter", "Ranger", "Paladin"].includes(n),
  );
  if (fields.exceptionalStrength != null && !fighter)
    issue(
      "percentile",
      "Exceptional Strength requires a fighter, ranger or paladin.",
      "9",
      fields.exceptionalStrength,
    );
  if (
    !sequence &&
    classes.length > 1 &&
    race &&
    !combinations[race].includes([...names].sort().join("/"))
  )
    issue(
      "combination",
      race +
        " characters cannot advance in " +
        combo +
        " simultaneously." +
        (race === "Human"
          ? " For a change of profession, choose Sequential."
          : ""),
      "32–33",
    );
  if (names.includes("Bard") && !bard)
    issue(
      "bard-path",
      "Enter the bard’s earlier Fighter and Thief levels in that order, then Bard, under Sequential.",
      "117–118",
    );
  if (bard) {
    const [first, second] = classes;
    if (first.level != null && (first.level < 5 || first.level > 7))
      issue(
        "bard-fighter",
        "A bard leaves Fighter at level 5–7.",
        "117",
        first.level,
      );
    if (second.level != null && (second.level < 5 || second.level > 8))
      issue(
        "bard-thief",
        "A bard leaves Thief at level 5–8.",
        "117",
        second.level,
      );
  } else if (sequence) {
    if (classes.length !== 2)
      issue(
        "sequence",
        "The ordinary change of profession has two stages.",
        "33",
      );
    if (race && race !== "Human")
      issue(
        "dual-race",
        "A change of profession requires a human character.",
        "33",
      );
  }
  const current = classes.at(-1)?.level;
  const progress = classes.map((c, i) => {
    const name = names[i];
    const rule = requirements[name];
    const earlier = sequence && i < classes.length - 1;
    const active =
      !earlier ||
      bard ||
      (current != null && c.level != null && current > c.level);
    const multi = classes.length > 1 && !sequence;
    const min = { ...rule.min };
    if (name === "Cleric" && multi && race === "Half-Elf") min.wisdom = 13;
    if (sequence && !bard)
      for (const k of rule.prime)
        min[k] = Math.max(min[k] ?? 0, earlier ? 15 : 17);
    const allowed = !!race && permitted[race].includes(name);
    if (name === "Other" && c.label.trim())
      issue(
        "label-" + i,
        "Confirm the class “" + c.label + "” or enter each career separately.",
        "13, 32–33",
      );
    else if (race && !allowed && name !== "Other")
      issue(
        "class-" + i,
        race + " is not a standard player race for " + name + ".",
        "13–14",
      );
    for (const k of abilities) {
      const n = fields[k];
      if (n == null || name === "Other") continue;
      const required = Math.max(min[k] ?? 0, lowScoreOnly[k] === name ? 0 : 6);
      if (n < required)
        issue(
          "entry-" + i + "-" + k,
          name +
            " requires " +
            fieldNames[k] +
            " " +
            required +
            " or higher. Recorded " +
            n +
            ".",
          sequence ? "9–13, 33" : "9–13, 20–30",
          n,
          required,
        );
    }
    if (ethic && rule.align && !rule.align.includes(ethic))
      issue(
        "alignment-" + i,
        name +
          " requires " +
          rule.align.join(", ") +
          ". Recorded " +
          ethic +
          ".",
        "13, 27, 33, 118",
        ethic,
      );
    const cap = allowed ? racialLimit(race!, name, fields, branch) : undefined;
    const limit =
      cap == null ? (rule.limit ?? cap) : Math.min(rule.limit ?? cap, cap);
    if (
      race === "Halfling" &&
      name === "Fighter" &&
      !branch &&
      (fields.strength ?? 0) >= 17 &&
      (c.level ?? 0) > 4
    )
      issue(
        "branch",
        "Specify Hairfoot, Stout or Tallfellow Halfling in Race to check a fighter above level 4.",
        "14",
        c.level,
        fields.strength,
      );
    if (limit != null && c.level != null && c.level > limit)
      issue(
        "level-" + i,
        name +
          " level " +
          c.level +
          " exceeds the " +
          (race && cap === limit ? race + " " : "") +
          "limit of " +
          limit +
          ".",
        "14, 19, 117",
        c.level,
        limit,
      );
    return {
      name,
      level: c.level,
      earlier,
      active,
      limit,
      atLimit: limit != null && c.level != null && c.level >= limit,
    };
  });
  return {
    race,
    branch,
    sequence,
    bard,
    profileNeeded,
    progress,
    issues,
    pending: issues.filter((v) => !v.approved),
    active: classes.filter((_, i) => progress[i].active),
  };
}

export function reviewRules(
  fields: SheetPatch,
  classes: Career[],
  prior: string[] = [],
  decision?: RuleDecision,
) {
  const { issues } = assessCharacter(fields, classes, prior);
  if (decision !== undefined) {
    objectKeys(decision, ["id", "grant"]);
    const target = issues.find((i) => i.id === decision.id);
    if (
      !target ||
      typeof decision.grant !== "boolean" ||
      target.approved === decision.grant
    )
      throw Error("Review the current rule and choose a new decision.");
    target.approved = decision.grant;
  }
  return issues.filter((i) => i.approved).map((i) => i.id);
}
