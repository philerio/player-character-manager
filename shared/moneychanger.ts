import {
  coinValueInCopper,
  deductCostPreservingCoins,
  purseValueInCopper,
  type CoinBalances,
  type CoinType,
} from "./coins";
import type { ShopVisit } from "./provisioner";

export type ExchangeRate = { version: number; percent: number };
export const denominations = Object.keys(coinValueInCopper) as CoinType[];
export const emptyCoins = (): CoinBalances => ({ pp: 0, gp: 0, sp: 0, cp: 0 });
export function formatCoins(b: CoinBalances) {
  return (
    denominations
      .filter((c) => b[c])
      .map((c) => b[c].toLocaleString("en-US") + " " + c)
      .join(" · ") || "Empty"
  );
}
export type CounterAccount = {
  id: string;
  label: string;
  balance: CoinBalances;
  deposited: CoinBalances;
};
export type Counter = {
  quoteId: string;
  place: string;
  percent: number;
  purse: CounterAccount;
  treasuries: CounterAccount[];
  shared?: (Pick<CounterAccount, "id" | "balance" | "label"> & {
    permission: "deposit" | "withdraw" | "both";
  })[];
};
export type Instruction = { accountId: string; coins: CoinBalances } & (
  | { kind: "transfer"; destinationId: string }
  | { kind: "exchange"; receive: CoinType }
  | { kind: "deposit" | "withdraw" }
);
export type CoinOrder = ShopVisit & {
  commandId: string;
  quoteId: string;
  order: Instruction;
};
export type CoinReceipt = {
  account: string;
  place: string;
  kind: Instruction["kind"];
  destination?: { label: string; balance: CoinBalances };
  given: CoinBalances;
  received: CoinBalances;
  fee: number;
  balance: CoinBalances;
  deposited: CoinBalances;
};

function whole(b: CoinBalances) {
  return (
    b &&
    typeof b === "object" &&
    !Array.isArray(b) &&
    Object.keys(b).length === 4 &&
    denominations.every((c) => Number.isSafeInteger(b[c]) && b[c] >= 0) &&
    Number.isSafeInteger(purseValueInCopper(b))
  );
}

// All arithmetic is in copper. Split before multiplication to avoid overflow at large balances.
export function exchangeFee(value: number, percent: number) {
  return (
    Math.floor(value / 100) * percent +
    Math.ceil(((value % 100) * percent) / 100)
  );
}
export const deliveryPercent = 10;
export function treasuryDelivery(coins: CoinBalances) {
  if (!whole(coins)) return null;
  const value = purseValueInCopper(coins);
  const fee = exchangeFee(value, deliveryPercent);
  if (fee >= value) return null;
  const received = deductCostPreservingCoins(coins, fee);
  return received ? { percent: deliveryPercent, fee, received } : null;
}

// The treasury receives floor(gross * (100 - percent) / 100) copper.
export function deliveryForCredit(credit: number) {
  return (
    credit + Math.ceil((credit * deliveryPercent) / (100 - deliveryPercent))
  );
}

export function transferAccounts(counter: Counter) {
  return [counter.purse, ...counter.treasuries, ...(counter.shared ?? [])];
}
export function previewCoins(
  counter: Counter,
  order: Instruction,
): CoinReceipt | string {
  if (
    !order ||
    !["exchange", "deposit", "withdraw", "transfer"].includes(order.kind) ||
    !whole(order.coins)
  )
    return "Choose a transaction and enter whole coins.";
  const { kind, coins } = order;
  const local = transferAccounts(counter);
  const target =
    order.kind === "transfer"
      ? local.find((a) => a.id === order.destinationId)
      : undefined;
  if (
    kind === "transfer" &&
    (!target ||
      target.id === order.accountId ||
      ("permission" in target && target.permission === "withdraw"))
  )
    return "Choose another local account that accepts deposits.";
  const account =
    kind === "transfer"
      ? local.find(
          (a) =>
            a.id === order.accountId &&
            (!("permission" in a) || a.permission !== "deposit"),
        )
      : order.accountId === counter.purse.id
        ? counter.purse
        : counter.treasuries.find((a) => a.id === order.accountId);
  if (!account) return "Choose an available account.";
  const value = purseValueInCopper(coins);
  if (!value) return "Enter the coins to move.";
  const withdrawing = kind === "withdraw";
  const vault = "deposited" in account ? account.deposited : emptyCoins();
  const source = withdrawing ? vault : account.balance;
  for (const c of denominations)
    if (coins[c] > source[c])
      return (
        "Only " + source[c].toLocaleString("en-US") + " " + c + " available."
      );
  let fee = 0;
  const received = emptyCoins();
  if (kind === "exchange") {
    if (!denominations.includes(order.receive) || coins[order.receive])
      return "Choose a different coin to receive.";
    fee = exchangeFee(value, counter.percent);
    let remainder = value - fee;
    for (const c of denominations.slice(denominations.indexOf(order.receive))) {
      received[c] = Math.floor(remainder / coinValueInCopper[c]);
      remainder %= coinValueInCopper[c];
    }
    if (received[order.receive] < 1)
      return "Offer enough for at least 1 " + order.receive + " after the fee.";
  } else if (withdrawing || target) {
    fee = exchangeFee(value, counter.percent);
    if (fee >= value)
      return "Move enough to cover the fee and receive at least 1 cp.";
    Object.assign(received, deductCostPreservingCoins(coins, fee));
  } else Object.assign(received, coins);
  const balance = { ...account.balance },
    deposited = { ...vault };
  const destination = target
    ? { label: target.label, balance: { ...target.balance } }
    : undefined;
  for (const c of denominations) {
    if (destination) {
      balance[c] -= coins[c];
      destination.balance[c] += received[c];
    } else if (kind === "exchange") balance[c] += received[c] - coins[c];
    else {
      const delta = withdrawing ? coins[c] : -coins[c];
      balance[c] += withdrawing ? received[c] : delta;
      deposited[c] -= delta;
    }
  }
  if (
    !whole(balance) ||
    !whole(deposited) ||
    (destination && !whole(destination.balance))
  )
    return "That balance is too large. Move fewer coins.";
  return {
    account: account.label,
    ...(destination ? { destination } : {}),
    place: counter.place,
    kind,
    given: coins,
    received,
    fee,
    balance,
    deposited,
  };
}
