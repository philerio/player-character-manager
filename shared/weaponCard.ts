import type { Race } from "./characterRules";
import type { abilityModifiers } from "./abilityModifiers";

// Column labels from the campaign card, in PHB 38 order (2 through 10).
// A blank choice is distinct from the explicitly selected Unarmored column.
export const armorTypes = [
  "Full Plate",
  "Field Plate",
  "Splint Mail",
  "Chain Mail",
  "Scale Mail",
  "Ring Mail",
  "Leather",
  "Shield Only",
  "Unarmored",
] as const;
export type ArmorType = (typeof armorTypes)[number];
type Adjustments = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];
type Entry = readonly [
  name: string,
  values: Adjustments,
  aliases?: readonly string[],
];
// PHB 38. A bastard sword used one-handed uses the longsword row.
// prettier-ignore
const melee: Entry[] = [
  ["Battle axe", [-3,-1,1,-1,0,0,1,1,2],["axe battle"]],
  ["Hand axe", [-3,-2,-2,-1,0,0,1,1,1],["axe hand"]],
  ["Bardiche", [-2,-1,0,0,1,1,2,2,3]],
  ["Bec de corbin", [2,2,2,0,0,0,0,0,-1]],
  ["Bill-guisarme", [0,0,0,0,0,0,1,0,0]],
  ["Bo stick", [-9,-7,-5,-3,-1,0,1,0,3]],
  ["Club", [-5,-4,-3,-2,-1,-1,0,0,1]],
  ["Dagger", [-3,-3,-2,-2,0,0,1,1,3]],
  ["Fauchard", [-2,-2,-1,-1,0,0,0,-1,-1]],
  ["Fauchard-fork", [-1,-1,-1,0,0,0,1,0,1]],
  ["Fist or open hand", [-7,-5,-3,-1,0,0,2,0,4],["fist","open hand"]],
  ["Footman’s flail", [2,2,1,2,1,1,1,1,-1],["flail footman's","footman flail"]],
  ["Horseman’s flail", [0,0,0,0,0,1,1,1,0],["flail horseman's","horseman flail"]],
  ["Military fork", [-2,-2,1,0,0,1,1,0,1],["fork military"]],
  ["Glaive", [-1,-1,0,0,0,0,0,0,0]],
  ["Glaive-guisarme", [-1,-1,0,0,0,0,0,0,0]],
  ["Guisarme", [-2,-2,-1,-1,0,0,0,-1,-1]],
  ["Guisarme-voulge", [-1,-1,0,1,1,1,0,0,0]],
  ["Halberd", [1,1,1,2,2,2,1,1,0]],
  ["Lucern hammer", [1,1,2,2,2,1,1,0,0],["hammer lucern","lucerne hammer"]],
  ["Hammer", [0,1,0,1,0,0,0,0,0],["war hammer"]],
  ["Jo stick", [-8,-6,-4,-2,-1,0,1,0,2]],
  ["Heavy lance", [3,3,2,2,2,1,1,0,0],["lance heavy horse"]],
  ["Light lance", [-2,-2,-1,0,0,0,0,0,0],["lance light horse"]],
  ["Medium lance", [0,1,1,1,1,0,0,0,0],["lance medium horse"]],
  ["Footman’s mace", [1,1,0,0,0,0,0,1,-1],["mace footman's","footman mace"]],
  ["Horseman’s mace", [1,1,0,0,0,0,0,0,0],["mace horseman's","horseman mace"]],
  ["Morning star", [0,1,1,1,1,1,1,2,2]],
  ["Partisan", [0,0,0,0,0,0,0,0,0]],
  ["Footman’s military pick", [2,2,1,1,0,-1,-1,-1,-2],["pick military footman's","footman's pick"]],
  ["Horseman’s military pick", [1,1,1,1,0,0,-1,-1,-1],["pick military horseman's","horseman's pick"]],
  ["Awl pike", [-1,0,0,0,0,0,0,-1,-2],["pike awl"]],
  ["Ranseur", [-2,-1,-1,0,0,0,0,0,1]],
  ["Scimitar", [-3,-2,-2,1,0,0,1,1,3]],
  ["Spear", [-2,-1,-1,-1,0,0,0,0,0]],
  ["Spetum", [-2,-1,0,0,0,0,0,1,2]],
  ["Quarterstaff", [-7,-5,-3,-1,0,0,1,1,0],["staff quarter"]],
  ["Bastard sword (two hands)", [0,0,1,1,1,1,1,1,0],["bastard sword","sword bastard","two handed bastard sword"]],
  ["Broadsword", [-3,-2,-1,0,0,1,1,1,2],["sword broad"]],
  ["Longsword", [-2,-1,0,0,0,0,0,1,2],["sword long","one handed bastard sword","bastard sword one hand"]],
  ["Short sword", [-3,-2,-1,0,0,0,1,0,2],["sword short"]],
  ["Two-handed sword", [2,2,2,2,3,3,3,1,0],["sword two handed","greatsword"]],
  ["Trident", [-3,-2,-1,-1,0,0,1,0,1]],
  ["Voulge", [-1,-1,0,1,1,1,0,0,0]],
];
// prettier-ignore
const missiles: Entry[] = [
  ["Thrown hand axe", [-4,-3,-2,-1,-1,0,0,0,1],["hand axe","axe hand"]],
  ["Composite longbow", [-2,-1,0,0,1,2,2,3,3],["bow composite long","long composite bow"]],
  ["Composite shortbow", [-3,-3,-1,0,1,2,2,2,3],["bow composite short","short composite bow"]],
  ["Longbow", [-1,0,0,1,2,3,3,3,3],["bow long"]],
  ["Shortbow", [-5,-4,-1,0,0,1,2,2,2],["bow short"]],
  ["Thrown club", [-7,-5,-3,-2,-1,-1,-1,0,0],["club"]],
  ["Heavy crossbow", [-1,0,1,2,3,3,4,4,4],["crossbow heavy"]],
  ["Light crossbow", [-2,-1,0,0,1,2,3,3,3],["crossbow light"]],
  ["Thrown dagger", [-5,-4,-3,-2,-1,-1,0,0,1],["dagger","throwing dagger"]],
  ["Dart", [-5,-4,-3,-2,-1,0,1,0,1]],
  ["Thrown hammer", [-2,-1,0,0,0,0,0,0,1],["hammer","war hammer"]],
  ["Javelin", [-5,-4,-3,-2,-1,0,1,0,1]],
  ["Sling (bullet)", [-2,-2,-1,0,0,0,2,1,3],["sling","sling bullets"]],
  ["Sling (stone)", [-5,-4,-2,-1,0,0,2,1,3],["sling","sling stones"]],
  ["Thrown spear", [-3,-3,-2,-2,-1,0,0,0,0],["spear"]],
];

function key(text: string) {
  return text
    .trim()
    .toLowerCase()
    .replace(/^[+]\d+\s*|\s*[+]\d+$/g, "")
    .replace(/[\s,()'’\-]/g, "");
}
function list(rows: Entry[], missile: boolean) {
  return rows.map(([name, values, aliases = []]) => ({
    name,
    missile,
    values,
    keys: [name, ...aliases].map(key),
  }));
}
export const weapons = [...list(melee, false), ...list(missiles, true)];
export type Weapon = (typeof weapons)[number];

// Keep the existing free text intact. Do not guess which sort of mace,
// bow or crossbow a player meant. A dagger can supply two distinct rows.
export function sheetWeapons(text?: string | null) {
  const matches = new Set<Weapon>();
  const unmatched = new Set<string>();
  function match(label: string) {
    const normalized = key(label);
    const rows = weapons.filter((w) => w.keys.includes(normalized));
    for (const w of rows) matches.add(w);
    return rows.length > 0;
  }
  for (const line of (text ?? "").split(/[\n;]/)) {
    if (!line.trim() || match(line)) continue;
    for (const part of line.split(",")) {
      const name = part.trim();
      if (name && !match(name)) unmatched.add(name);
    }
  }
  return { matched: [...matches], unmatched: [...unmatched] };
}

export const ranges = { Short: 0, Medium: -2, Long: -5 } as const;
export type Range = keyof typeof ranges;
const elfWeapons = [
  "Longsword",
  "Short sword",
  "Longbow",
  "Shortbow",
  "Composite longbow",
  "Composite shortbow",
];

// DMG 64, 74. Only ordinary attacks. Equipment magic, proficiency,
// special strength bows, cover and other circumstances remain separate.
export function weaponAttack(
  weapon: Weapon,
  armor: ArmorType | undefined,
  range: Range,
  race: Race | undefined,
  modifiers: ReturnType<typeof abilityModifiers>,
) {
  const adjustment =
    armor == null ? 0 : weapon.values[armorTypes.indexOf(armor)];
  const distance = weapon.missile ? ranges[range] : 0;
  const elf = race === "Elf" && elfWeapons.includes(weapon.name) ? 1 : 0;
  const ability = weapon.missile
    ? modifiers.dexterity?.missile
    : modifiers.strength?.hit;
  return {
    adjustment,
    distance,
    elf,
    ability,
    total: ability == null ? undefined : ability + adjustment + distance + elf,
  };
}
