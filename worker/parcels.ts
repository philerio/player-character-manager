import {
  lotRef,
  lotWeight,
  material,
  roundStock,
  validAmount,
  freightFor,
  type Parcel,
  type StoreRoute,
} from "../shared/stores";
import { harvestLabel, harvestWindow } from "../shared/harvest";
import { afterGear, type GearBook, type GearItem } from "../shared/gear";
import type { TransportBoard } from "../shared/transport";
import { sheetLoad } from "../shared/sheetLoad";
import type { SessionAccess } from "./permissions";
import type { Row } from "./ruleContext";
import { giftKey, writeTrade, type Gift } from "./tradeBook";
import { readWorldCalendar } from "./worldCalendar";
import { marketNetwork } from "./market";
import { ApiError } from "./errors";
import { appendGear } from "./gear";
import { changed, cargoLoad, history } from "./cargo";
import { loadAccount } from "./financialAccounts";
import { readConditions } from "./conditions";
import { loadCharacterSheet } from "./characterSheets";
import { travelLoad } from "./conveyance";
import { guard } from "./parties";

export async function parcels(access: SessionAccess, here?: string) {
  const {
    db,
    target: { id },
  } = access;
  const rows = (
    await db
      .prepare(
        `SELECT id,data FROM geo_land_settings WHERE id IN (
 SELECT max(id) FROM geo_land_settings WHERE character_id=? AND force_id GLOB 'parcel/*' GROUP BY force_id)
 AND json_extract(data,'$.amount')>0 ORDER BY id`,
      )
      .bind(id)
      .all<{ id: number; data: string }>()
  ).results;
  if (!rows.length) return [];
  const { calendar } = await readWorldCalendar(db);
  const today = harvestWindow(calendar, Date.now())?.today;
  if (today == null) return [];
  const cache = new Map<string, StoreRoute[]>();
  const found: { version: number; gift: Gift; view: Parcel }[] = [];
  for (const r of rows) {
    const g: Gift = JSON.parse(r.data);
    if (g.pc !== id) continue;
    if (g.arrival == null && !cache.has(g.origin)) {
      const network = await marketNetwork(
        db,
        g.origin,
        Date.now(),
        false,
        true,
      );
      cache.set(
        g.origin,
        (network?.sources ?? []).flatMap(
          ({ book, outbound: t, loadsPerDay }) =>
            t
              ? [
                  {
                    name: book.name,
                    hub: book.hub,
                    days: t.days,
                    rate: t.freightPerUnit,
                    room: t.days ? t.daily * (loadsPerDay ?? 1) : 100000000,
                    via: t.modes.join(" → ") || "Local",
                  },
                ]
              : [],
        ),
      );
    }
    const arrival =
      g.arrival != null && g.arrival > today
        ? harvestLabel(calendar, g.arrival)
        : undefined;
    found.push({
      version: r.id,
      gift: g,
      view: {
        ...lotRef(g),
        id: g.id,
        amount: g.amount,
        from: g.from,
        note: g.note,
        location: g.location,
        hub: g.hub,
        arrival,
        here: !arrival && g.hub === here,
        routes: g.arrival == null ? cache.get(g.origin)! : [],
      },
    });
  }
  return found;
}

export async function parcelAction(
  access: SessionAccess,
  input: Row,
  b: TransportBoard,
  book: GearBook,
  available: Awaited<ReturnType<typeof parcels>>,
  checks: D1PreparedStatement[],
) {
  const {
    db,
    target: { id },
    player,
  } = access;
  const row = available.find((v) => v.gift.id === input.parcel);
  if (!row) throw changed();
  const { view, gift: g, version } = row;
  checks.push(
    ...guard(
      db,
      "(SELECT max(id) FROM geo_land_settings WHERE force_id=?)=?",
      giftKey(g.id),
      version,
    ),
  );
  if (input.operation === "deliver") {
    const route = view.routes.find((r) => r.hub === input.hub);
    if (
      !route ||
      route.days !== input.days ||
      input.freight !== freightFor(route, g.good, g.amount)
    )
      throw changed();
    if (
      typeof input.location !== "string" ||
      !input.location.trim() ||
      input.location.length > 100 ||
      /[\x00-\x1f]/.test(input.location)
    )
      throw new ApiError(400, "Name a delivery location.");
    const { calendar } = await readWorldCalendar(db);
    const days =
      Math.ceil(route.days - 1e-9) +
      Math.max(0, Math.ceil((g.amount * lotWeight(g.good)) / route.room) - 1);
    g.hub = route.hub;
    g.location = route.name + " · " + input.location.trim();
    g.arrival =
      harvestWindow(calendar, Date.now())!.today + Math.max(0, days - 1);
    g.freight = input.freight;
  } else {
    const n = input.amount;
    if (!view.here || b.travelling)
      throw new ApiError(409, "Collect these goods in their regional hex.");
    if (!validAmount(g.good, n) || !n || n > g.amount)
      throw new ApiError(400, "Choose the amount to collect.");
    const label = material(g, n),
      item: GearItem = {
        id: crypto.randomUUID(),
        name: label,
        quantity: 1,
        weight: Math.round(n * lotWeight(g.good) * 20),
        kind: "Supplies",
        bulk: 0,
        magic: 0,
        location: "carried",
        notes: ("From " + g.from + " · " + g.note).slice(0, 400),
      };
    const dest = input.destination;
    const wagon = b.wagons.find((w) => w.id === dest && w.here);
    if (wagon) {
      const w = await db
        .prepare("SELECT items,revision FROM geo_transport_wagons WHERE id=?")
        .bind(wagon.id)
        .first<{ items: string; revision: number }>();
      if (!w) throw changed();
      const cargo: GearItem[] = JSON.parse(w.items);
      cargo.push(item);
      const hold = await loadAccount(db, wagon.id);
      cargoLoad(cargo, hold.balance);
      checks.push(
        ...guard(
          db,
          "EXISTS(SELECT 1 FROM geo_transport_wagons w JOIN geo_transport_access a ON a.wagon=w.id WHERE w.id=? AND w.revision=? AND a.character_id=?) AND coalesce((SELECT revision FROM account_totals WHERE account_id=?),0)=?",
          wagon.id,
          w.revision,
          id,
          wagon.id,
          hold.revision,
        ),
        db
          .prepare(
            "UPDATE geo_transport_wagons SET revision=revision+1,items=? WHERE id=?",
          )
          .bind(JSON.stringify(cargo), wagon.id),
        history(access, wagon.id, input.commandId, "load", {
          detail: "Collected " + label,
        }),
      );
    } else {
      const bag = b.saddlebags?.find((s) => s.id === dest);
      if (!bag && dest !== "carried") throw changed();
      item.location = dest;
      const event = { kind: "add" as const, id: item.id, state: item };
      const next = afterGear(book, event);
      if (bag) {
        const mount = book.items.find((i) => i.id === bag.id)!.location;
        travelLoad(
          next,
          b.weightLb,
          b.choice.mode === "Ride" && b.choice.mount === mount
            ? b.choice
            : { mode: "Lead", mount },
          undefined,
        );
      } else {
        const sheet = await loadCharacterSheet(access);
        const conditions = await readConditions(access, false);
        const load = sheetLoad(sheet, conditions, next).load;
        if (!load || load.personal.missing.length || load.overloaded)
          throw new ApiError(
            409,
            "Check your carrying limit or collect a smaller load.",
          );
        if (b.choice.mode === "Ride")
          travelLoad(next, b.weightLb, b.choice, undefined);
        checks.push(
          ...guard(
            db,
            "coalesce((SELECT max(revision) FROM condition_events WHERE character_id=?),0)=?",
            id,
            conditions.revision,
          ),
        );
      }
      checks.push(
        appendGear(access, input.commandId, event, book.revision, null),
      );
    }
    g.amount = roundStock(g.amount - n);
  }
  checks.push(writeTrade(db, id, player.id, giftKey(g.id), g));
}
