import { ledgerPage, chooseCategory } from "./ledger";
import { permitsTransfer, type PaymentRecipient } from "../shared/accounts";
import {
  type CoinBalances,
  coinValueInCopper,
  purseValueInCopper,
} from "../shared/coins";
import {
  treasuryDelivery,
  denominations,
  formatCoins,
} from "../shared/moneychanger";
import { rateLabel } from "../shared/hospitality";
import { ApiError } from "./errors";
import {
  accountPosting,
  addCoins,
  characterAccounts,
  checkBalance,
  loadAccount,
  type Account,
} from "./financialAccounts";
import type { Row } from "./ruleContext";

import { planOpening } from "./walletOpening";
const campaignPurses = `SELECT a.id, json_extract(c.data,'$.name') name, c.player_id playerId, c.id characterId, json_extract(p.data,'$.displayName') owner FROM finance_accounts a JOIN characters c ON c.id=a.entity_id AND c.active=1 JOIN players p ON p.id=c.player_id AND p.active=1 AND p.role='player' WHERE a.kind='character' AND a.slot='primary'`;
// Names and payment destinations only. A search never opens a wallet or reads its ledger.
export async function searchPurses(
  db: D1Database,
  characterId: string,
  { query, offset }: Row,
) {
  if (
    typeof query !== "string" ||
    !query.trim() ||
    query.length > 120 ||
    !Number.isSafeInteger(offset) ||
    offset < 0
  )
    throw new ApiError(400, "Enter a character name.");
  const { results } = await db
    .prepare(
      `WITH candidates AS (${campaignPurses})
 SELECT id,name, owner, count(*) OVER(PARTITION BY lower(name)) copies, row_number() OVER(PARTITION BY lower(name) ORDER BY id) ordinal FROM candidates WHERE characterId<>?1 AND instr(lower(name),lower(?2))>0 ORDER BY instr(lower(name),lower(?2)),lower(name),id LIMIT 9 OFFSET ?3`,
    )
    .bind(characterId, query.trim(), offset)
    .all<Row>();
  return {
    ok: true,
    characterId,
    matches: results.slice(0, 8).map((r) => ({
      id: r.id,
      name: r.name,
      ...(r.copies > 1
        ? {
            hint: [r.owner, "Purse " + r.ordinal].filter(Boolean).join(" · "),
          }
        : {}),
    })),
    more: results.length > 8,
  };
}

type Purse = PaymentRecipient & { playerId: string; characterId: string };
const purseQuery =
  "SELECT account_id id,name,player_id playerId,character_id characterId FROM payment_purses";
function unavailable() {
  return new ApiError(
    403,
    "This purse is unavailable. Choose the character again.",
  );
}
// Only an exact code, or an already authorized character in the roster.
// Do not return the owner's login, character ID, balance or ledger.
export async function recipient(
  db: D1Database,
  player: Row,
  input: Row,
): Promise<PaymentRecipient> {
  const byCode =
    typeof input.code === "string" && /^[a-f0-9]{32}$/.test(input.code);
  const byRoster =
    typeof input.recipientCharacterId === "string" &&
    !!input.recipientCharacterId;
  if (!byCode && !byRoster) throw unavailable();
  const row = await db
    .prepare(
      purseQuery +
        (byCode
          ? " WHERE account_id=?"
          : " WHERE character_id=? AND (player_id=? OR ?='dm')"),
    )
    .bind(
      ...(byCode
        ? [input.code]
        : [input.recipientCharacterId, player.id, player.role]),
    )
    .first<Purse>();
  if (!row?.name) throw unavailable();
  return { id: row.id, name: row.name };
}
export function exactCoins(value: Row): CoinBalances {
  if (
    !value ||
    Array.isArray(value) ||
    typeof value !== "object" ||
    Object.keys(value).some((k) => !Object.hasOwn(coinValueInCopper, k))
  )
    throw new ApiError(400, "Invalid denominations.");
  const { pp, gp, sp, cp } = value;
  const coins = { pp, gp, sp, cp };
  checkBalance(coins);
  if (!purseValueInCopper(coins))
    throw new ApiError(400, "Enter coins to transfer.");
  return coins;
}
function describe(a: Account, purse: Purse) {
  return a.kind === "character" ? purse.name : a.access!.name + " treasury";
}
export async function transfer(
  access: import("./permissions").SessionAccess,
  player: Row,
  char: string,
  owner: string,
  input: Row,
  sessionHash: string,
  hash: string,
  includeTerritories: boolean,
  settlement?: (transferId: string) => D1PreparedStatement,
) {
  const { db } = access;
  const {
    sourceId,
    destinationId,
    sourceRevision,
    destinationName,
    commandId,
    note = "",
  } = input;
  if (
    [sourceId, destinationId, commandId].some(
      (v) => typeof v !== "string" || !v.trim() || v.length > 200,
    ) ||
    sourceId === destinationId ||
    !Number.isSafeInteger(sourceRevision) ||
    sourceRevision < 0 ||
    typeof note !== "string" ||
    note.length > 500
  )
    throw new ApiError(
      400,
      "Choose two different accounts and a valid transfer.",
    );
  const coins = exactCoins(input.coins);
  const command = "transfer:" + commandId;
  const replay = async () => {
    const saved = await db
      .prepare(
        "SELECT request_hash,operation_id FROM account_events WHERE actor_id=? AND command_id=? AND substr(command_id,1,9)='transfer:'",
      )
      .bind(player.id, command)
      .first<{ request_hash: string; operation_id: string }>();
    if (saved && saved.request_hash !== hash)
      throw new ApiError(409, "Transfer command already used.");
    return saved?.operation_id;
  };
  const prior = await replay();
  if (prior) return prior;
  const accounts = await characterAccounts(db, char, includeTerritories);
  const source = accounts.find((a) => a.id === sourceId);
  const sender = await db
    .prepare(purseQuery + " WHERE character_id=?")
    .bind(char)
    .first<Purse>();
  if (
    !sender ||
    sender.id !== input.accountId ||
    !source ||
    (source.kind === "territory" &&
      !permitsTransfer(source.access?.permission, "withdraw"))
  )
    throw unavailable();
  const payee = await db
    .prepare(
      settlement
        ? purseQuery + " WHERE account_id=?"
        : campaignPurses + " AND a.id=?",
    )
    .bind(destinationId)
    .first<Purse>();
  const destination = payee
    ? await loadAccount(db, destinationId)
    : accounts.find(
        (a) =>
          a.id === destinationId &&
          permitsTransfer(a.access?.permission, "deposit"),
      );
  if (!destination) throw unavailable();
  if (!settlement && source.id !== sender.id)
    throw new ApiError(403, "Send from your Available Purse.");
  const delivering = !settlement && destination.kind === "territory";
  const delivery = delivering ? treasuryDelivery(coins) : null;
  if (delivering) {
    if (destination.access?.onHold)
      throw new ApiError(403, "This holding is on hold.");
    if (!delivery)
      throw new ApiError(
        400,
        "Send enough to deliver at least 1 cp after the fee.",
      );
    if (
      input.delivery?.feeCp !== delivery.fee ||
      input.delivery?.destinationRevision !== destination.revision
    )
      throw new ApiError(
        409,
        "Review the treasury balance and delivery fee again.",
      );
  } else if (input.delivery !== undefined) {
    throw new ApiError(400, "Choose a treasury for delivery.");
  }
  const to = describe(destination, payee ?? sender);
  if (source.revision !== sourceRevision || to !== destinationName)
    throw new ApiError(409, "The account changed. Review the transfer again.");
  const transferId = crypto.randomUUID();
  // Initialize an unopened recipient only inside the confirmed transfer batch.
  // If someone opens it concurrently, the revision guard still protects both entries.
  const opening =
    payee && destination.revision === 0
      ? await planOpening(db, payee.characterId, destination.id, player.id)
      : undefined;
  if (opening) {
    destination.revision = 1;
    destination.balance = opening.balance;
    destination.maxId = opening.maxId;
  }
  const debit = {
    category: settlement
      ? "payment"
      : chooseCategory(input.category, "transfer"),
    id: source.maxId + 1,
    transactionId: transferId,
    transferId,
    kind: "expense",
    timestamp: new Date().toISOString(),
    label: "To " + to,
    note: [
      note.trim(),
      delivery &&
        "Delivery fee (" +
          delivery.percent +
          "%) " +
          rateLabel(delivery.fee) +
          " · Treasury receives " +
          formatCoins(delivery.received),
    ]
      .filter(Boolean)
      .join("\n"),
    coins: { pp: -coins.pp, gp: -coins.gp, sp: -coins.sp, cp: -coins.cp },
  };
  if (
    !Number.isSafeInteger(debit.id) ||
    !Number.isSafeInteger(destination.maxId + 1)
  )
    throw new ApiError(409, "Ledger ID unavailable.");
  const posting = accountPosting(
    db,
    source,
    player.id,
    command,
    hash,
    { transactions: [debit] },
    destination,
    {
      id: destination.maxId + 1,
      transferId,
      label: "From " + describe(source, sender),
    },
  );
  // As at the moneychanger, debit the fee from the new coins only. Keep the
  // gross transfer balanced and book a separate expense in the same batch.
  const postings = [posting];
  if (delivery) {
    const feeCoins = { ...delivery.received };
    for (const c of denominations) feeCoins[c] -= coins[c];
    if (!Number.isSafeInteger(destination.maxId + 2))
      throw new ApiError(409, "Ledger ID unavailable.");
    postings.push(
      accountPosting(
        db,
        {
          ...destination,
          revision: destination.revision + 1,
          balance: addCoins(destination.balance, coins),
        },
        player.id,
        "delivery-fee:" + commandId,
        hash,
        {
          transactions: [
            {
              id: destination.maxId + 2,
              transactionId: crypto.randomUUID(),
              timestamp: debit.timestamp,
              kind: "expense",
              category: "expense",
              gameAction: true,
              label: "Treasury delivery fee (" + delivery.percent + "%)",
              note: "From " + sender.name + " · " + formatCoins(coins),
              coins: feeCoins,
            },
          ],
        },
      ),
    );
  }
  // Validate both endpoints at commit. The two revision keys also protect
  // against concurrent spending and conflicting recipient entry IDs.
  const guard = crypto.randomUUID();
  const check = db
    .prepare(
      `INSERT INTO transaction_guards(id,valid) VALUES(?,EXISTS(
 SELECT 1 FROM payment_purses w JOIN players p ON p.id=? AND p.active=1
 JOIN sessions s ON s.player_id=p.id AND s.token_hash=? AND s.expires_at>?
 WHERE w.account_id=? AND w.character_id=? AND w.name=? AND w.player_id=? AND p.role=?
 AND (w.player_id=p.id OR p.role='dm')
 AND (w.account_id=? OR ((p.role='dm' OR json_extract(p.data,'$.territoriesEnabled')=1)
   AND EXISTS(SELECT 1 FROM treasury_access x WHERE x.character_id=w.character_id AND x.account_id=? AND x.permission IN ('owner','withdraw','both') AND json_extract(x.data,'$.name')=?)))
 AND (EXISTS(SELECT 1 FROM payment_purses r WHERE r.account_id=? AND r.name=? AND r.player_id=?)
   OR ((p.role='dm' OR json_extract(p.data,'$.territoriesEnabled')=1)
   AND EXISTS(SELECT 1 FROM treasury_access y WHERE y.character_id=w.character_id AND y.account_id=? AND y.permission IN ('owner','deposit','both') AND json_extract(y.data,'$.name')=?
     AND NOT EXISTS(SELECT 1 FROM geo_paused_holdings h WHERE h.territory_id=y.territory_id))))
 ))`,
    )
    .bind(
      guard,
      player.id,
      sessionHash,
      new Date().toISOString(),
      sender.id,
      char,
      sender.name,
      owner,
      player.role,
      source.id,
      source.id,
      source.access?.name ?? null,
      destination.id,
      to,
      payee?.playerId ?? null,
      destination.id,
      destination.access?.name ?? null,
    );
  try {
    await access.domainBatch([
      ...(opening ? [opening.statement] : []),
      check,
      ...postings,
      // An installment has its own receipt. Never double-count its transfer
      // or notify someone for moving money between their own accounts.
      ...(settlement
        ? [settlement(transferId)]
        : [
            db
              .prepare(
                `INSERT INTO notice_events(player_id,character_id,territory_id,topic,source_id,revision,payload)
        SELECT o.player_id,o.character_id,t.id,CASE WHEN t.id IS NULL THEN 'transfer' ELSE 'treasury' END,?,1,
          json_object('coins',json(?),'party',?,'name',json_extract(t.data,'$.name'))
        FROM finance_accounts a LEFT JOIN territories t ON a.kind='territory' AND t.id=a.entity_id AND t.active=1
        JOIN notice_owners o ON o.character_id=CASE a.kind WHEN 'character' THEN a.entity_id ELSE t.character_id END
        WHERE a.id=? AND o.player_id<>?`,
              )
              .bind(
                transferId,
                JSON.stringify(delivery?.received ?? coins),
                describe(source, sender),
                destinationId,
                owner,
              ),
          ]),
      db.prepare("DELETE FROM transaction_guards WHERE id=?").bind(guard),
    ]);
  } catch (e) {
    const saved = await replay();
    if (saved) return saved;
    if (!/constraint/i.test(String(e))) throw e;
    throw new ApiError(
      409,
      "Balance, recipient or access changed. Review the transfer again.",
    );
  }
  return transferId;
}

// Sharing a balance never shares transaction history or another player's notes.
export async function treasuryHistory(
  db: D1Database,
  player: Row,
  char: string,
  input: Row,
) {
  if (
    player.role !== "dm" &&
    ![true, 1].includes(JSON.parse(player.data).territoriesEnabled)
  )
    throw unavailable();
  const { treasuryAccountId, page, revision } = input;
  if (
    typeof treasuryAccountId !== "string" ||
    !Number.isSafeInteger(page) ||
    page < 0
  )
    throw unavailable();
  const t = await db
    .prepare(
      `SELECT coalesce(t.entries,0) total,coalesce(t.revision,0) revision FROM treasury_access x LEFT JOIN account_totals t ON t.account_id=x.account_id
 WHERE x.account_id=? AND x.character_id=? AND x.permission='owner'`,
    )
    .bind(treasuryAccountId, char)
    .first<{ total: number; revision: number }>();
  if (!t) throw unavailable();
  const pageSize = 20;
  if (t.revision !== revision)
    throw new ApiError(409, "Treasury changed. Refresh the wallet.");
  const { transactions, total } = await ledgerPage(
    db,
    treasuryAccountId,
    player.id,
    t.total,
    page,
    pageSize,
    true,
    input.filter,
  );
  return {
    ok: true,
    characterId: char,
    treasuryAccountId,
    page,
    pageSize,
    total,
    revision,
    transactions,
  };
}
