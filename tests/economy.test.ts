import { expect, it } from "vitest";
import { amount, monthlyLines, netAtClose } from "../shared/economy";
import { closeAccounts, type Statement } from "../shared/holdingAccounts";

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
