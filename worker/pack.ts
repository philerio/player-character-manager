import {
  afterGear,
  personallyHeld,
  catalogById,
  type GearBook,
  type GearEvent,
  type GearItem,
} from "../shared/gear";
import {
  bundles,
  coinCount,
  wagonLimit,
  type Hold,
  type TransportBoard,
  type Animal,
} from "../shared/transport";
import { chart, waterCode, berthName } from "../shared/waterChart";
import { waterBoard } from "./water";
import { guard } from "./parties";
import { appendGear } from "./gear";
import { changed, transfer, cargoLoad } from "./cargo";
import { animals, travelLoad } from "./conveyance";
import { ApiError } from "./errors";
import type { Account } from "./financialAccounts";
import type { SessionAccess } from "./permissions";
import type { Row } from "./ruleContext";

const empty = { pp: 0, gp: 0, sp: 0, cp: 0 };
function tackList(book: GearBook, herd: Animal[]) {
  return book.items.flatMap((i) => {
    if (
      i.quantity !== 1 ||
      catalogById.get(i.catalogId ?? "")?.category !== "Tack and Harness"
    )
      return [];
    const mount = herd.find((a) => a.id === i.location);
    if (!mount && !["carried", "stored"].includes(i.location)) return [];
    return [
      {
        id: i.id,
        name: i.name,
        mount: mount?.id,
      },
    ];
  });
}
export async function holds(
  access: SessionAccess,
  book: GearBook,
  herd: Animal[],
  hex?: string,
) {
  const tack = tackList(book, herd);
  const fleet = (await waterBoard(access)).boats.filter(
    (b) => b.owner === access.target.id,
  );
  const bags = tack.filter(
    (i) =>
      i.mount &&
      ["e148", "e149"].includes(
        book.items.find((it) => it.id === i.id)!.catalogId!,
      ),
  );
  const ids = [
    ...fleet.map((b) => "ship:" + b.id),
    ...bags.map((i) => "bag:" + i.id),
  ];
  const accounts = ids.length
    ? (
        await access.db
          .prepare(
            "SELECT a.id,coalesce(t.revision,0) revision,coalesce(t.max_id,0) maxId,coalesce(t.pp,0) pp,coalesce(t.gp,0) gp,coalesce(t.sp,0) sp,coalesce(t.cp,0) cp FROM finance_accounts a LEFT JOIN account_totals t ON t.account_id=a.id WHERE a.kind='escrow' AND a.slot='hold' AND a.id IN (SELECT value FROM json_each(?))",
          )
          .bind(JSON.stringify(ids))
          .all<{
            id: string;
            revision: number;
            maxId: number;
            pp: number;
            gp: number;
            sp: number;
            cp: number;
          }>()
      ).results
    : [];
  const balance = (id: string) => {
    const a = accounts.find((t) => t.id === id);
    return a ? { pp: a.pp, gp: a.gp, sp: a.sp, cp: a.cp } : empty;
  };
  const list: Hold[] = bags.map((i) => {
    const a = herd.find((a) => a.id === i.mount)!;
    const id = "bag:" + i.id;
    const items = book.items
      .filter((it) => it.id !== "purse:" + i.id && it.location !== "carried")
      .map((it) =>
        it.location === i.id ? { ...it, location: "carried" } : it,
      );
    const cargo = bundles(items);
    const used =
      coinCount(balance(id)) +
      cargo.reduce((sum, g) => sum + (g.weight ?? 0), 0);
    return {
      id,
      name: i.name,
      mount: i.mount,
      here: !!hex && !!a.here,
      balance: balance(id),
      cargo,
      used,
      limit: used + a.maximum - a.pack,
    };
  });
  const loads = fleet.length
    ? (
        await access.db
          .prepare(
            "SELECT id,json_extract(details,'$.items') items FROM geo_water_boats WHERE owner=?",
          )
          .bind(access.target.id)
          .all<{ id: string; items: string | null }>()
      ).results
    : [];
  for (const b of fleet) {
    const id = "ship:" + b.id;
    const here =
      !!hex &&
      !b.underway &&
      (hex === b.port ||
        !!(
          b.port.startsWith("waters/") &&
          chart.get(waterCode(b.port))?.shores.includes(hex)
        ));
    const items: GearItem[] = JSON.parse(
      loads.find((row) => row.id === b.id)?.items ?? "[]",
    );
    list.push({
      id,
      name: b.name,
      ship: b.id,
      here,
      location: b.underway ? "Underway" : berthName(b.port),
      cargo: bundles(items),
      balance: balance(id),
      used: cargoLoad(items, balance(id)),
      limit: wagonLimit,
    });
  }
  return { tack, list, accounts, loads, fleet };
}
export function stow(
  access: SessionAccess,
  input: Row,
  hash: string,
  book: GearBook,
  purse: Account,
  b: TransportBoard,
  info: Awaited<ReturnType<typeof holds>>,
) {
  const { db, target } = access;
  const loading = input.operation === "pack",
    cmd = input.commandId;
  const checks: D1PreparedStatement[] = [];
  let next = book;
  const events: GearEvent[] = [];
  function edit(event: GearEvent) {
    try {
      next = afterGear(next, event);
    } catch (e) {
      throw new ApiError(
        409,
        e instanceof Error ? e.message : "Check the load.",
      );
    }
    checks.push(
      appendGear(access, cmd, event, book.revision + events.length, null),
    );
    events.push(event);
  }
  if (b.travelling) throw changed();
  const item = book.items.find((i) => i.id === input.item);
  const hold = info.list.find((h) => h.id === input.hold);
  if (input.operation === "fit") {
    const mount = b.animals.find(
      (a) => a.id === input.mount && a.here && a.quantity === 1,
    );
    const tack = info.tack.find((t) => t.id === input.item);
    if (!mount || !item || !tack || (tack.mount && tack.mount !== mount.id))
      throw changed();
    if (book.items.some((i) => i.location === item.id))
      throw new ApiError(409, "Empty this bag first.");
    edit({
      kind: "edit",
      id: item.id,
      state: { ...item, location: tack.mount ? "stored" : mount.id },
    });
  } else {
    if (!hold?.here) throw changed();
    const id = hold.id,
      key = id.slice(4);
    if (hold.ship) {
      const vessel = info.fleet.find((s) => s.id === hold.ship)!;
      checks.push(
        ...guard(
          db,
          "EXISTS(SELECT 1 FROM geo_water_boats WHERE id=? AND revision=? AND owner=? AND departure IS NULL)",
          vessel.id,
          vessel.revision,
          target.id,
        ),
      );
    }
    if (hold.ship || input.coins !== undefined) {
      const a = info.accounts.find((t) => t.id === id);
      const account: Account = {
        id,
        kind: "escrow",
        slot: "hold",
        entityId: id,
        label: hold.name,
        balance: hold.balance!,
        revision: a?.revision ?? 0,
        maxId: a?.maxId ?? 0,
        entries: 0,
        schedules: "[]",
      };
      if (!a && input.coins !== undefined)
        checks.push(
          db
            .prepare(
              "INSERT INTO finance_accounts(id,kind,entity_id,slot,label) VALUES(?,'escrow',?,'hold',?)",
            )
            .bind(id, id, hold.name),
        );
      const cargo: GearItem[] = hold.ship
        ? JSON.parse(info.loads.find((t) => t.id === hold.ship)?.items ?? "[]")
        : [];
      const outcome = transfer(
        access,
        { ...input, operation: loading ? "load" : "unload" },
        hash,
        book,
        purse,
        account,
        hold.name,
        cargo,
        hold.ship ? "ship" : "saddlebags",
      );
      checks.push(...outcome.effects);
      next = outcome.next;
      if (hold.ship) {
        checks.push(
          db
            .prepare(
              "UPDATE geo_water_boats SET revision=revision+1,details=json_set(details,'$.items',json(?)) WHERE id=?",
            )
            .bind(JSON.stringify(outcome.cargo), hold.ship),
        );
        events.push(...(outcome.record.events ?? []));
      } else {
        const marker = "purse:" + key,
          n = coinCount(outcome.balance);
        edit({
          id: marker,
          kind: n
            ? book.items.some((i) => i.id === marker)
              ? "edit"
              : "add"
            : "remove",
          state: n
            ? {
                id: marker,
                location: key,
                kind: "Valuable",
                quantity: 1,
                name: "Saddlebag coins",
                weight: n,
                bulk: 0,
                magic: 0,
                notes: "Move coins in Mounts & vehicles.",
              }
            : null,
        });
      }
    } else {
      const n = input.quantity;
      if (
        !item ||
        (loading ? !personallyHeld(item, book.items) : item.location !== key) ||
        item.id.startsWith("purse:") ||
        !Number.isSafeInteger(n) ||
        n < 1 ||
        n > item.quantity
      )
        throw changed();
      const location = loading ? key : "carried";
      if (n === item.quantity)
        edit({ id: item.id, kind: "edit", state: { ...item, location } });
      else {
        if (book.items.some((i) => i.location === item.id)) throw changed();
        edit({
          id: item.id,
          kind: "edit",
          state: { ...item, quantity: item.quantity - n },
        });
        const itemId = crypto.randomUUID();
        edit({
          id: itemId,
          kind: "add",
          state: { ...item, id: itemId, location, quantity: n },
        });
      }
    }
  }
  const animal = animals(next).find(
    (a) => a.id === (hold?.mount ?? input.mount),
  );
  if (
    animal &&
    animal.pack > animal.maximum &&
    (loading ||
      (input.operation === "fit" &&
        !info.tack.find((t) => t.id === input.item)?.mount))
  )
    throw new ApiError(409, "This exceeds the mount’s carrying limit.");
  if (b.choice.mode === "Ride" || b.choice.mode === "Lead")
    travelLoad(next, b.weightLb, b.choice, undefined);
  checks.push(
    db
      .prepare(
        "DELETE FROM geo_transport_requests WHERE character_id=? OR leader=?",
      )
      .bind(target.id, target.id),
  );
  return { statements: checks, result: { events, start: book.revision } };
}
