import { expect, it } from "vitest";
import { loyaltyAdjustment } from "../shared/abilityModifiers";
import {
  assessLoyalty,
  defaultLoyalty,
  rollCheck,
  type LoyaltyContext,
} from "../shared/loyalty";

const retainer: LoyaltyContext = {
  characterId: "pc",
  retainerId: "a",
  name: "Edmund",
  character: "Test lord",
  kind: "individual",
  today: "2028-02-29",
};

it("11.1 uses a neutral starting point without assuming a service date or charisma", () => {
  expect(assessLoyalty(retainer, defaultLoyalty)).toMatchObject({
    target: 50,
    tenure: undefined,
  });
  expect(
    [undefined, null, 2, 3, 10, 15, 18, 19].map(loyaltyAdjustment),
  ).toEqual([undefined, undefined, undefined, -30, 0, 15, 40, undefined]);
  const pledged = {
    ...retainer,
    kind: "pledged" as const,
    charismaAdjustment: loyaltyAdjustment(15),
  };
  expect(assessLoyalty(pledged, defaultLoyalty, -10).target).toBe(65);
  expect(
    assessLoyalty({ ...retainer, kind: "clerical" }, defaultLoyalty).target,
  ).toBe(70);
  expect(
    assessLoyalty({ ...retainer, kind: "mercenary" }, defaultLoyalty).target,
  ).toBe(50);
});
it("11.1 tracks calendar anniversaries, including a short month and a private date override", () => {
  const tenure = (today: string, hired: string, since = "") =>
    assessLoyalty({ ...retainer, today, hired }, { base: 50, since }).tenure;
  expect(tenure("2028-02-28", "2028-01-31")).toBe(-5);
  expect(tenure("2028-02-29", "2028-01-31")).toBe(0);
  expect(tenure("2029-02-28", "2028-02-29")).toBe(10);
  expect(tenure("2033-02-28", "2028-02-29")).toBe(10);
  expect(tenure("2033-03-01", "2028-02-29")).toBe(25);
  expect(tenure("2033-03-01", "2028-02-29", "2033-02-28")).toBe(-5);
  expect(tenure("2027-03-01", "2028-02-29")).toBeUndefined();
});
it("11.3 clamps the chance and resolves a tie without changing the saved base", () => {
  const check = (bonus: number, roll: number) =>
    rollCheck(
      assessLoyalty(retainer, defaultLoyalty, bonus).target,
      () => roll,
    );
  expect(check(0, 50)).toMatchObject({ passed: true, target: 50 });
  expect(check(0, 51).passed).toBe(false);
  expect(check(-100, 1)).toMatchObject({ passed: false, target: 0 });
  expect(check(100, 100)).toMatchObject({ passed: true, target: 100 });
  expect(assessLoyalty(retainer, defaultLoyalty).target).toBe(50);
});
