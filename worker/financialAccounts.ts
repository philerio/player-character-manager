import {
  transportBalances,
  storesFor,
  includeTransport,
  carryForward,
  planDraw,
} from "./available";
import { ApiError } from "./errors";
import {
  accountKinds,
  type AccountIdentity,
  type AccountKind,
  type AccountSummary,
} from "../shared/accounts";
import {
  type CoinBalances,
  type CoinType,
  coinValueInCopper,
  purseValueInCopper,
} from "../shared/coins";
import type { Row } from "./ruleContext";

export type Change = {
  origin?: "manual" | "import";
  transactions?: Row[];
  recurringExpenses?: Row[];
};
export type Account = AccountSummary & {
  entries: number;
  maxId: number;
  schedules: string;
};
const identity = "a.id,a.kind,a.entity_id AS entityId,a.slot,a.label";
const coinTypes = Object.keys(coinValueInCopper) as CoinType[];

// Internal provisioning for future modules. Existing entities receive their
// primary account in the same transaction as their creation.
export async function ensureAccount(
  db: D1Database,
  kind: AccountKind,
  entityId: string,
  slot = "primary",
  label = "",
) {
  if (!accountKinds.includes(kind) || !entityId.trim() || !slot.trim())
    throw new ApiError(400, "Invalid financial account.");
  if (kind === "character" || kind === "territory") {
    const table = kind === "character" ? "characters" : "territories";
    if (
      !(await db
        .prepare("SELECT id FROM " + table + " WHERE id=?")
        .bind(entityId)
        .first())
    )
      throw new ApiError(404, "Account entity not found.");
  }
  await db
    .prepare(
      "INSERT INTO finance_accounts(kind,entity_id,slot,label) VALUES(?,?,?,?) ON CONFLICT(kind,entity_id,slot) DO NOTHING",
    )
    .bind(kind, entityId, slot, label)
    .run();
  const account = await db
    .prepare(
      "SELECT " +
        identity +
        " FROM finance_accounts a WHERE a.kind=? AND a.entity_id=? AND a.slot=?",
    )
    .bind(kind, entityId, slot)
    .first<AccountIdentity>();
  if (!account) throw new ApiError(409, "Account unavailable.");
  return account;
}

export function addCoins(
  balance: CoinBalances,
  values: CoinBalances,
): CoinBalances {
  const result = { ...balance };
  for (const c of coinTypes) result[c] += values[c];
  return carryForward(balance, result);
}
export function checkBalance(b: CoinBalances) {
  if (
    coinTypes.some((c) => !Number.isSafeInteger(b[c]) || b[c] < 0) ||
    !Number.isSafeInteger(purseValueInCopper(b))
  )
    throw new ApiError(
      409,
      "Insufficient coins or invalid balance. Review the ledger.",
    );
}

// Build the access list in the same snapshot as balances. A delegate
// sees their own permission only. No character means an internal lookup.
const treasuryDetails = `CASE WHEN x.permission='owner' THEN
 json_object('name',coalesce(json_extract(x.data,'$.name'),a.entity_id),'permission',x.permission,
   'revision',coalesce((SELECT max(seq) FROM account_access_events WHERE account_id=a.id),0),
   'grants',json((SELECT json_group_array(json_object(
     'characterId',g.character_id,'name',coalesce(json_extract(c.data,'$.name'),g.character_id),'permission',g.permission))
     FROM current_account_grants g JOIN characters c ON c.id=g.character_id WHERE g.account_id=a.id)))
 WHEN x.permission IS NOT NULL THEN
 json_object('name',coalesce(json_extract(x.data,'$.name'),a.entity_id),'permission',x.permission)
 END`;

async function readAccounts(
  db: D1Database,
  scope: { id: string } | { characterId: string; includeTerritories: boolean },
): Promise<Account[]> {
  const internal = "id" in scope;
  const join = internal
    ? ""
    : "LEFT JOIN treasury_access x ON x.account_id=a.id AND x.character_id=?";
  const where = internal
    ? "a.id=?"
    : `a.slot='primary' AND (
 (a.kind='character' AND a.entity_id=?) OR
 (a.kind='territory' AND x.account_id IS NOT NULL AND ?=1))`;
  const params = internal
    ? [scope.id]
    : [scope.characterId, scope.characterId, Number(scope.includeTerritories)];
  const rows = (
    await db
      .prepare(
        `SELECT ${identity},${internal ? "NULL" : treasuryDetails} AS accessJson,
 CASE WHEN a.kind='territory' THEN EXISTS(SELECT 1 FROM geo_paused_holdings p WHERE p.territory_id=a.entity_id) END onHold,
 CASE WHEN a.kind='character' AND a.slot='primary' THEN ${transportBalances("a.entity_id", String(Date.now()))} END stores,
 coalesce(t.revision,0) revision,coalesce(t.entries,0) entries,coalesce(t.max_id,0) maxId,
 coalesce(t.schedules,'[]') schedules,coalesce(t.pp,0) pp,coalesce(t.gp,0) gp,coalesce(t.sp,0) sp,coalesce(t.cp,0) cp
 FROM finance_accounts a LEFT JOIN account_totals t ON t.account_id=a.id
 ${join} WHERE ${where} ORDER BY a.id`,
      )
      .bind(...params)
      .all<
        Omit<Account, "balance"> &
          CoinBalances & {
            accessJson: string | null;
            stores: string | null;
            onHold: number | null;
          }
      >()
  ).results;
  return rows.map(({ pp, gp, sp, cp, accessJson, stores, onHold, ...info }) =>
    includeTransport(
      {
        ...info,
        ...(accessJson
          ? {
              access: {
                ...JSON.parse(accessJson),
                ...(onHold ? { onHold: true } : {}),
              },
            }
          : {}),
        balance: { pp, gp, sp, cp },
      },
      stores,
    ),
  );
}
// Server-only lookup. Never use a client-supplied account ID to grant access.
export async function loadAccount(db: D1Database, id: string) {
  const [account] = await readAccounts(db, { id });
  if (!account) throw new ApiError(404, "Account not found.");
  return account;
}
export function characterAccounts(
  db: D1Database,
  char: string,
  includeTerritories = true,
) {
  return readAccounts(db, { characterId: char, includeTerritories });
}
export function summary({
  entries,
  maxId,
  schedules,
  ...account
}: Account): AccountSummary {
  return account;
}

// Both sides are inserted by one statement. The account/version primary keys
// reject concurrent use of either balance, including after reassignment.
export function accountPosting(
  db: D1Database,
  source: AccountSummary,
  actor: string,
  command: string,
  hash: string,
  change: Change,
  other?: AccountSummary,
  receipt?: { id: number; label: string; transferId: string },
  operationId?: string,
  onDraw?: (draw: NonNullable<ReturnType<typeof planDraw>>) => void,
) {
  const next = (change.transactions ?? []).reduce<CoinBalances>(
    (balance, tx) => {
      if (
        !tx.coins ||
        coinTypes.some((coin) => !Number.isSafeInteger(tx.coins[coin]))
      )
        throw new ApiError(400, "Invalid coin amounts.");
      return addCoins(balance, tx.coins);
    },
    source.balance,
  );
  checkBalance(next);
  const operation = receipt?.transferId ?? operationId ?? crypto.randomUUID(),
    now = new Date().toISOString();
  const draw = planDraw(source, change, now);
  const args = [
    source.id,
    source.revision,
    operation,
    other?.id ?? null,
    actor,
    command,
    hash,
    now,
    JSON.stringify(draw?.change ?? change),
  ];
  let sql =
    "INSERT INTO account_events(account_id,version,operation_id,counterparty_id,actor_id,command_id,request_hash,created_at,changes) VALUES(?,?,?,?,?,?,?,?,?)";
  if (other) {
    if (
      other.id === source.id ||
      change.transactions?.length !== 1 ||
      change.recurringExpenses
    )
      throw new ApiError(400, "Invalid transfer.");
    const [tx] = change.transactions;
    if (
      coinTypes.some((c) => tx.coins[c] < 0) &&
      coinTypes.some((c) => tx.coins[c] > 0)
    )
      throw new ApiError(
        400,
        "A transfer requires exact coins in one direction.",
      );
    const inverse = {
      ...tx,
      ...receipt,
      kind: tx.kind === "income" ? "expense" : "income",
      coins: {
        pp: -tx.coins.pp,
        gp: -tx.coins.gp,
        sp: -tx.coins.sp,
        cp: -tx.coins.cp,
      },
    };
    checkBalance(addCoins(other.balance, inverse.coins));
    sql += ", (?,?,?,?,?,?,?,?,?)";
    args.push(
      other.id,
      other.revision,
      operation,
      source.id,
      actor,
      "mirror:" + operation,
      hash,
      now,
      JSON.stringify({ transactions: [inverse] }),
    );
  }
  if (draw) {
    // A stale attachment or store revision aborts both sides of the command.
    for (const d of draw.draws) {
      sql +=
        ", (?,CASE WHEN ? IN (" +
        storesFor("?" + (args.length + 3), String(Date.now())) +
        ") THEN ? ELSE -1 END,?,?,?,?,?,?,?)";
      args.push(
        d.id,
        d.id,
        source.entityId,
        d.revision,
        operation,
        source.id,
        actor,
        "draw:" + operation,
        hash,
        now,
        JSON.stringify(d.changes),
      );
    }
  }
  const statement = db.prepare(sql).bind(...args);
  if (draw) onDraw?.(draw);
  return statement;
}
