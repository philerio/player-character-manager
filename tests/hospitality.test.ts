import { expect, it } from "vitest";
import {
  carriedRations,
  catalogGear,
  catalogById,
  type GearItem,
} from "../shared/gear";
import { weight } from "../shared/gearWeight";
import {
  hunger,
  defaultPrices,
  offerings,
  rateLabel,
} from "../shared/hospitality";
const gear = (id: string, code: string, location = "carried"): GearItem => ({
  ...catalogGear(catalogById.get(code)!),
  id,
  location,
});
it("counts daily meals, preserves package weight and follows carried containers only", () => {
  const pack = gear("p", "e103"),
    horse = gear("m", "e090"),
    iron = gear("i", "e138", "p"),
    standard = gear("s", "e139");
  const old = { ...standard, quantity: 2, rationDays: undefined };
  const food = carriedRations([
    horse,
    iron,
    pack,
    old,
    gear("cache", "e139", "stored"),
    gear("saddlebags", "e139", "m"),
  ]);
  expect(food.map((i) => [i.id, i.quantity])).toEqual([
    ["s", 14],
    ["i", 7],
  ]);
  expect(weight(food[0], false).total).toBe(400);
  expect(weight(old, false).total).toBe(400);
  expect(weight({ ...iron, quantity: 4 }, false).total).toBe(43);
  expect(old.quantity).toBe(2);
});
it("calculates consecutive hungry rest costs without billing recovery already served twice", () => {
  expect(hunger(0, true)).toEqual({ tenths: 1, hours: 1 });
  expect(hunger(1, true)).toEqual({ tenths: 3, hours: 2 });
  expect(hunger(1, false)).toEqual({ tenths: 2, hours: 1 });
  expect(hunger(3, true)).toEqual({ tenths: 5, hours: 7 });
});
it("takes inn and meal prices from the service sheet", () => {
  expect(offerings("Inn", false)).toContain("privateRoom");
  expect(offerings("Inn", true)).toContain("cityRich");
  expect(offerings("Tavern", true)).not.toContain("cityRich");
  expect(rateLabel(defaultPrices.cityAverage)).toBe("3 gp");
  expect(rateLabel(defaultPrices.room + defaultPrices.poor)).toBe("1 sp 5 cp");
  expect(rateLabel(defaultPrices.room + defaultPrices.meal)).toBe("6 sp");
});
