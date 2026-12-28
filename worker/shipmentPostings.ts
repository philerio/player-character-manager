import { purseValueInCopper } from "../shared/coins";
import { commodities } from "../shared/commodities";
import { harvestWindow } from "../shared/harvest";
import type { WorldCalendar } from "../shared/worldClock";
import { ApiError } from "./errors";
import { holdingEntry } from "./finance";
import { characterAccounts, accountPosting } from "./financialAccounts";
import { readRecord } from "./holding";
import type { HouseholdRecord } from "./harvest";
import { noticeStatements } from "./mail";
import {
  type Party,
  type TradeBook,
  type Shipment,
  type Stamp,
  stamp,
  storesKey,
  writeTrade,
  refreshTrade,
  tradeClock,
  partiesSql,
} from "./tradeBook";

export type Batch = D1PreparedStatement[];
export type Guard = (sql: string, ...args: unknown[]) => void;
export function jobGuard(db: D1Database, batch: Batch): Guard {
  return (sql, ...args) => {
    const id = crypto.randomUUID();
    batch.push(
      db
        .prepare(
          "INSERT INTO transaction_guards(id,valid) VALUES(?,(" + sql + "))",
        )
        .bind(id, ...args),
      db.prepare("DELETE FROM transaction_guards WHERE id=?").bind(id),
    );
  };
}
export function checkOwner(book: TradeBook, guard: Guard, s: Stamp) {
  const party = book.all.get(s.id);
  if (!party || party.pc !== s.pc || party.hex !== s.hex || party.held != null)
    throw refreshTrade();
  guard(
    "EXISTS(SELECT 1 FROM (" +
      partiesSql +
      ") WHERE id=? AND pc=? AND hex=? AND revision=? AND held IS NULL)",
    s.id,
    s.pc,
    s.hex,
    party.revision,
  );
  return party;
}
export function protect(book: TradeBook, guard: Guard) {
  guard(tradeClock + "=?", book.clock);
}
export function balanceChanged(db: D1Database, pc: string) {
  return db
    .prepare(
      "INSERT INTO campaign_clocks(character_id,revision) VALUES(?,1) ON CONFLICT(character_id) DO UPDATE SET revision=revision+1",
    )
    .bind(pc);
}
export async function post(
  db: D1Database,
  batch: Batch,
  p: Stamp,
  actor: string,
  id: string,
  label: string,
  note: string,
  cp: number,
) {
  if (cp === 0) return;
  const fund = (await characterAccounts(db, p.pc)).find(
    (a) =>
      a.kind === "territory" &&
      a.entityId === p.id &&
      a.access?.permission === "owner",
  );
  if (
    !fund ||
    !Number.isSafeInteger(cp) ||
    purseValueInCopper(fund.balance) < -cp
  )
    throw new ApiError(409, "The holding treasury cannot cover this shipment.");
  batch.push(
    accountPosting(db, fund, actor, "game:shipment:" + id, id, {
      transactions: [
        holdingEntry(
          { maxId: fund.entries, balance: fund.balance },
          label,
          note,
          cp,
        ),
      ],
    }),
  );
}
export async function alert(
  db: D1Database,
  batch: Batch,
  owner: Stamp,
  title: string,
  body: string,
) {
  const p = await db
    .prepare("SELECT player_id playerId FROM characters WHERE id=?")
    .bind(owner.pc)
    .first<{ playerId: string }>();
  if (!p) return;
  const threadId = crypto.randomUUID();
  batch.push(
    ...(await noticeStatements(db, {
      threadId,
      commandId: "shipment:" + threadId,
      source: { kind: "trade.shipment", id: threadId, revision: 1 },
      recipient: {
        voice: "character",
        characterId: owner.pc,
        playerId: p.playerId,
      },
      subject: title.slice(0, 100),
      body,
    })),
  );
}
export function routeNote(s: Shipment) {
  return (
    s.from +
    " → " +
    s.to +
    " · " +
    s.amount.toLocaleString("en-US") +
    " " +
    commodities[s.good].name.toLowerCase() +
    " · " +
    s.id.slice(0, 8)
  );
}
export function inventory(
  book: TradeBook,
  p: Party,
): import("./tradeBook").Stores {
  const previous = book.stores.get(p.id)?.value;
  return previous
    ? structuredClone(previous)
    : {
        owner: stamp(p),
        through: -1,
        goods: { grain: 0, pastureFood: 0, cotton: 0, wool: 0, fruit: 0 },
      };
}
export function saveStores(
  db: D1Database,
  p: Party,
  actor: string,
  stock: ReturnType<typeof inventory>,
) {
  return writeTrade(db, p.pc, actor, storesKey(p.id), stock);
}
// Keep the schedule in the same guarded transaction as the payment or
// ruling. Older orders have no schedule and never receive a retroactive bonus.
export async function changeReserves(
  db: D1Database,
  batch: Batch,
  guard: Guard,
  p: Party,
  change: (rows: NonNullable<HouseholdRecord["reserves"]>) => void,
) {
  const key = "jobs.household." + JSON.stringify([p.pc, p.id, p.hex]);
  const raw = await db
    .prepare("SELECT value FROM settings WHERE key=?")
    .bind(key)
    .first<{ value: string }>();
  const saved: HouseholdRecord = raw ? JSON.parse(raw.value) : {};
  change((saved.reserves ??= []));
  guard(
    "(SELECT value FROM settings WHERE key=?) IS ?",
    key,
    raw?.value ?? null,
  );
  batch.push(
    db
      .prepare(
        "INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      )
      .bind(key, JSON.stringify(saved)),
  );
}
export const localRecord = (
  db: D1Database,
  p: Pick<Party, "id" | "pc" | "hex">,
  at: number,
  dm = false,
) =>
  readRecord(
    db,
    p.id,
    dm,
    at,
    { characterId: p.pc, hexId: p.hex },
    undefined,
    undefined,
    undefined,
    true,
  );

// Preserve exact receipt dates during downtime. A household checkpoint folds
// these entries into its opening balance once, before discarding the detail.
export async function foodMovement(
  db: D1Database,
  batch: Batch,
  guard: Guard,
  p: Party,
  calendar: WorldCalendar,
  at: number,
  receipts: { day: number; amount: number }[],
  exported = 0,
  delivery = false,
) {
  const key = "jobs.household." + JSON.stringify([p.pc, p.id, p.hex]);
  const raw = await db
    .prepare("SELECT value FROM settings WHERE key=?")
    .bind(key)
    .first<{ value: string }>();
  guard(
    "(SELECT value FROM settings WHERE key=?) IS ?",
    key,
    raw?.value ?? null,
  );
  const saved: HouseholdRecord & { day?: number } = raw
    ? JSON.parse(raw.value)
    : {};
  const window = harvestWindow(calendar, at)!;
  for (const side of ["owner", "dm"] as const) {
    if (!saved[side]) {
      const f = (await localRecord(db, p, at, side === "dm")).harvest;
      if (f?.opening == null || f.residents == null)
        throw new ApiError(
          409,
          "Confirm food stores before receiving a shipment.",
        );
      saved[side] = {
        day: f.today,
        amount: f.opening,
        food: f.food,
        harvest: f.next,
        residents: f.residents,
      };
    }
    const row = saved[side]!;
    for (const r of receipts)
      (row.trade ??= []).push({
        day: Math.max(row.day, r.day),
        amount: r.amount,
      });
    if (exported) {
      if (row.harvest === window.next)
        row.exported = (row.exported ?? 0) + exported;
      else if (window.next >= row.day)
        (row.trade ??= []).push({ day: window.next, amount: -exported });
    }
  }
  // Keep capacity from physical imports separate from transfers out of
  // the lord's own stores. Completed exports reduce the same annual supply.
  if (delivery || exported) {
    const flows = (saved.flows ??= []);
    for (const r of exported
      ? [{ day: window.today, amount: -exported }]
      : receipts) {
      const found = flows.find(
        (f) => f.day === r.day && Math.sign(f.amount) === Math.sign(r.amount),
      );
      if (found) found.amount += r.amount;
      else flows.push({ ...r });
    }
  }
  if (!raw) saved.active = true;
  saved.day ??= window.today;
  batch.push(
    db
      .prepare(
        "INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      )
      .bind(key, JSON.stringify(saved)),
    balanceChanged(db, p.pc),
  );
}
