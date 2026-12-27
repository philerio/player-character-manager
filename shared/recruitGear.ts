import { equipmentCatalog } from "./equipment";

export const RECRUIT_ARMOR_AC: Record<string, number> = {
  Unarmored: 10,
  "Leather armor": 8,
  "Padded armor": 8,
  "Studded leather": 7,
  "Ring mail": 7,
  "Scale mail": 6,
  "Chain mail": 5,
  "Splint mail": 4,
  "Banded mail": 4,
  "Plate mail": 3,
};

const RECRUIT_LIGHT_ARMOR = [
  "Unarmored",
  "Leather armor",
  "Padded armor",
  "Studded leather",
  "Ring mail",
];

const RECRUIT_MEDIUM_ARMOR = [
  ...RECRUIT_LIGHT_ARMOR,
  "Scale mail",
  "Chain mail",
];

const RECRUIT_HEAVY_ARMOR = [
  ...RECRUIT_MEDIUM_ARMOR,
  "Splint mail",
  "Banded mail",
  "Plate mail",
];

export const RECRUIT_SHIELDS = [
  "Shield, large",
  "Shield, small",
  "Shield, small wooden",
];

const RECRUIT_SHORTBOWS = ["Bow, short", "Bow, composite short"];

const RECRUIT_LONGBOWS = ["Bow, long", "Bow, composite long"];

const RECRUIT_CROSSBOWS = ["Crossbow, light", "Crossbow, heavy"];

export const RECRUIT_PIKEMAN_WEAPONS = ["Pike, awl", "Spear"].map(String);

const RECRUIT_AMMO = [
  "Arrow, normal (single)",
  "Arrows, normal (dozen)",
  "Arrow, silver (single)",
  "Quarrel (bolt), light (single)",
  "Quarrels (bolts), heavy (score)",
  "Sling bullets (score)",
];

const RECRUIT_MISSILE_ONLY = [
  ...RECRUIT_SHORTBOWS,
  ...RECRUIT_LONGBOWS,
  ...RECRUIT_CROSSBOWS,
  "Sling and bullets (dozen)",
  "Dart",
];

const RECRUIT_LIGHT_HORSE_THROWING_WEAPONS = [
  "Axe, hand or throwing",
  "Javelin",
  "Dart",
];

export const RECRUIT_WEAPON_ITEMS = equipmentCatalog.filter(
  (item) => item.category === "Arms" && !RECRUIT_AMMO.includes(item.name),
);

export const RECRUIT_MELEE_WEAPONS = RECRUIT_WEAPON_ITEMS.filter(
  (item) => !RECRUIT_MISSILE_ONLY.includes(item.name),
).map((item) => item.name);

type RecruitEquipmentRules = {
  armor: string[];
  weaponMode: "melee" | "shortbow" | "longbow" | "crossbow" | "other";
  shieldAllowed: boolean;
  requireMelee: boolean;
  requiredMissileWeapons?: string[];
  additionalWeapons?: string[];
};

export function recruitEquipmentRules(value: string): RecruitEquipmentRules {
  const type = value.trim().toLowerCase();

  if (type === "archer (shortbow)" || type === "horseman, archer") {
    return {
      armor: RECRUIT_LIGHT_ARMOR,
      weaponMode: "shortbow",
      shieldAllowed: false,
      requireMelee: true,
      requiredMissileWeapons: RECRUIT_SHORTBOWS,
    };
  }
  if (type === "archer (longbow)") {
    return {
      armor: RECRUIT_LIGHT_ARMOR,
      weaponMode: "longbow",
      shieldAllowed: false,
      requireMelee: true,
      requiredMissileWeapons: RECRUIT_LONGBOWS,
    };
  }
  if (type === "crossbowman" || type === "horseman, crossbowman") {
    return {
      armor: RECRUIT_LIGHT_ARMOR,
      weaponMode: "crossbow",
      shieldAllowed: false,
      requireMelee: true,
      requiredMissileWeapons: RECRUIT_CROSSBOWS,
    };
  }
  if (["footman, heavy", "hobilar, heavy", "horseman, heavy"].includes(type)) {
    return {
      armor: RECRUIT_HEAVY_ARMOR,
      weaponMode: "melee",
      shieldAllowed: true,
      requireMelee: true,
    };
  }
  if (type === "horseman, medium") {
    return {
      armor: RECRUIT_MEDIUM_ARMOR,
      weaponMode: "melee",
      shieldAllowed: true,
      requireMelee: true,
    };
  }
  if (type === "footman, pikeman") {
    return {
      armor: RECRUIT_LIGHT_ARMOR,
      weaponMode: "melee",
      shieldAllowed: true,
      requireMelee: true,
      requiredMissileWeapons: RECRUIT_PIKEMAN_WEAPONS,
    };
  }
  if (type === "horseman, light") {
    return {
      armor: RECRUIT_LIGHT_ARMOR,
      weaponMode: "melee",
      shieldAllowed: true,
      requireMelee: true,
      additionalWeapons: RECRUIT_LIGHT_HORSE_THROWING_WEAPONS,
    };
  }
  if (["footman, light", "hobilar, light"].includes(type)) {
    return {
      armor: RECRUIT_LIGHT_ARMOR,
      weaponMode: "melee",
      shieldAllowed: true,
      requireMelee: true,
    };
  }

  return {
    armor: RECRUIT_HEAVY_ARMOR,
    weaponMode: "other",
    shieldAllowed: true,
    requireMelee: false,
  };
}

export function recruitWeaponOptions(rules: RecruitEquipmentRules) {
  if (!rules.requiredMissileWeapons) return RECRUIT_WEAPON_ITEMS;
  return RECRUIT_WEAPON_ITEMS.filter(
    (item) =>
      rules.requiredMissileWeapons?.includes(item.name) ||
      rules.additionalWeapons?.includes(item.name) ||
      RECRUIT_MELEE_WEAPONS.includes(item.name),
  );
}

export function recruitGearValidation(
  rules: RecruitEquipmentRules,
  armor: string,
  weapons: string[],
  shield: string,
) {
  if (!rules.armor.includes(armor))
    return "Select armor permitted for this troop type.";
  if (weapons.length > 3)
    return "Recruits can carry no more than three weapons.";
  if (
    rules.requireMelee &&
    !weapons.some((name) => RECRUIT_MELEE_WEAPONS.includes(name))
  ) {
    return "These recruits must carry at least one melee weapon.";
  }
  if (
    rules.requiredMissileWeapons &&
    !weapons.some((name) => rules.requiredMissileWeapons?.includes(name))
  ) {
    if (rules.requiredMissileWeapons === RECRUIT_PIKEMAN_WEAPONS)
      return "Pikemen must carry a spear or pike.";
    if (rules.weaponMode === "shortbow")
      return "Shortbowmen must carry a shortbow.";
    if (rules.weaponMode === "longbow")
      return "Longbowmen must carry a longbow.";
    return "Crossbowmen must carry a light or heavy crossbow.";
  }
  if (shield && !rules.shieldAllowed)
    return "This troop type cannot carry a shield.";
  return "";
}
