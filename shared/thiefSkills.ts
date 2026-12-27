import { thiefAdjustments } from "./abilityModifiers";
import type { Race } from "./characterRules";

// PHB pp. 12, 28–31. Reference values before a target, equipment or
// situational ruling. Keep over-100 adjustments and fractional climbing.
const labels = [
  "Pick pockets",
  "Open locks",
  "Find / remove traps",
  "Move silently",
  "Hide in shadows",
  "Hear noise",
  "Climb walls",
  "Read languages",
];
const base = [
  [30, 25, 20, 15, 10, 10, 85],
  [35, 29, 25, 21, 15, 10, 86],
  [40, 33, 30, 27, 20, 15, 87],
  [45, 37, 35, 33, 25, 15, 88, 20],
  [50, 42, 40, 40, 31, 20, 90, 25],
  [55, 47, 45, 47, 37, 20, 92, 30],
  [60, 52, 50, 55, 43, 25, 94, 35],
  [65, 57, 55, 62, 49, 25, 96, 40],
  [70, 62, 60, 70, 56, 30, 98, 45],
  [80, 67, 65, 78, 63, 30, 99, 50],
  [90, 72, 70, 86, 70, 35, 99.1, 55],
  [100, 77, 75, 94, 77, 35, 99.2, 60],
  [105, 82, 80, 99, 85, 40, 99.3, 65],
  [110, 87, 85, 99, 93, 40, 99.4, 70],
  [115, 92, 90, 99, 99, 50, 99.5, 75],
  [125, 97, 95, 99, 99, 50, 99.6, 80],
  [125, 99, 99, 99, 99, 55, 99.7, 80],
];
const racial: Record<Race, number[]> = {
  Human: [0, 0, 0, 0, 0, 0, 0, 0],
  Dwarf: [0, 10, 15, 0, 0, 0, -10, -5],
  Elf: [5, -5, 0, 5, 10, 5, 0, 0],
  Gnome: [0, 5, 10, 5, 5, 10, -15, 0],
  "Half-Elf": [10, 0, 0, 0, 5, 0, 0, 0],
  Halfling: [5, 5, 5, 10, 15, 5, -15, -5],
  "Half-Orc": [-5, 5, 5, 0, 0, 5, 5, -10],
};
export function thiefSkills(
  name: string,
  level: number | null,
  race?: Race,
  dexterity?: number | null,
) {
  if (!["Thief", "Assassin", "Monk"].includes(name) || level == null) return;
  const effective = level - (name === "Assassin" ? 2 : 0);
  if (effective < 1) return;
  const values = base[effective - 1];
  if (!values) return { effective, rows: undefined };
  const dex = thiefAdjustments(dexterity);
  const rows = values.flatMap((value, i) => {
    if (name === "Monk" && (i === 0 || i === 7)) return [];
    const ability = i < 5 ? dex?.[i] : 0;
    const ancestry = race ? racial[race][i] : undefined;
    const total =
      ancestry != null && ability != null
        ? Math.round((value + ancestry + ability) * 10) / 10
        : undefined;
    return [{ label: labels[i], base: value, ancestry, ability, total }];
  });
  return { effective, rows };
}
