import { it, expect } from "vitest";
import { purseValueInCopper } from "../shared/coins";
import {
  emptyCoins,
  exchangeFee,
  previewCoins,
  type Counter,
  type Instruction,
} from "../shared/moneychanger";
const balance = { pp: 30, gp: 1000, sp: 1000, cp: 1000 };
const menu: Counter = {
  quoteId: "test",
  place: "Hilltown",
  percent: 4,
  treasuries: [],
  purse: { id: "purse", label: "Purse", balance, deposited: { ...balance } },
};
const key = { accountId: "purse" };
function preview(order: Instruction) {
  const result = previewCoins(menu, order);
  if (typeof result === "string") throw Error(result);
  return result;
}
it("takes four percent of gross, then returns full coins and smaller change", () => {
  expect(
    preview({
      ...key,
      kind: "exchange",
      coins: { ...emptyCoins(), sp: 1000 },
      receive: "gp",
    }),
  ).toMatchObject({ received: { gp: 48, sp: 0, cp: 0 }, fee: 400 });
  expect(
    preview({
      ...key,
      kind: "exchange",
      coins: { ...emptyCoins(), sp: 22, cp: 1 },
      receive: "gp",
    }),
  ).toMatchObject({ received: { gp: 1, sp: 1, cp: 2 }, fee: 9 });
  expect(exchangeFee(Number.MAX_SAFE_INTEGER, 99)).toBe(
    Number((BigInt(Number.MAX_SAFE_INTEGER) * 99n + 99n) / 100n),
  );
});
it("preserves every denomination on deposit and only breaks coins from a withdrawal for its fee", () => {
  const coins = { pp: 1, gp: 2, sp: 1, cp: 1 };
  const result = preview({ ...key, kind: "deposit", coins });
  expect(result.fee).toBe(0);
  expect(result.deposited).toEqual({ pp: 31, gp: 1002, sp: 1001, cp: 1001 });
  expect(result.balance).toEqual({ pp: 29, gp: 998, sp: 999, cp: 999 });
  const paid = preview({
    ...key,
    kind: "withdraw",
    coins: { ...emptyCoins(), gp: 1 },
  });
  expect(paid.received).toEqual({ pp: 0, gp: 0, sp: 19, cp: 2 });
  expect(paid.balance).toEqual({ pp: 30, gp: 1000, sp: 1019, cp: 1002 });
  for (const cp of [0, 1, 2, 5, 9, 10, 24, 25, 99, 999])
    for (const sp of [0, 1, 10, 30, 99])
      for (const gp of [0, 1, 10, 90]) {
        const b = { pp: 1, gp, sp, cp };
        const r = preview({ ...key, kind: "withdraw", coins: b });
        expect(purseValueInCopper(r.received) + r.fee).toBe(
          purseValueInCopper(b),
        );
        expect(
          purseValueInCopper(r.balance) +
            purseValueInCopper(r.deposited) +
            r.fee,
        ).toBe(2 * purseValueInCopper(balance));
      }
});
it("refuses a worthless return, a mismatched source and invalid amounts", () => {
  for (const coins of [
    emptyCoins(),
    { ...emptyCoins(), cp: 1 },
    { ...emptyCoins(), gp: -1 },
    { ...emptyCoins(), pp: 1.5 },
    { ...emptyCoins(), sp: 1001 },
  ]) {
    expect(typeof previewCoins(menu, { ...key, kind: "withdraw", coins })).toBe(
      "string",
    );
  }
  for (const cp of [1, 200])
    expect(
      typeof previewCoins(menu, {
        ...key,
        kind: "exchange",
        coins: { ...emptyCoins(), cp },
        receive: "gp",
      }),
    ).toBe("string");
  expect(
    typeof previewCoins(menu, {
      accountId: "wrong",
      kind: "deposit",
      coins: balance,
    }),
  ).toBe("string");
});
