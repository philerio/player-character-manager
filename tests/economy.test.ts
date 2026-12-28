import { expect, it } from "vitest";
import { amount, monthlyLines, netAtClose } from "../shared/economy";
import {
  closeAccounts,
  localTextileTotal,
  type AccountState,
  type Statement,
} from "../shared/holdingAccounts";

it("pays only the local textile share, bounded by demand and production after rent", () => {
  const state: AccountState = { start: 0 };
  const crop = {
    grain: 2312640,
    pastureFood: 578160,
    cotton: 7708.8,
    wool: 8870.4,
  };
  const assess = (residents: number, share = 10, goods = crop) =>
    closeAccounts(
      state,
      { expenses: [] },
      1,
      "Day",
      [{ key: "1.1", taxable: 13482, tier: "Town", silverWeight: 13482 * 75 }],
      undefined,
      7,
      true,
      0,
      goods,
      [],
      { residents, share },
    );
  const first = assess(13512);
  expect(first.localTextiles).toMatchObject([
    {
      good: "cotton",
      annualHundredths: 337800,
      clothing: [
        { name: "Robe", priceCp: 60 },
        { name: "Cap", priceCp: 10 },
      ],
      monthlySalesCp: 78820,
      cp: 7882,
    },
    {
      good: "wool",
      annualHundredths: 798336,
      clothing: [
        { name: "Cloak", priceCp: 50 },
        { name: "Hat", priceCp: 70 },
      ],
      monthlySalesCp: 79833.6,
      cp: 7983,
    },
  ]);
  expect(netAtClose(first)).toBe(first.silverSp * 10 + 15865);
  expect(monthlyLines({ statement: first }).join(" ")).toContain(
    "Wool textiles",
  );
  let annual = localTextileTotal(first);
  for (let i = 1; i < 12; i++) annual += localTextileTotal(assess(13512));
  expect(annual).toBe(Math.floor((13512 * 70 + 7983.36 * 120) / 10));
  expect(assess(13512, 5).localTextiles?.[1].annualHundredths).toBe(842688);
  expect(localTextileTotal(assess(0))).toBe(0);
  expect(
    localTextileTotal(assess(13512, 10, { ...crop, cotton: 0, wool: 0 })),
  ).toBe(0);
});

it("reports the posted net in copper, including old bills paid and the actual settler charge", () => {
  const statement: Statement = {
    date: "Dawnlight 31",
    taxable: 20,
    silverSp: 42,
    carrySp: 0.5,
    mineSalesCp: 2000,
    costs: [],
    priorCp: 10,
    dueCp: 501,
    paidCp: 501,
    unpaidCp: 0,
  };
  const food = {
    date: statement.date,
    residents: 40,
    missing: 0,
    departures: 0,
    growth: 3,
    paid: 12,
    bonus: 15,
    delivered: 100,
    closing: 570,
  };
  expect(netAtClose(statement, food.paid)).toBe(-481);
  const lines = monthlyLines({ statement, food });
  expect(lines[0]).toContain("−2 gp 8 sp 1 cp");
  expect(lines.join("\n")).toContain("40 → 43");
  expect(amount(0)).toBe("0 gp");
  expect(amount(200010)).toBe("1,000 gp 1 sp");
});
it("explains zero class dues without guessing why a historical close paid nothing", () => {
  const result = closeAccounts(
    { start: 0 },
    { expenses: [] },
    1,
    "Day",
    [],
    undefined,
    0,
    false,
    0,
  );
  expect(monthlyLines({ statement: result }).join(" ")).toContain(
    "class and level",
  );
  expect(
    monthlyLines({ statement: { ...result, ineligible: undefined } }).join(" "),
  ).not.toContain("class and level");
  expect(monthlyLines({ statement: result }).join(" ")).toContain(
    "No food count",
  );
});
