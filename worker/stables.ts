import { purseValueInCopper } from "../shared/coins";
import { plusDays } from "../shared/hospitality";
import { listingName } from "../shared/settlement";
import type { StableMenu } from "../shared/stables";
import { mapAdventureGuard } from "./availability";
import { populationBoundary } from "./census";
import { characterCommand } from "./characterCommand";
import { animals, readChoice } from "./conveyance";
import { ApiError } from "./errors";
import { holdingEntry } from "./finance";
import { accountPosting } from "./financialAccounts";
import { commandHash } from "./game";
import { readGear } from "./gear";
import { hospitalityRates } from "./hospitality";
import { parkKey } from "./parking";
import { guard } from "./parties";
import type { SessionAccess } from "./permissions";
import { primaryPurse } from "./purse";
import type { Row } from "./ruleContext";
import { visitDirectory } from "./settlement";

async function offer(access: SessionAccess, input: Row) {
  const {
    db,
    target: { id },
  } = access;
  const { site, version, settlement } = await visitDirectory(access, input);
  const service = settlement.entries.find((e) => e.id === input.serviceId);
  if (!service || service.closed || service.type !== "Stable")
    throw new ApiError(403, "Visit an open stable first.");
  const [book, purse, rates, { choice, token }] = await Promise.all([
    readGear(access),
    primaryPurse(access),
    hospitalityRates(db),
    readChoice(db, id),
  ]);
  const active =
    choice.mode === "Foot"
      ? null
      : choice.mode === "Drive"
        ? choice.team[0]
        : choice.mount;
  const eligible = animals(book).filter((a) => a.quantity === 1);
  const parking = (
    await db
      .prepare(
        "SELECT key,value FROM settings WHERE key IN (SELECT value FROM json_each(?)) ORDER BY key",
      )
      .bind(JSON.stringify(eligible.map((a) => parkKey(id, a.id))))
      .all<{ key: string; value: string }>()
  ).results;
  const mounts = eligible.flatMap((a) => {
    const parked = parking.find((p) => p.key === parkKey(id, a.id))?.value;
    if (parked) {
      const place = JSON.parse(parked);
      if (place.hex !== input.hexId || place.boarded) return [];
    }
    return [{ id: a.id, name: a.name, pack: a.pack, active: a.id === active }];
  });
  const day = populationBoundary(new Date()).day;
  const quoteId = await commandHash({
    id,
    site,
    version,
    visit: input.visit,
    service: service.id,
    gear: book.revision,
    token,
    parking,
    purse: purse.id,
    revision: purse.revision,
    rates,
    day,
  });
  const menu: StableMenu = {
    day,
    daily: rates.prices.stable,
    balance: purseValueInCopper(purse.balance),
    mounts,
    quoteId,
  };
  const label =
    settlement.name + " · " + listingName(settlement.entries, service);
  access.requireCurrent(
    "coalesce((SELECT max(version) FROM hospitality_rates),0)=? AND (SELECT max(version) FROM geo_directory_revisions WHERE site_id=?)=? AND (SELECT version FROM geo_presence WHERE character_id=?)=?",
    rates.version,
    site,
    version,
    id,
    input.visit,
  );
  return {
    menu,
    site,
    version,
    label,
    purse,
    token,
    parking,
    revision: book.revision,
  };
}
export async function stable(access: SessionAccess, input: Row) {
  if (access.action === "world.stable")
    return { ok: true, ...(await offer(access, input)).menu };
  return characterCommand(access, input, async (hash) => {
    const {
      db,
      player,
      target: { id },
    } = access;
    const { menu, site, version, label, purse, token, parking, revision } =
      await offer(access, input);
    const { days, mount, hexId, visit, serviceId } = input;
    const selected = menu.mounts.find((a) => a.id === mount);
    if (!selected || menu.quoteId !== input.quoteId)
      throw new ApiError(
        409,
        "The stable, mount or purse changed. Reopen the stable.",
      );
    if (!Number.isInteger(days) || days < 1 || days > 365)
      throw new ApiError(400, "Choose 1 to 365 days.");
    const cost = days * menu.daily,
      through = plusDays(menu.day, days - 1);
    if (menu.balance < cost)
      throw new ApiError(409, "Not enough coins in the available purse.");
    const tx = cost
      ? holdingEntry(
          purse,
          "Stable and feed",
          selected.name + " · " + label + " through " + through,
          -cost,
        )
      : null;
    const key = parkKey(id, mount),
      lock = crypto.randomUUID();
    const statements = [
      await mapAdventureGuard(access, lock),
      db.prepare("DELETE FROM transaction_guards WHERE id=?").bind(lock),
      ...guard(
        db,
        "SELECT (SELECT token FROM geo_transport_choices WHERE character_id=?) IS ? AND (SELECT max(revision) FROM gear_events WHERE character_id=?)=? AND (SELECT value FROM settings WHERE key=?) IS ?",
        id,
        token,
        id,
        revision,
        key,
        parking.find((p) => p.key === key)?.value ?? null,
      ),
    ];
    if (selected.active)
      statements.push(
        db
          .prepare("DELETE FROM geo_transport_choices WHERE character_id=?")
          .bind(id),
        db
          .prepare(
            "DELETE FROM geo_transport_requests WHERE character_id=? OR leader=?",
          )
          .bind(id, id),
      );
    if (tx)
      statements.push(
        accountPosting(db, purse, player.id, "board:" + input.commandId, hash, {
          origin: "manual",
          transactions: [tx],
        }),
      );
    statements.push(
      db
        .prepare(
          "INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        )
        .bind(key, JSON.stringify({ hex: hexId, label, boarded: true })),
      db
        .prepare(
          "INSERT INTO stable_boardings(character_id,mount,site_id,directory_version,service_id,visit,label,start_day,through_day,daily_cp,prepaid_cp,payment) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
        )
        .bind(
          id,
          mount,
          site,
          version,
          serviceId,
          visit,
          label,
          menu.day,
          through,
          menu.daily,
          cost,
          tx?.transactionId ?? null,
        ),
    );
    return { result: { through, cost }, statements };
  });
}
