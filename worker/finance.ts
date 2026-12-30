import {
  advanceDraw,
  onPerson,
  payPersonalFirst,
  transportBalances,
  combinedBalance,
} from "./available";
import { type SessionAccess, territoryFlag } from "./permissions";
import { ledgerPage, chooseCategory } from "./ledger";
import type { WalletOverview } from "../shared/ledger";
import { selectableCategories, type LedgerFilter } from "../shared/ledger";
import { changeObligation, obligations, runScheduled } from "./obligations";
import {
  transfer,
  recipient,
  searchPurses,
  treasuryHistory,
} from "./transfers";
import { permitsTransfer } from "../shared/accounts";
import { setTreasuryAccess } from "./accountAccess";
import {
  accountPosting,
  characterAccounts,
  summary,
  checkBalance as check,
  addCoins,
  type Change,
} from "./financialAccounts";
import type { AccountSummary } from "../shared/accounts";
import { ApiError } from "./errors";
import { deliverPurchase, purchaseItem } from "./gear";
import type { Row } from "./ruleContext";
import { validateWalletBackupFields } from "../shared/records.mjs";
import {
  type CoinBalances,
  type CoinType,
  coinValueInCopper,
  deductCostPreservingCoins,
  purseValueInCopper,
  recurringOccurrenceDate,
} from "../shared/coins";
import { campaignDay } from "../shared/worldClock";

const coins = Object.keys(coinValueInCopper) as CoinType[];
import {
  delta,
  fromRecord,
  validateOpening,
  planOpening,
} from "./walletOpening";
function amount(input: Row) {
  if (
    !coins.includes(input.coin) ||
    !Number.isSafeInteger(input.amount) ||
    input.amount <= 0
  )
    throw new ApiError(
      400,
      "Choose a denomination and a positive whole number of coins.",
    );
  const value = delta((c) => (c === input.coin ? input.amount : 0));
  check(value);
  return value;
}
const pageSize = 50;
type Book = {
  openObligations: number;
  maxId: number;
  total: number;
  page: number;
  pageSize: number;
  accountId: string;
  accounts: AccountSummary[];
  characterId: string;
  version: number;
  transactions: Row[];
  recurringExpenses: Row[];
  balance: CoinBalances;
  treasuries: Record<string, CoinBalances>;
};

function apply(book: Book, change: Change) {
  if (change.recurringExpenses)
    book.recurringExpenses = change.recurringExpenses;
  if (change.transactions) {
    for (const tx of change.transactions)
      book.maxId = Math.max(book.maxId, tx.id);
    book.total += change.transactions.length;
  }
  book.version++;
}
export async function loadBook(
  access: SessionAccess,
  includeTerritories = true,
  page = 0,
  filter?: LedgerFilter,
  opening: "allow" | "existing" = "allow",
  expectedAccount?: string,
): Promise<Book> {
  const db = access.db,
    char = access.target.id,
    actor = access.player.id;
  const accounts = await characterAccounts(db, char, includeTerritories);
  const wallet = accounts.find((a) => a.kind === "character");
  if (!wallet) throw new ApiError(409, "Character account is missing.");
  if (expectedAccount !== undefined && expectedAccount !== wallet.id)
    throw new ApiError(403, "Account access denied.");
  if (!wallet.revision) {
    if (opening === "existing")
      throw new ApiError(409, "Open this wallet before reading its ledger.");
    const openingEvent = await planOpening(db, char, wallet.id, actor);
    await access.run(openingEvent.statement);
    return loadBook(access, includeTerritories, page, filter);
  }
  const book: Book = {
    openObligations: (await db
      .prepare(
        "SELECT count(*) n FROM current_obligations WHERE (debtor=? OR creditor=?) AND status IN ('pending','open')",
      )
      .bind(wallet.id, wallet.id)
      .first<{ n: number }>())!.n,
    characterId: char,
    accountId: wallet.id,
    accounts: accounts.map(summary),
    balance: wallet.balance,
    version: wallet.revision - 1,
    maxId: wallet.maxId,
    total: wallet.entries,
    page,
    pageSize,
    transactions: [],
    recurringExpenses: JSON.parse(wallet.schedules),
    treasuries: Object.create(null),
  };
  for (const account of accounts)
    if (account.kind === "territory")
      book.treasuries[account.entityId] = account.balance;
  const result = await ledgerPage(
    db,
    book.accountId,
    actor,
    book.total,
    page,
    pageSize,
    false,
    filter,
  );
  book.transactions = result.transactions;
  book.total = result.total;
  return book;
}
function entry(
  book: Pick<Book, "maxId">,
  label: string,
  values: CoinBalances,
  note = "",
  extra: Row = {},
) {
  const id = book.maxId + 1;
  return {
    id,
    transactionId: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    label,
    note,
    kind: purseValueInCopper(values) > 0 ? "income" : "expense",
    coins: values,
    ...extra,
  };
}
function payment(balance: CoinBalances, price: CoinBalances) {
  const personal = payPersonalFirst(balance, price);
  if (personal) return personal;
  const next = coins.every((c) => balance[c] >= price[c])
    ? delta((c) => balance[c] - price[c])
    : deductCostPreservingCoins(balance, purseValueInCopper(price));
  if (!next) throw new ApiError(409, "This wallet has insufficient funds.");
  return delta((c) => next[c] - balance[c]);
}
export function circleEntry(
  book: Pick<Book, "maxId" | "balance">,
  gp: number,
  route: string,
) {
  return entry(
    book,
    "Teleportation circle",
    payment(book.balance, { gp, pp: 0, sp: 0, cp: 0 }),
    route,
    { gameAction: true, category: "expense" },
  );
}
export function resaleEntry(
  book: Pick<Book, "maxId">,
  shop: string,
  note: string,
  proceeds: CoinBalances,
) {
  return entry(book, "Sale · " + shop, proceeds, note, {
    gameAction: true,
    category: "income",
  });
}
export function holdingEntry(
  book: Pick<Book, "maxId" | "balance">,
  label: string,
  note: string,
  cp: number,
) {
  if (!Number.isSafeInteger(cp) || !cp)
    throw new ApiError(400, "Invalid treasury amount.");
  const amount = Math.abs(cp);
  const coins = { pp: 0, gp: 0, sp: Math.floor(amount / 10), cp: amount % 10 };
  return entry(
    book,
    label,
    cp < 0 ? payment(book.balance, coins) : coins,
    note,
    { gameAction: true, category: cp < 0 ? "expense" : "income" },
  );
}
export function postageEntry(
  book: Pick<Book, "maxId" | "balance">,
  price: number,
  method: import("../shared/mail").Postage["method"],
) {
  return entry(
    book,
    method === "magic"
      ? "Magical delivery"
      : method === "mounted"
        ? "Mounted courier"
        : "Foot courier",
    payment(
      book.balance,
      method === "magic"
        ? { pp: 0, gp: Math.floor(price / 20), sp: price % 20, cp: 0 }
        : delta((c) => (c === "sp" ? price : 0)),
    ),
    "NPC correspondence",
    { gameAction: true, category: "expense" },
  );
}
export function adjustmentEntry(book: Pick<Book, "maxId">, input: Row): Change {
  if (
    typeof input.reason !== "string" ||
    !input.reason.trim() ||
    input.reason.length > 500
  )
    throw new ApiError(400, "Enter a reason of up to 500 characters.");
  if (input.direction !== "credit" && input.direction !== "debit")
    throw new ApiError(400, "Choose whether to add or remove coins.");
  const value = amount(input);
  const debit = input.direction === "debit";
  return {
    origin: "manual",
    transactions: [
      entry(
        book,
        debit ? "DM adjustment · Coins removed" : "DM adjustment · Coins added",
        debit ? delta((c) => -value[c]) : value,
        input.reason.trim(),
        { category: "adjustment" },
      ),
    ],
  };
}
// A counter sale and a Wallet purchase use the same catalogue, receipt fields
// and exact-denomination preference before breaking larger coins for change.
export function purchaseEntry(
  book: Pick<Book, "maxId" | "balance">,
  input: Row,
  note: string,
  offer?: import("../shared/equipment").EquipmentItem,
) {
  const item = offer ?? purchaseItem(input);
  const description =
    input.quantity === 1 ? item.name : item.name + " ×" + input.quantity;
  return entry(book, description, payment(book.balance, amount(input)), note, {
    gameAction: true,
    category: "purchase",
    catalogId: item.id,
    quantity: input.quantity,
  });
}
async function changeFor(
  db: D1Database,
  book: Book,
  input: Row,
  isDm: boolean,
): Promise<Change> {
  const { kind } = input;
  const label = String(input.label || "")
      .trim()
      .slice(0, 160),
    note = String(input.note || "").slice(0, 500);
  if (kind === "adjust") {
    if (!isDm) throw new ApiError(403, "Only the DM can adjust a wallet.");
    return adjustmentEntry(book, input);
  }
  if (kind === "edit" || kind === "remove") {
    if (!Number.isSafeInteger(input.id))
      throw new ApiError(400, "Invalid entry ID.");
    // Only the original posting establishes provenance. A purchase can
    // share the manual origin, so also exclude inventory and linked entries.
    const row = await db
      .prepare(
        `SELECT l.entry FROM traced_ledger l WHERE l.account_id=? AND l.local_id=? AND l.origin='manual'
    AND NOT EXISTS(SELECT 1 FROM ledger_entries r WHERE r.account_id=l.account_id AND r.reverses=l.local_id)`,
      )
      .bind(book.accountId, input.id)
      .first<{ entry: string }>();
    const tx = row && JSON.parse(row.entry);
    if (
      !tx ||
      tx.gameAction ||
      tx.transferId ||
      tx.treasuryId ||
      tx.reverses != null ||
      tx.category === "adjustment" ||
      !["income", "expense"].includes(tx.kind)
    )
      throw new ApiError(
        409,
        "Only current manual income and expenses can be changed.",
      );
    const inverse = delta((c) => -tx.coins[c]);
    const undone = addCoins(book.balance, inverse);
    const edit = kind === "edit";
    // Ledger batches are stored newest first. Credit replacement income
    // before removing spent coins so each historical balance stays valid.
    const creditFirst =
      edit && tx.kind === "income" && coins.some((c) => undone[c] < 0);
    if (!creditFirst) check(undone);
    const cancel = entry(
      { maxId: book.maxId + Number(creditFirst) },
      ((edit ? "Corrected" : "Removed") + " · " + tx.label).slice(0, 160),
      inverse,
      "",
      { reverses: tx.id },
    );
    if (!edit) return { transactions: [cancel] };
    if (!label) throw new ApiError(400, "Enter a description.");
    const value = amount(input);
    if (creditFirst) check(addCoins(book.balance, value));
    // A note-only edit must retain any change made when paying the original expense.
    const corrected =
      tx.kind === "income"
        ? value
        : purseValueInCopper(value) === -purseValueInCopper(tx.coins)
          ? tx.coins
          : payment(undone, value);
    const replacement = entry(
      { maxId: book.maxId + Number(!creditFirst) },
      label,
      corrected,
      note,
      { category: chooseCategory(input.category, tx.kind) },
    );
    return {
      origin: "manual",
      transactions: creditFirst ? [cancel, replacement] : [replacement, cancel],
    };
  }
  if (kind === "reverse") {
    if (!Number.isSafeInteger(input.id))
      throw new ApiError(400, "Invalid entry ID.");
    const row = await db
      .prepare(
        "SELECT entry,origin FROM traced_ledger WHERE account_id=? AND local_id=? AND NOT EXISTS(SELECT 1 FROM ledger_entries WHERE account_id=? AND reverses=?)",
      )
      .bind(book.accountId, input.id, book.accountId, input.id)
      .first<{ entry: string; origin: string }>();
    const tx = row && JSON.parse(row.entry);
    if (
      row &&
      ["recurring", "scheduled", "obligation", "game"].includes(row.origin)
    )
      throw new ApiError(409, "Automatic entries cannot be reversed.");
    if (
      tx?.treasuryId &&
      (await db
        .prepare("SELECT 1 FROM geo_territories WHERE territory_id=?")
        .bind(tx.treasuryId)
        .first())
    )
      throw new ApiError(409, "Treasury transfers cannot be reversed.");
    if (tx?.category === "adjustment" && !isDm)
      throw new ApiError(403, "Only the DM can reverse a DM adjustment.");
    if (!tx || tx.transferId || tx.gameAction || tx.reverses !== undefined)
      throw new ApiError(409, "This entry cannot be reversed again.");
    return {
      transactions: [
        entry(
          book,
          "Reversal · " + tx.label,
          delta((c) => -tx.coins[c]),
          note,
          { reverses: tx.id, treasuryId: tx.treasuryId },
        ),
      ],
    };
  }
  if (kind === "import") {
    if (book.total || book.recurringExpenses.length || book.version !== 0)
      throw new ApiError(409, "Import requires a new, empty wallet.");
    validateOpening(
      input.transactions,
      input.recurringExpenses,
      book.characterId,
    );
    return {
      origin: "import",
      transactions: input.transactions.map((t: Row) => ({
        id: t.id,
        category:
          typeof t.trace?.category === "string" &&
          Object.hasOwn(selectableCategories, t.trace.category)
            ? t.trace.category
            : undefined,
        reverses: Number.isSafeInteger(t.reverses) ? t.reverses : undefined,
        gameAction:
          t.transferId || t.gameAction || t.treasuryId ? true : undefined,
        transactionId: t.transactionId || String(t.id),
        timestamp: t.timestamp,
        label: t.label,
        note: t.note,
        kind: t.kind,
        coins: delta((c) => t.coins[c]),
      })),
      recurringExpenses: input.recurringExpenses,
    };
  }
  if (kind === "cancel" || kind === "schedule") {
    const previous = book.recurringExpenses.find(
      (s) => s.scheduleId === input.scheduleId,
    );
    if ((kind === "cancel" || input.scheduleId !== undefined) && !previous)
      throw new ApiError(404, "Schedule not found.");
    const others = book.recurringExpenses.filter((s) => s !== previous);
    if (kind === "cancel") return { recurringExpenses: others };
    const schedule = {
      characterId: book.characterId,
      scheduleId: previous?.scheduleId || crypto.randomUUID(),
      label,
      note,
      ...amount(input),
      frequency: input.frequency,
      startDate: input.startDate,
      active: true,
      category: chooseCategory(input.category, previous?.category ?? "expense"),
      occurrenceCount: previous?.occurrenceCount ?? 0,
    };
    return { recurringExpenses: [schedule, ...others] };
  }
  if (kind === "purchase")
    return {
      origin: "manual",
      transactions: [purchaseEntry(book, input, note)],
    };
  if (
    kind === "expense" &&
    (input.itemId !== undefined || input.quantity !== undefined)
  )
    throw new ApiError(400, "Use Purchase to buy inventory.");
  if (!label) throw new ApiError(400, "Enter a description.");
  const value = amount(input);
  if (kind === "income" || kind === "expense")
    return {
      origin: "manual",
      transactions: [
        entry(
          book,
          label,
          kind === "income" ? value : payment(book.balance, value),
          note,
          { category: chooseCategory(input.category, kind) },
        ),
      ],
    };
  if (kind === "deposit" || kind === "withdraw") {
    if (!input.territoryId) throw new ApiError(400, "Select a territory.");
    // Legacy, unplaced accounts have no settlement. Once a holding is on
    // the map its transfers must use the quoted moneychanger operation.
    if (
      await db
        .prepare("SELECT 1 FROM geo_territories WHERE territory_id=?")
        .bind(input.territoryId)
        .first()
    )
      throw new ApiError(
        403,
        "Visit a local moneychanger to transfer treasury funds.",
      );
    return {
      transactions: [
        entry(
          book,
          label,
          kind === "deposit" ? delta((c) => -value[c]) : value,
          note,
          { treasuryId: input.territoryId },
        ),
      ],
    };
  }
  throw new ApiError(400, "Unknown wallet operation.");
}
// Explicit game expenses and their game effects share the same D1 batch.
export function posting(
  db: D1Database,
  book: Book,
  actor: string,
  command: string,
  hash: string,
  change: Change,
) {
  const wallet = book.accounts.find((a) => a.id === book.accountId)!;
  const territory = change.transactions?.[0]?.treasuryId;
  const other = territory
    ? book.accounts.find(
        (a) => a.kind === "territory" && a.entityId === territory,
      )
    : undefined;
  if (territory && !other)
    throw new ApiError(409, "Territory account unavailable.");
  if (change.transactions?.some((tx) => !Number.isSafeInteger(tx.id)))
    throw new ApiError(409, "Ledger ID unavailable.");
  let recorded = change;
  const statement = accountPosting(
    db,
    wallet,
    actor,
    command,
    hash,
    change,
    other,
    undefined,
    undefined,
    (draw) => {
      recorded = draw.change;
      advanceDraw(wallet, draw);
    },
  );
  for (const tx of change.transactions ?? []) {
    book.balance = addCoins(book.balance, tx.coins);
    if (other) {
      other.balance = delta((c) => other.balance[c] - tx.coins[c]);
      other.revision++;
      book.treasuries[other.entityId] = other.balance;
    }
  }
  wallet.balance = book.balance;
  wallet.revision++;
  if (wallet.onPerson) wallet.onPerson = onPerson(book.balance);
  apply(book, recorded);
  check(book.balance);
  validateWalletBackupFields(
    change.transactions ?? [],
    book.recurringExpenses,
    book.characterId,
  );
  return statement;
}
export function gamePayment(
  db: D1Database,
  book: Book,
  actor: string,
  command: string,
  hash: string,
  t: Row,
) {
  return posting(db, book, actor, "game:" + command, hash, {
    transactions: [
      {
        ...fromRecord(t, book.maxId + 1),
        gameAction: true,
      },
    ],
  });
}
function due(book: Book) {
  const today = campaignDay();
  const transactions: Row[] = [];
  let balance = book.balance;
  let blocked = false;
  let more = false;
  const recurringExpenses = book.recurringExpenses.map((s) => {
    if (more || !s.active || s.sourceType === "retainer") return s;
    let count = Number(s.occurrenceCount || 0);
    const price = delta((c) => Math.abs(Number(s[c] || 0)));
    check(price);
    if (!purseValueInCopper(price)) return s;
    while (true) {
      const when = recurringOccurrenceDate(s.startDate, s.frequency, count);
      if (
        !when ||
        !Number.isFinite(when.getTime()) ||
        when.getUTCFullYear() > 9999 ||
        when.toISOString().slice(0, 10) > today
      )
        break;
      if (purseValueInCopper(balance) < purseValueInCopper(price)) {
        blocked = true;
        break;
      }
      // A payable occurrence remains. Keep one-time settlements behind it
      // until the next owner refresh, even across different schedules.
      if (transactions.length === 250) {
        more = true;
        break;
      }
      const values = payment(balance, price);
      const tx = entry(book, s.label, values, s.note || "Recurring expense", {
        timestamp: when.toISOString(),
        scheduleId: s.scheduleId,
        category:
          typeof s.category === "string" &&
          Object.hasOwn(selectableCategories, s.category)
            ? s.category
            : "expense",
        transactionId: "local-recurring:" + s.scheduleId + ":" + (count + 1),
      });
      tx.id += transactions.length;
      transactions.unshift(tx);
      balance = addCoins(balance, values);
      count++;
    }
    return { ...s, occurrenceCount: count };
  });
  return { transactions, recurringExpenses, blocked, more };
}
// List existing totals in one snapshot. Unopened purses can contain legacy
// data, so never present an absent opening event as a zero balance.
export async function walletOverview(db: D1Database, characterId?: string) {
  if (
    characterId !== undefined &&
    (typeof characterId !== "string" || !characterId.trim())
  )
    throw new ApiError(400, "Choose a character.");
  const rows = await db
    .prepare(
      `SELECT c.id characterId,c.player_id playerId,
    coalesce(nullif(trim(json_extract(c.data,'$.name')),''),c.id) name,
    coalesce(nullif(trim(json_extract(p.data,'$.displayName')),''),c.player_id) playerName,
    a.id accountId,coalesce(t.revision-1,0) version,coalesce(t.entries,0) total,
    (SELECT count(*) FROM current_obligations o WHERE (o.debtor=a.id OR o.creditor=a.id)
       AND o.status IN ('pending','open')) openObligations,
    (SELECT json_group_array(json_object(
      'accountId',f.id,'territoryId',d.id,'name',coalesce(nullif(trim(json_extract(d.data,'$.name')),''),d.id),
      'revision',coalesce(b.revision,0),'total',coalesce(b.entries,0),
      'balance',json_object('pp',coalesce(b.pp,0),'gp',coalesce(b.gp,0),'sp',coalesce(b.sp,0),'cp',coalesce(b.cp,0))))
      FROM territories d JOIN finance_accounts f ON f.kind='territory' AND f.slot='primary' AND f.entity_id=d.id
      LEFT JOIN account_totals b ON b.account_id=f.id
      WHERE d.active=1 AND d.character_id=c.id) funds,
    t.pp,t.gp,t.sp,t.cp,${transportBalances("c.id", String(Date.now()))} stores
    FROM characters c JOIN players p ON p.id=c.player_id
    JOIN finance_accounts a ON a.entity_id=c.id AND a.kind='character' AND a.slot='primary'
    LEFT JOIN account_totals t ON t.account_id=a.id
    WHERE c.active=1 AND p.active=1 ${characterId ? "AND c.id=?" : ""}
    ORDER BY playerName COLLATE NOCASE,name COLLATE NOCASE,c.id`,
    )
    .bind(...(characterId ? [characterId] : []))
    .all<
      Omit<WalletOverview, "balance" | "treasuries"> &
        CoinBalances & { funds: string; stores: string }
    >();
  return {
    ok: true,
    wallets: rows.results.map(({ pp, gp, sp, cp, funds, stores, ...info }) => ({
      ...info,
      treasuries: JSON.parse(funds) as WalletOverview["treasuries"],
      balance: pp == null ? null : combinedBalance({ pp, gp, sp, cp }, stores),
    })),
  };
}

// A direct DM correction is a single posting to the owning treasury. It never
// opens or passes through a character purse or uses a delegated permission.
async function adjustTreasury(access: SessionAccess, input: Row, hash: string) {
  const { db, player, target } = access;
  const {
    ownerId,
    treasuryAccountId,
    territoryId,
    treasuryName,
    revision,
    commandId,
  } = input;
  if (player.role !== "dm") throw new ApiError(403, "DM only.");
  if (
    !Number.isSafeInteger(revision) ||
    revision < 0 ||
    [ownerId, treasuryAccountId, territoryId, treasuryName, commandId].some(
      (v) => typeof v !== "string" || !v.trim(),
    ) ||
    commandId.length > 200
  )
    throw new ApiError(400, "Check the treasury and adjustment details.");
  const stale = () =>
    new ApiError(
      409,
      "Treasury or owner changed. Refresh balances before trying again.",
    );
  if (target.player_id !== ownerId) throw stale();
  const fund = (await characterAccounts(db, target.id)).find(
    (a) =>
      a.kind === "territory" &&
      a.id === treasuryAccountId &&
      a.entityId === territoryId &&
      a.access?.permission === "owner",
  );
  if (!fund)
    throw new ApiError(403, "Choose a treasury owned by this character.");
  const command = "treasury-adjust:" + commandId;
  const receipt = (operationId: string) => ({
    ok: true,
    characterId: target.id,
    treasuryAccountId,
    revision: revision + 1,
    operationId,
  });
  const replay = async () => {
    const prior = await db
      .prepare(
        "SELECT request_hash,operation_id FROM account_events WHERE account_id=? AND actor_id=? AND command_id=?",
      )
      .bind(fund.id, player.id, command)
      .first<{ request_hash: string; operation_id: string }>();
    if (prior && prior.request_hash !== hash)
      throw new ApiError(
        409,
        "This command was already used for another adjustment.",
      );
    return prior && receipt(prior.operation_id);
  };
  const saved = await replay();
  if (saved) return saved;
  if (fund.revision !== revision) throw stale();
  const operation = crypto.randomUUID();
  const change = adjustmentEntry({ maxId: fund.entries }, input);
  const guard = crypto.randomUUID();
  try {
    await access.batch([
      db
        .prepare(
          `INSERT INTO transaction_guards(id,valid) VALUES(?,EXISTS(
       SELECT 1 FROM treasury_access x WHERE x.account_id=? AND x.character_id=? AND x.territory_id=?
        AND x.permission='owner' AND coalesce(nullif(trim(json_extract(x.data,'$.name')),''),x.territory_id)=?))`,
        )
        .bind(guard, fund.id, target.id, territoryId, treasuryName),
      accountPosting(
        db,
        fund,
        player.id,
        command,
        hash,
        change,
        undefined,
        undefined,
        operation,
      ),
      db.prepare("DELETE FROM transaction_guards WHERE id=?").bind(guard),
    ]);
  } catch (error) {
    if (error instanceof ApiError) throw error;
    const prior = await replay();
    if (prior) return prior;
    if (/constraint/i.test(String(error))) throw stale();
    throw error;
  }
  return receipt(operation);
}

export async function finance(
  access: SessionAccess,
  input: Row,
  hash: string,
  versioned = false,
) {
  const { player, db, sessionHash } = access;
  const { id: char, player_id: owner } = access.target;
  const actor = player.id;
  const isDm = player.role === "dm";
  if (input.action === "finance.adjustTreasury")
    return adjustTreasury(access, input, hash);
  const adjustment = input.action === "finance.post" && input.kind === "adjust";
  if (adjustment) {
    if (!isDm) throw new ApiError(403, "Only the DM can adjust a wallet.");
    if (!input.accountId || input.ownerId !== owner)
      throw new ApiError(
        409,
        "Wallet or owner changed. Refresh wallets and try again.",
      );
  }
  const includeTerritories = player.role === "dm" || territoryFlag(player);
  const context = {
    db,
    player,
    char,
    owner,
    sessionHash,
    includeTerritories,
    access,
  };
  if (input.action === "finance.obligations")
    return obligations(context, input);
  if (input.action === "finance.obligation") {
    const obligationId = await changeObligation(context, input, hash);
    return {
      ok: true,
      obligationId,
      ...(await loadBook(access, includeTerritories)),
    };
  }
  if (input.action === "finance.recipients")
    return searchPurses(db, char, input);
  if (input.action === "finance.recipient")
    return {
      ok: true,
      characterId: char,
      recipient: await recipient(db, player, input),
    };
  if (input.action === "finance.treasuryHistory")
    return treasuryHistory(db, player, char, input);
  if (input.action === "finance.transfer") {
    const transferId = await transfer(
      access,
      player,
      char,
      owner,
      input,
      sessionHash,
      hash,
      includeTerritories,
    );
    return {
      ok: true,
      transferId,
      ...(await loadBook(access, includeTerritories)),
    };
  }
  if (input.action === "finance.access") {
    if (
      versioned &&
      !(await db
        .prepare(
          "SELECT 1 FROM finance_accounts WHERE kind='character' AND slot='primary' AND entity_id=? AND id=?",
        )
        .bind(char, input.accountId)
        .first())
    )
      throw new ApiError(403, "Account access denied.");
    await setTreasuryAccess(db, player, char, input, sessionHash, hash);
    return {
      ok: true,
      ...(await loadBook(access, includeTerritories)),
    };
  }
  const history = input.action === "finance.history";
  const snapshot = input.action === "finance.snapshot";
  const open = input.action === "finance.open";
  if (open && typeof input.collect !== "boolean")
    throw new ApiError(400, "Choose whether to collect due payments.");
  if (
    history &&
    (!Number.isSafeInteger(input.page) || input.page < 0 || !input.accountId)
  )
    throw new ApiError(400, "Invalid ledger page.");
  const book = await loadBook(
    access,
    includeTerritories,
    history ? input.page : 0,
    history ? input.filter : undefined,
    snapshot || (history && versioned) ? "existing" : "allow",
    input.accountId,
  );
  // A verification or history query cannot initialize an account or collect
  // a payment. Legacy history may still initialize for older callers.
  if (snapshot || (open && !input.collect)) return { ok: true, ...book };
  if (history) {
    if (input.version !== book.version)
      throw new ApiError(
        409,
        "Wallet changed. Refresh the ledger and try again.",
      );
    return { ok: true, ...book };
  }
  const write = input.action === "finance.post";
  const command = "wallet:" + input.commandId;
  const replay = async () => {
    const existing = await db
      .prepare(
        "SELECT request_hash FROM account_events WHERE account_id=? AND actor_id=? AND command_id=?",
      )
      .bind(book.accountId, actor, command)
      .first<{ request_hash: string }>();
    if (existing && existing.request_hash !== hash)
      throw new ApiError(409, "Command was already used for another entry.");
    return !!existing;
  };
  const changes: Change = {};
  if (write) {
    if (
      typeof input.commandId !== "string" ||
      !input.commandId ||
      input.commandId.length > 200
    )
      throw new ApiError(400, "Missing wallet command ID.");
    if (await replay())
      return {
        ok: true,
        ...(await loadBook(access, includeTerritories)),
      };
    if (input.version !== book.version)
      throw new ApiError(
        409,
        "Wallet changed. Refresh before making another entry.",
      );
    Object.assign(changes, await changeFor(db, book, input, isDm));
  }
  const territory = changes.transactions?.[0]?.treasuryId ?? null;
  if (
    input.counterpartyId !== undefined &&
    !book.accounts.some(
      (a) =>
        a.kind === "territory" &&
        a.entityId === territory &&
        a.id === input.counterpartyId,
    )
  )
    throw new ApiError(403, "Treasury access denied.");
  // For reversals the original transfer's direction is inverted.
  const direction =
    territory && purseValueInCopper(changes.transactions![0].coins) > 0
      ? "withdraw"
      : "deposit";
  if (territory) {
    const target = book.accounts.find(
      (a) => a.kind === "territory" && a.entityId === territory,
    );
    if (target && !permitsTransfer(target.access?.permission, direction))
      throw new ApiError(
        403,
        "This character lacks permission to " +
          direction +
          " for that treasury.",
      );
  }
  const statements: D1PreparedStatement[] = [];
  if (write) statements.push(posting(db, book, actor, command, hash, changes));
  if (write && input.kind === "purchase")
    statements.push(deliverPurchase(access, input, changes.transactions![0]));
  // Reviewing someone else's purse or making an explicit adjustment must
  // never collect their recurring expenses as a side effect.
  const pending =
    actor === owner && !adjustment
      ? due(book)
      : {
          transactions: [],
          recurringExpenses: book.recurringExpenses,
          blocked: false,
          more: false,
        };
  if (pending.transactions.length)
    statements.push(
      posting(db, book, actor, "due:" + book.version, "due", {
        transactions: pending.transactions,
        recurringExpenses: pending.recurringExpenses,
      }),
    );
  if (statements.length) {
    const guard = crypto.randomUUID();
    statements.unshift(
      db
        .prepare(
          `INSERT INTO transaction_guards(id,valid) VALUES(?,EXISTS(
 SELECT 1 FROM characters c JOIN players p ON p.id=? JOIN sessions s ON s.player_id=p.id
 WHERE c.id=? AND c.active=1 AND p.active=1 AND s.token_hash=? AND s.expires_at>?
 AND c.player_id=? AND p.role=? AND (c.player_id=p.id OR p.role='dm') AND (? IS NULL OR
 ((p.role='dm' OR json_extract(p.data,'$.territoriesEnabled')=1)
 AND EXISTS(SELECT 1 FROM treasury_access x WHERE x.territory_id=? AND x.character_id=c.id AND x.permission IN ('owner','both',?))))))`,
        )
        .bind(
          guard,
          actor,
          char,
          sessionHash,
          new Date().toISOString(),
          owner,
          player.role,
          territory,
          territory,
          direction,
        ),
    );
    statements.push(
      db.prepare("DELETE FROM transaction_guards WHERE id=?").bind(guard),
    );
    try {
      await access.domainBatch(statements);
    } catch (e) {
      if (write && (await replay()))
        return {
          ok: true,
          ...(await loadBook(access, includeTerritories)),
        };
      if (!/constraint/i.test(String(e))) throw e;
      throw new ApiError(
        409,
        "Wallet or access changed. Refresh before trying again.",
      );
    }
  }
  const scheduled =
    write || actor !== owner || pending.more
      ? undefined
      : await runScheduled(context, book.accountId);
  return {
    ok: true,
    ...(statements.length || scheduled?.attempted
      ? await loadBook(access, includeTerritories)
      : book),
    unpaid: pending.blocked,
    recurringWaiting: pending.more,
    obligationWaiting: scheduled?.waiting,
  };
}
