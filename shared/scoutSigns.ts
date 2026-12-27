import type { Site } from "./knowledge";

// Free-form worksheets may include encounter sizes, secret names, stats
// and directions. Only recognized creature/group words enter automated text.
const groups = new Set(
  `animal animals bandit bandits bear bears bat bats boar boars brigand brigands bugbear bugbears caravan caravans centaur centaurs cleric clerics cultist cultists deer dragon dragons druid druids dwarf dwarves elf elves farmer farmers giant giants gnoll gnolls gnome gnomes goblin goblins guard guards halfling halflings hobgoblin hobgoblins human humans hunter hunters kobold kobolds lion lions lizardmen merchant merchants monster monsters ogre ogres orc orcs outlaw outlaws peasant peasants pirate pirates rat rats scout scouts settler settlers skeleton skeletons snake snakes soldier soldiers spider spiders thief thieves trader traders traveller travellers traveler travelers troll trolls undead vampire vampires villager villagers werewolf werewolves wolf wolves worg worgs zombie zombies`.split(
    " ",
  ),
);

export function scoutInhabitants(value?: string) {
  const raw = value?.trim();
  if (!raw || /^(?:no|none|n\/a|-|0)$/i.test(raw)) return;
  const words = raw.toLowerCase().match(/[a-z]+/g) ?? [];
  const found = [...new Set(words.filter((w) => groups.has(w)))];
  if (!found.length) return "Signs of inhabitants";
  const summary = found.join(" and ");
  const nest = words.some((w) =>
    ["nest", "lair", "den", "nests", "lairs", "dens"].includes(w),
  );
  return (
    summary[0].toUpperCase() +
    summary.slice(1) +
    (nest ? " · Signs of a lair" : "")
  );
}

const sensitive =
  /\d|\b(?:dungeons?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|dozen|score|pair)\b/i;
export function scoutSite(
  s: Pick<Site, "landmark" | "siteName">,
): Pick<Site, "landmark" | "siteName"> {
  if (s.landmark === "Dungeon") return { landmark: "Ruins" };
  return {
    landmark: s.landmark,
    siteName: sensitive.test(s.siteName ?? "") ? undefined : s.siteName,
  };
}

export function scoutingDetail(raw: string) {
  return sensitive.test(raw);
}

// A source can cite a dated log or a map ID, but should never name a dungeon.
export function unsafeSummary({
  description,
  date,
  source,
}: {
  description: string;
  date: string;
  source: string;
}) {
  return (
    scoutingDetail(description) ||
    [date, source].some((s) => /\bdungeons?\b/i.test(s)) ||
    [date, source, description].some((s) => s.includes("\0"))
  );
}
