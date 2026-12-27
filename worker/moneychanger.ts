import {
  formatCoins,
  previewCoins,
  denominations,
  emptyCoins,
  type Counter,
  type CounterAccount,
  type CoinReceipt,
} from "../shared/moneychanger";
import { rateLabel } from "../shared/hospitality";
import { listingName } from "../shared/settlement";
import { ApiError } from "./errors";
import { readRate, saveRate } from "./shopRates";
import { moveStoredCoins, storedAccount } from "./coinStorage";
import {
  accountPosting,
  characterAccounts,
  type Account,
} from "./financialAccounts";
import { purseCommand } from "./purse";
import { localMarketId, verifyService } from "./settlement";
import { commandHash } from "./game";
import { territoryFlag, type SessionAccess } from "./permissions";
import type { Row } from "./ruleContext";

// Only a controlled, active holding at this exact regional address qualifies.
// Delegates can move coins in the granted direction only. Deposits and exchanges remain owner-only.
const localFunds = `SELECT DISTINCT a.account_id, a.permission FROM treasury_access a
 JOIN geo_holding_control h ON h.territory_id=a.territory_id
 WHERE a.character_id=? AND h.hex_id=? AND a.permission IN ('owner','deposit','withdraw','both')
 AND NOT EXISTS(SELECT 1 FROM geo_paused_holdings p WHERE p.territory_id=a.territory_id)`;
async function counter(access: SessionAccess, input: Row) {
  const { target, db, player } = access;
  const { site, settlement, service } = await verifyService(
    access,
    input,
    "Moneychanger",
  );
  const enabled = territoryFlag(player);
  const [rates, accounts, local] = await Promise.all([
    readRate(access, "exchange"),
    characterAccounts(db, target.id, enabled),
    enabled
      ? db
          .prepare(localFunds)
          .bind(target.id, input.hexId)
          .all<{ account_id: string; permission: string }>()
      : undefined,
  ]);
  const purse = accounts.find((a) => a.kind === "character");
  if (!purse)
    throw new ApiError(409, "Open Wallet before visiting the moneychanger.");
  const shared = accounts.flatMap((a) => {
    const permission = a.access?.permission;
    if (
      !a.access ||
      !permission ||
      permission === "view" ||
      permission === "owner" ||
      !local?.results.some(
        (r) => r.account_id === a.id && r.permission === permission,
      )
    )
      return [];
    return [
      {
        source: a,
        info: {
          id: a.id,
          label: a.access.name + " treasury",
          balance: a.balance,
          permission,
        },
      },
    ];
  });
  const sources = [
    purse,
    ...accounts.filter(
      (a) =>
        a.access?.permission === "owner" &&
        local?.results.some((r) => r.account_id === a.id),
    ),
  ];
  const place =
    settlement.name +
    " · " +
    input.hexId.split("/").at(-1) +
    (settlement.cellKey ? " · " + settlement.cellKey : "");
  if (sources.length > 1 || shared.length)
    access.requireCurrent(
      "NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(SELECT 1 FROM (" +
        localFunds +
        ") l WHERE l.account_id=json_extract(j.value,'$.id') AND l.permission=json_extract(j.value,'$.permission')))",
      JSON.stringify(
        [...sources.slice(1), ...shared.map((s) => s.source)].map((a) => ({
          id: a.id,
          permission: a.access!.permission,
        })),
      ),
      target.id,
      input.hexId,
    );
  // Continue honoring deposits made before a named map symbol was registered.
  // Use its first directory address so later edits cannot redirect deposits.
  const original =
    settlement.cellKey && site.startsWith("place/")
      ? await db
          .prepare(
            "SELECT json_extract(details,'$.cellKey') cell,json_extract(details,'$.name') name FROM geo_directory_revisions WHERE site_id=? ORDER BY version LIMIT 1",
          )
          .bind(site)
          .first<{ cell: string | null; name: string }>()
      : null;
  const prior = original?.cell
    ? "bank:" + localMarketId(input.hexId, original.cell, original.name)
    : undefined;
  const rows = await Promise.all(
    sources.map(async (source) => {
      const vault = await storedAccount(
        access,
        "bank:" + site,
        place,
        source,
        prior,
      );
      const info: CounterAccount = {
        id: source.id,
        label:
          source.kind === "character"
            ? "Available Purse"
            : source.access!.name + " treasury",
        balance: source.balance,
        deposited: vault.balance,
      };
      return { source, vault, info };
    }),
  );
  const quoteId = await commandHash({
    pc: target.id,
    visit: input.visit,
    key: input.key,
    service: service.id,
    site,
    rates,
    shared: shared.map(({ source, info }) => [info, source.revision]),
    accounts: rows.map(({ source, vault, info }) => [
      info,
      source.revision,
      vault.revision,
    ]),
  });
  const menu: Counter = {
    quoteId,
    place,
    percent: rates.percent,
    purse: rows[0].info,
    shared: shared.map((s) => s.info),
    treasuries: rows.slice(1).map((row) => row.info),
  };
  return { menu, rows, shared, shop: listingName(settlement.entries, service) };
}

// An exchange costs only its fee in net value. For a zero rate keep separate
// outgoing and incoming entries so neither looks like a zero-value expense.
function exchangeEntries(source: Account, r: CoinReceipt, note: string) {
  const stamp = {
    timestamp: new Date().toISOString(),
    gameAction: true,
    category: "transfer",
    note,
  };
  const outgoing = emptyCoins();
  for (const c of denominations) outgoing[c] = -r.given[c];
  const debit = {
    ...stamp,
    transactionId: crypto.randomUUID(),
    id: source.maxId + 1,
    kind: "expense",
    coins: outgoing,
    label: "Currency exchange",
  };
  if (!r.fee)
    return [
      {
        ...stamp,
        transactionId: crypto.randomUUID(),
        id: source.maxId + 2,
        kind: "income",
        coins: r.received,
        label: "Exchange received",
      },
      debit,
    ];
  for (const c of denominations) outgoing[c] += r.received[c];
  return [
    {
      ...debit,
      category: "expense",
      label:
        r.kind === "transfer"
          ? "Moneychanger fee"
          : r.kind === "withdraw"
            ? "Withdrawal fee"
            : "Currency exchange",
    },
  ];
}
export async function moneychanger(access: SessionAccess, input: Row) {
  const { action, db, player } = access;
  if (action === "world.exchangeRate")
    return { ok: true, ...(await readRate(access, "exchange")) };
  if (action === "world.exchangeSave")
    return saveRate(access, "exchange", input);
  if (action === "world.moneychanger")
    return { ok: true, ...(await counter(access, input)).menu };
  return purseCommand(access, input, async (hash) => {
    const { menu, rows, shared, shop } = await counter(access, input);
    if (input.quoteId !== menu.quoteId)
      throw new ApiError(
        409,
        "Balances or fees changed. Refresh to review the new amounts.",
      );
    const r = previewCoins(menu, input.order);
    if (typeof r === "string") throw new ApiError(400, r);
    const available = [...rows, ...shared];
    const { source } = available.find(
      (a) => a.source.id === input.order.accountId,
    )!;
    if (source.kind === "character" && !source.revision)
      throw new ApiError(409, "Open Wallet before moving coins.");
    if (!Number.isSafeInteger(source.maxId + 2))
      throw new ApiError(409, "Ledger is full.");
    const note = [
      shop,
      menu.place,
      formatCoins(r.given) + " → " + formatCoins(r.received),
      r.kind === "deposit"
        ? "Free deposit"
        : menu.percent + "% fee · " + rateLabel(r.fee),
    ].join(" · ");
    const command = "moneychanger:" + input.commandId;
    const statements: D1PreparedStatement[] = [];
    if (r.destination) {
      const other = available.find(
        (a) => a.source.id === input.order.destinationId,
      )!.source;
      if (!Number.isSafeInteger(other.maxId + 2))
        throw new ApiError(409, "Ledger is full.");
      const transferId = crypto.randomUUID();
      const debit = emptyCoins();
      for (const c of denominations) debit[c] = -r.given[c];
      statements.push(
        accountPosting(
          db,
          source,
          player.id,
          command,
          hash,
          {
            transactions: [
              {
                transactionId: crypto.randomUUID(),
                transferId,
                id: source.maxId + 1,
                timestamp: new Date().toISOString(),
                label: "To " + r.destination.label,
                note,
                coins: debit,
                kind: "expense",
                category: "transfer",
                gameAction: true,
              },
            ],
          },
          other,
          { transferId, id: other.maxId + 1, label: "From " + r.account },
        ),
      );
      // Credit the gross amount and deduct the commission only from
      // those coins. Both accounts and the fee commit in the same batch.
      if (r.fee) {
        const balance = { ...other.balance };
        for (const c of denominations) balance[c] += r.given[c];
        const credited = {
          ...other,
          balance,
          maxId: other.maxId + 1,
          revision: other.revision + 1,
        };
        statements.push(
          accountPosting(
            db,
            credited,
            player.id,
            "transfer-fee:" + input.commandId,
            hash,
            { transactions: exchangeEntries(credited, r, note) },
          ),
        );
      }
      return { statements, result: { receipt: r } };
    }
    if (r.kind !== "exchange") {
      const { vault } = rows.find((row) => row.source.id === source.id)!;
      const deposit = r.kind === "deposit";
      const move = moveStoredCoins(
        access,
        source,
        vault,
        r.given,
        deposit,
        command,
        hash,
        deposit ? "Moneychanger deposit" : "Moneychanger withdrawal",
        note,
      );
      statements.push(...move.statements);
    }
    if (r.kind === "exchange" || r.fee) {
      // The transfer moves the exact gross coins. Charge the fee from that
      // bundle alone, within the same atomic batch as the withdrawal.
      const wallet = { ...source };
      if (r.kind === "withdraw") {
        wallet.revision++;
        wallet.maxId++;
        wallet.balance = { ...source.balance };
        for (const c of denominations) wallet.balance[c] += r.given[c];
      }
      statements.push(
        accountPosting(
          db,
          wallet,
          player.id,
          r.kind === "withdraw" ? "withdraw-fee:" + input.commandId : command,
          hash,
          {
            transactions: exchangeEntries(wallet, r, note),
          },
        ),
      );
    }
    return { statements, result: { receipt: r } };
  });
}
