import type { HoldingParcel } from "../../shared/holding";
import type { PropertyMap } from "../../shared/legacyScouting";

type Memories = PropertyMap["memories"];

// Property reports are newest first. Never infer a name from free text,
// which can also contain directions, rumors and the rest of the report.
export function knownPlaces(key: string, memories: Memories) {
  return (
    memories.find(
      (m) => m.cellKey === key && m.level !== "Rumored" && m.siteLabels?.length,
    )?.siteLabels ?? []
  );
}

export function populationCenter(p: HoldingParcel, memories: Memories) {
  const places = knownPlaces(p.key, memories);
  const names = places.flatMap((label) => {
    const [kind, ...name] = label.split(" · ");
    return name.length && !["Cave", "Tomb", "Dungeon", "Ruins"].includes(kind)
      ? [name.join(" · ")]
      : [];
  });
  if (names.length) return [...new Set(names)].join(" / ");
  return (
    p.legacy?.settlement ||
    places[0] ||
    memories.find(
      (m) => m.cellKey === p.key && m.level !== "Rumored" && m.landmark,
    )?.landmark ||
    "Unnamed community"
  );
}
