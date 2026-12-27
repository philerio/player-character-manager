import {
  afterGear,
  gearEvent,
  catalogById,
  catalogGear,
  type GearBook,
  type GearEvent,
  type GearItem,
} from "../shared/gear";
import { canonicalJSON } from "../shared/records.mjs";
import { objectKeys } from "../shared/characterSheet";
import { ApiError } from "./errors";
import { distantMount } from "./parking";
import type { SessionAccess } from "./permissions";
import type { Row } from "./ruleContext";

export function purchaseItem(input: Row) {
  const item = catalogById.get(input.itemId);
  if (
    !item ||
    !item.amount ||
    !Number.isSafeInteger(input.quantity) ||
    input.quantity < 1 ||
    input.quantity > 99999 ||
    input.coin !== item.coin ||
    input.amount !== item.amount * input.quantity ||
    typeof input.accountId !== "string" ||
    !input.accountId
  )
    throw new ApiError(
      400,
      "Check the catalog item, quantity, price and purse before buying.",
    );
  return item;
}

export function appendGear(
  access: SessionAccess,
  command: string,
  event: GearEvent,
  expected: number | null,
  entry: number | null,
) {
  const { db, target, player } = access;
  // Wallet deliveries do not depend on an earlier inventory read. Allocate
  // their revision inside the batch. Manual edits must match the open list.
  return db
    .prepare(
      `INSERT INTO gear_events(character_id,revision,item_id,actor_id,command_id,kind,state,entry_id)
 VALUES(?1,coalesce(?2,(SELECT coalesce(max(revision),0) FROM gear_events WHERE character_id=?1))+1,?3,?4,?5,?6,?7,?8)`,
    )
    .bind(
      target.id,
      expected,
      event.id,
      player.id,
      command,
      event.kind,
      JSON.stringify(event.state),
      entry,
    );
}
export function purchasedGear(input: Row, tx: Row): GearItem {
  const e = purchaseItem(input);
  return {
    ...catalogGear(e, input.quantity),
    ...(input.equip === true ? { location: "equipped" } : {}),
    id: tx.transactionId,
    purchase: {
      entry: tx.id,
      price: input.amount,
      coin: e.coin,
      quantity: input.quantity,
    },
  };
}
export function deliverPurchase(
  access: SessionAccess,
  input: Row,
  tx: Row,
  book?: GearBook,
) {
  const item = purchasedGear(input, tx);
  return appendGear(
    access,
    (book ? "shop:" : "wallet:") + input.commandId,
    { id: item.id, kind: "purchase", state: item },
    book?.revision ?? null,
    tx.id,
  );
}

export { load as readGear };
async function load(
  access: Pick<SessionAccess, "db" | "target">,
): Promise<GearBook> {
  const characterId = access.target.id;
  // A single read-only snapshot. Do not open an uninitialized purse or
  // collect payments from the roster. Never include territory balances.
  const { results } = await access.db
    .prepare(
      `WITH latest AS (
 SELECT item_id,max(revision) r FROM gear_events WHERE character_id=?1 GROUP BY item_id)
 SELECT e.revision,e.item_id,CASE WHEN bag.account_id IS NOT NULL AND e.item_id LIKE 'purse:%' THEN CASE WHEN bag.pp+bag.gp+bag.sp+bag.cp=0 THEN 'null' ELSE json_set(e.state,'$.weight',bag.pp+bag.gp+bag.sp+bag.cp) END ELSE e.state END state,t.pp+t.gp+t.sp+t.cp purse
 FROM characters c LEFT JOIN finance_accounts a ON a.kind='character' AND a.slot='primary' AND a.entity_id=c.id
 LEFT JOIN account_totals t ON t.account_id=a.id LEFT JOIN latest l ON 1
 LEFT JOIN gear_events e ON e.character_id=c.id AND e.revision=l.r
       LEFT JOIN account_totals bag ON bag.account_id='bag:'||substr(e.item_id,7)
 WHERE c.id=?1 ORDER BY e.revision`,
    )
    .bind(characterId)
    .all<{
      revision: number | null;
      item_id: string;
      state: string;
      purse: number | null;
    }>();
  const book: GearBook = {
    characterId,
    revision: 0,
    purse: results[0]?.purse ?? null,
    carried: null,
    items: [],
  };
  for (const row of results) {
    if (row.revision == null) continue;
    book.revision = row.revision;
    const state = JSON.parse(row.state);
    if (row.item_id === "coins") book.carried = state;
    else if (state) book.items.push(state);
  }
  return book;
}
export async function gearAction(access: SessionAccess, input: Row) {
  if (access.action === "gear.read")
    return { ok: true, ...(await load(access)) };
  const { player, db, target, action } = access;
  const { sessionToken, accessKey, commandId, ...payload } = input;
  if (
    typeof commandId !== "string" ||
    !commandId.trim() ||
    commandId.length > 200 ||
    !Number.isSafeInteger(input.expectedRevision) ||
    input.expectedRevision < 0
  )
    throw new ApiError(400, "Check the inventory revision and request ID.");
  const hash = Array.from(
    new Uint8Array(
      await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(canonicalJSON(payload)),
      ),
    ),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
  async function replay() {
    const receipt = await db
      .prepare(
        "SELECT character_id,action,payload_hash FROM command_receipts WHERE actor_id=? AND mutation_id=?",
      )
      .bind(player.id, commandId)
      .first<Row>();
    if (!receipt) return;
    if (
      receipt.character_id !== target.id ||
      receipt.action !== action ||
      receipt.payload_hash !== hash
    )
      throw new ApiError(409, "That inventory command was already used.");
    return { ok: true, ...(await load(access)) };
  }
  const conflict = () =>
    new ApiError(
      409,
      "Inventory changed. Refresh the inventory and review your edit.",
    );
  const book = await load(access);
  if (book.revision !== input.expectedRevision) {
    const prior = await replay();
    if (prior) return prior;
    throw conflict();
  }
  let event: GearEvent;
  let next: GearBook;
  try {
    objectKeys(payload, [
      "action",
      "characterId",
      "change",
      "expectedRevision",
    ]);
    if (input.change?.kind === "coins" && input.change.carried !== null)
      throw Error(
        "Your purse is carried. Use Coin storage in Wallet to set coins aside.",
      );
    event = gearEvent(book, input.change, crypto.randomUUID());
    if (
      event.id.startsWith("purse:") ||
      book.items.some(
        (i) => i.location === event.id && i.id.startsWith("purse:"),
      )
    )
      throw Error("Unload the coins in Mounts & vehicles first.");
    next = afterGear(book, event);
  } catch (e) {
    throw new ApiError(
      400,
      e instanceof Error ? e.message : "Check the inventory change.",
    );
  }
  try {
    if (event.kind !== "coins") {
      const mounts = new Set<string>();
      for (const inventory of [book, next]) {
        const items = new Map(inventory.items.map((item) => [item.id, item]));
        let parent = items.get(event.id);
        while (parent && parent.kind !== "Mount")
          parent = items.get(parent.location);
        if (parent) mounts.add(parent.id);
      }
      if (mounts.size) {
        const reserved = `SELECT 1 FROM geo_transport_choices c JOIN geo_travel_reservations r USING(character_id)
        WHERE c.character_id=? AND coalesce(json_extract(c.choice,'$.mount'),json_extract(c.choice,'$.team[0]')) IN (SELECT value FROM json_each(?))`;
        const args = [target.id, JSON.stringify([...mounts])];
        if (
          await db
            .prepare(distantMount)
            .bind(...args, target.id)
            .first()
        )
          throw new ApiError(
            409,
            "Collect the mount in its regional hex before changing its load.",
          );
        access.requireCurrent(
          "NOT EXISTS(" + distantMount + ")",
          ...args,
          target.id,
        );
        if (
          await db
            .prepare(reserved)
            .bind(...args)
            .first()
        )
          throw new ApiError(
            409,
            "Wait for a stop before changing the animal traveling with you.",
          );
        access.requireCurrent("NOT EXISTS(" + reserved + ")", ...args);
      }
    }
    await access.batch([
      appendGear(access, commandId, event, book.revision, null),
      db
        .prepare(
          "INSERT INTO command_receipts(actor_id,mutation_id,action,character_id,payload_hash,response,created_at) VALUES(?,?,?,?,?,?,?)",
        )
        .bind(
          player.id,
          commandId,
          action,
          target.id,
          hash,
          JSON.stringify({
            ok: true,
            characterId: target.id,
            revision: book.revision + 1,
            itemId: event.id,
          }),
          new Date().toISOString(),
        ),
    ]);
  } catch (e) {
    const prior = await replay();
    if (prior) return prior;
    if ((await load(access)).revision !== book.revision) throw conflict();
    throw e;
  }
  return { ok: true, ...(await load(access)) };
}
