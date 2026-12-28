import { describe, expect, it } from "vitest";
import { domainTaxRateSp } from "../shared/characterClasses";
import { production } from "../shared/harvest";
import {
  annualGoodsValueSp,
  assessRent,
  rentBand,
  rentLines,
  rentRow,
} from "../shared/rent";
import { monthlyDuesSp, projectIncome } from "../src/app/territoryIncome";

const farm = {
  cereal: 480000,
  cotton: 80000,
  pasture: 240000,
  orchard: 0,
  idle: 0,
};
const crops = { grain: 120000, pastureFood: 0, cotton: 0, wool: 0 };
describe("territory income estimates", () => {
  it("assesses only confirmed taxable residents in silver", () => {
    const rate = domainTaxRateSp({ class: "Fighter", level: 9 });
    expect(monthlyDuesSp(680, rate)).toBe(4760);
    expect(monthlyDuesSp(800, rate)).toBe(5600);
    expect(monthlyDuesSp(undefined, rate)).toBeUndefined();
    expect(monthlyDuesSp(0, rate)).toBe(0);
    expect(
      monthlyDuesSp(800, domainTaxRateSp({ class: "Fighter", level: 8 })),
    ).toBe(0);
    expect(domainTaxRateSp({ class: "Cleric", level: 9 })).toBe(9);
    expect(domainTaxRateSp({ class: "Illusionist", level: 12 })).toBe(5);
  });
  it("changes the split at the settlement thresholds in either direction", () => {
    for (const [min, tier, silver, previous] of [
      [1, "Single dwelling", 20, undefined],
      [20, "Thorp", 30, 20],
      [100, "Hamlet", 40, 30],
      [600, "Village", 60, 40],
      [1500, "Town", 75, 60],
      [10000, "City", 90, 75],
    ] as const) {
      expect(rentBand(min)).toMatchObject({ tier, silver });
      expect(rentBand(min - 1)?.silver).toBe(previous);
      const roll = [rentRow("2.1", min, 1)];
      const result = assessRent(crops, 1, 7, 10, roll)!;
      expect(result.silverSp).toBeCloseTo((7 * silver) / 100);
      expect(result.goodsSp).toBeCloseTo((7 * (100 - silver)) / 100);
    }
  });
  it("uses the live census, with separate communities when their counts still match", () => {
    const groups = [
      { siteName: "Vale", kind: "Taxable residents" as const, count: 580 },
      { siteName: "Vale", kind: "Tax-exempt residents" as const, count: 20 },
      { group: "Circle", kind: "Tax-exempt residents" as const, count: 1000 },
      { group: "Farm", kind: "Taxable residents" as const, count: 10 },
      { siteName: "Vale", kind: "Hostiles" as const, count: 5000 },
    ];
    const row = rentRow("1.1", 1610, 590, groups);
    expect(row).toEqual({
      key: "1.1",
      tier: "Mixed",
      taxable: 590,
      silverWeight: 580 * 60 + 10 * 20,
    });
    expect(rentRow("1.1", 99, 50, groups)).toMatchObject({
      tier: "Thorp",
      silverWeight: 50 * 30,
    });
  });
  it("apportions the silver and harvest separately across taxable residents with a control limit", () => {
    const roll = [rentRow("1.1", 100, 100), rentRow("1.2", 600, 100)];
    const rent = assessRent(crops, 100, 7, 5, roll)!;
    expect(rent).toMatchObject({
      silverPercent: 50,
      baseSilverSp: 350,
      silverSp: 600,
      targetGoodsSp: 350,
      shortfallSp: 250,
      reliefSp: 50,
      goodsSp: 50,
    });
    expect(rentLines(roll, rent)).toMatchObject([
      { key: "1.1", silverSp: 290, goodsSp: 30 },
      { key: "1.2", silverSp: 310, goodsSp: 20 },
    ]);
  });
  it("leaves silver fixed as relief returns food to residents", () => {
    expect(assessRent(crops, 100, 7)).toMatchObject({
      duesSp: 700,
      baseSilverSp: 280,
      silverSp: 600,
      shortfallSp: 320,
      goodsSp: 100,
      food: 12000,
      reliefSp: 0,
    });
    expect(assessRent(crops, 100, 7, 5)).toMatchObject({
      duesSp: 700,
      baseSilverSp: 280,
      silverSp: 600,
      shortfallSp: 320,
      goodsSp: 50,
      food: 6000,
      left: 6000,
      reliefSp: 50,
    });
    expect(assessRent(crops, 100, 7, 0)).toMatchObject({
      baseSilverSp: 280,
      silverSp: 600,
      shortfallSp: 320,
      goodsSp: 0,
      food: 0,
      left: 12000,
      reliefSp: 100,
    });
  });
  it("caps physical produce, keeps fractional fields, excludes fruit and applies the tithe once", () => {
    const max = assessRent(crops, 1, 7)!;
    expect(max).toMatchObject({
      capped: true,
      silverSp: 1.4,
      goodsSp: 5.6,
      food: 672,
    });
    expect(assessRent(crops, 1, 7, 5)).toMatchObject({
      silverSp: 1.4,
      goodsSp: 2.8,
      reliefSp: 2.8,
      food: 336,
      left: 336,
    });
    const result = projectIncome(farm, 680, 7, false);
    const t = projectIncome({ ...farm, orchard: 80000 }, 680, 7, true);
    expect(result.rent!.delivery).toEqual({
      grain: 87600,
      pastureFood: 21900,
      cotton: 292,
      wool: 336,
    });
    expect(result.netSilver).toBeCloseTo(3239.66667);
    expect(result.netGoods).toBeCloseTo(1520.33333);
    expect(result.rent!.shortfallSp).toBeCloseTo(383.66667);
    expect(t.netSilver).toBeCloseTo(result.netSilver! * 0.9);
    expect(t.netGoods).toBeCloseTo(result.netGoods! * 0.9);
    expect(t.church).toBeCloseTo(476);
    const half = projectIncome(
      { ...farm, cereal: 5000, cotton: 0, pasture: 0 },
      800,
      7,
      false,
    );
    expect(half.rent?.food).toBe(912);
  });
  it("values 192 fields at harvest, averaging one annual share over twelve months", () => {
    const crop = production(
      { cereal: 1152000, pasture: 576000, cotton: 192000, idle: 0, orchard: 0 },
      { soil: "common", help: "druidic" },
    );
    const rent = assessRent(crop.goods, 13482, 7, 10, [
      { key: "4.4", taxable: 13482, tier: "Mixed", silverWeight: 1066840 },
    ])!;
    expect(annualGoodsValueSp(crop.goods)).toBeCloseTo(481641.6);
    expect(annualGoodsValueSp(rent.delivery)).toBeCloseTo(48164.16);
    expect(rent.goodsSp).toBeCloseTo(4013.68);
    expect(rent.shortfallSp).toBeCloseTo(15681.52);
    expect(rent.silverSp).toBeCloseTo(90360.32);
    expect(rent.goodsSp + rent.silverSp).toBeCloseTo(94374);
  });
  it("preserves missing data and never collects from exempt residents or an ineligible owner", () => {
    expect(projectIncome(undefined, 680, 7, false).netSilver).toBeUndefined();
    expect(projectIncome(farm, undefined, 7, false).netSilver).toBeUndefined();
    expect(assessRent(crops, 0, 7)).toMatchObject({ duesSp: 0, food: 0 });
    expect(assessRent(crops, 720, 0)).toMatchObject({ duesSp: 0, food: 0 });
    expect(assessRent({ ...crops, grain: 0 }, 100, 7)).toMatchObject({
      baseSilverSp: 280,
      silverSp: 700,
      shortfallSp: 420,
      goodsSp: 0,
    });
  });
});
