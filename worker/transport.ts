import { onPerson } from "./available";
import { holds, stow } from "./pack";
import type { GearItem } from "../shared/gear";
import { parcels, parcelAction } from "./parcels";
import { parkKey } from "./parking";
import { populationBoundary } from "./census";
import { extraFees } from "../shared/stables";
import { coinValueInCopper, purseValueInCopper } from "../shared/coins";
import { holdingEntry } from "./finance";
import { accountPosting } from "./financialAccounts";
import { movement } from "../shared/movement";
import {
  bundles,
  coinCount,
  type TransportBoard,
  type TravelChoice,
  type Wagon,
} from "../shared/transport";
import { mapAdventureGuard } from "./availability";
import { cargoLoad, changed, history, transfer } from "./cargo";
import { loadCharacterSheet } from "./characterSheets";
import { characterCommand } from "./characterCommand";
import { animals, readChoice, travelLoad } from "./conveyance";
import { ApiError } from "./errors";
import { loadAccount } from "./financialAccounts";
import { commandHash } from "./game";
import { sheetChange } from "./sheetChange";
import { readGear } from "./gear";
import { lookupLimit } from "./mailApi";
import { guard, notice } from "./parties";
import type { SessionAccess } from "./permissions";
import { primaryPurse } from "./purse";
import type { Row } from "./ruleContext";

const actorPlace =
  "coalesce((SELECT max(version) FROM geo_movements WHERE character_id=?),0)=?";
const selection =
  "(SELECT token FROM geo_transport_choices WHERE character_id=?) IS ?";
const accessible = `EXISTS(SELECT 1 FROM geo_transport_wagons w JOIN geo_transport_access a ON a.wagon=w.id
 WHERE w.id=? AND w.revision=? AND a.character_id=? AND EXISTS(SELECT 1 FROM geo_transport_here h WHERE h.wagon=w.id AND h.character_id=a.character_id)=?)`;
type WRow = {
  id: string;
  owner: string;
  name: string;
  driver: string;
  revision: number;
  here: number;
  hex: string;
  items: string;
  location: string;
};
async function snapshot(access: SessionAccess) {
  const {
    db,
    target: { id },
  } = access;
  const [book, purse, sheet, { token, choice }, position, rows, request] =
    await Promise.all([
      readGear(access),
      primaryPurse(access),
      loadCharacterSheet(access),
      readChoice(db, id),
      db
        .prepare(
          "SELECT m.version,m.operation,m.hex_id hex,x.code,m.cell_key cell FROM geo_latest m JOIN geo_hexes x ON x.id=m.hex_id WHERE character_id=?",
        )
        .bind(id)
        .first<{
          version: number;
          operation: string;
          hex: string;
          code: string;
          cell: string | null;
        }>(),
      db
        .prepare(
          `SELECT w.*,o.name driver,CASE WHEN m.operation<>'depart' THEN m.hex_id END hex,EXISTS(SELECT 1 FROM geo_transport_here h WHERE h.wagon=w.id AND h.character_id=a.character_id) AS here,
 CASE WHEN m.operation='depart' THEN 'In transit' ELSE x.code||coalesce(' · '||m.cell_key,' · '||s.name,'') END AS location
 FROM geo_transport_access a JOIN geo_transport_wagons w ON w.id=a.wagon JOIN notice_owners o ON o.character_id=w.owner
 JOIN geo_movements m ON m.character_id=w.owner AND m.version=w.visit JOIN geo_hexes x ON x.id=m.hex_id
 LEFT JOIN geo_sites s ON s.id=m.site_id AND s.hex_id=m.hex_id
 WHERE a.character_id=? ORDER BY w.rowid`,
        )
        .bind(id)
        .all<WRow>(),
      db
        .prepare(
          "SELECT r.signature,r.route,r.approved,o.name leader FROM geo_transport_requests r JOIN notice_owners o ON o.character_id=r.leader WHERE r.character_id=?",
        )
        .bind(id)
        .first<{
          signature: string;
          route: string;
          approved: number;
          leader: string;
        }>(),
    ]);
  const wagons: Wagon[] = [];
  const beasts = animals(book);
  const [gifts, places] = await Promise.all([
    parcels(
      access,
      position?.operation !== "depart" ? position?.code : undefined,
    ),
    db
      .prepare(
        "SELECT key,value,b.id stay,b.through_day through,b.daily_cp daily FROM settings s LEFT JOIN stable_boardings b ON b.character_id=? AND b.picked_day IS NULL AND s.key='jobs.park.'||json_array(b.character_id,b.mount) WHERE key IN (SELECT value FROM json_each(?)) ORDER BY key",
      )
      .bind(id, JSON.stringify(beasts.map((a) => parkKey(id, a.id))))
      .all<{
        key: string;
        value: string;
        stay: number | null;
        through: string;
        daily: number;
      }>(),
  ]);
  const day = populationBoundary(new Date()).day;
  for (const a of beasts) {
    const row = places.results.find((v) => v.key === parkKey(id, a.id));
    const place = row && JSON.parse(row.value);
    a.location = place?.label;
    a.here =
      !place ||
      (position?.operation !== "depart" && place.hex === position?.hex);
    if (place?.boarded) {
      if (!row?.stay) throw changed();
      a.boarding = {
        label: place.label,
        through: row.through,
        due: extraFees(row.through, day, row.daily),
        nearby: a.here,
      };
      a.here = false;
    }
  }
  const versions = [];
  const checks: D1PreparedStatement[] = [];
  const reading = access.action === "world.transport";
  const pin = (sql: string, ...args: unknown[]) => {
    if (reading) access.requireCurrent(sql, ...args);
    else checks.push(...guard(db, sql, ...args));
  };
  pin(actorPlace, id, position?.version ?? 0);
  pin(selection, id, token);
  if (beasts.length)
    pin(
      "NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE (SELECT value FROM settings WHERE key=json_extract(j.value,'$[0]')) IS NOT json_extract(j.value,'$[1]'))",
      JSON.stringify(
        beasts.map((a) => {
          const key = parkKey(id, a.id);
          return [
            key,
            places.results.find((v) => v.key === key)?.value ?? null,
          ];
        }),
      ),
    );
  pin(
    "coalesce((SELECT max(revision) FROM gear_events WHERE character_id=?),0)=? AND coalesce((SELECT revision FROM account_totals WHERE account_id=?),0)=? AND (SELECT max(revision) FROM character_sheets WHERE character_id=?)=?",
    id,
    book.revision,
    purse.id,
    purse.revision,
    id,
    sheet.revision,
  );
  if (book.purse !== null && book.purse !== coinCount(onPerson(purse.balance)))
    throw changed();
  for (const w of rows.results) {
    const owner = w.owner === id;
    const info: Wagon = {
      id: w.id,
      name: w.name,
      driver: w.driver,
      owner,
      here: !!w.here,
      nearby:
        owner &&
        !!w.hex &&
        w.hex === position?.hex &&
        position.operation !== "depart",
      grants: [],
    };
    versions.push([w.id, w.revision, w.here]);
    if (owner) {
      info.location = w.location;
      info.grants = (
        await db
          .prepare(
            "SELECT o.name,g.token FROM geo_transport_grants g JOIN notice_owners o USING(character_id) WHERE g.wagon=? ORDER BY o.name",
          )
          .bind(w.id)
          .all<{ name: string; token: string }>()
      ).results;
      info.history = (
        await db
          .prepare(
            "SELECT h.saved_ms AS at,json_extract(c.data,'$.name') AS name,json_extract(h.details,'$.detail') detail FROM geo_transport_history h JOIN characters c ON c.id=h.character_id WHERE h.wagon=? ORDER BY seq DESC LIMIT 10",
          )
          .bind(w.id)
          .all<{ at: number; name: string; detail: string }>()
      ).results;
    }
    if (w.here || owner) {
      const hold = await loadAccount(db, w.id);
      info.balance = hold.balance;
      const items: GearItem[] = JSON.parse(w.items);
      info.used = cargoLoad(items, hold.balance);
      info.cargo = bundles(items);
    }
    wagons.push(info);
  }
  if (reading) {
    pin(
      `NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(
     SELECT 1 FROM geo_transport_wagons w JOIN geo_transport_access a ON a.wagon=w.id
      WHERE a.character_id=? AND w.id=json_extract(j.value,'$[0]') AND w.revision=json_extract(j.value,'$[1]')
      AND EXISTS(SELECT 1 FROM geo_transport_here h WHERE h.wagon=w.id AND h.character_id=a.character_id)=json_extract(j.value,'$[2]')))`,
      JSON.stringify(versions),
      id,
    );
    pin(
      "(SELECT signature FROM geo_transport_requests WHERE character_id=?) IS ?",
      id,
      request?.signature ?? null,
    );
  }
  const load = movement(book, 0).personal;
  const info = await holds(
    access,
    book,
    beasts,
    position?.operation !== "depart" ? position?.hex : undefined,
  );
  const stamp = await commandHash({
    storage: [
      info.accounts.map((a) => [a.id, a.revision]),
      info.fleet.map((b) => [b.id, b.revision, b.underway]),
    ],
    id,
    token,
    versions,
    gifts: gifts.map((g) => g.version),
    parking: places.results,
    day,
    gear: book.revision,
    purse: purse.revision,
    sheet: sheet.revision,
    position,
    request,
  });
  const board: TransportBoard = {
    characterId: id,
    stamp,
    balance: onPerson(purse.balance),
    available: purse.balance,
    opened: purse.revision > 0,
    weightLb: sheet.fields.weightLb,
    personal: load.known,
    missing: !!load.missing.length,
    animals: beasts,
    tack: info.tack,
    holds: info.list,
    ...(gifts.length
      ? {
          parcels: gifts.map((g) => g.view),
          saddlebags: book.items.flatMap((i) => {
            const a = beasts.find((m) => m.here && m.id === i.location);
            return a &&
              i.quantity === 1 &&
              (i.catalogId === "e148" || i.catalogId === "e149")
              ? [{ name: a.name + " · " + i.name, id: i.id }]
              : [];
          }),
        }
      : {}),
    gearRevision: book.revision,
    gear: bundles(book.items),
    wagons,
    choice,
    travelling: position?.operation === "depart",
    ...(request
      ? {
          request: {
            ...JSON.parse(request.route),
            signature: request.signature,
            leader: request.leader,
            approved: !!request.approved,
          },
        }
      : {}),
  };
  return {
    board,
    sheet,
    checks,
    book,
    purse,
    info,
    rows: rows.results,
    position,
    gifts,
    day,
  };
}

const exact =
  "SELECT o.character_id FROM notice_owners o JOIN players p ON p.id=o.player_id WHERE p.role='player' AND o.name=? COLLATE BINARY";
function clean(value: unknown, max: number) {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.length > max ||
    /[\x00-\x1f]/.test(value)
  )
    throw new ApiError(400, "Enter a valid name.");
  return value.trim();
}
function selectChoice(input: TravelChoice): TravelChoice {
  switch (input?.mode) {
    case "Foot":
      return { mode: "Foot" };
    case "Drive":
      if (Array.isArray(input.team) && input.team.length === 1)
        return {
          mode: "Drive",
          team: [clean(input.team[0], 80)],
          wagon: clean(input.wagon, 80),
        };
      break;
    case "Lead":
    case "Ride":
      return { mode: input.mode, mount: clean(input.mount, 80) };
  }
  throw new ApiError(400, "Choose a travel mode.");
}
export async function transportAction(access: SessionAccess, input: Row) {
  const {
    db,
    target: { id },
    player,
  } = access;
  if (access.action === "world.transport")
    return { ok: true, ...(await snapshot(access)).board };
  if (player.role !== "player")
    throw new ApiError(
      403,
      "Only the character’s player can handle transport.",
    );
  return characterCommand(
    access,
    input,
    async (hash) => {
      const {
        board,
        sheet,
        checks,
        book,
        purse,
        rows,
        position,
        gifts,
        day,
        info,
      } = await snapshot(access);
      const { operation: op, commandId: cmd } = input;
      if (input.stamp !== board.stamp) throw changed();
      if (!position)
        throw new ApiError(409, "Ask the DM to place this character first.");
      const key = crypto.randomUUID();
      checks.push(
        await mapAdventureGuard(access, key),
        db.prepare("DELETE FROM transaction_guards WHERE id=?").bind(key),
      );
      const result: Row = {};
      const pinWagon = (w: WRow) =>
        checks.push(...guard(db, accessible, w.id, w.revision, id, w.here));
      if (["pack", "unpack", "fit"].includes(op)) {
        const cargo = stow(access, input, hash, book, purse, board, info);
        return {
          statements: [...checks, ...cargo.statements],
          result: cargo.result,
        };
      }
      if (op === "pickup") {
        const animal = board.animals.find((a) => a.id === input.mount);
        const stay = animal?.boarding;
        if (!animal || !stay?.nearby || board.travelling)
          throw new ApiError(
            409,
            "Return to the stable’s regional hex to collect this mount.",
          );
        if (stay.due > purseValueInCopper(purse.balance))
          throw new ApiError(
            409,
            "Not enough coins in the available purse for extra days.",
          );
        const tx = stay.due
          ? holdingEntry(
              purse,
              "Stable pickup",
              animal.name + " · " + stay.label + " · extra days",
              -stay.due,
            )
          : null;
        if (tx)
          checks.push(
            accountPosting(db, purse, player.id, "pickup:" + cmd, hash, {
              origin: "manual",
              transactions: [tx],
            }),
          );
        checks.push(
          ...guard(
            db,
            "EXISTS(SELECT 1 FROM stable_boardings WHERE character_id=? AND mount=? AND picked_day IS NULL)",
            id,
            animal.id,
          ),
          db
            .prepare(
              "UPDATE stable_boardings SET picked_day=?,extra_cp=?,settlement=? WHERE character_id=? AND mount=? AND picked_day IS NULL",
            )
            .bind(day, stay.due, tx?.transactionId ?? null, id, animal.id),
          db
            .prepare("DELETE FROM settings WHERE key=?")
            .bind(parkKey(id, animal.id)),
        );
        if (input.ride !== true) return { statements: checks, result };
        animal.here = true;
      }
      if (op === "collect" || op === "deliver") {
        if (op === "collect") {
          const w = rows.find((v) => v.id === input.destination);
          if (w) pinWagon(w);
        }
        await parcelAction(access, input, board, book, gifts, checks);
      } else if (op === "select" || op === "park" || op === "pickup") {
        if (board.travelling)
          throw new ApiError(409, "Change transport at your next stop.");
        const choice =
          op === "park"
            ? { mode: "Foot" as const }
            : op === "pickup"
              ? selectChoice({ mode: "Ride", mount: input.mount })
              : selectChoice(input.choice);
        if (
          choice.mode === "Drive" &&
          !rows.some((w) => w.owner === id && w.id === choice.wagon)
        )
          throw new ApiError(403, "Only the owner can hitch this wagon.");
        const active =
          board.choice.mode === "Foot"
            ? undefined
            : board.choice.mode === "Drive"
              ? board.choice.team[0]
              : board.choice.mount;
        const mount =
          choice.mode === "Foot"
            ? undefined
            : choice.mode === "Drive"
              ? choice.team[0]
              : choice.mount;
        if (mount && !board.animals.some((a) => a.id === mount && a.here))
          throw new ApiError(409, "Return to the mount’s regional hex first.");
        const park = op === "park" ? input.mount : active;
        if (
          park &&
          park !== mount &&
          (op === "park" || board.animals.some((a) => a.id === park && a.here))
        ) {
          if (!board.animals.some((a) => a.id === park && a.here))
            throw changed();
          checks.push(
            db
              .prepare(
                "INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
              )
              .bind(
                parkKey(id, park),
                JSON.stringify({
                  hex: position.hex,
                  label:
                    position.code +
                    (position.cell ? " · " + position.cell : ""),
                }),
              ),
          );
        }
        if (op === "park" && (!park || park !== active)) {
          if (!park) throw changed();
          return { statements: checks, result };
        }
        if (mount)
          checks.push(
            db
              .prepare("DELETE FROM settings WHERE key=?")
              .bind(parkKey(id, mount)),
          );
        let used: number | undefined;
        if (choice.mode === "Drive") {
          const w = rows.find(
            (w) =>
              w.id === choice.wagon && w.owner === id && w.hex === position.hex,
          );
          if (!w)
            throw new ApiError(
              403,
              "Only the owner can hitch a wagon at its location.",
            );
          pinWagon(w);
          if (!w.here)
            checks.push(
              db
                .prepare(
                  "UPDATE geo_transport_wagons SET visit=?,revision=revision+1 WHERE id=?",
                )
                .bind(position.version, w.id),
            );
          used = board.wagons.find((a) => a.id === w.id)!.used;
        }

        // Record a missing rider weight only if the ride succeeds.
        let weightLb = board.weightLb;
        if (choice.mode === "Ride" && input.weightLb !== undefined) {
          if (
            weightLb !== undefined ||
            !Number.isSafeInteger(input.weightLb) ||
            input.weightLb < 1 ||
            input.weightLb > 9999
          )
            throw new ApiError(400, "Check the rider’s weight in pounds.");
          weightLb = input.weightLb as number;
          checks.push(
            ...(await sheetChange(
              db,
              player.id,
              sheet,
              { weightLb },
              "ride",
              Date.now(),
            )),
          );
        }
        travelLoad(book, weightLb, choice, used);
        checks.push(
          db
            .prepare(
              "DELETE FROM geo_transport_requests WHERE character_id=? OR leader=?",
            )
            .bind(id, id),
          db
            .prepare("DELETE FROM geo_transport_choices WHERE character_id=?")
            .bind(id),
        );
        if (choice.mode !== "Foot")
          checks.push(
            db
              .prepare(
                "INSERT INTO geo_transport_choices(character_id,token,choice,wagon) VALUES(?,?,?,?)",
              )
              .bind(
                id,
                crypto.randomUUID(),
                JSON.stringify(choice),
                choice.mode === "Drive" ? choice.wagon : null,
              ),
          );
      } else if (op === "approve" || op === "decline") {
        const req = board.request;
        if (!req || req.signature !== input.signature || board.travelling)
          throw changed();
        const fare = req.passage;
        if (op === "approve" && fare) {
          if (fare.departure <= Date.now())
            throw new ApiError(
              409,
              "This sailing has departed. Request another time.",
            );
          if (fare.shareSp && input.shareSp !== fare.shareSp) throw changed();
          if (
            fare.shareSp * coinValueInCopper.sp >
            purseValueInCopper(purse.balance)
          )
            throw new ApiError(
              409,
              "Your available purse cannot cover this share.",
            );
        }
        if (!fare || fare.wagon) {
          const driver = board.choice;
          if (driver.mode !== "Drive") throw changed();
          const w = rows.find(
            (w) => w.id === driver.wagon && w.owner === id && w.here,
          );
          if (!w) throw changed();
          pinWagon(w);
          checks.push(
            history(access, w.id, cmd, op, {
              signature: req.signature,
              detail:
                (op === "approve"
                  ? "Approved trip to "
                  : "Withheld approval for ") + req.label,
            }),
          );
        }
        checks.push(
          ...guard(
            db,
            "EXISTS(SELECT 1 FROM geo_transport_requests WHERE character_id=? AND signature=? AND approved=?)",
            id,
            req.signature,
            Number(req.approved),
          ),
          ...(fare && op === "decline" && !req.approved
            ? [
                db
                  .prepare(
                    "DELETE FROM geo_transport_requests WHERE character_id=?",
                  )
                  .bind(id),
              ]
            : [
                db
                  .prepare(
                    "UPDATE geo_transport_requests SET approved=? WHERE character_id=?",
                  )
                  .bind(op === "approve" ? 1 : 0, id),
              ]),
        );
      } else {
        const w = rows.find((w) => w.id === input.wagon);
        if (!w) throw new ApiError(403, "This wagon is unavailable.");
        pinWagon(w);
        if (op === "bringWagon") {
          if (w.owner !== id)
            throw new ApiError(403, "Only the owner can collect a wagon.");
          if (board.travelling || w.hex !== position.hex || w.here)
            throw changed();
          checks.push(
            db
              .prepare(
                "UPDATE geo_transport_wagons SET visit=?,revision=revision+1 WHERE id=?",
              )
              .bind(position.version, w.id),
            history(access, w.id, cmd, "collect", {
              detail:
                "Brought wagon to " +
                position.code +
                (position.cell ? " · " + position.cell : ""),
            }),
          );
        } else if (op === "load" || op === "unload") {
          if (!w.here)
            throw new ApiError(
              403,
              "Be at the wagon’s exact location or travel with it.",
            );
          const { effects, next, used } = transfer(
            access,
            input,
            hash,
            book,
            purse,
            await loadAccount(db, w.id),
            w.name,
            JSON.parse(w.items),
          );
          if (board.travelling) {
            const choice = board.choice;
            if (choice.mode === "Ride" || choice.mode === "Drive") {
              const after = travelLoad(next, board.weightLb, choice, used);
              if (choice.mode === "Ride") {
                const before = travelLoad(book, board.weightLb, choice, used);
                const horse = board.animals.find((a) => a.id === choice.mount)!;
                if (
                  "load" in after[0] &&
                  "load" in before[0] &&
                  after[0].load > horse.normal &&
                  before[0].load <= horse.normal
                )
                  throw new ApiError(
                    409,
                    "Wait for a stop before changing the mount’s pace.",
                  );
              }
            }
          }
          checks.push(...effects);
          result.used = used;
        } else {
          if (w.owner !== id)
            throw new ApiError(
              403,
              "Only the wagon owner can change its name or permissions.",
            );
          let detail: string;
          if (op === "grant") {
            const name = clean(input.name, 120);
            await lookupLimit(access);
            const found = (
              await db
                .prepare(exact + " LIMIT 2")
                .bind(name)
                .all<{ character_id: string }>()
            ).results;
            if (found.length !== 1 || found[0].character_id === id)
              throw new ApiError(400, "Enter another PC’s unique, exact name.");
            const pc = found[0].character_id;
            checks.push(
              ...guard(
                db,
                "(SELECT count(*) FROM (" +
                  exact +
                  "))=1 AND (" +
                  exact +
                  ")=?",
                name,
                name,
                pc,
              ),
              db
                .prepare(
                  "INSERT INTO geo_transport_grants(wagon,character_id,token) VALUES(?,?,?)",
                )
                .bind(w.id, pc, crypto.randomUUID()),
              notice(
                db,
                pc,
                "Wagon access granted",
                w.driver +
                  " granted access to " +
                  w.name +
                  ". Open Mounts & wagons in World to handle cargo when together.",
              ),
            );
            detail = "Granted cargo access to " + name;
          } else if (op === "revoke") {
            const grant = board.wagons
              .find((a) => a.id === w.id)!
              .grants.find((g) => g.token === input.token);
            if (!grant) throw changed();
            checks.push(
              db
                .prepare(
                  "DELETE FROM geo_transport_grants WHERE wagon=? AND token=?",
                )
                .bind(w.id, grant.token),
            );
            detail = "Revoked cargo access for " + grant.name;
          } else if (op === "rename") {
            const name = clean(input.name, 64);
            checks.push(
              db
                .prepare(
                  "UPDATE geo_transport_wagons SET name=?,revision=revision+1 WHERE id=?",
                )
                .bind(name, w.id),
            );
            detail = "Renamed " + w.name + " to " + name;
          } else throw new ApiError(400, "Choose a cargo operation.");
          checks.push(history(access, w.id, cmd, op, { detail }));
        }
      }
      return { statements: checks, result };
    },
    "The wagon or permissions changed. Refresh transport before trying again.",
  );
}
