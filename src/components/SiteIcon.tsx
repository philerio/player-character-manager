import { landmarks, locationSprites, type Site } from "../../shared/knowledge";
import inn from "../assets/world/local/inn.png";
import barracks from "../assets/world/local/barracks.png";
import watchtower from "../assets/world/local/watchtower.png";
import nest from "../assets/world/local/monster-nest.png";
import community from "../assets/world/local/monster-community.png";
import places from "../assets/world/local/locations.png";
import marks from "../assets/world/local/landmarks.webp";

// Use the same frames for the map, the selected subhex and the DM editor.
export const siteSheets = { marks, places };
export function siteFrame(name: Site["landmark"]) {
  const file =
    name === "Travel inn"
      ? inn
      : name === "Barracks"
        ? barracks
        : name === "Watchtower"
          ? watchtower
          : name === "Monster Nest"
            ? nest
            : name === "Monster Community"
              ? community
              : undefined;
  if (file) return { file } as const;
  const extra = locationSprites.findIndex((v) => v === name);
  const i = extra < 0 ? landmarks.indexOf(name) : extra;
  const x = i % 4,
    y = Math.floor(i / 4);
  return {
    sheet: extra < 0 ? "marks" : "places",
    viewBox: [x * 192, y * 192, 192, 192].join(" "),
  } as const;
}

export function SiteIcon({ landmark }: Pick<Site, "landmark">) {
  const frame = siteFrame(landmark);
  return frame.file !== undefined ? (
    <img width="44" height="44" alt="" src={frame.file} />
  ) : (
    <svg
      aria-hidden="true"
      width="44"
      height="44"
      overflow="hidden"
      viewBox={frame.viewBox}
    >
      <image href={siteSheets[frame.sheet]} width="768" height="768" />
    </svg>
  );
}
