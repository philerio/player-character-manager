import {
  type CharacterSheet,
  type CareerPlan,
  type SheetPatch,
} from "../../shared/characterSheet";
import type { GearBook } from "../../shared/gear";
import type { ConditionBook } from "../../shared/conditions";
import { sheetLoad } from "../../shared/sheetLoad";
import { characterCombat } from "../../shared/characterCombat";
import { sheetWeapons, weaponAttack } from "../../shared/weaponCard";
import { weaponProfile } from "../../shared/weaponProfiles";

export const signed = (n?: number) =>
  n == null ? "—" : n > 0 ? "+" + n : String(n);

// A single calculation for the saved screen, the edit preview and paper.
// Temporary attack bonuses already lower the attack targets, including THAC0.
export function sheetValues(
  sheet: CharacterSheet,
  book?: ConditionBook,
  gear?: GearBook,
  preview?: SheetPatch,
  plan?: CareerPlan,
) {
  const {
    effects,
    values,
    classes,
    rules,
    modifiers,
    load,
    temporaryMovement,
    speedText,
  } = sheetLoad(sheet, book, gear, preview, plan);
  const combat = characterCombat(rules, values.constitution, effects);
  const held = (load?.rows ?? [])
    .filter((r) => r.carried && r.item.kind === "Weapon")
    .map((r) => r.item);
  const equipped = held.filter((i) => i.location === "equipped");
  const trained = sheetWeapons(values.weaponProficiencies).matched;
  const attacks = equipped.map((item) => {
    const modes = sheetWeapons(item.weapon || item.name).matched.map(
      (weapon) => {
        const roll = weaponAttack(
          weapon,
          undefined,
          "Short",
          rules.race,
          modifiers,
        );
        const profile = weaponProfile(weapon.name);
        const hit = roll.total == null ? undefined : roll.total + item.magic;
        const damage = weapon.missile ? 0 : modifiers.strength?.damage;
        const adjustment =
          damage == null ? undefined : damage + item.magic + effects.damage;
        const damageText = profile
          ? "S/M " +
            profile.small +
            " · L " +
            profile.large +
            (adjustment == null
              ? " · check STR"
              : adjustment
                ? " · " + signed(adjustment) + " damage"
                : "")
          : "Check damage";
        return {
          weapon,
          profile,
          hit,
          damageText,
          proficient: trained.includes(weapon),
        };
      },
    );
    return { item, modes };
  });
  return {
    effects,
    values,
    classes,
    rules,
    modifiers,
    combat,
    load,
    temporaryMovement,
    speedText,
    held,
    equipped,
    attacks,
  };
}
export type SheetValues = ReturnType<typeof sheetValues>;
