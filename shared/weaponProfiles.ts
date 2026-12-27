import { canonicalCharacterClass } from "./characterClasses";
import type { Career } from "./characterSheet";

// PHB 37–38. Damage figures are the book's ranges, before bonuses.
type Profile = [small: string, large: string, speed: string, special?: string];
const brace =
  "Set against a larger-than-man-sized charge · double rolled damage.";
const mounted = "Double damage on a mounted charge.";
// prettier-ignore
const melee:Record<string,Profile>={
 "Battle axe":["1–8","1–4","7"],
 "Hand axe":["1–6","1–4","4"],
 "Bardiche":["2–8","3–12","9"],
 "Bec de corbin":["1–8","1–6","9"],
 "Bill-guisarme":["2–8","1–10","10"],
 "Bo stick":["1–6","1–3","3"],
 Club:["1–6","1–3","4"],
 Dagger:["1–4","1–3","2"],
 Fauchard:["1–6","1–8","8"],
 "Fauchard-fork":["1–8","1–10","8"],
 "Fist or open hand":["By class","By class","1"],
 "Footman’s flail":["2–7","2–8","7"],
 "Horseman’s flail":["2–5","2–5","6"],
 "Military fork":["1–8","2–8","7",brace],
 Glaive:["1–6","1–10","8",brace],
 "Glaive-guisarme":["2–8","2–12","9",brace],
 Guisarme:["2–8","1–8","8"],
 "Guisarme-voulge":["2–8","2–8","10"],
 Halberd:["1–10","2–12","9"],
 "Lucern hammer":["2–8","1–6","9"],
 Hammer:["2–5","1–4","4","Space 2′."],
 "Jo stick":["1–6","1–4","2"],
 "Heavy lance":["3–9","3–18","8","Length about 14′. "+mounted],
 "Light lance":["1–6","1–8","7","Length 10′. "+mounted],
 "Medium lance":["2–7","2–12","6","Length 12′. "+mounted],
 "Footman’s mace":["2–7","1–6","7"],
 "Horseman’s mace":["1–6","1–4","6"],
 "Morning star":["2–8","2–7","7"],
 Partisan:["1–6","2–7","9"],
 "Footman’s military pick":["2–7","2–8","7"],
 "Horseman’s military pick":["2–5","1–4","5"],
 "Awl pike":["1–6","1–12","13"],
 Ranseur:["2–8","2–8","8","Can disarm with a hit against AC 8."],
 Scimitar:["1–8","1–8","4"],
 Spear:["1–6","1–8","6–8","Double damage against any charge when set, or on a mounted charge."],
 Spetum:["2–7","2–12","8"],
 Quarterstaff:["1–6","1–6","4"],
 "Bastard sword (two hands)":["2–8","2–16","6","For one hand use Longsword."],
 Broadsword:["2–8","2–7","5"],
 Longsword:["1–8","1–12","5"],
 "Short sword":["1–6","1–8","3"],
 "Two-handed sword":["1–10","3–18","10"],
 Trident:["2–7","3–12","6–8"],
 Voulge:["2–8","2–8","10"]
};
type Missile = [
  small: string,
  large: string,
  rate: string,
  range: string,
  ammo?: string,
];
// prettier-ignore
const missile:Record<string,Missile>={
 "Thrown hand axe":["1–6","1–4","1","1 / 2 / 3"],
 "Composite longbow":["1–6","1–6","2","6 / 12 / 21","Arrow"],
 "Composite shortbow":["1–6","1–6","2","5 / 10 / 18","Arrow"],
 Longbow:["1–6","1–6","2","7 / 14 / 21","Arrow"],
 Shortbow:["1–6","1–6","2","5 / 10 / 15","Arrow"],
 "Thrown club":["1–6","1–3","1","1 / 2 / 3"],
 "Heavy crossbow":["2–5","2–7","½","8 / 16 / 24","Heavy bolt"],
 "Light crossbow":["1–4","1–4","1","6 / 12 / 18","Light bolt"],
 "Thrown dagger":["1–4","1–3","2","1 / 2 / 3"],
 Dart:["1–3","1–2","3","1½ / 3 / 4½"],
 "Thrown hammer":["2–5","1–4","1","1 / 2 / 3"],
 Javelin:["1–6","1–6","1","1 / 2 / 3"],
 "Sling (bullet)":["2–5","2–7","1","5 / 10 / 20","Bullet"],
 "Sling (stone)":["1–4","1–4","1","4 / 8 / 16","Stone"],
 "Thrown spear":["1–6","1–8","1","1 / 2 / 3"]
};
const dismount = new Set([
  "Fauchard",
  "Fauchard-fork",
  "Military fork",
  "Glaive-guisarme",
  "Guisarme",
  "Guisarme-voulge",
  "Lucern hammer",
  "Ranseur",
]);
export function weaponProfile(name: string) {
  if (Object.hasOwn(missile, name)) {
    const [small, large, rate, range, ammo] = missile[name];
    return {
      small,
      large,
      details:
        (ammo ? ammo + " · " : "") +
        rate +
        " / round · S / M / L " +
        range +
        "″" +
        (name === "Javelin" ? " · " + brace : ""),
    };
  }
  if (Object.hasOwn(melee, name)) {
    const [small, large, speed, special] = melee[name];
    return {
      small,
      large,
      details:
        "Speed factor " +
        speed +
        (special ? " · " + special : "") +
        (dismount.has(name) ? " · Can dismount a rider on a hit." : ""),
    };
  }
}
// Independent references. Never combine class slots or grant training
// because a character owns or equips a weapon.
const training: Record<
  string,
  [initial: number, penalty: number, interval: number]
> = {
  Cleric: [2, -3, 4],
  Druid: [2, -4, 5],
  Fighter: [4, -2, 3],
  Paladin: [3, -2, 3],
  Ranger: [3, -2, 3],
  "Magic-User": [1, -5, 6],
  Illusionist: [1, -5, 6],
  Thief: [2, -3, 4],
  Assassin: [3, -2, 4],
  Monk: [1, -3, 2],
};
export function proficiencies(classes: Career[]) {
  return classes.flatMap((c) => {
    const name = canonicalCharacterClass(c.label);
    if (!training[name] || !c.level) return [];
    const [initial, penalty, interval] = training[name];
    return [
      { name, slots: initial + Math.floor((c.level - 1) / interval), penalty },
    ];
  });
}
