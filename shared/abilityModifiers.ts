import type { Career, SheetPatch } from "./characterSheet";
import { canonicalCharacterClass } from "./characterClasses";
import { ancestry } from "./characterRules";
import { unlocks, slotsFor } from "./spellSlots";

type ClassName = ReturnType<typeof canonicalCharacterClass>;
type ClassLevel = { name: ClassName; level: number | null };
type Score = number | null | undefined;

// Direct table lookups only. Unlisted and incomplete inputs have no result.
function inRange(value: Score, low: number, high = 18): value is number {
  return (
    value != null && Number.isInteger(value) && value >= low && value <= high
  );
}
function fighter(name: ClassName) {
  return name === "Fighter" || name === "Paladin" || name === "Ranger";
}

// PHB p. 9 and DMG p. 145. Weight is an adjustment in coins, not a total.
// Doors are [successful faces, die size]. The second chance is for a
// locked, barred or magically held door and permits a single attempt.
type Chance = readonly [successes: number, sides: number];
type StrengthRow = readonly [
  hit: number,
  damage: number,
  weight: number,
  doors: Chance,
  bend: number,
  locked?: Chance,
];
const strengthRows: readonly [through: number, row: StrengthRow][] = [
  [3, [-3, -1, -350, [1, 6], 0]],
  [5, [-2, -1, -250, [1, 6], 0]],
  [7, [-1, 0, -150, [1, 6], 0]],
  [9, [0, 0, 0, [2, 6], 1]],
  [11, [0, 0, 0, [2, 6], 2]],
  [13, [0, 0, 100, [2, 6], 4]],
  [15, [0, 0, 200, [2, 6], 7]],
  [16, [0, 1, 350, [3, 6], 10]],
  [17, [1, 1, 500, [3, 6], 13]],
  [18, [1, 2, 750, [3, 6], 16]],
  [19, [3, 7, 4500, [7, 8], 50, [3, 6]]],
  [20, [3, 8, 5000, [7, 8], 60, [3, 6]]],
  [21, [4, 9, 6000, [9, 10], 70, [4, 6]]],
  [22, [4, 10, 7500, [11, 12], 80, [4, 6]]],
  [23, [5, 11, 9000, [11, 12], 90, [5, 6]]],
  [24, [6, 12, 12000, [19, 20], 100, [7, 8]]],
];
const exceptional: readonly [
  through: number,
  band: string,
  row: StrengthRow,
][] = [
  [50, "01–50", [1, 3, 1000, [3, 6], 20]],
  [75, "51–75", [2, 3, 1250, [4, 6], 25]],
  [90, "76–90", [2, 4, 1500, [4, 6], 30]],
  [99, "91–99", [2, 5, 2000, [4, 6], 35, [1, 6]]],
  [100, "00", [3, 6, 3000, [5, 6], 40, [2, 6]]],
];

function strength(
  score: Score,
  percentile: Score,
  eligible: boolean,
  monk: boolean,
) {
  if (!inRange(score, 3, 24)) return;
  const entered = score === 18 && percentile != null;
  if (entered && !inRange(percentile, 1, 100)) return;
  const special =
    entered && eligible
      ? exceptional.find(([max]) => percentile <= max)
      : undefined;
  const row = special?.[2] ?? strengthRows.find(([max]) => score <= max)?.[1];
  if (!row) return;
  const [hit, damage, weight, doors, bend, locked] = row;
  return {
    hit: monk ? Math.min(hit, 0) : hit,
    damage: monk ? Math.min(damage, 0) : damage,
    weight,
    doors,
    bend,
    locked,
    band: special?.[1],
    checkPercentile: entered && !eligible,
    giant: score > 18,
  };
}

// PHB pp. 10, 15–17. These limits apply to extra languages, not racial tongues.
function languages(score: Score, race: SheetPatch["race"]) {
  if (!inRange(score, 3)) return;
  const base = [0, 0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 6, 7][score - 3];
  switch (ancestry(race).race?.toLowerCase().replace("-", "")) {
    case "human":
      return { base, count: base };
    case "dwarf":
    case "gnome":
    case "halforc":
      return { base, count: Math.min(base, 2) };
    case "elf":
      return { base, count: Math.max(0, score - 15) };
    case "halfelf":
    case "halfling":
      return { base, count: Math.max(0, score - 16) };
    default:
      return { base, count: undefined };
  }
}

// PHB pp. 10, 25–26. Table II explicitly extends beyond 18.
const arcaneSpells = {
  "Magic-User": unlocks("Magic-User"),
  Illusionist: unlocks("Illusionist"),
  Ranger: unlocks("Ranger · Magic-User"),
};
function arcane(score: Score, { name, level }: ClassLevel) {
  if (name !== "Magic-User" && name !== "Illusionist" && name !== "Ranger")
    return;
  const levels = arcaneSpells[name];
  // Intelligence affects learning but does not gate a spell level.
  const current =
    level == null ? undefined : levels.filter((l) => l <= level).length;
  const index = inRange(score, 9, 25)
    ? [9, 12, 14, 16, 17, 18, 25].findIndex((max) => score <= max)
    : -1;
  return {
    name,
    spells: {
      current,
      firstLevel: levels[0],
      learn: [35, 45, 55, 65, 75, 85, 95][index],
      minimum: [4, 5, 6, 7, 8, 9, 10][index],
      maximum: [6, 7, 9, 11, 14, 18, "all" as const][index],
    },
  };
}

// PHB pp. 11, 20–21. Bonus slots are cumulative, but only apply to
// spell levels the individual career has actually reached.
function divine(score: Score, { name, level }: ClassLevel) {
  if (name !== "Cleric" && name !== "Druid") return;
  const slots = slotsFor(name, level, score);
  const current =
    level == null ? undefined : slots.filter((s) => s.capacity > 0).length;
  return {
    name,
    spells: {
      current,
      failure: inRange(score, 9) ? Math.max(0, 13 - score) * 5 : undefined,
      bonuses: slots
        .map(({ rank, potentialBonus, from }) => ({
          rank,
          slots: potentialBonus,
          from,
          active: current != null && rank <= current,
        }))
        .filter((b) => b.slots > 0),
    },
  };
}

// PHB pp. 11–12, 28–31, 118. Thief adjustments are percentage points.
const thiefRows = [
  [-15, -10, -10, -20, -10],
  [-10, -5, -10, -15, -5],
  [-5, 0, -5, -10, 0],
  [0, 0, 0, -5, 0],
  [0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0],
  [0, 5, 0, 0, 0],
  [5, 10, 0, 5, 5],
  [10, 15, 5, 10, 10],
];
export function thiefAdjustments(score: Score) {
  return inRange(score, 9) ? thiefRows[score - 9] : undefined;
}
function dexterity(score: Score, classes: ClassLevel[], monk: boolean) {
  if (!inRange(score, 3)) return;
  const missile = score < 6 ? score - 6 : Math.max(0, score - 15);
  const defense = score < 7 ? 7 - score : Math.min(0, 14 - score);
  const thief = classes.some(
    ({ name, level }) =>
      name === "Thief" ||
      name === "Bard" ||
      (name === "Assassin" && level != null && level >= 3),
  );
  const row = thiefAdjustments(score);
  return {
    missile,
    // DMG pp. 28, 62. Reducing personal surprise removes segments.
    // A lower AC is better, while a higher saving throw roll is better.
    surpriseSegments: missile === 0 ? 0 : -missile,
    dodgeSave: defense === 0 ? 0 : -defense,
    armorClass: monk ? 0 : defense,
    hasSkills: thief || monk,
    skills:
      (thief || monk) && row
        ? {
            pickPockets: thief ? row[0] : undefined,
            openLocks: row[1],
            findTraps: row[2],
            moveSilently: row[3],
            hide: row[4],
          }
        : undefined,
  };
}

// PHB pp. 12, 19–32, 117–118. Keep the per-die adjustment separate from
// level gains and from the final, already adjusted HP on the paper sheet.
const lastDie: Record<Exclude<ClassName, "Other">, number> = {
  Cleric: 9,
  Druid: 14,
  Fighter: 9,
  Paladin: 9,
  Ranger: 10,
  "Magic-User": 11,
  Illusionist: 10,
  Thief: 10,
  Assassin: 15,
  Monk: 17,
  Bard: 11,
};
function constitution(score: Score, classes: ClassLevel[]) {
  if (!inRange(score, 3)) return;
  const perDie = score === 3 ? -2 : score <= 6 ? -1 : Math.max(0, score - 14);
  return {
    shock: [35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 85, 88, 91, 95, 97, 99][
      score - 3
    ],
    resurrection: [
      40, 45, 50, 55, 60, 65, 70, 75, 80, 85, 90, 92, 94, 96, 98, 100,
    ][score - 3],
    dice: classes.flatMap(({ name, level }) =>
      name === "Other"
        ? []
        : [
            {
              name,
              adjustment: fighter(name) ? perDie : Math.min(2, perDie),
              first: name === "Bard" ? 2 : 1,
              last: lastDie[name],
              flat: level != null && level > lastDie[name],
            },
          ],
    ),
  };
}

// PHB p. 13. Public ability modifiers only, never the state of any NPC.
const charismaRows = [
  [1, -30, -25],
  [1, -25, -20],
  [2, -20, -15],
  [2, -15, -10],
  [3, -10, -5],
  [3, -5, 0],
  [4, 0, 0],
  [4, 0, 0],
  [4, 0, 0],
  [5, 0, 0],
  [5, 0, 5],
  [6, 5, 10],
  [7, 15, 15],
  [8, 20, 25],
  [10, 30, 30],
  [15, 40, 35],
];
export function loyaltyAdjustment(score: Score) {
  return inRange(score, 3) ? charismaRows[score - 3][1] : undefined;
}
function charisma(score: Score, classes: ClassLevel[]) {
  if (!inRange(score, 3)) return;
  const [base, loyalty, reaction] = charismaRows[score - 3];
  let limit = base;
  for (const { name, level } of classes) {
    if (level == null) continue;
    if (name === "Ranger" && level < 8) limit = 0;
    if (name === "Monk") limit = Math.min(limit, level < 6 ? 0 : level - 4);
    if (name === "Bard" && level < 23)
      limit = Math.min(limit, Math.max(0, Math.floor((level - 2) / 3)));
  }
  return { base, limit, loyalty, reaction };
}

export function abilityModifiers(
  fields: SheetPatch,
  careers: readonly Pick<Career, "label" | "level">[],
  allowPercentile = false,
) {
  const classes = careers.map(({ label, level }) => ({
    name: canonicalCharacterClass(label),
    level,
  }));
  const monk = classes.some((c) => c.name === "Monk");
  const wis = fields.wisdom;
  return {
    monk,
    unknownClass: !classes.length || classes.some((c) => c.name === "Other"),
    missingLevel: classes.some((c) => c.level == null),
    strength: strength(
      fields.strength,
      fields.exceptionalStrength,
      allowPercentile || classes.some((c) => fighter(c.name)),
      monk,
    ),
    intelligence: {
      languages: languages(fields.intelligence, fields.race),
      arcane: classes
        .map((c) => arcane(fields.intelligence, c))
        .filter((v) => v !== undefined),
    },
    wisdom: {
      mental: inRange(wis, 3)
        ? [-3, -2, -1, -1, -1, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3, 4][wis - 3]
        : undefined,
      divine: classes.map((c) => divine(wis, c)).filter((v) => v !== undefined),
    },
    dexterity: dexterity(fields.dexterity, classes, monk),
    constitution: constitution(fields.constitution, classes),
    charisma: charisma(fields.charisma, classes),
  };
}
