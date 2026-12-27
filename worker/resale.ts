import { onPerson } from "./available";
import { afterGear, gearEvent } from "../shared/gear";
import {
  buysEquipment,
  proceedsFor,
  resaleCopper,
  saleItems,
  type ResaleList,
  type SaleQuote,
  type SaleReceipt,
} from "../shared/resale";
import { sheetLoad } from "../shared/sheetLoad";
import { coinCount } from "../shared/transport";
import { ApiError } from "./errors";
import { currentShop } from "./settlement";
import { primaryPurse, purseCommand } from "./purse";
import { readGear, appendGear } from "./gear";
import { loadCharacterSheet } from "./characterSheets";
import { readConditions } from "./conditions";
import { commandHash } from "./game";
import { resaleEntry } from "./finance";
import { accountPosting, addCoins } from "./financialAccounts";
import type { SessionAccess } from "./permissions";
import type { Row } from "./ruleContext";

import { readRate, saveRate } from "./shopRates";
const stale = () =>
  new ApiError(
    409,
    "The shop, offer, purse or gear changed. Refresh before selling.",
  );
async function menu(access: SessionAccess, input: Row) {
  const shop = await currentShop(access, input);
  if (!buysEquipment(shop.type))
    throw new ApiError(403, "Visit a provisioner or smith to sell equipment.");
  const [gear, purse, rates] = await Promise.all([
    readGear(access),
    primaryPurse(access),
    readRate(access, "resale"),
  ]);
  const list: ResaleList = {
    characterId: access.target.id,
    accountId: purse.id,
    opened: purse.revision > 0,
    percent: rates.percent,
    items: saleItems(gear.items, shop.type, shop.stock),
  };
  return { list, gear, purse, rates, shop };
}
async function offer(access: SessionAccess, input: Row) {
  const { itemId, quantity, accountId } = input;
  const { list, gear, purse, rates, shop } = await menu(access, input);
  const item = list.items.find((i) => i.id === itemId);
  if (!item)
    throw new ApiError(
      409,
      "This shop can’t buy that item. Check its stock and your carried gear.",
    );
  if (
    !list.opened ||
    purse.id !== accountId ||
    gear.purse !== coinCount(onPerson(purse.balance))
  )
    throw stale();
  if (
    !Number.isSafeInteger(quantity) ||
    quantity < 1 ||
    quantity > item.quantity
  )
    throw new ApiError(400, "Choose a quantity you carry.");
  const copper = resaleCopper(item, quantity, rates.percent);
  if (!Number.isSafeInteger(copper) || copper < 1)
    throw new ApiError(
      400,
      "The shop can’t offer a whole copper for that quantity.",
    );
  const proceeds = proceedsFor(copper);
  const after = addCoins(purse.balance, proceeds);
  const event = gearEvent(gear, { kind: "use", id: itemId, quantity }, itemId);
  const next = afterGear(gear, event);
  next.purse = coinCount(onPerson(after));
  const [sheet, effects] = await Promise.all([
    loadCharacterSheet(access),
    readConditions(access, false),
  ]);
  if (effects.sheetRevision !== sheet.revision) throw stale();
  const { load, speedText } = sheetLoad(sheet, effects, next);
  const terms = {
    characterId: list.characterId,
    itemId,
    name: item.name,
    quantity,
    available: item.quantity,
    percent: rates.percent,
    proceeds,
    balance: purse.balance,
    after,
    load: {
      weight: load!.personal.known,
      pending: !!load!.personal.missing.length,
      movement: speedText,
      overloaded: load!.overloaded,
    },
  };
  const quoteId = await commandHash({
    terms,
    key: input.key,
    service: input.serviceId,
    visit: input.visit,
    accountId,
    rate: rates.version,
    gear: gear.revision,
    purse: purse.revision,
    sheet: sheet.revision,
    effects: effects.revision,
  });
  const quote: SaleQuote = { ...terms, quoteId };
  access.requireCurrent(
    "(SELECT max(revision) FROM character_sheets WHERE character_id=?)=? AND coalesce((SELECT max(revision) FROM condition_events WHERE character_id=?),0)=?",
    list.characterId,
    sheet.revision,
    list.characterId,
    effects.revision,
  );
  return { quote, event, gear, purse, shop };
}
export async function resale(access: SessionAccess, input: Row) {
  const { action, db, player } = access;
  if (action === "world.resaleRates")
    return { ok: true, ...(await readRate(access, "resale")) };
  if (action === "world.resaleSave") return saveRate(access, "resale", input);
  if (player.role !== "player")
    throw new ApiError(403, "Visit this shop as a player character.");
  if (action === "world.resale")
    return { ok: true, ...(await menu(access, input)).list };
  if (action === "world.sellQuote")
    return { ok: true, ...(await offer(access, input)).quote };
  return purseCommand(access, input, async (hash) => {
    const { quote, event, gear, purse, shop } = await offer(access, input);
    if (quote.quoteId !== input.quoteId) throw stale();
    const { itemId, name, quantity, percent, proceeds, quoteId, characterId } =
      quote;
    const tx = resaleEntry(
      purse,
      shop.shop + " · " + shop.place,
      quantity + " × " + name + " · " + percent + "% of list price",
      proceeds,
    );
    const result: SaleReceipt = {
      characterId,
      itemId,
      name,
      quantity,
      percent,
      proceeds,
      quoteId,
      transactionId: tx.transactionId,
      entry: tx.id,
      revision: gear.revision + 1,
    };
    return {
      result,
      statements: [
        appendGear(access, input.commandId, event, gear.revision, null),
        accountPosting(
          db,
          purse,
          player.id,
          "resale:" + input.commandId,
          hash,
          { origin: "manual", transactions: [tx] },
        ),
      ],
    };
  });
}
