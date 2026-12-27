import {
  afterGear,
  carriedRations,
  catalogGear,
  catalogById,
  gearEvent,
  type GearChange,
  type GearBook,
} from "../shared/gear";
import { purseValueInCopper } from "../shared/coins";
import {
  rateLabel,
  type Care,
  type Bedrest,
  type Need,
} from "../shared/hospitality";
import { restProgress } from "./bedrest";
import { characterCommand } from "./characterCommand";
import { ApiError } from "./errors";
import { holdingEntry } from "./finance";
import {
  accountPosting,
  characterAccounts,
  addCoins,
} from "./financialAccounts";
import { travelAnimal, useGrain } from "./horseFeed";
import { commandHash } from "./game";
import { readGear } from "./gear";
import { guard, notice } from "./parties";
import type { SessionAccess } from "./permissions";
import type { Row } from "./ruleContext";
import type { WalkPlan } from "./routePlan";

const problem = () =>
  new ApiError(409, "The request or supplies changed. Refresh World.");
const open = "state IN ('open','asked')";
const restQuery =
  "SELECT r.*,o.player_id FROM hospitality_rests r JOIN notice_owners o USING(character_id) WHERE r.character_id=? AND r.ended_ms IS NULL";
const preference = async (db: D1Database, id: string) =>
  (
    await db
      .prepare("SELECT good FROM hospitality_meals WHERE character_id=?")
      .bind(id)
      .first<{ good: number }>()
  )?.good;
export async function readCare(db: D1Database, id: string): Promise<Care> {
  const [good, rest, until, needs] = await Promise.all([
    preference(db, id),
    db
      .prepare(
        "SELECT id,days,completed,started_ms started,next_ms next FROM hospitality_rests WHERE character_id=? AND ended_ms IS NULL",
      )
      .bind(id)
      .first<Bedrest>(),
    db
      .prepare(
        "SELECT until_ms FROM hospitality_fatigue WHERE character_id=? AND until_ms>?",
      )
      .bind(id, Date.now())
      .first<{ until_ms: number }>(),
    db
      .prepare(
        `SELECT h.id,h.animal,h.character_id=?1 own,h.state='asked' asked,o.name traveler,n.location place,h.deadline,h.price
  FROM stable_requests h JOIN geo_walk_nights n USING(character_id,departure,night_ms) JOIN notice_owners o USING(character_id)
  WHERE h.deadline>?2 AND h.state IN ('open','asked') AND (h.character_id=?1 OR (h.state='asked' AND EXISTS(SELECT 1 FROM json_each(h.party) WHERE value=?1))) ORDER BY h.deadline`,
      )
      .bind(id, Date.now())
      .all<Need>(),
  ]);
  return {
    good: !!good,
    bedrest: rest ?? undefined,
    until: until?.until_ms,
    needs: needs.results.map((r) => ({ ...r, own: !!r.own, asked: !!r.asked })),
  };
}
async function supplies(db: D1Database, id: string) {
  const owner = await db
    .prepare("SELECT player_id,name FROM notice_owners WHERE character_id=?")
    .bind(id)
    .first<{ player_id: string; name: string }>();
  if (!owner) throw problem();
  const target = { id, player_id: owner.player_id };
  const [gear, [purse], good] = await Promise.all([
    readGear({ db, target }),
    characterAccounts(db, id, false),
    preference(db, id),
  ]);
  return {
    id,
    actor: owner.player_id,
    name: owner.name,
    purse,
    gear,
    good: !!good,
  };
}
type Supplies = Awaited<ReturnType<typeof supplies>>;
// Use the same inventory events and replay receipts as a manual daily use.
// A legacy weekly stack is unpacked only when first needed.
async function changeGear(db: D1Database, s: Supplies, changes: GearChange[]) {
  const batch: D1PreparedStatement[] = [];
  let book: GearBook = s.gear;
  for (const change of changes) {
    const command = "ration-" + crypto.randomUUID(),
      event = gearEvent(book, change, crypto.randomUUID());
    book = afterGear(book, event);
    const hash = await commandHash({
      action: "gear.change",
      characterId: s.id,
      change,
      expectedRevision: book.revision - 1,
    });
    batch.push(
      db
        .prepare(
          "INSERT INTO gear_events(character_id,revision,item_id,actor_id,command_id,kind,state) VALUES(?,?,?,?,?,?,?)",
        )
        .bind(
          s.id,
          book.revision,
          event.id,
          s.actor,
          command,
          event.kind,
          JSON.stringify(event.state),
        ),
      db
        .prepare(
          "INSERT INTO command_receipts(actor_id,mutation_id,action,character_id,payload_hash,response,created_at) VALUES(?,?,'gear.change',?,?,?,?)",
        )
        .bind(
          s.actor,
          command,
          s.id,
          hash,
          JSON.stringify({
            ok: true,
            characterId: s.id,
            itemId: event.id,
            revision: book.revision,
          }),
          new Date().toISOString(),
        ),
    );
  }
  return batch;
}
function take(s: Supplies, code: string, quantity: number) {
  const changes: GearChange[] = [];
  for (const stack of carriedRations(s.gear.items)) {
    if (stack.catalogId !== code) continue;
    const { id, purchase, ...item } = stack;
    if (!s.gear.items.find((i) => i.id === id)?.rationDays)
      changes.push({ kind: "edit", id, item });
    const n = Math.min(quantity, item.quantity);
    changes.push({ kind: "use", id, quantity: n });
    quantity -= n;
    if (!quantity) break;
  }
  if (quantity) throw new ApiError(409, "Not enough carried ration days.");
  return changes;
}
export async function overnight(
  db: D1Database,
  id: string,
  dep: number,
  plan: WalkPlan,
  night: { at: number; place: string; lodging: string },
  party: string[],
  marched: boolean,
) {
  const s = await supplies(db, id),
    price = plan.overnightCp!;
  const balance = s.purse ? purseValueInCopper(s.purse.balance) : 0;
  const inn = night.lodging === "inn";
  const upgraded = plan.goodMealCp ?? price;
  const cost = inn && s.good && balance >= upgraded ? upgraded : price;
  const paid = inn && balance >= cost;
  const stack = paid ? undefined : carriedRations(s.gear.items)[0];
  const kind = paid
    ? "inn"
    : stack?.catalogId === "e139"
      ? "standard"
      : stack
        ? "iron"
        : "missed";
  const batch = guard(
    db,
    "SELECT EXISTS(SELECT 1 FROM notice_owners WHERE character_id=? AND player_id=?) AND coalesce((SELECT good FROM hospitality_meals WHERE character_id=?),0)=? AND coalesce((SELECT revision FROM account_totals WHERE account_id=?),0)=? AND coalesce((SELECT max(revision) FROM gear_events WHERE character_id=?),0)=?",
    id,
    s.actor,
    id,
    +s.good,
    s.purse?.id ?? "",
    s.purse?.revision ?? 0,
    id,
    s.gear.revision,
  );
  const tx =
    paid && cost
      ? holdingEntry(
          s.purse,
          "Roadside inn",
          night.place +
            " · common room and " +
            (s.good && balance >= upgraded ? "good" : "poor") +
            " meal",
          -cost,
        )
      : null;
  const changes: GearChange[] = stack ? take(s, stack.catalogId!, 1) : [];
  const transactions = tx ? [tx] : [];
  const animal =
    plan.stableCp === undefined
      ? undefined
      : await travelAnimal(db, id, s.gear.items, batch);
  const others = party.filter((x) => x !== id);
  const deadline = night.at + (others.length ? 48 : 0) * 3600000;
  let animalRecord: D1PreparedStatement | undefined;
  if (animal) {
    const rate = plan.stableCp!;
    const buy = inn && balance - (paid ? cost : 0) >= rate;
    const { source, command } = buy
      ? { source: "inn", command: null }
      : await useGrain(db, s, animal, 1, changes, batch, false);
    const animalTx =
      buy && rate
        ? holdingEntry(
            tx
              ? { maxId: tx.id, balance: addCoins(s.purse.balance, tx.coins) }
              : s.purse,
            "Stable and feed",
            night.place + " · " + animal.name,
            -rate,
          )
        : null;
    if (animalTx) transactions.push(animalTx);
    animalRecord = db
      .prepare(
        "INSERT INTO stable_nights(character_id,departure,night_ms,mount,animal,source,paid_cp,transaction_id,wagon_command,party,price,marched,deadline,state) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
      )
      .bind(
        id,
        dep,
        night.at,
        animal.mount,
        animal.name,
        source,
        buy ? rate : 0,
        animalTx?.transactionId ?? null,
        command,
        JSON.stringify(others),
        inn && rate ? rate : null,
        +marched,
        deadline,
        source === "missed" ? "open" : "fed",
      );
    if (source === "missed")
      batch.push(
        notice(
          db,
          id,
          "Unfed mount · " + night.place,
          animal.name +
            (others.length
              ? " needs feed. Ask the party for help in World within 48 hours of this stop."
              : " missed a feeding. Mandatory rest applies."),
        ),
      );
  }
  if (transactions.length)
    batch.push(
      accountPosting(
        db,
        s.purse,
        s.actor,
        "overnight:" + dep + ":" + night.at,
        await commandHash({
          id,
          dep,
          night,
          cost,
          stable: plan.stableCp ?? null,
        }),
        { transactions },
      ),
    );
  if (changes.length) batch.push(...(await changeGear(db, s, changes)));
  batch.push(
    db
      .prepare(
        "INSERT INTO hospitality_nights(character_id,departure,night_ms,kind,paid_cp,transaction_id) VALUES(?,?,?,?,?,?)",
      )
      .bind(
        id,
        dep,
        night.at,
        kind,
        paid ? cost : 0,
        tx?.transactionId ?? null,
      ),
  );
  if (animalRecord) batch.push(animalRecord);
  if (kind === "missed") {
    batch.push(
      db
        .prepare(
          "INSERT INTO hospitality_needs(character_id,departure,night_ms,party,price,deadline,marched,state) VALUES(?,?,?,?,?,?,?,'open')",
        )
        .bind(
          id,
          dep,
          night.at,
          JSON.stringify(others),
          inn ? price : null,
          deadline,
          +marched,
        ),
      notice(
        db,
        id,
        "No supper · " + night.place,
        others.length
          ? "Ask the party for help in World within 48 hours of the overnight stop. Travel continues."
          : "No rations or affordable inn. The next march requires extra rest.",
      ),
    );
  }
  return batch;
}

export async function travelCare(access: SessionAccess, input: Row) {
  const { db, target, player } = access,
    id = target.id;
  if (player.role !== "player")
    throw new ApiError(403, "Use your own character.");
  return characterCommand(
    access,
    input,
    async (hash) => {
      const { operation: op, quantity: q, gift } = input;
      const statements: D1PreparedStatement[] = [];
      if (op === "good" || op === "poor") {
        statements.push(
          db
            .prepare(
              "INSERT INTO hospitality_meals(character_id,good) VALUES(?,?) ON CONFLICT(character_id) DO UPDATE SET good=excluded.good",
            )
            .bind(id, +(op === "good")),
        );
      } else if (op === "end") {
        const rest = await db.prepare(restQuery).bind(id).first<Row>();
        if (!rest || rest.id !== input.id) throw problem();
        statements.push(...(await restProgress(db, rest, Date.now(), true)));
      } else {
        if (!Number.isSafeInteger(input.id)) throw problem();
        const animal = input.id < 0;
        const table = animal ? "stable_nights" : "hospitality_needs";
        const now = Date.now();
        const n = await db
          .prepare(
            "SELECT h.*,o.name FROM " +
              table +
              " h JOIN notice_owners o USING(character_id) WHERE h.id=? AND " +
              open +
              " AND deadline>?",
          )
          .bind(Math.abs(input.id), now)
          .first<Row>();
        if (!n) throw problem();
        const peers: string[] = JSON.parse(n.party);
        statements.push(
          ...guard(
            db,
            "SELECT state=? AND deadline>? FROM " + table + " WHERE id=?",
            n.state,
            now,
            n.id,
          ),
        );
        if (
          op === "ask" &&
          n.character_id === id &&
          n.state === "open" &&
          peers.length
        ) {
          statements.push(
            db
              .prepare("UPDATE " + table + " SET state='asked' WHERE id=?")
              .bind(n.id),
          );
          for (const peer of peers)
            statements.push(
              notice(
                db,
                peer,
                animal ? "Party mount needs feed" : "Party needs food",
                n.name +
                  (animal
                    ? " needs feed for " + n.animal + "."
                    : " needs a meal.") +
                  " Open World to help. Only the first offer is taken.",
              ),
            );
        } else if (op === "give" && peers.includes(id) && n.state === "asked") {
          if (
            !Number.isSafeInteger(q) ||
            q <= 0 ||
            q > 1000000 ||
            !(
              animal ? ["grain", "coins"] : ["iron", "standard", "coins"]
            ).includes(gift)
          )
            throw new ApiError(400, "Choose an amount and supplies.");
          const coins = gift === "coins";
          if (coins && (!n.price || q < n.price))
            throw new ApiError(
              400,
              animal
                ? "Cover the stable rate at an inn. At camp, share grain."
                : "Cover at least the room and meal. A camp needs a ration.",
            );
          const [from, to] = await Promise.all([
            supplies(db, id),
            supplies(db, n.character_id),
          ]);
          statements.push(
            ...guard(
              db,
              "SELECT player_id=? FROM notice_owners WHERE character_id=?",
              to.actor,
              to.id,
            ),
          );
          const covered = await db
            .prepare(
              "SELECT id,price FROM " +
                table +
                " WHERE character_id=? AND departure=? AND deadline>? AND " +
                open +
                " AND (id=? OR EXISTS(SELECT 1 FROM json_each(party) WHERE value=?)) ORDER BY id<>?,night_ms",
            )
            .bind(to.id, n.departure, now, n.id, id, n.id)
            .all<Row>();
          let left = q;
          const ids: number[] = [];
          for (const row of covered.results) {
            const amount = coins ? row.price : 1;
            if (!amount || amount > left) continue;
            ids.push(row.id);
            left -= amount;
          }
          if (!ids.includes(n.id)) throw problem();
          statements.push(
            ...guard(
              db,
              "SELECT count(*)=? FROM " +
                table +
                " WHERE " +
                open +
                " AND id IN (SELECT value FROM json_each(?))",
              ids.length,
              JSON.stringify(ids),
            ),
          );
          if (coins) {
            if (
              !from.purse ||
              purseValueInCopper(from.purse.balance) < q ||
              !to.purse
            )
              throw new ApiError(409, "Check the available purses.");
            const transfer = "supper:" + crypto.randomUUID();
            statements.push(
              accountPosting(db, from.purse, player.id, transfer, hash, {
                transactions: [
                  holdingEntry(from.purse, "Party provisions", to.name, -q),
                ],
              }),
            );
            if (left)
              statements.push(
                accountPosting(db, to.purse, player.id, transfer, hash, {
                  transactions: [
                    holdingEntry(to.purse, "Party provisions", from.name, left),
                  ],
                }),
              );
          } else {
            const code = animal
              ? "e136"
              : gift === "standard"
                ? "e139"
                : "e138";
            const changes: GearChange[] = animal ? [] : take(from, code, q);
            if (animal)
              await useGrain(
                db,
                from,
                await travelAnimal(db, id, from.gear.items, statements),
                q,
                changes,
                statements,
                true,
              );
            statements.push(...(await changeGear(db, from, changes)));
            if (left)
              statements.push(
                ...(await changeGear(db, to, [
                  {
                    kind: "add",
                    item: {
                      ...catalogGear(catalogById.get(code)!),
                      quantity: left,
                    },
                  },
                ])),
              );
          }
          statements.push(
            db
              .prepare(
                "UPDATE " +
                  table +
                  " SET state='helped',helper=?,gift=?,quantity=CASE WHEN id=? THEN ? ELSE 0 END WHERE id IN (SELECT value FROM json_each(?))",
              )
              .bind(id, gift, n.id, q, JSON.stringify(ids)),
            notice(
              db,
              to.id,
              animal ? "Mount fed" : "Supper covered",
              from.name +
                " shared " +
                (coins ? rateLabel(q) : q + " " + gift + " ration day(s)") +
                ". Covered " +
                ids.length +
                " night(s). Any extra is yours.",
            ),
          );
        } else throw problem();
      }
      return { result: {}, statements };
    },
    "Someone else already helped, or the supplies changed. Refresh World.",
  );
}
