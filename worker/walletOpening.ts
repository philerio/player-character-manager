import { ApiError } from "./errors";
import type { Row } from "./ruleContext";
import { addCoins, type Change } from "./financialAccounts";
import { validateWalletBackupFields } from "../shared/records.mjs";
import {
  type CoinBalances,
  type CoinType,
  coinValueInCopper,
  purseValueInCopper,
  recurringOccurrenceDate,
} from "../shared/coins";

const coins = Object.keys(coinValueInCopper) as CoinType[];
const zero = (): CoinBalances => ({ pp: 0, gp: 0, sp: 0, cp: 0 });
export function delta(fn: (c: CoinType) => number) {
  const out = zero();
  for (const c of coins) out[c] = fn(c);
  return out;
}
export function fromRecord(t: Row, id: number) {
  return {
    id,
    transactionId: t.transactionId,
    kind: t.type,
    label: t.label,
    note: t.note || "",
    timestamp: t.timestamp,
    coins: delta((c) => Number(t[c] ?? 0)),
  };
}

// Only a complete opening history can be replayed from zero. A page of
// results or one posting batch may depend on balances outside that batch.
export function validateOpening(
  transactions: Row[],
  schedules: Row[],
  char: string,
) {
  validateWalletBackupFields(transactions, schedules, char);
  const counts = new Map<string, number>();
  for (const s of schedules) {
    const next = recurringOccurrenceDate(
      s.startDate,
      s.frequency,
      s.occurrenceCount,
    );
    const cost = delta((c) => Math.abs(s[c]));
    if (
      !next ||
      !Number.isFinite(next.getTime()) ||
      next.getUTCFullYear() > 9999 ||
      coins.some((c) => !Number.isSafeInteger(cost[c])) ||
      !Number.isSafeInteger(purseValueInCopper(cost))
    )
      throw new ApiError(
        400,
        "Check the recurring expense amount and occurrence count.",
      );
    counts.set(s.scheduleId, s.occurrenceCount);
  }
  const seen = new Map<number, Row>();
  const reversed = new Set<number>();
  let balance = zero();
  for (let i = transactions.length - 1; i >= 0; i--) {
    const tx = transactions[i];
    if (!Number.isSafeInteger(tx.id) || tx.id === Number.MAX_SAFE_INTEGER)
      throw new ApiError(
        400,
        "Invalid wallet entry ID at row " + (i + 1) + ".",
      );
    const occurrence = tx.transactionId?.match(/^local-recurring:(.+):(\d+)$/s);
    if (
      occurrence &&
      Number(occurrence[2]) > (counts.get(occurrence[1]) ?? Infinity)
    )
      throw new ApiError(
        400,
        "A recurring entry conflicts with the schedule's occurrence count.",
      );
    const net = purseValueInCopper(tx.coins);
    balance = addCoins(balance, tx.coins);
    if (
      coins.some(
        (c) =>
          !Number.isSafeInteger(tx.coins[c]) ||
          !Number.isSafeInteger(balance[c]) ||
          balance[c] < 0,
      ) ||
      !Number.isSafeInteger(purseValueInCopper(balance)) ||
      !Number.isSafeInteger(net) ||
      (tx.kind === "expense" ? net >= 0 : net <= 0)
    )
      throw new ApiError(
        400,
        "Invalid coins or running balance at row " +
          (i + 1) +
          ". Check newest-first order.",
      );
    if (tx.reverses !== undefined) {
      const original = seen.get(tx.reverses);
      if (
        !original ||
        original.reverses !== undefined ||
        reversed.has(tx.reverses) ||
        coins.some((c) => original.coins[c] !== -tx.coins[c])
      )
        throw new ApiError(400, "Invalid reversal at row " + (i + 1) + ".");
      reversed.add(tx.reverses);
    }
    seen.set(tx.id, tx);
  }
  return balance;
}
// Staging a first receipt uses the same opening history as opening the purse in Wallet.
export async function planOpening(
  db: D1Database,
  char: string,
  accountId: string,
  actor: string,
) {
  const saved = await db
    .prepare(
      "SELECT data FROM wallet_backups WHERE character_id=? ORDER BY sequence DESC LIMIT 1",
    )
    .bind(char)
    .first<{ data: string }>();
  let initial: Change;
  if (saved) {
    const data = JSON.parse(saved.data);
    initial = {
      transactions: data.transactions,
      recurringExpenses: data.recurringExpenses,
    };
  } else {
    const old = (
      await db
        .prepare(
          "SELECT kind,data FROM records WHERE character_id=? AND kind IN ('transaction','recurring') ORDER BY updated_at DESC",
        )
        .bind(char)
        .all<{ kind: string; data: string }>()
    ).results;
    const read = (kind: string) =>
      old
        .filter((r) => r.kind === kind)
        .map((r) => JSON.parse(r.data))
        .filter((t) => !t.deleted);
    initial = {
      transactions: read("transaction").map((t, i) => fromRecord(t, -i - 1)),
      recurringExpenses: read("recurring"),
    };
  }
  const balance = validateOpening(
    initial.transactions!,
    initial.recurringExpenses!,
    char,
  );
  const maxId = initial.transactions!.reduce((n, t) => Math.max(n, t.id), 0);
  const statement = db
    .prepare(
      "INSERT INTO account_events VALUES(?,0,?,NULL,?,'opening','opening',?,?) ON CONFLICT(account_id,version) DO NOTHING",
    )
    .bind(
      accountId,
      crypto.randomUUID(),
      actor,
      new Date().toISOString(),
      JSON.stringify(initial),
    );
  return { statement, balance, maxId };
}
