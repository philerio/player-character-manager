import { equipmentCatalog } from "../../shared/equipment";
import { FORCE_ARMOR_OPTIONS, FORCE_WEAPON_OPTIONS } from "./forces";
export { equipmentCatalog };
export { navItems } from "./navigation";

export const RECRUITMENT_SOLDIER_TYPES = [
  { value: "archer (longbow)", label: "Archer (Longbow)" },
  { value: "archer (shortbow)", label: "Archer (Shortbow)" },
  { value: "artillerist", label: "Artillerist" },
  { value: "crossbowman", label: "Crossbowman" },
  { value: "footman, heavy", label: "Footman, Heavy" },
  { value: "footman, light", label: "Footman, Light" },
  { value: "footman, pikeman", label: "Footman, Pikeman" },
  { value: "hobilar, heavy", label: "Hobilar, Heavy" },
  { value: "hobilar, light", label: "Hobilar, Light" },
  { value: "horseman, archer", label: "Horseman, Archer" },
  { value: "horseman, crossbowman", label: "Horseman, Crossbowman" },
  { value: "horseman, heavy", label: "Horseman, Heavy" },
  { value: "horseman, light", label: "Horseman, Light" },
  { value: "horseman, medium", label: "Horseman, Medium" },
  { value: "sapper/miner", label: "Sapper/Miner" },
  { value: "slinger", label: "Slinger" },
] as const;

export {
  SOLDIER_MONTHLY_WAGES_GP,
  soldierWageBreakdown,
} from "../../shared/soldierPay";

import {
  recruitEquipmentRules,
  RECRUIT_ARMOR_AC,
  RECRUIT_MELEE_WEAPONS,
  RECRUIT_WEAPON_ITEMS,
  RECRUIT_PIKEMAN_WEAPONS,
} from "../../shared/recruitGear";
export {
  recruitEquipmentRules,
  RECRUIT_ARMOR_AC,
  RECRUIT_SHIELDS,
  recruitWeaponOptions,
  recruitGearValidation,
} from "../../shared/recruitGear";

export function forceEditorArmorOptions(soldierType: string) {
  if (!soldierType) return FORCE_ARMOR_OPTIONS;
  const rules = recruitEquipmentRules(soldierType);
  const allowedAcs = new Set(
    rules.armor
      .map((armor) => RECRUIT_ARMOR_AC[armor])
      .filter((ac) => ac !== undefined),
  );
  return FORCE_ARMOR_OPTIONS.filter((option) => allowedAcs.has(option.ac));
}

export function forceEditorWeaponNames(soldierType: string) {
  if (!soldierType) return FORCE_WEAPON_OPTIONS.map((weapon) => weapon.name);
  const rules = recruitEquipmentRules(soldierType);

  if (rules.weaponMode === "other") {
    return FORCE_WEAPON_OPTIONS.map((weapon) => weapon.name);
  }

  const allowed = new Set<string>();
  RECRUIT_MELEE_WEAPONS.forEach((name) => allowed.add(name));
  (rules.requiredMissileWeapons || []).forEach((name) => allowed.add(name));
  (rules.additionalWeapons || []).forEach((name) => allowed.add(name));

  return Array.from(allowed);
}

export function forceEditorWeaponOptions(soldierType: string) {
  const allowedNames = new Set(forceEditorWeaponNames(soldierType));
  const allNames = [
    ...FORCE_WEAPON_OPTIONS.map((weapon) => weapon.name),
    ...RECRUIT_WEAPON_ITEMS.map((weapon) => weapon.name),
  ];
  return Array.from(new Set(allNames))
    .filter((name) => allowedNames.has(name))
    .map(
      (name) =>
        FORCE_WEAPON_OPTIONS.find((weapon) => weapon.name === name) || {
          name,
          damageSmallMedium: "",
          damageLarge: "",
        },
    );
}

export function forceEditorGearValidation(
  soldierType: string,
  armor: string,
  shield: boolean,
  weaponNames: string[],
) {
  if (!soldierType) return "";
  const rules = recruitEquipmentRules(soldierType);

  // Legacy/unknown troop types remain editable without imposing recruitment
  // restrictions that were never defined for them.
  if (rules.weaponMode === "other")
    return weaponNames.length > 3
      ? "A soldier group can carry no more than three weapons."
      : "";

  const allowedArmorNames = new Set<string>(
    forceEditorArmorOptions(soldierType).map((option) => String(option.name)),
  );
  if (!allowedArmorNames.has(armor))
    return "Select armor permitted for this troop type.";
  if (shield && !rules.shieldAllowed)
    return "This troop type cannot carry a shield.";
  if (weaponNames.length > 3)
    return "A soldier group can carry no more than three weapons.";

  const allowedWeapons = new Set(forceEditorWeaponNames(soldierType));
  if (weaponNames.some((name) => !allowedWeapons.has(name))) {
    return "Remove weapons that are not permitted for this troop type.";
  }

  if (
    rules.requireMelee &&
    !weaponNames.some((name) => RECRUIT_MELEE_WEAPONS.includes(name))
  ) {
    return "This troop type must carry at least one melee weapon.";
  }

  if (
    rules.requiredMissileWeapons &&
    !weaponNames.some((name) => rules.requiredMissileWeapons?.includes(name))
  ) {
    if (rules.requiredMissileWeapons === RECRUIT_PIKEMAN_WEAPONS)
      return "Pikemen must carry a spear or pike.";
    if (rules.weaponMode === "shortbow")
      return "Shortbowmen must carry a shortbow.";
    if (rules.weaponMode === "longbow")
      return "Longbowmen must carry a longbow.";
    return "Crossbowmen must carry a light or heavy crossbow.";
  }

  return "";
}
