import type { ShopVisit } from "./provisioner";

// AD&D 1e DMG pp. 103–104, NPC cleric prices. Standard wound spells
// have a fixed fee per casting, including when HP reach the sheet maximum.
export const cures = [
  {
    id: "light",
    name: "Cure Light Wounds",
    level: 1,
    dice: 1,
    bonus: 0,
    gp: 100,
  },
  {
    id: "serious",
    name: "Cure Serious Wounds",
    level: 4,
    dice: 2,
    bonus: 1,
    gp: 350,
  },
  {
    id: "critical",
    name: "Cure Critical Wounds",
    level: 5,
    dice: 3,
    bonus: 3,
    gp: 600,
  },
] as const;
export type Cure = (typeof cures)[number]["id"];
export const defaultCures: readonly Cure[] = ["light"];
export const templeLimit = (size: string) => (size === "City" ? 7 : 4);
export function templeSpells(
  selected: readonly Cure[] = defaultCures,
  limit = 7,
) {
  return cures.filter((c) => c.level <= limit && selected.includes(c.id));
}
export function healingDice(cure: (typeof cures)[number]) {
  return cure.dice + "d8" + (cure.bonus ? " + " + cure.bonus : "");
}
export type TempleMenu = {
  maxSpellLevel: 4 | 7;
  spells: Cure[];
  quoteId: string;
  balance: number;
  hp: number | null;
  max: number | null;
};
export type TempleOrder = ShopVisit & {
  commandId: string;
  quoteId: string;
  choice: Cure | "donate";
  donation?: number; // value in copper
};
export type TempleReceipt = {
  name: string;
  temple: string;
  place: string;
  choice: TempleOrder["choice"];
  cost: number;
  when: number;
  healing?: { roll: number; before: number; after: number; max: number };
};
export type TempleHistory = { donations: TempleReceipt[] };
