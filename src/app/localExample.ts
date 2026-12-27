import { grid } from "./localGrid";
import type { LocalTile } from "./localMap";
import type { MapSymbols } from "../../shared/knowledge";

// Read-only test scene for the DM in the loopback fork. No workbook,
// private art, encounter list or DB writes. Only the anchors are fixed.
const sites: Record<string, MapSymbols["landmark"]> = {
  "4.4": "Keep",
  "1.3": "Fort",
  "6.4": "Tower",
  "3.0": "Dwelling",
  "5.5": "Ruins",
  "4.2": "Camp",
  "2.6": "Hamlet",
  "6.2": "Shrine",
  "6.8": "Village",
  "1.5": "Dwelling",
};
export function example() {
  const map = new Map<string, LocalTile>();
  for (const { key, row, slot } of grid) {
    const terrain = ["2.4", "3.4", "4.1"].includes(key)
      ? "Pond"
      : row === 8 && slot < 3
        ? "Marsh"
        : (slot + row * 2) % 11 === 3
          ? "Hills"
          : (slot + row * 2) % 9 === 0
            ? "Rough"
            : (slot * 7 + row) % 7 === 5 || (row + slot) % 5 === 0
              ? "Plain"
              : "Forest";
    const landmark = sites[key];
    map.set(key, {
      history: [],
      current: {
        place: { hexId: "example", cellKey: key },
        terrain,
        landmark,
        description:
          key === "4.4"
            ? "Ignis Keep stands at the end of the western road."
            : terrain === "Pond"
              ? "Still water along a wooded shore."
              : row === 5 && slot < 4
                ? "The road runs east toward the keep."
                : "Illustrative terrain for testing the viewer.",
        activity: "",
      },
    });
  }
  return map;
}
