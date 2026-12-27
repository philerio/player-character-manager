import { onPerson } from "./available";
import {
  pricedGoods,
  type LoadSummary,
  type Quote,
  type Shop,
} from "../shared/provisioner";
import { canEquip, afterGear, type GearBook } from "../shared/gear";
import { sheetLoad } from "../shared/sheetLoad";
import { ApiError } from "./errors";
import { deliverWagon } from "./cargo";
import { currentShop } from "./settlement";
import { primaryPurse, purseCommand } from "./purse";
import { readGear, purchasedGear, deliverPurchase } from "./gear";
import { loadCharacterSheet } from "./characterSheets";
import { readConditions } from "./conditions";
import { commandHash } from "./game";
import { purchaseEntry } from "./finance";
import { accountPosting, addCoins } from "./financialAccounts";
import type { SessionAccess } from "./permissions";
import type { Row } from "./ruleContext";

const stale = () =>
  new ApiError(
    409,
    "The purchase changed. Check your purse, load and shop again.",
  );

import { coinValueInCopper } from "../shared/coins";
async function offer(access: SessionAccess, input: Row) {
  const { place, shop, stock } = await currentShop(access, input);
  const { itemId, quantity, accountId, key, serviceId } = input;
  const [purse, gear, sheet, conditions] = await Promise.all([
    primaryPurse(access, accountId),
    readGear(access),
    loadCharacterSheet(access),
    readConditions(access, false),
  ]);
  if (conditions.sheetRevision !== sheet.revision) throw stale();
  const additional = input.additional ?? [];
  if (!Array.isArray(additional) || additional.length >= pricedGoods.length)
    throw new ApiError(400, "Invalid basket.");
  const equip = input.equip ?? [];
  if (
    !Array.isArray(equip) ||
    equip.length > additional.length + 1 ||
    equip.some((id) => typeof id !== "string") ||
    new Set(equip).size !== equip.length
  )
    throw new ApiError(400, "Check which items to equip.");
  const worn = new Set(
    gear.items.filter((i) => i.location === "equipped").map((i) => i.kind),
  );
  const seen = new Set<string>();
  let remaining = purse.balance,
    next = { ...gear },
    total = 0;
  const lines = [{ itemId, quantity }, ...additional].map((line, index) => {
    if (!line || seen.has(line.itemId))
      throw new ApiError(400, "Choose a quantity for each item once.");
    const { itemId, quantity } = line;
    seen.add(itemId);
    const item = pricedGoods.find(
      (e) => e.id === itemId && stock.includes(e.id),
    );
    if (!item)
      throw new ApiError(400, "That item is unavailable at this shop.");
    if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 99999)
      throw new ApiError(400, "Choose a quantity from 1 to 99,999.");
    const coin = item.coin,
      amount = item.amount * quantity;
    const sale = {
      accountId,
      itemId,
      quantity,
      ...(equip.includes(itemId) ? { equip: true } : {}),
      coin,
      amount,
      commandId: input.commandId,
    };
    const wagon = item.id === "wagon";
    if (wagon && quantity !== 1)
      throw new ApiError(400, "Buy one wagon at a time.");
    const tx = purchaseEntry(
      { maxId: purse.maxId + index, balance: remaining },
      sale,
      shop + " · " + place,
      wagon ? item : undefined,
    );
    if (!Number.isSafeInteger(tx.id)) throw stale();
    remaining = addCoins(remaining, tx.coins);
    const state = wagon ? undefined : purchasedGear(sale, tx);
    if (sale.equip) {
      if (!state || quantity !== 1 || !canEquip(state.kind))
        throw new ApiError(
          400,
          "Equip one weapon or piece of armor at a time.",
        );
      if (state.kind !== "Weapon" && worn.has(state.kind))
        throw new ApiError(
          400,
          "Unequip the other " +
            state.kind.toLowerCase() +
            " first, or buy this one without equipping it.",
        );
      worn.add(state.kind);
    }
    if (state?.kind === "Mount" && quantity !== 1)
      throw new ApiError(
        400,
        "Purchase one mount at a time so each has its own location and packs.",
      );
    if (state)
      next = afterGear(next, { id: state.id, kind: "purchase", state });
    total += amount * coinValueInCopper[coin];
    return {
      sale,
      tx,
      stored: state?.location === "stored",
      delivery: state
        ? state.quantity +
          " × " +
          state.name +
          (sale.equip ? " (equipped)" : "")
        : "Wagon at " + place,
    };
  });
  if (equip.some((id) => !seen.has(id)))
    throw new ApiError(400, "Only equip items in this basket.");
  const coin = lines.length === 1 ? lines[0].sale.coin : ("cp" as const),
    amount = lines.length === 1 ? lines[0].sale.amount : total;
  const count = (b: typeof remaining) => b.pp + b.gp + b.sp + b.cp;
  if (gear.purse !== count(onPerson(purse.balance))) throw stale();
  next.purse = count(onPerson(remaining));
  const summary = (book: GearBook): LoadSummary => {
    const { load, speedText, values } = sheetLoad(sheet, conditions, book);
    return {
      armorClass: values.armorClass ?? undefined,
      weight: load!.personal.known,
      pending: !!load!.personal.missing.length,
      movement: speedText,
      overloaded: load!.overloaded,
    };
  };
  const terms = {
    characterId: access.target.id,
    itemId,
    quantity,
    coin,
    amount,
    balance: purse.balance,
    remaining,
    before: summary(gear),
    after: summary(next),
    delivery: lines.map((l) => l.delivery).join(", "),
    stored: lines.every((l) => l.stored),
  };
  const quoteId = await commandHash({
    key,
    serviceId,
    accountId,
    terms,
    ...(lines.length > 1
      ? { lines: lines.map((l) => [l.sale.itemId, l.sale.quantity]) }
      : {}),
    revision: purse.revision,
    inventory: gear.revision,
    sheet: sheet.revision,
    effects: conditions.revision,
  });
  const quote: Quote = { ...terms, quoteId };
  return { quote, tx: lines[0].tx, purse, gear, lines, sheet, conditions };
}

export async function provisioner(access: SessionAccess, input: Row) {
  if (access.player.role !== "player")
    throw new ApiError(403, "Shop while visiting as a player character.");
  if (access.action === "world.shop") {
    const { stock } = await currentShop(access, input);
    const [purse, sheet] = await Promise.all([
      primaryPurse(access),
      loadCharacterSheet(access),
    ]);
    const shop: Shop = {
      characterId: access.target.id,
      name: sheet.name,
      stock: pricedGoods.filter((e) => stock.includes(e.id)),
      accountId: purse.id,
      balance: purse.balance,
      opened: purse.revision > 0,
    };
    return { ok: true, ...shop };
  }
  if (access.action === "world.quote")
    return { ok: true, ...(await offer(access, input)).quote };
  return purseCommand(access, input, async (hash) => {
    const { quote, tx, purse, gear, lines, sheet, conditions } = await offer(
      access,
      input,
    );
    if (quote.quoteId !== input.quoteId) throw stale();
    const { db, player, target } = access;
    // The gear and account primary keys independently guard the exact next revisions.
    access.requireCurrent(
      "(SELECT max(revision) FROM character_sheets WHERE character_id=?)=? AND coalesce((SELECT max(revision) FROM condition_events WHERE character_id=?),0)=?",
      target.id,
      sheet.revision,
      target.id,
      conditions.revision,
    );
    return {
      result: {
        quoteId: quote.quoteId,
        entry: tx.id,
        transactionId: tx.transactionId,
      },
      statements: [
        accountPosting(db, purse, player.id, "shop:" + input.commandId, hash, {
          origin: "manual",
          transactions: lines.map((l) => l.tx),
        }),
        ...lines.flatMap(({ sale, tx }, i) =>
          sale.itemId === "wagon"
            ? deliverWagon(
                access,
                input.commandId,
                tx.transactionId,
                input.visit,
              )
            : [
                deliverPurchase(access, sale, tx, {
                  ...gear,
                  revision:
                    gear.revision +
                    lines.slice(0, i).filter((l) => l.sale.itemId !== "wagon")
                      .length,
                }),
              ],
        ),
      ],
    };
  });
}
