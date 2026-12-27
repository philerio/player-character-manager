import {
  choices,
  defaultPrices,
  offerings,
  plusDays,
  serviceNames,
  serviceTerms,
  type Menu,
  type RateBook,
  type Stay,
} from "../shared/hospitality";
import { listingName, serviceSize } from "../shared/settlement";
import { purseValueInCopper } from "../shared/coins";
import { characterCommand } from "./characterCommand";
import { populationBoundary } from "./census";
import { ApiError } from "./errors";
import { holdingEntry } from "./finance";
import { accountPosting } from "./financialAccounts";
import { commandHash } from "./game";
import type { SessionAccess } from "./permissions";
import { primaryPurse } from "./purse";
import { guard } from "./parties";
import { isRoom } from "../shared/hospitality";
import { restDay } from "./bedrest";
import { mapAdventureGuard } from "./availability";
import type { Row } from "./ruleContext";
import { visitDirectory } from "./settlement";

export async function hospitalityRates(db: D1Database): Promise<RateBook> {
  const row = await db
    .prepare(
      "SELECT version,prices FROM hospitality_rates ORDER BY version DESC LIMIT 1",
    )
    .first<{ version: number; prices: string }>();
  return {
    version: row?.version ?? 0,
    prices: row ? JSON.parse(row.prices) : defaultPrices,
  };
}

const latest = "coalesce((SELECT max(version) FROM hospitality_rates),0)";
const atSite = "character_id=? AND site_id=? AND service_id=?";
async function offer(access: SessionAccess, input: Row) {
  const { db, target } = access;
  const { site, version, settlement } = await visitDirectory(access, input);
  const service = settlement.entries.find((e) => e.id === input.serviceId);
  if (
    !service ||
    service.closed ||
    (service.type !== "Inn" && service.type !== "Tavern")
  )
    throw new ApiError(403, "Visit an open inn or tavern first.");
  const args = [target.id, site, service.id];
  const [rates, purse, orders] = await Promise.all([
    hospitalityRates(db),
    primaryPurse(access),
    db
      .prepare(
        "SELECT id,choice,quantity,cost_cp cost,from_day start,through_day end,max(CASE WHEN choice IN ('room','privateRoom','cityPoor','cityAverage','cityRich') THEN through_day END) OVER() room,max(CASE WHEN choice='board' THEN through_day END) OVER() board FROM hospitality_orders WHERE " +
          atSite +
          " ORDER BY id DESC LIMIT 8",
      )
      .bind(...args)
      .all<Stay & { id: number; room: string | null; board: string | null }>(),
  ]);
  const last = orders.results[0],
    previous = last?.id ?? 0;
  const day = populationBoundary(new Date()).day;
  const start = (date?: string | null) =>
    date && date >= day ? plusDays(date, 1) : day;
  const quoteId = await commandHash({
    character: target.id,
    site,
    version,
    id: service.id,
    visit: input.visit,
    day,
    rates,
    purse: purse.id,
    revision: purse.revision,
    previous,
  });
  const menu: Menu = {
    day,
    type: service.type,
    city: serviceSize(settlement.kind, settlement.scene) === "City",
    prices: rates.prices,
    balance: purseValueInCopper(purse.balance),
    quoteId,
    history: orders.results.map(({ choice, quantity, cost, start, end }) => ({
      choice,
      quantity,
      cost,
      start,
      end,
    })),
    starts: { room: start(last?.room), board: start(last?.board) },
  };
  return {
    menu,
    site,
    version,
    purse,
    label: listingName(settlement.entries, service),
    previous,
    rateVersion: rates.version,
    args,
  };
}

export async function hospitality(access: SessionAccess, input: Row) {
  const { action, db, player } = access;
  if (action === "world.hospitalityRates")
    return { ok: true, ...(await hospitalityRates(db)) };
  if (action === "world.hospitalitySave") {
    const { prices, expectedVersion } = input;
    if (
      !prices ||
      Object.keys(prices).length !== choices.length ||
      choices.some(
        (k) =>
          !Number.isSafeInteger(prices[k]) ||
          prices[k] < 0 ||
          prices[k] > 1000000,
      )
    )
      throw new ApiError(
        400,
        "Enter a whole price between 0 and 1,000,000 cp for every service.",
      );
    const saved = await access.first(
      db
        .prepare(
          "INSERT INTO hospitality_rates(version,prices,actor_id) SELECT ?1+1,?2,?3 WHERE " +
            latest +
            "=?1 RETURNING version",
        )
        .bind(expectedVersion, JSON.stringify(prices), player.id),
    );
    if (!saved)
      throw new ApiError(409, "Prices changed. Reload before saving.");
    return { ok: true, version: expectedVersion + 1, prices };
  }
  if (action === "world.menu")
    return { ok: true, ...(await offer(access, input)).menu };
  const target = access.target;
  return characterCommand(access, input, async (hash) => {
    const { menu, site, version, purse, label, previous, rateVersion, args } =
      await offer(access, input);
    const { choice, quantity } = input;
    if (
      !offerings(menu.type, menu.city).includes(choice) ||
      !Number.isInteger(quantity) ||
      quantity < 1 ||
      quantity > 30
    )
      throw new ApiError(
        400,
        "Choose a listed service and a quantity from 1 to 30.",
      );
    if (menu.quoteId !== input.quoteId)
      throw new ApiError(
        409,
        "The menu, booking or purse changed. Reopen the menu.",
      );
    const order = serviceTerms(menu, choice, quantity);
    const rest: D1PreparedStatement[] = [];
    if (input.bedrest !== undefined && typeof input.bedrest !== "boolean")
      throw new ApiError(400, "Choose whether to rest.");
    if (input.bedrest) {
      if (!isRoom(choice) || order.start !== menu.day)
        throw new ApiError(409, "Complete rest needs a room starting today.");
      const key = crypto.randomUUID(),
        now = Date.now();
      rest.push(
        await mapAdventureGuard(access, key),
        db.prepare("DELETE FROM transaction_guards WHERE id=?").bind(key),
        db
          .prepare(
            "INSERT INTO hospitality_rests(character_id,order_id,started_ms,days,next_ms) VALUES(?,(SELECT id FROM hospitality_orders WHERE actor_id=? AND command_id=?),?,?,?)",
          )
          .bind(
            target.id,
            player.id,
            input.commandId,
            now,
            quantity,
            now + restDay,
          ),
      );
    }
    if (order.cost > menu.balance)
      throw new ApiError(409, "Not enough money in the available purse.");
    const tx = order.cost
      ? holdingEntry(
          purse,
          label,
          serviceNames[order.choice] +
            " × " +
            order.quantity +
            " · " +
            order.start,
          -order.cost,
        )
      : null;
    access.requireCurrent(
      latest +
        "=? AND (SELECT max(version) FROM geo_directory_revisions WHERE site_id=?)=? AND (SELECT version FROM geo_presence WHERE character_id=?)=?",
      rateVersion,
      site,
      version,
      target.id,
      input.visit,
    );
    return {
      result: { order },
      statements: [
        ...guard(
          db,
          "SELECT coalesce((SELECT max(id) FROM hospitality_orders WHERE " +
            atSite +
            "),0)=?",
          ...args,
          previous,
        ),
        ...(tx
          ? [
              accountPosting(
                db,
                purse,
                player.id,
                "hospitality:" + input.commandId,
                hash,
                { origin: "manual", transactions: [tx] },
              ),
            ]
          : []),
        db
          .prepare(
            "INSERT INTO hospitality_orders(character_id,actor_id,command_id,site_id,directory_version,service_id,visit,choice,quantity,cost_cp,from_day,through_day,transaction_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
          )
          .bind(
            target.id,
            player.id,
            input.commandId,
            site,
            version,
            input.serviceId,
            input.visit,
            choice,
            quantity,
            order.cost,
            order.start,
            order.end,
            tx?.transactionId ?? null,
          ),
        ...rest,
      ],
    };
  });
}
