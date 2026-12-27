import type { Race } from "./characterRules";
import type { canonicalCharacterClass } from "./characterClasses";

// PHB 15–17. The poison bonus applies to poison only, even though it
// shares a save column with paralysis and death magic.
export function racialSaves(
  race: Race | undefined,
  constitution?: number | null,
) {
  if (race !== "Gnome" && race !== "Dwarf" && race !== "Halfling") return;
  const magic =
    constitution != null &&
    Number.isInteger(constitution) &&
    constitution >= 3 &&
    constitution <= 19
      ? Math.floor(constitution / 3.5)
      : undefined;
  return { magic, poison: race !== "Gnome" ? magic : undefined };
}

// Player-facing reference, separate from roll resolution and inventory.
// Pages refer to the printed First Edition Players Handbook.
export function racialAbilities(
  race: Race,
  constitution: number | null | undefined,
  branch?: string,
) {
  const features: string[] = [];
  if (race !== "Halfling" && race !== "Human")
    features.push("Infravision to 60 ft.");
  if (race === "Human")
    features.push(
      "No racial level limit. A qualifying human may change profession.",
    );
  if (race === "Elf" || race === "Half-Elf") {
    features.push(
      (race === "Elf" ? "90" : "30") + "% resistance to sleep and charm.",
      "Concealed doors within 10 ft. · 1 in 6 in passing. Search · 2 in 6 for secret doors, 3 in 6 for concealed doors.",
    );
    if (race === "Elf")
      features.push(
        "+1 to hit with short swords, long swords and bows other than crossbows.",
      );
  }
  if (race === "Halfling") {
    features.push(
      "Stealth in natural cover. Infravision varies with ancestry.",
    );
    if (branch === "Stout")
      features.push(
        "Pure Stout ancestry gives 60 ft. infravision and a chance to detect slopes and directions underground.",
      );
  }
  const saves = racialSaves(race, constitution);
  if (saves) {
    if (saves.magic != null)
      features.push(
        "+" +
          saves.magic +
          " on saves against wands, staves, rods and spells" +
          (saves.poison == null ? "." : " and against poison."),
      );
    else features.push("Check Constitution for racial saving throw bonuses.");
  }
  if (race === "Dwarf" || race === "Gnome") {
    features.push(
      "Underground detection of slopes, depth and stonework.",
      race === "Dwarf"
        ? "+1 to hit goblins, hobgoblins, orcs and half-orcs."
        : "+1 to hit goblins and kobolds.",
      (race === "Gnome" ? "Gnolls, bugbears, ogres" : "Ogres") +
        ", trolls, ogre magi, giants and titans take −4 to hit you.",
    );
  }
  if (race === "Half-Orc")
    features.push(
      "Common and orcish speech in addition to your alignment language.",
    );
  return features;
}

type Profession = ReturnType<typeof canonicalCharacterClass>;
export function classAbilities(name: Profession, level: number | null) {
  const features: string[] = [];
  const l = level ?? 0;
  const add = (from: number, feature: string) => {
    if (l >= from) features.push(feature);
  };
  if (!l) return ["Enter the class level to check abilities."];
  if (["Fighter", "Paladin", "Ranger"].includes(name)) {
    const attacks =
      name === "Ranger"
        ? l >= 15
          ? 2
          : l >= 8
            ? 1.5
            : 1
        : l >= 13
          ? 2
          : l >= 7
            ? 1.5
            : 1;
    features.push(
      "Standard melee rate · " +
        (attacks === 1.5
          ? "3 attacks in 2 rounds"
          : attacks === 2
            ? "2 attacks a round"
            : "1 attack a round") +
        ".",
    );
  }
  switch (name) {
    case "Fighter":
      features.push(
        "All standard weapons, armor and shields. Against qualifying foes below 1 HD, " +
          l +
          " melee " +
          (l === 1 ? "attack" : "attacks") +
          " per round.",
      );
      add(9, "Can establish a stronghold and attract followers.");
      break;
    case "Paladin":
      features.push(
        "Detect evil within 60 ft., protection from evil, disease immunity and +2 on saves.",
        "Lay on hands · " +
          2 * l +
          " HP once a day. Cure disease · " +
          Math.ceil(l / 5) +
          " per week.",
      );
      add(3, "Turn undead as a level " + (l - 2) + " cleric.");
      add(4, "May call a special warhorse.");
      add(9, "Cleric spellcasting.");
      break;
    case "Ranger":
      features.push(
        "Tracking. Surprise foes on 1–3 in 6. Surprised on 1 in 6.",
        "+" + l + " melee damage against giant-class creatures.",
      );
      add(8, "Druidic spellcasting.");
      add(9, "Magic-user spellcasting.");
      add(10, "Attract followers and use eligible scrying items.");
      break;
    case "Cleric":
      features.push(
        "Cleric spells. Turn or command undead according to alignment.",
      );
      add(8, "Can establish a place of worship and attract followers.");
      break;
    case "Druid":
      features.push(
        "Druid spells and secret language. +2 on saves against fire and lightning. No turning undead.",
      );
      add(
        3,
        "Identify plants, animals and pure water. Pass through overgrowth without leaving tracks.",
      );
      add(
        7,
        "Change into a bird, reptile and mammal once each per day. Immune to woodland creatures’ charms.",
      );
      break;
    case "Magic-User":
      features.push("Study and prepare magic-user spells from a spellbook.");
      add(11, "Can create permanent magic items.");
      break;
    case "Illusionist":
      features.push(
        "Study and prepare illusionist spells. Use the illusionist list of permitted magic items.",
      );
      add(10, "Can create magical items involving illusion.");
      break;
    case "Thief":
    case "Assassin": {
      const skillLevel = l - (name === "Assassin" ? 2 : 0);
      if (name === "Assassin")
        features.push("Disguise, poison use and assassination.");
      features.push(
        "Surprise backstab from behind · +4 to hit, ×" +
          (2 + Math.floor((l - 1) / 4)) +
          " weapon damage.",
      );
      if (skillLevel > 0)
        features.push(
          "Thief skills at level " +
            skillLevel +
            " · pockets, locks, traps, stealth, hiding, hearing and climbing.",
        );
      if (skillLevel >= 4) features.push("Read unfamiliar languages.");
      if (skillLevel >= 10)
        features.push(
          "Use magic-user and illusionist scrolls with a chance of error.",
        );
      break;
    }
    case "Monk":
      features.push(
        "Unarmed combat, stun, missile deflection and six thief skills. No armor or shields.",
      );
      if (l <= 17) {
        const attacks = [
          "1",
          "1",
          "1",
          "5/4",
          "5/4",
          "3/2",
          "3/2",
          "3/2",
          "2",
          "2",
          "5/2",
          "5/2",
          "5/2",
          "3",
          "3",
          "4",
          "4",
        ][l - 1];
        const damage = [
          "1–3",
          "1–4",
          "1–6",
          "1–6",
          "2–7",
          "2–8",
          "3–9",
          "2–12",
          "3–12",
          "3–13",
          "4–13",
          "4–16",
          "5–17",
          "5–20",
          "6–24",
          "5–30",
          "8–32",
        ][l - 1];
        const ac = [10, 9, 8, 7, 7, 6, 5, 4, 3, 3, 2, 1, 0, -1, -1, -2, -3][
          l - 1
        ];
        features.push(
          "Base AC " +
            ac +
            " · open hand attacks per round " +
            attacks +
            " · damage " +
            damage +
            ".",
        );
      }
      add(3, "Speak with animals.");
      add(4, "Mask thoughts and slow falls near walls.");
      add(5, "Immune to disease, haste and slow.");
      add(6, "Feign death for up to " + 2 * l + " turns.");
      add(7, "Self-heal 1d4 + " + (l - 6) + " HP daily.");
      add(8, "Speak with plants.");
      add(
        9,
        Math.min(100, 50 + (l - 9) * 5) +
          "% resistance to charm, suggestion, hypnosis and beguiling.",
      );
      add(10, "Resist mental attack as Intelligence 18.");
      add(11, "Immune to poison.");
      add(12, "Immune to geas and quest.");
      add(13, "Quivering palm.");
      break;
    case "Bard":
      features.push(
        "Druid spells and scrolls. Retain prior fighter and thief abilities. Two rounds of verse inspire allies for ten rounds (+10% morale, +1 to hit).",
      );
      if (l <= 23) {
        const charm = [
          15, 20, 22, 24, 30, 32, 34, 40, 42, 44, 50, 53, 56, 60, 63, 66, 70,
          73, 76, 80, 84, 88, 95,
        ][l - 1];
        const lore = [
          0, 5, 7, 10, 13, 16, 20, 25, 30, 35, 50, 53, 56, 55, 60, 65, 70, 75,
          80, 85, 90, 95, 99,
        ][l - 1];
        features.push(
          "Charm " +
            charm +
            "% · legend lore and item knowledge " +
            lore +
            "%.",
        );
      }
      break;
    default:
      features.push("Ask the DM to define this class’s abilities.");
  }
  return features;
}
