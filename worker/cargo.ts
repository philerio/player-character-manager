import { physicalAccount } from "./available";
import {
  validateHoldings,
  personallyHeld,
  type GearItem,
  type GearBook,
  type GearEvent,
} from "../shared/gear";
import {
  bundleItems,
  cargoWeight,
  coinCount,
  denominations,
  wagonLimit,
} from "../shared/transport";
import { type CoinBalances } from "../shared/coins";
import { ApiError } from "./errors";
import { appendGear } from "./gear";
import {
  accountPosting,
  addCoins,
  checkBalance,
  type Account,
} from "./financialAccounts";
import type { SessionAccess } from "./permissions";
import type { Row } from "./ruleContext";

export const changed = () =>
  new ApiError(
    409,
    "The wagon, traveler or load changed. Refresh transport and check again.",
  );
export function history(
  access: SessionAccess,
  wagon: string,
  command: string,
  operation: string,
  details: Row,
) {
  return access.db
    .prepare(
      "INSERT INTO geo_transport_history(wagon,actor,character_id,operation,command_id,details,saved_ms) VALUES(?,?,?,?,?,?,?)",
    )
    .bind(
      wagon,
      access.player.id,
      access.target.id,
      operation,
      command,
      JSON.stringify(details),
      Date.now(),
    );
}
export function deliverWagon(
  access: SessionAccess,
  command: string,
  id: string,
  visit: number,
) {
  const { db, target } = access;
  const name = "Wagon " + id.slice(0, 5).toUpperCase();
  return [
    db
      .prepare(
        "INSERT INTO finance_accounts(id,kind,entity_id,slot,label) VALUES(?,'escrow',?,'cargo',?)",
      )
      .bind(id, id, name),
    db
      .prepare(
        "INSERT INTO geo_transport_wagons(id,owner,visit,name) VALUES(?,?,?,?)",
      )
      .bind(id, target.id, visit, name),
    history(access, id, command, "purchase", {
      detail: "Purchased at a provisioner",
      visit,
    }),
  ];
}
export function cargoLoad(items: GearItem[], coins: CoinBalances) {
  const weight = cargoWeight(items);
  if (weight === null)
    throw new ApiError(
      409,
      "Enter each item’s weight in Gear before loading it.",
    );
  const total = weight + coinCount(coins);
  if (total > wagonLimit)
    throw new ApiError(409, "This load exceeds 15,000 coin-weight.");
  return total;
}
function moveGear(
  loading: boolean,
  book: GearBook,
  items: GearItem[],
  id: string,
  n: number,
) {
  const from = loading ? book.items : items;
  const root = from.find(
    (i) =>
      i.id === id &&
      (loading ? personallyHeld(i, book.items) : i.location === "carried"),
  );
  if (!root || !Number.isSafeInteger(n) || n < 1 || n > root.quantity)
    throw new ApiError(
      400,
      "Choose an item you have with you and a valid quantity.",
    );
  const group = bundleItems(from, root);
  if (group.some((g) => g.id.startsWith("purse:")))
    throw new ApiError(409, "Unload the coins in this bag first.");
  const part = root.quantity !== n;
  if (part && group.length > 1) throw changed();
  const packed = { ...root, location: "carried" };
  const moved = part
    ? [{ ...packed, id: crypto.randomUUID(), quantity: n }]
    : [packed, ...group.slice(1)];
  const rest = part
    ? from.map((i) => (i === root ? { ...i, quantity: i.quantity - n } : i))
    : from.filter((i) => !group.includes(i));
  const cargo = loading ? [...items, ...moved] : rest;
  const personal = loading ? rest : [...book.items, ...moved];
  validateHoldings(cargo);
  validateHoldings(personal);
  const events: GearEvent[] = !loading
    ? moved.map((i) => ({ kind: "add", id: i.id, state: i }))
    : part
      ? [{ kind: "edit", id, state: rest.find((i) => i.id === id)! }]
      : [...group]
          .reverse()
          .map((i) => ({ kind: "remove", id: i.id, state: null }));
  return {
    events,
    cargo,
    personal,
    moved,
    detail: n + " × " + root.name + (group.length > 1 ? " with contents" : ""),
  };
}
export function transfer(
  access: SessionAccess,
  input: Row,
  hash: string,
  book: GearBook,
  purse: Account,
  hold: Account,
  name: string,
  items: GearItem[],
  destination?: "ship" | "saddlebags",
) {
  const { db, player } = access;
  const { commandId, operation, coins } = input;
  const loading = operation === "load";
  let cargo = items,
    balance = hold.balance,
    personal = book.items,
    carried = book.purse;
  let detail: string;
  const effects: D1PreparedStatement[] = [];
  const record: Row = {};
  if (coins !== undefined) {
    if (
      input.item !== undefined ||
      !coins ||
      typeof coins !== "object" ||
      Array.isArray(coins) ||
      Object.keys(coins).length !== 4 ||
      denominations.some(
        (c) =>
          !Number.isSafeInteger(coins[c]) ||
          coins[c] < 0 ||
          coins[c] > wagonLimit,
      ) ||
      coinCount(coins) === 0
    )
      throw new ApiError(400, "Choose whole coins to move.");
    if (!purse.revision) throw new ApiError(409, "Open Wallet first.");
    const values: CoinBalances = { ...coins };
    for (const c of denominations) if (loading) values[c] *= -1;
    // Explicit cargo moves only move coins physically carried by the PC.
    purse = physicalAccount(purse);
    const next = addCoins(purse.balance, values);
    checkBalance(next);
    carried = coinCount(next);
    balance = { ...hold.balance };
    for (const c of denominations) balance[c] -= values[c];
    checkBalance(balance);
    const id = purse.maxId + 1,
      transferId = crypto.randomUUID();
    if (!Number.isSafeInteger(id) || !Number.isSafeInteger(hold.maxId + 1))
      throw changed();
    const tx = {
      id,
      transactionId: transferId,
      transferId,
      kind: loading ? "expense" : "income",
      gameAction: true,
      category: "transfer",
      timestamp: new Date().toISOString(),
      label: (loading ? "Loaded " : "Unloaded ") + (destination ?? "wagon"),
      note: name,
      coins: values,
    };
    effects.push(
      accountPosting(
        db,
        purse,
        player.id,
        (destination ?? "wagon") + ":" + commandId,
        hash,
        { transactions: [tx] },
        hold,
        {
          id: hold.maxId + 1,
          label: loading ? "From purse" : "To purse",
          transferId,
        },
      ),
    );
    record.transferId = transferId;
    record.coins = coins;
    detail = denominations
      .filter((c) => coins[c])
      .map((c) => coins[c] + " " + c)
      .join(", ");
  } else {
    const change = moveGear(loading, book, items, input.item, input.quantity);
    cargo = change.cargo;
    personal = change.personal;
    detail = change.detail;
    record.moved = change.moved;
    record.source = input.item;
    record.revision = book.revision;
    record.events = change.events;
    for (const [index, event] of change.events.entries())
      effects.push(
        appendGear(access, commandId, event, book.revision + index, null),
      );
  }
  const used = cargoLoad(cargo, balance);
  record.detail = (loading ? "Loaded " : "Unloaded ") + detail;
  if (!destination)
    effects.push(
      db
        .prepare(
          "UPDATE geo_transport_wagons SET revision=revision+1,items=? WHERE id=?",
        )
        .bind(JSON.stringify(cargo), hold.id),
      history(access, hold.id, commandId, operation, record),
    );
  return {
    effects,
    record,
    cargo,
    balance,
    used,
    next: { ...book, items: personal, purse: carried },
  };
}
