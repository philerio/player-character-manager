import { ApiError } from "./errors";
import { exactCoins, transfer } from "./transfers";
import { accountPosting, characterAccounts } from "./financialAccounts";
import { permitsTransfer } from "../shared/accounts";
import { expenseId, expenseName } from "../shared/progression";
import {
  denominations,
  campaignToday,
  validDay,
  type Obligation,
  type ObligationEvent,
} from "../shared/obligations";
import { purseValueInCopper, type CoinBalances } from "../shared/coins";
import type { Row } from "./ruleContext";

type Context = {
  access: import("./permissions").SessionAccess;
  db: D1Database;
  player: Row;
  char: string;
  owner: string;
  sessionHash: string;
  includeTerritories: boolean;
};
type State = {
  id: string;
  creditor: string;
  ruling?: number;
  debtor: string;
  description: string;
  revision: number;
  status: Obligation["status"];
  remaining: string;
  scheduled_for: string | null;
  actor_id: string;
};
const denied = () =>
  new ApiError(403, "This request is unavailable to this character.");
const conflict = () =>
  new ApiError(
    409,
    "The request or account changed. Refresh before trying again.",
  );
const size = 12;
type BillReader = Pick<Context, "db" | "char" | "owner" | "player">;
async function purse(ctx: BillReader) {
  const p = await ctx.db
    .prepare(
      "SELECT account_id id,player_id owner FROM payment_purses WHERE character_id=?",
    )
    .bind(ctx.char)
    .first<{ id: string; owner: string }>();
  if (
    !p ||
    p.owner !== ctx.owner ||
    (p.owner !== ctx.player.id && ctx.player.role !== "dm")
  )
    throw denied();
  return p;
}

const obligationQuery = `SELECT o.id,o.debtor=? owed,EXISTS(SELECT 1 FROM obligation_events WHERE obligation_id=o.id AND revision=0 AND command_id LIKE 'ruling:%') ruling,o.creditor='training:expense' removed,EXISTS(SELECT 1 FROM progress_events WHERE bill_id=o.id) training,CASE WHEN a.id='training:expense' THEN a.label ELSE coalesce(json_extract(c.data,'$.name'),'Inactive character') END party,o.description,o.requested,o.remaining,o.status,o.revision,o.created_at createdAt,o.due_date dueDate,o.scheduled_for scheduledFor
 FROM current_obligations o JOIN finance_accounts a ON a.id=CASE WHEN o.debtor=? THEN o.creditor ELSE o.debtor END
 LEFT JOIN characters c ON c.id=a.entity_id
 WHERE (o.debtor=? OR o.creditor=?)`;
function billFromRow(r: Row): Obligation {
  return {
    id: r.id,
    description: r.description,
    party: r.party,
    status: r.status,
    revision: r.revision,
    createdAt: r.createdAt,
    dueDate: r.dueDate,
    scheduledFor: r.scheduledFor,
    owed: !!r.owed,
    ...(r.training ? { training: true } : {}),
    ...(r.ruling ? { ruling: true } : {}),
    ...(r.removed ? { removed: true } : {}),
    requested: JSON.parse(r.requested),
    remaining: JSON.parse(r.remaining),
  };
}

// Look up the exact bill, even when it is closed or beyond page one.
// The caller resolves the character from an authorized delivery.
export async function linkedBill(
  db: D1Database,
  characterId: string,
  billId: string,
) {
  const purse = await db
    .prepare("SELECT account_id FROM payment_purses WHERE character_id=?")
    .bind(characterId)
    .first<{ account_id: string }>();
  if (!purse) return;
  const id = purse.account_id;
  const row = await db
    .prepare(obligationQuery + " AND o.id=?")
    .bind(id, id, id, id, billId)
    .first<Row>();
  return row ? billFromRow(row) : undefined;
}

export async function obligations(ctx: BillReader, input: Row) {
  const { db, char } = ctx;
  const { id, owner } = await purse(ctx);
  const { page, obligationId } = input;
  if (
    !Number.isSafeInteger(page) ||
    page < 0 ||
    !Number.isSafeInteger(page * size)
  )
    throw new ApiError(400, "Invalid page.");
  const base = { ok: true, characterId: char, page };
  if (obligationId !== undefined) {
    if (
      typeof obligationId !== "string" ||
      !(await db
        .prepare(
          "SELECT id FROM obligations WHERE id=? AND ? IN (creditor,debtor)",
        )
        .bind(obligationId, id)
        .first())
    )
      throw denied();
    const rows = await db
      .prepare(
        `SELECT revision,kind,paid,transfer_id transferId,scheduled_for scheduledFor,created_at createdAt FROM obligation_events WHERE obligation_id=? ORDER BY revision DESC LIMIT ? OFFSET ?`,
      )
      .bind(obligationId, size + 1, page * size)
      .all<Omit<ObligationEvent, "paid"> & { paid: string | null }>();
    return {
      ...base,
      obligationId,
      more: rows.results.length > size,
      events: rows.results
        .slice(0, size)
        .map((r) => ({ ...r, paid: r.paid ? JSON.parse(r.paid) : null })),
    };
  }
  const rows = await db
    .prepare(
      `${obligationQuery} AND (o.status IN ('open','pending'))=?
 ORDER BY o.created_at DESC,o.id DESC LIMIT ? OFFSET ?`,
    )
    .bind(id, id, id, id, input.closed === true ? 0 : 1, size + 1, page * size)
    .all<Row>();
  return {
    ...base,
    canSchedule: owner === ctx.player.id,
    more: rows.results.length > size,
    items: rows.results.slice(0, size).map(billFromRow),
  };
}

export async function changeObligation(
  ctx: Context,
  input: Row,
  hash: string,
  automatic = false,
) {
  const { db, char, player, sessionHash, includeTerritories } = ctx;
  const me = await purse(ctx);
  if (input.accountId !== me.id) throw denied();
  if (
    typeof input.commandId !== "string" ||
    !input.commandId.trim() ||
    input.commandId.length > 160
  )
    throw new ApiError(400, "Missing request command.");
  const command = (automatic ? "auto:" : "manual:") + input.commandId;
  const replay = async () => {
    const saved = await db
      .prepare(
        "SELECT obligation_id id,request_hash hash FROM obligation_events WHERE actor_id=? AND command_id=?",
      )
      .bind(player.id, command)
      .first<{ id: string; hash: string }>();
    if (saved && saved.hash !== hash) throw conflict();
    return saved?.id;
  };
  const prior = await replay();
  if (prior) return prior;
  const kind = automatic ? "scheduled" : input.kind;
  const now = new Date().toISOString();
  const create = kind === "request";
  const id = create ? crypto.randomUUID() : input.obligationId;
  if (typeof id !== "string") throw denied();
  const statements: D1PreparedStatement[] = [];
  let revision = 0,
    status: State["status"] = "pending",
    remaining: CoinBalances;
  let schedule: string | null = null,
    paid: CoinBalances | null = null;
  let recipient: string | null = null,
    recipientName: string | null = null;
  let state: State | null = null;
  if (create) {
    if (
      typeof input.description !== "string" ||
      !input.description.trim() ||
      input.description.length > 240 ||
      typeof input.debtorId !== "string" ||
      input.debtorId === me.id ||
      typeof input.debtorName !== "string" ||
      (input.dueDate != null && !validDay(input.dueDate))
    )
      throw new ApiError(
        400,
        "Enter a description, a different payer and a valid optional due date.",
      );
    remaining = exactCoins(input.coins);
    recipient = input.debtorId;
    recipientName = input.debtorName;
    statements.push(
      db
        .prepare(
          "INSERT INTO obligations(id,creditor,debtor,description,due_date,requested,created_at) VALUES(?,?,?,?,?,?,?)",
        )
        .bind(
          id,
          me.id,
          recipient,
          input.description.trim(),
          input.dueDate ?? null,
          JSON.stringify(remaining),
          now,
        ),
    );
  } else {
    state = await db
      .prepare(
        "SELECT o.*,EXISTS(SELECT 1 FROM obligation_events WHERE obligation_id=o.id AND revision=0 AND command_id LIKE 'ruling:%') ruling FROM current_obligations o WHERE id=? AND ? IN (creditor,debtor)",
      )
      .bind(id, me.id)
      .first<State>();
    if (!state) throw denied();
    if (state.revision !== input.revision) throw conflict();
    revision = state.revision + 1;
    const payer = state.debtor === me.id;
    if (state.ruling) {
      if (!payer || kind !== "pay" || player.id !== me.owner) throw denied();
      const bill = await db
        .prepare(
          "SELECT player_id,character_id FROM ruling_events WHERE bill_id=?",
        )
        .bind(id)
        .first<Row>();
      if (!bill || bill.player_id !== player.id || bill.character_id !== char)
        throw denied();
      if (
        input.sourceId !== me.id &&
        (!includeTerritories ||
          !(await db
            .prepare(
              "SELECT 1 FROM treasury_access WHERE account_id=? AND character_id=? AND permission='owner'",
            )
            .bind(input.sourceId, char)
            .first()))
      )
        throw denied();
    }
    remaining = JSON.parse(state.remaining);
    if (state.status === "pending") {
      if (kind === "approve" && payer) status = "open";
      else if (kind === "reject" && payer) status = "rejected";
      else if (kind === "cancel" && !payer) status = "cancelled";
      else throw denied();
    } else if (state.status === "open") {
      status = "open";
      if (kind === "release") {
        if (payer) throw denied();
        if (
          await db
            .prepare("SELECT 1 FROM progress_events WHERE bill_id=?")
            .bind(id)
            .first()
        )
          throw new ApiError(
            403,
            "Only the DM may cancel this balance from the student's training record.",
          );
        status = "released";
      } else if (!payer) throw denied();
      else if (kind === "unschedule" && state.scheduled_for) schedule = null;
      else if (kind === "schedule" && !state.scheduled_for) {
        if (player.id !== me.owner) throw denied();
        if (!validDay(input.date) || input.date <= campaignToday())
          throw new ApiError(400, "Choose a future payment date.");
        schedule = input.date;
      } else if ((kind === "pay" && !state.scheduled_for) || automatic) {
        if (
          automatic &&
          (!state.scheduled_for ||
            state.scheduled_for > campaignToday() ||
            state.actor_id !== player.id ||
            me.owner !== player.id)
        )
          throw denied();
        paid = automatic ? { ...remaining } : exactCoins(input.coins);
        for (const c of denominations) {
          if (paid[c] > remaining[c])
            throw new ApiError(400, "Payment exceeds the outstanding coins.");
          remaining[c] -= paid[c];
        }
        if (!purseValueInCopper(remaining)) status = "settled";
        else if (state.ruling)
          throw new ApiError(400, "A ruling requires the full amount.");
      } else throw conflict();
    } else throw conflict();
  }
  const event = (transferId: string | null) =>
    db
      .prepare(
        `INSERT INTO obligation_events
 (obligation_id,revision,actor_id,command_id,request_hash,kind,status,remaining,scheduled_for,paid,transfer_id,created_at)
 VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .bind(
        id,
        revision,
        player.id,
        command,
        hash,
        kind,
        status,
        JSON.stringify(remaining),
        schedule,
        paid ? JSON.stringify(paid) : null,
        transferId,
        now,
      );
  try {
    if (paid && state?.creditor === expenseId) {
      if (!automatic && input.party !== expenseName) throw conflict();
      const accounts = await characterAccounts(db, char, includeTerritories);
      const source = accounts.find(
        (a) => a.id === (automatic ? me.id : input.sourceId),
      );
      if (
        !source ||
        (source.kind === "territory" &&
          !permitsTransfer(source.access?.permission, "withdraw"))
      )
        throw denied();
      if (source.revision !== input.sourceRevision) throw conflict();
      const operation = crypto.randomUUID(),
        guard = crypto.randomUUID();
      const debit = {
        id: source.maxId + 1,
        transactionId: operation,
        kind: "expense",
        gameAction: true,
        category: "payment",
        timestamp: now,
        label: state.description,
        note: state.ruling
          ? "Ruling payment removed from play"
          : "Training fee removed from play",
        coins: { pp: -paid.pp, gp: -paid.gp, sp: -paid.sp, cp: -paid.cp },
      };
      if (!Number.isSafeInteger(debit.id)) throw conflict();
      await ctx.access.domainBatch([
        db
          .prepare(
            `INSERT INTO transaction_guards(id,valid) VALUES(?,EXISTS(
        SELECT 1 FROM payment_purses w JOIN players p ON p.id=? AND p.active=1
        JOIN sessions s ON s.player_id=p.id AND s.token_hash=? AND s.expires_at>?
        WHERE w.account_id=? AND w.character_id=? AND w.player_id=? AND p.role=? AND (p.role='dm' OR p.id=w.player_id)
        AND (w.account_id=? OR ((p.role='dm' OR json_extract(p.data,'$.territoriesEnabled')=1) AND EXISTS(
         SELECT 1 FROM treasury_access x WHERE x.character_id=w.character_id AND x.account_id=? AND x.permission IN ('owner','withdraw','both'))))
       ))`,
          )
          .bind(
            guard,
            player.id,
            sessionHash,
            now,
            me.id,
            char,
            me.owner,
            player.role,
            source.id,
            source.id,
          ),
        accountPosting(
          db,
          source,
          player.id,
          (state.ruling ? "expense:ruling:" : "expense:training:") + command,
          hash,
          { transactions: [debit] },
          undefined,
          undefined,
          operation,
        ),
        event(operation),
        db.prepare("DELETE FROM transaction_guards WHERE id=?").bind(guard),
      ]);
    } else if (paid && state) {
      const target = await db
        .prepare("SELECT name FROM payment_purses WHERE account_id=?")
        .bind(state.creditor)
        .first<{ name: string }>();
      if (!target || (!automatic && input.party !== target.name))
        throw conflict();
      // Never trust a client-selected creditor. The debit, credit and new
      // outstanding amount share the same database transaction and receipt.
      await transfer(
        ctx.access,
        player,
        char,
        me.owner,
        {
          accountId: me.id,
          commandId: "obligation:" + command,
          sourceId: automatic ? me.id : input.sourceId,
          sourceRevision: input.sourceRevision,
          destinationId: state.creditor,
          destinationName: target.name,
          coins: paid,
          note: "Payment for " + state.description,
        },
        sessionHash,
        hash,
        includeTerritories,
        event,
      );
    } else {
      const guard = crypto.randomUUID();
      statements.unshift(
        db
          .prepare(
            `INSERT INTO transaction_guards(id,valid) VALUES(?,EXISTS(
 SELECT 1 FROM payment_purses w JOIN players p ON p.id=? AND p.active=1
 JOIN sessions s ON s.player_id=p.id AND s.token_hash=? AND s.expires_at>?
 WHERE w.account_id=? AND w.character_id=? AND w.player_id=? AND p.role=? AND (p.role='dm' OR p.id=w.player_id)
 AND (? IS NULL OR EXISTS(SELECT 1 FROM payment_purses WHERE account_id=? AND name=?))))`,
          )
          .bind(
            guard,
            player.id,
            sessionHash,
            now,
            me.id,
            char,
            me.owner,
            player.role,
            recipient,
            recipient,
            recipientName,
          ),
      );
      statements.push(
        event(null),
        db.prepare("DELETE FROM transaction_guards WHERE id=?").bind(guard),
      );
      await ctx.access.domainBatch(statements);
    }
  } catch (e) {
    const saved = await replay();
    if (saved) return saved;
    if (/constraint/i.test(String(e))) throw conflict();
    throw e;
  }
  return id;
}

// Only explicit one-time authorizations. A DM viewing another player's
// wallet, a history query or a recipient lookup never initiates settlement.
export async function runScheduled(ctx: Context, accountId: string) {
  const { db, player } = ctx;
  const due = (
    await db
      .prepare(
        `SELECT o.id,o.revision,
   ((r.account_id IS NOT NULL OR o.creditor='training:expense') AND b.pp>=json_extract(o.remaining,'$.pp') AND b.gp>=json_extract(o.remaining,'$.gp')
    AND b.sp>=json_extract(o.remaining,'$.sp') AND b.cp>=json_extract(o.remaining,'$.cp')) ready
 FROM current_obligations o JOIN payment_purses w ON w.account_id=o.debtor
 JOIN account_totals b ON b.account_id=w.account_id LEFT JOIN payment_purses r ON r.account_id=o.creditor
 WHERE o.debtor=? AND w.player_id=? AND o.actor_id=? AND o.status='open' AND o.scheduled_for<=?
 ORDER BY ready DESC,o.scheduled_for,o.id LIMIT 6`,
      )
      .bind(accountId, player.id, player.id, campaignToday())
      .all<{ id: string; revision: number; ready: number }>()
  ).results;
  let waiting = due.length > 5;
  for (const row of due.slice(0, 5)) {
    if (!row.ready) {
      waiting = true;
      break;
    }
    const source = await db
      .prepare("SELECT revision FROM account_totals WHERE account_id=?")
      .bind(accountId)
      .first<{ revision: number }>();
    const key = row.id + ":" + row.revision;
    try {
      await changeObligation(
        ctx,
        {
          accountId,
          obligationId: row.id,
          revision: row.revision,
          commandId: key,
          sourceRevision: source?.revision,
        },
        key,
        true,
      );
    } catch (e) {
      if (!(e instanceof ApiError) || ![403, 409].includes(e.status)) throw e;
      waiting = true;
    }
  }
  return { attempted: due.length > 0, waiting };
}
