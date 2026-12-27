import type { assessCharacter } from "./characterRules";
import { racialSaves } from "./characterAbilities";

// DMG 74. Each unique attack column is stored once, from AC 10 to AC −10.
// Index by the first entry, since two different columns have THAC0 20.
// prettier-ignore
const attacks = {
  11: [11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 20, 20, 20, 20, 20, 21, 22, 23, 24, 25, 26],
  10: [10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 20, 20, 20, 20, 20, 21, 22, 23, 24, 25],
  9: [9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 20, 20, 20, 20, 20, 21, 22, 23, 24],
  8: [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 20, 20, 20, 20, 20, 21, 22, 23],
  6: [6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 20, 20, 20, 20, 20, 21],
  4: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 20, 20, 20, 20],
  3: [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 20, 20, 20],
  2: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 20, 20],
  1: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 20],
  0: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20],
  [-1]: [-1, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19],
  [-2]: [-2, -1, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18],
  [-4]: [-4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16],
  [-6]: [-6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14],
} as const;

export const targetClasses = Array.from({ length: 21 }, (_, i) => 10 - i);
export function attackTarget(row: readonly number[] | undefined, ac: number) {
  if (!row || !Number.isInteger(ac) || ac < -10 || ac > 10) return;
  return row[10 - ac];
}

export const saveNames = [
  "Paralysis, poison or death magic",
  "Petrification or polymorph",
  "Rod, staff or wand",
  "Breath weapon",
  "Spell",
] as const;
type Band = readonly [
  from: number,
  attack: keyof typeof attacks,
  saves: readonly [number, number, number, number, number],
];
// DMG 74 and 79 use the same level bands for each family. Use granted
// character levels only. The last band in each family is open-ended.
// prettier-ignore
const matrices = {
  cleric: [
    [1,10,[10,13,14,16,15]],
    [4,8,[9,12,13,15,14]],
    [7,6,[7,10,11,13,12]],
    [10,4,[6,9,10,12,11]],
    [13,2,[5,8,9,11,10]],
    [16,0,[4,7,8,10,9]],
    [19,-1,[2,5,6,8,7]],
  ],
  fighter: [
    [1,10,[14,15,16,17,17]],
    [3,8,[13,14,15,16,16]],
    [5,6,[11,12,13,13,14]],
    [7,4,[10,11,12,12,13]],
    [9,2,[8,9,10,9,11]],
    [11,0,[7,8,9,8,10]],
    [13,-2,[5,6,7,5,8]],
    [15,-4,[4,5,6,4,7]],
    [17,-6,[3,4,5,4,6]],
  ],
  mage: [
    [1,11,[14,13,11,15,12]],
    [6,9,[13,11,9,13,10]],
    [11,6,[11,9,7,11,8]],
    [16,3,[10,7,5,9,6]],
    [21,1,[8,5,3,7,4]],
  ],
  thief: [
    [1,11,[13,12,14,16,15]],
    [5,9,[12,11,12,15,13]],
    [9,6,[11,10,10,14,11]],
    [13,4,[10,9,8,13,9]],
    [17,2,[9,8,6,12,7]],
    [21,0,[8,7,4,11,5]],
  ],
} as const satisfies Record<string, readonly Band[]>;

type Check = ReturnType<typeof assessCharacter>;
type Family = keyof typeof matrices;
const families = {
  Cleric: "cleric",
  Druid: "cleric",
  Fighter: "fighter",
  Paladin: "fighter",
  Ranger: "fighter",
  "Magic-User": "mage",
  Illusionist: "mage",
  Thief: "thief",
  Assassin: "thief",
  Monk: "thief",
  Bard: "cleric",
} as const satisfies Record<
  Exclude<Check["progress"][number]["name"], "Other">,
  Family
>;

function band(family: Family, level: number): Band {
  const rows: readonly Band[] = matrices[family];
  return rows
    .slice()
    .reverse()
    .find(([from]) => level >= from)!;
}

// A natural 1 fails on saves. Never clamp a base matrix entry or an attack.
function saveTarget(base: number, bonus: number) {
  return Math.max(2, base - bonus);
}

export function characterCombat(
  rules: Check,
  constitution?: number | null,
  temporary?: { attack: number; saves: number[] },
) {
  const active = rules.progress.filter((c) => c.active);
  const columns = active.flatMap(({ name, level }) => {
    if (
      name === "Other" ||
      level == null ||
      !Number.isInteger(level) ||
      level < 1 ||
      (name === "Bard" && !rules.bard)
    )
      return [];
    // PHB 118. Bard's own saves are as a druid. Only the earlier Fighter
    // level supplies attacks, even if the Thief or Bard level is higher.
    const family = families[name];
    const [, , saves] = band(family, level);
    const [from, attack] = band(name === "Monk" ? "cleric" : family, level);
    // DMG 74 optional progression, adopted for the whole fighter family.
    // Apply the second-level +1 once to the required totals (including
    // repeated 20s). The campaign keeps the last, open-ended 17+ column.
    const bonus =
      family === "fighter" && from < 17 && level === from + 1 ? 1 : 0;
    return [
      {
        name,
        level,
        source: name + " " + level,
        printed: attacks[attack],
        bonus,
        saves,
      },
    ];
  });
  const candidates = rules.bard
    ? columns.filter((c) => c.name === "Fighter")
    : columns;
  // Repeated 20s and the optional +1 can change which class supplies
  // the best target at a given AC. Never add two classes' benefits.
  const targets = candidates.length
    ? targetClasses.map((ac, i) => {
        const chosen = candidates.reduce((a, c) =>
          c.printed[i] - c.bonus < a.printed[i] - a.bonus ? c : a,
        );
        const base = chosen.printed[i] - chosen.bonus;
        return {
          ac,
          source: chosen.source,
          printed: chosen.printed[i],
          bonus: chosen.bonus,
          base,
          need: base - (temporary?.attack ?? 0),
        };
      })
    : [];
  const zero = targets.find((t) => t.ac === 0);
  const paladin = columns.some((c) => c.name === "Paladin") ? 2 : 0;
  const druid = columns.some((c) => c.name === "Druid");
  const monk = columns.find((c) => c.name === "Monk")?.level;
  const racial = racialSaves(rules.race, constitution);
  const saves = columns.length
    ? saveNames.map((label, i) => {
        const chosen = columns.reduce((a, c) =>
          c.saves[i] < a.saves[i] ? c : a,
        );
        const base = chosen.saves[i];
        const magic = i === 2 || i === 4 ? (racial?.magic ?? 0) : 0;
        const bonus = paladin + magic + (temporary?.saves[i] ?? 0);
        return {
          label,
          source: chosen.source,
          base,
          bonus,
          target: saveTarget(base, bonus),
          poison:
            i === 0 && racial?.poison
              ? saveTarget(base, bonus + racial.poison)
              : undefined,
        };
      })
    : [];
  return {
    incomplete: !columns.length || columns.length !== active.length,
    attack: zero && {
      source: zero.source,
      row: targets.map((t) => t.need),
      targets,
      baseThac0: zero.base,
      thac0: zero.need,
    },
    saves,
    paladin,
    druid,
    monk,
    racial,
  };
}
