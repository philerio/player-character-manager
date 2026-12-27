import { it, expect } from "vitest";
import { localKey, localPosition, legacyLocalKey } from "../shared/geography";
import {
  findPlaces,
  inDamocles,
  regionAt,
  regionHexes,
  atlasSize,
} from "../src/app/worldAtlas";
import {
  TAP_REVEAL_HEXES,
  nearestTapRevealHex,
} from "../src/app/territoryMapGrid";
import { HEX_I2_CARDS } from "../src/hex-i2-data";

it("keeps the printed 61-cell grid independent of its existing territory content", () => {
  // Leftmost printed column in each of the nine rows of both local references.
  const first = [2, 1, 1, 0, 0, 0, 1, 1, 2];
  expect(TAP_REVEAL_HEXES).toHaveLength(61);
  for (const p of TAP_REVEAL_HEXES) {
    const [row, slot] = p.id.split("-").map(Number);
    expect(HEX_I2_CARDS[p.id].hex).toBe(first[row] + slot + "." + row);
    expect(p.cellKey).toBe(HEX_I2_CARDS[p.id].hex);
    expect(localPosition(p.cellKey)).toEqual({
      row,
      slot,
      column: first[row] + slot,
    });
    expect(localKey(row, slot)).toBe(p.cellKey);
    expect(nearestTapRevealHex(p).hex.id).toBe(p.id);
  }
});
it("checks the irregular boundaries without interpreting coordinates as decimals", () => {
  for (const key of [
    "0.0",
    "0.2",
    "8.8",
    "4",
    "2.00",
    "4.40",
    "02.0",
    "4.4 ",
    "0.9",
    "a.b",
    "-1.3",
    "4e1",
    "4.4\n",
    "1.5.0",
  ])
    expect(localPosition(key)).toBeUndefined();
  expect(localKey(0, 5)).toBeUndefined();
  expect(localKey(9, 0)).toBeUndefined();
  expect(localKey(2, 1.5)).toBeUndefined();
  expect(legacyLocalKey(" 3 ")).toBe("3.0");
  expect(legacyLocalKey("8")).toBeUndefined();
  expect(legacyLocalKey("2.00")).toBeUndefined();
});
it("maps the mainland and southern island of Damocles and leaves other regions alone", () => {
  expect(inDamocles({ x: 178, y: 992 })).toBe(true);
  expect(inDamocles({ x: 245, y: 1092 })).toBe(true);
  for (const point of [
    { x: 420, y: 960 },
    { x: 300, y: 1085 },
    { x: 30, y: 920 },
    { x: 610, y: 663 },
  ])
    expect(inDamocles(point)).toBe(false);
});
it("matches each regional hex at its center and inside all six edges", () => {
  expect(new Set(regionHexes.map((h) => h.id)).size).toBe(424);
  expect(regionHexes).toHaveLength(424);
  for (const h of regionHexes) {
    expect(regionAt(h)?.id).toBe(h.id);
    for (const [x, y] of [
      [0, -48],
      [0, 48],
      [41, -24],
      [41, 24],
      [-41, 24],
      [-41, -24],
    ]) {
      expect(regionAt({ x: h.x + x, y: h.y + y })?.id).toBe(h.id);
    }
  }
});
it("resolves independent pixel anchors, skipped sea labels and two-letter columns", () => {
  for (const [x, y, id] of [
    [1585, 1324, "M4"],
    [821, 1863, "D8"],
    [1669, 2843, "N21"],
    [2774, 539, "AA1"],
    [2858, 686, "AB3"],
    [2858, 2353, "AB20"],
  ] as const)
    expect(regionAt({ x, y })?.id).toBe(id);
  expect(regionAt({ x: 651, y: 1471 })).toBeUndefined();
  expect(regionAt({ x: atlasSize.region.width, y: 0 })).toBeUndefined();
  for (const hole of [
    "B3",
    "D6",
    "K15",
    "N18",
    "V20",
    "AB21",
    "AC1",
    "toString",
  ])
    expect(findPlaces(hole)).toEqual([]);
});
it("only finds common map labels and never includes a referee detail", () => {
  expect(findPlaces(" m4 ")).toMatchObject([{ id: "M4" }]);
  expect(findPlaces("M4")[0].name).toBeUndefined();
  expect(findPlaces("Ignis Keep")).toHaveLength(0);
  expect(findPlaces("poacher's crest")[0].id).toBe("R11");
  expect(findPlaces("AB3")[0].name).toBe("Winterfell");
  expect(findPlaces("shipton")[0].id).toBe("D8");
  expect(findPlaces("keep").length).toBeGreaterThan(1);
  expect(findPlaces(" ")).toEqual([]);
});
