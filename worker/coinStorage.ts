import { verifyService } from "./settlement";
import { locationSlot, type CoinStorage } from "../shared/coinStorage";
import {
  coinValueInCopper,
  purseValueInCopper,
  type CoinBalances,
  type CoinType,
} from "../shared/coins";
import {
  accountPosting,
  addCoins,
  checkBalance,
  loadAccount,
  type Account,
} from "./financialAccounts";
import { primaryPurse, purseCommand } from "./purse";
import { ApiError } from "./errors";
import { territoryFlag, type SessionAccess } from "./permissions";
import type { Row } from "./ruleContext";

const types = Object.keys(coinValueInCopper) as CoinType[];
const invalid = () =>
  new ApiError(400, "Enter a location note and whole coins to move.");

export async function coinStorage(access: SessionAccess, input: Row) {
  const { db, target } = access;
  if (access.action === "gear.storage") {
    const purse = await primaryPurse(access);
    const rows = await db
      .prepare(
        `SELECT a.label location,t.pp,t.gp,t.sp,t.cp FROM finance_accounts a
    JOIN account_totals t ON a.id=t.account_id
    WHERE a.kind='character' AND a.entity_id=? AND a.slot GLOB 'storage:*'
    AND max(t.pp,t.gp,t.sp,t.cp)>0 ORDER BY a.label COLLATE NOCASE,a.id`,
      )
      .bind(target.id)
      .all<CoinBalances & { location: string }>();
    access.requireCurrent(
      "coalesce((SELECT revision FROM account_totals WHERE account_id=?),0)=?",
      purse.id,
      purse.revision,
    );
    const deposits = await db
      .prepare(
        `SELECT a.label location, t.id territory,
       CASE WHEN a.kind='character' THEN 'Personal' ELSE coalesce(json_extract(t.data,'$.name'),t.id)||' treasury' END account,
       b.pp,b.gp,b.sp,b.cp
       FROM finance_accounts a JOIN account_totals b ON a.id=b.account_id
       LEFT JOIN territories t ON a.kind='territory' AND t.id=a.entity_id AND t.active=1
       WHERE a.slot GLOB 'bank:*' AND max(b.pp,b.gp,b.sp,b.cp)>0
       AND ((a.kind='character' AND a.entity_id=?) OR (? AND t.character_id=?))
       ORDER BY a.label, account`,
      )
      .bind(target.id, Number(territoryFlag(access.player)), target.id)
      .all<
        CoinBalances & {
          location: string;
          account: string;
          territory: string | null;
        }
      >();
    const holdings = deposits.results.flatMap((d) =>
      d.territory ? [d.territory] : [],
    );
    if (holdings.length)
      access.requireCurrent(
        "NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(SELECT 1 FROM territories t WHERE t.id=j.value AND t.active=1 AND t.character_id=?))",
        JSON.stringify(holdings),
        target.id,
      );
    const info: CoinStorage = {
      ...(deposits.results.length
        ? {
            deposits: deposits.results.map(
              ({ location, account, territory: _territory, ...balance }) => ({
                location,
                account,
                balance,
              }),
            ),
          }
        : {}),
      characterId: target.id,
      accountId: purse.id,
      revision: purse.revision,
      balance: purse.balance,
      locations: rows.results.map(({ location, ...balance }) => ({
        location,
        balance,
      })),
    };
    return { ok: true, ...info };
  }
  return purseCommand(access, input, async (hash) => {
    await verifyService(access, input, "Moneychanger");
    const { accountId, location, direction, coins, revision } = input;
    if (
      typeof location !== "string" ||
      !location.trim() ||
      location.length > 120 ||
      /[\x00-\x1f]/.test(location) ||
      !["store", "retrieve"].includes(direction) ||
      !coins ||
      typeof coins !== "object" ||
      Array.isArray(coins) ||
      Object.keys(coins).length !== 4 ||
      types.some((c) => !Number.isSafeInteger(coins[c]) || coins[c] < 0) ||
      !Number.isSafeInteger(purseValueInCopper(coins)) ||
      !purseValueInCopper(coins)
    )
      throw invalid();
    const purse = await primaryPurse(access, accountId);
    if (purse.revision !== revision)
      throw new ApiError(
        409,
        "Refresh the purse and storage before moving coins.",
      );
    const stash = await storedAccount(
      access,
      locationSlot(location),
      location.trim(),
    );
    const move = moveStoredCoins(
      access,
      purse,
      stash,
      coins,
      direction === "store",
      "storage:" + input.commandId,
      hash,
    );
    return {
      statements: move.statements,
      result: { entry: move.entry, transferId: move.transferId },
    };
  });
}

// The caller derives the slot from either a personal note or a verified visit.
// A first deposit creates the account only in the same batch as both postings.
export async function storedAccount(
  { db, target }: SessionAccess,
  slot: string,
  label: string,
  source?: Account,
  priorSlot?: string,
): Promise<Account> {
  const kind = source?.kind ?? "character",
    entityId = source?.entityId ?? target.id;
  const existing = await db
    .prepare(
      "SELECT id FROM finance_accounts WHERE kind=? AND entity_id=? AND slot IN (?,?) ORDER BY slot=? DESC LIMIT 1",
    )
    .bind(kind, entityId, slot, priorSlot ?? slot, slot)
    .first<{ id: string }>();
  if (existing) return loadAccount(db, existing.id);
  return {
    id: crypto.randomUUID(),
    kind,
    entityId,
    slot,
    label,
    revision: 0,
    entries: 0,
    maxId: 0,
    schedules: "[]",
    balance: { pp: 0, gp: 0, sp: 0, cp: 0 },
  };
}

export function moveStoredCoins(
  { db, player }: SessionAccess,
  purse: Account,
  stash: Account,
  coins: CoinBalances,
  store: boolean,
  command: string,
  hash: string,
  label = store ? "Stored coins" : "Retrieved coins",
  note = stash.label,
) {
  const statements: D1PreparedStatement[] = [];
  if (!stash.revision) {
    if (!store) throw new ApiError(409, "No coins are stored there.");
    statements.push(
      db
        .prepare(
          "INSERT INTO finance_accounts(id,kind,entity_id,slot,label) VALUES(?,?,?,?,?)",
        )
        .bind(stash.id, stash.kind, stash.entityId, stash.slot, stash.label),
    );
  }
  const values: CoinBalances = { ...coins };
  for (const c of types) {
    if (coins[c] > (store ? purse : stash).balance[c])
      throw new ApiError(
        409,
        "There aren't that many " + c + " at the source.",
      );
    if (store) values[c] *= -1;
  }
  const balance = addCoins(purse.balance, values);
  checkBalance(balance);
  const transferId = crypto.randomUUID(),
    id = purse.maxId + 1;
  if (!Number.isSafeInteger(id) || !Number.isSafeInteger(stash.maxId + 1))
    throw invalid();
  const tx = {
    id,
    transactionId: transferId,
    transferId,
    kind: store ? "expense" : "income",
    gameAction: true,
    category: "transfer",
    timestamp: new Date().toISOString(),
    label,
    note,
    coins: values,
  };
  statements.push(
    accountPosting(
      db,
      purse,
      player.id,
      command,
      hash,
      { transactions: [tx] },
      stash,
      {
        id: stash.maxId + 1,
        label:
          (store ? "From " : "To ") +
          (purse.kind === "territory" ? "treasury" : "purse"),
        transferId,
      },
    ),
  );
  return { statements, entry: id, transferId };
}
