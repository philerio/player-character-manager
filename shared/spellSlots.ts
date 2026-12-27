import type { Career } from "./characterSheet.ts";
import { canonicalCharacterClass } from "./characterClasses.ts";

export type Tradition = "Cleric" | "Druid" | "Magic-User" | "Illusionist";
type Table = {
  career: string;
  tradition: Tradition;
  first: number;
  rows: string[];
};
// PHB pp. 20–21, 24–26 and 117. One row per class level from 'first'.
// Each digit is the number of base slots at the corresponding spell level.
// Retain the last printed row for higher levels without inventing growth.
function table(
  career: string,
  tradition: Tradition,
  first: number,
  rows: string,
): Table {
  return { career, tradition, first, rows: rows.split(" ") };
}
export const progressions = {
  Cleric: table(
    "Cleric",
    "Cleric",
    1,
    "1 2 21 32 331 332 3321 3332 44321 44332 544321 655322 666422 666532 777542 7776531 8886531 8887641 9997642 9998752 9999862 9999963 9999973 9999983 9999984 9999994 9999995 9999996 9999997",
  ),
  Druid: table(
    "Druid",
    "Druid",
    1,
    "2 21 321 422 432 4321 4431 4432 54321 54332 553321 5544321 6555432 6666543",
  ),
  "Magic-User": table(
    "Magic-User",
    "Magic-User",
    1,
    "1 2 21 32 421 422 4321 4332 43321 44322 44433 444441 555442 5554421 5555521 55555321 55555332 555553321 555553331 555554332 555554442 555555443 555555553 555555554 555555555 666655555 666666655 666666666 777766666",
  ),
  Illusionist: table(
    "Illusionist",
    "Illusionist",
    1,
    "1 2 21 32 421 431 432 4321 53321 54321 54332 554321 554322 5543221 5544222 5554322 5555322 5555332 5555432 5555433 5555543 5555554 5555555 6666555 6666666 7777666",
  ),
  Paladin: table(
    "Paladin",
    "Cleric",
    9,
    "1 2 21 22 221 321 3211 3311 3321 3331 3332 3333",
  ),
  "Ranger · Druid": table("Ranger", "Druid", 8, "1 1 2 2 21 21 22 22 221 222"),
  "Ranger · Magic-User": table(
    "Ranger",
    "Magic-User",
    9,
    "1 1 2 21 21 22 22 22 22",
  ),
  Bard: table(
    "Bard",
    "Druid",
    1,
    "1 2 3 31 32 33 331 332 333 3331 3332 3333 33331 33332 33333 43333 44333 44433 54443 54444 55444 55544 55555",
  ),
};
export type Source = keyof typeof progressions;
export const sources = Object.keys(progressions) as Source[];
export function usesBook(source: Source) {
  const tradition = progressions[source].tradition;
  return tradition === "Magic-User" || tradition === "Illusionist";
}
export function sourcesFor(classes: Career[]) {
  return sources.filter((key) =>
    classes.some(
      (c) => canonicalCharacterClass(c.label) === progressions[key].career,
    ),
  );
}
export function unlocks(source: Source) {
  const { first, rows } = progressions[source];
  return Array.from(
    rows.at(-1)!,
    (_, i) => first + rows.findIndex((row) => row.length > i),
  );
}
// Physical PHB p. 20 and Wisdom tables p. 11. The PDF misplaced * at
// fifth level. The DM applies these minimums to the Cleric career alone.
export function requiredWisdom(source: Source, rank: number) {
  if (source !== "Cleric") return 0;
  return rank === 7 ? 18 : rank === 6 ? 17 : 0;
}
export function wisdomBonuses(score?: number | null) {
  return score != null && score >= 9 && score <= 18
    ? [1, 1, 2, 2, 3, 4].slice(0, Math.max(0, score - 12))
    : [];
}
export function slotsFor(
  source: Source,
  level: number | null | undefined,
  wisdom?: number | null,
) {
  const { first, rows } = progressions[source];
  const row =
    level == null || level < first
      ? ""
      : rows[Math.min(rows.length - 1, level - first)];
  const bonuses =
    source === "Cleric" || source === "Druid" ? wisdomBonuses(wisdom) : [];
  return unlocks(source).map((from, i) => {
    const rank = i + 1,
      base = Number(row[i] ?? 0),
      required = requiredWisdom(source, rank);
    const potentialBonus = bonuses.filter((n) => n === rank).length;
    const bonus = base ? potentialBonus : 0;
    const locked = required > (wisdom ?? 0);
    return {
      rank,
      from,
      base,
      bonus,
      potentialBonus,
      required,
      locked,
      capacity: locked ? 0 : base + bonus,
    };
  });
}
export type Slots = ReturnType<typeof slotsFor>;
export function classSlots(
  source: Source,
  active: Career[],
  wisdom?: number | null,
) {
  const career = active.find(
    (c) => canonicalCharacterClass(c.label) === progressions[source].career,
  );
  return slotsFor(source, career?.level, wisdom);
}
