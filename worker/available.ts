import type { AccountSummary } from "../shared/accounts";
import {
  coinValueInCopper,
  type CoinBalances,
  type CoinType,
  purseValueInCopper,
  deductCostPreservingCoins,
} from "../shared/coins";
import { ApiError } from "./errors";
import type { Change } from "./financialAccounts";

// Reuse the same eligibility query at read and commit. An attached wagon
// belongs to its driver. A shared cargo grant never makes its coins spendable.
export const storesFor = (owner: string, now: string) => `
SELECT 'bag:'||g.item_id id FROM geo_transport_choices s
JOIN gear_events g ON g.character_id=s.character_id
WHERE s.character_id=${owner}
AND g.revision=(SELECT max(r.revision) FROM gear_events r WHERE r.character_id=g.character_id AND r.item_id=g.item_id)
AND json_extract(g.state,'$.catalogId') IN ('e148','e149')
AND json_extract(g.state,'$.location')=coalesce(json_extract(s.choice,'$.mount'),json_extract(s.choice,'$.team[0]'))
AND NOT EXISTS(SELECT 1 FROM settings WHERE key='jobs.park.'||json_array(s.character_id,json_extract(g.state,'$.location')))
UNION ALL SELECT w.id FROM geo_transport_choices s JOIN geo_transport_wagons w ON w.id=s.wagon AND w.owner=s.character_id
JOIN geo_transport_here h ON h.wagon=w.id AND h.character_id=w.owner WHERE s.character_id=${owner}
UNION ALL SELECT 'ship:'||b.id FROM geo_water_boats b
JOIN geo_presence p ON p.character_id=b.owner
LEFT JOIN geo_walks trip ON trip.character_id=b.owner AND trip.departure=json_extract(b.details,'$.course.walk')
WHERE b.owner=${owner} AND b.departure IS NULL AND p.hex_id=CASE
 WHEN json_extract(b.details,'$.course.walk') IS NOT NULL THEN
 CASE trip.state WHEN 'arrived' THEN coalesce(json_extract(trip.plan,'$.destination.hexId'),json_extract(b.details,'$.course.to'))
 WHEN 'replaced' THEN json_extract(b.details,'$.course.from') END
 WHEN json_extract(b.details,'$.course') IS NULL THEN b.port
 WHEN json_extract(b.details,'$.course.arrival')<=${now} THEN json_extract(b.details,'$.course.to') END`;

export const transportBalances = (
  owner: string,
  now: string,
) => `(SELECT json_group_array(json_object('id',t.account_id,'revision',t.revision,'maxId',t.max_id,'pp',t.pp,'gp',t.gp,'sp',t.sp,'cp',t.cp))
FROM account_totals t WHERE t.account_id IN (${storesFor(owner, now)}) AND t.pp+t.gp+t.sp+t.cp>0)`;
const types = Object.keys(coinValueInCopper) as CoinType[];
const map = (f: (key: CoinType) => number): CoinBalances => ({
  pp: f("pp"),
  gp: f("gp"),
  sp: f("sp"),
  cp: f("cp"),
});
type Store = CoinBalances & { id: string; revision: number; maxId: number };
const linked = Symbol("stores");
type WithStores = AccountSummary & { [linked]?: Store[] };
const personal = new WeakMap<CoinBalances, CoinBalances>();
export const onPerson = (balance: CoinBalances) =>
  personal.get(balance) ?? balance;
export function carryForward(original: CoinBalances, next: CoinBalances) {
  const carried = personal.get(original);
  if (carried)
    personal.set(
      next,
      map((k) => Math.max(0, carried[k] + next[k] - original[k])),
    );
  return next;
}
export function combinedBalance(cash: CoinBalances, json: string | null) {
  if (!json || json === "[]") return cash;
  const stores: Store[] = JSON.parse(json);
  return map((k) => cash[k] + stores.reduce((n, s) => n + s[k], 0));
}
export function includeTransport<T extends AccountSummary>(
  account: T,
  json: string | null,
): T {
  if (!json || json === "[]") return account;
  const stores: Store[] = JSON.parse(json);
  const cash = account.balance;
  const balance = combinedBalance(cash, json);
  personal.set(balance, cash);
  return { ...account, balance, onPerson: cash, [linked]: stores };
}
// Choosing particular coins for a transfer remains exact. For priced goods
// break personal coins first, even if the saddlebag holds smaller change.
export function payPersonalFirst(balance: CoinBalances, price: CoinBalances) {
  const cash = personal.get(balance);
  if (!cash) return;
  const value = purseValueInCopper(price),
    personalValue = purseValueInCopper(cash);
  if (types.every((k) => cash[k] >= price[k])) return map((k) => -price[k]);
  if (personalValue >= value) {
    const after = deductCostPreservingCoins(cash, value)!;
    return map((k) => after[k] - cash[k]);
  }
  const after = deductCostPreservingCoins(
    map((k) => balance[k] - cash[k]),
    value - personalValue,
  );
  if (!after)
    throw new ApiError(409, "Insufficient funds in the Available Purse.");
  return map((k) => after[k] - balance[k]);
}

// Keep a matching credit on the PC ledger for the coins drawn from cargo.
// The original transaction (and any recipient's mirror) retains the full price.
export function planDraw(account: WithStores, change: Change, now: string) {
  const stores = account[linked];
  if (!stores || !change.transactions?.length) return;
  const cash = map(
    (k) => account.balance[k] - stores.reduce((sum, s) => sum + s[k], 0),
  );
  const need = map((k) =>
    Math.max(
      0,
      -cash[k] - change.transactions!.reduce((v, t) => v + t.coins[k], 0),
    ),
  );
  if (!purseValueInCopper(need)) return;
  const credit = crypto.randomUUID();
  const common = {
    timestamp: now,
    gameAction: true,
    category: "transfer",
    note: "Available Purse",
  };
  const draws = [];
  const left = { ...need };
  for (const store of stores) {
    const coins = map((k) => -Math.min(store[k], left[k]));
    if (!purseValueInCopper(coins)) continue;
    for (const k of types) left[k] += coins[k];
    draws.push({
      id: store.id,
      revision: store.revision,
      changes: {
        transactions: [
          {
            ...common,
            id: store.maxId + 1,
            transactionId: credit,
            label: "Spent from transport",
            kind: "expense",
            coins,
          },
        ],
      },
    });
  }
  if (purseValueInCopper(left))
    throw new ApiError(409, "Refresh the Available Purse.");
  const id = Math.max(...change.transactions.map((t) => t.id)) + 1;
  if (!Number.isSafeInteger(id))
    throw new ApiError(409, "Ledger ID unavailable.");
  return {
    draws,
    change: {
      ...change,
      transactions: [
        ...change.transactions,
        {
          ...common,
          id,
          transactionId: credit,
          label: "From attached transport",
          kind: "income",
          coins: need,
        },
      ],
    },
  };
}

// Carry updated cargo balances and ledger IDs across multiple postings in a single batch.
export function advanceDraw(
  account: WithStores,
  draw: NonNullable<ReturnType<typeof planDraw>>,
) {
  account[linked] = account[linked]?.map((s) => {
    const d = draw.draws.find((x) => x.id === s.id);
    if (!d) return s;
    const tx = d.changes.transactions[0];
    return {
      ...s,
      ...map((k) => s[k] + tx.coins[k]),
      revision: s.revision + 1,
      maxId: tx.id,
    };
  });
}
export function physicalAccount<T extends WithStores>(account: T): T {
  const cash = { ...account, balance: account.onPerson ?? account.balance };
  delete cash.onPerson;
  delete cash[linked];
  return cash;
}
