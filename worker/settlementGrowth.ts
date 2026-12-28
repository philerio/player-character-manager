import { coinValueInCopper, purseValueInCopper } from "../shared/coins";
import {
  campaignMonth,
  departures,
  foodThrough,
  growthSpace,
  harvestLabel,
  harvestWindow,
  settlers,
  reserveInstallment,
  type FoodReport,
} from "../shared/harvest";
import { civilDayMs } from "../shared/worldClock";
import {
  accountPosting,
  addCoins,
  characterAccounts,
} from "./financialAccounts";
import { holdingEntry } from "./finance";
import { domainTaxRateSp } from "../shared/characterClasses";
import { closeAccounts, localTextileTotal } from "../shared/holdingAccounts";
import { monthlyLines, type MonthlyResult } from "../shared/economy";
import type { RentRow } from "../shared/rent";
import {
  archiveKey,
  includePostedTransactions,
  monthlyTerms,
} from "./holdingAccounts";
import { localRecord } from "./shipmentPostings";
import { mineBook } from "./mining";
import type { HouseholdRecord, Settings } from "./harvest";
import { parseCalendar } from "./worldCalendar";
import type { Census } from "./census";

// Apportion whole residents by the largest remainder. This keeps a single
// shortage from rounding up independently in every small community.
export function distribute(total: number, groups: [string, number][]) {
  const sum = groups.reduce((n, [, weight]) => n + weight, 0);
  const result = new Map<string, number>();
  if (!sum || !total) return result;
  let left = total;
  const fractions = groups.map(([cell, weight]) => {
    const share = (total * weight) / sum;
    const whole = Math.floor(share);
    left -= whole;
    result.set(cell, whole);
    return { cell, fraction: share - whole };
  });
  fractions.sort(
    (a, b) => b.fraction - a.fraction || a.cell.localeCompare(b.cell),
  );
  for (const { cell } of fractions.slice(0, left))
    result.set(cell, result.get(cell)! + 1);
  return result;
}

// Count meals at the old population through yesterday. Corrections and
// moves change consumption from today, leaving earlier shortfalls intact.
export async function changeDemand(
  db: D1Database,
  batch: D1PreparedStatement[],
  c: Census,
  at: number,
  residents: number | undefined,
  current?: HouseholdRecord,
) {
  if (c.row.held_ms != null) return;
  const key =
    "jobs.household." +
    JSON.stringify([c.row.character_id, c.row.id, c.row.hex_id]);
  const raw = await db
    .prepare(
      "SELECT value,(SELECT value FROM settings WHERE key='world.calendar') calendar FROM settings WHERE key=?",
    )
    .bind(key)
    .first<{ value: string; calendar: string | null }>();
  if (!raw?.calendar) return;
  const saved: HouseholdRecord = current ?? JSON.parse(raw.value);
  if (!saved.active) return;
  const calendar = parseCalendar(raw.calendar);
  const window = harvestWindow(calendar, at);
  if (!window) return;
  const total = Object.values(c.state.cells).reduce(
    (n, v) => n + v.residents,
    0,
  );
  for (const side of ["owner", "dm"] as const) {
    const row = saved[side];
    if (!row) continue;
    const next = side === "owner" ? (residents ?? 0) : total;
    if (row.residents === next) continue;
    saved[side] = {
      ...(foodThrough(calendar, row, window.today) ?? row),
      residents: next,
    };
  }
  batch.push(
    db
      .prepare("UPDATE settings SET value=? WHERE key=?")
      .bind(JSON.stringify(saved), key),
  );
}

// Read once per holding, then replay missed months in order. Nothing posts
// outside the caller's guarded census transaction.
export async function monthlyFood(db: D1Database, c: Census) {
  const { id, character_id: pc, hex_id: hex } = c.row;
  const key = "jobs.household." + JSON.stringify([pc, id, hex]);
  const raw = await db
    .prepare(
      `SELECT value,
    (SELECT value FROM settings WHERE key='world.calendar') calendar,
    (SELECT player_id FROM characters WHERE id=?2) actor,
    (SELECT json_extract(data,'$.name') FROM territories WHERE id=?3) name,
    (SELECT code FROM geo_hexes WHERE id=?4) code,
    (SELECT json_array_length(value) FROM settings WHERE key='jobs.ore.store/'||?3) depot,
    (SELECT json_extract(data,'$.class') FROM characters WHERE id=?2) class,
    (SELECT json_extract(data,'$.level') FROM characters WHERE id=?2) level,
    (SELECT json_extract(data,'$.payChurchTithe') FROM territories WHERE id=?3) tithe,
    (SELECT data FROM geo_land_settings WHERE character_id=?2 AND force_id=json_array('forecast',?3,?4) ORDER BY id DESC LIMIT 1) plan
    FROM settings WHERE key=?1`,
    )
    .bind(key, pc, id, hex)
    .first<{
      value: string;
      calendar: string | null;
      actor: string;
      name: string | null;
      code: string;
      depot: number | null;
      class: string;
      level: number;
      tithe: number | string | null;
      plan: string | null;
    }>();
  if (!raw?.calendar) return;
  const saved: HouseholdRecord = JSON.parse(raw.value);
  if (!saved.active) return;
  const calendar = parseCalendar(raw.calendar);
  const order: Settings["attraction"] = raw.plan
    ? JSON.parse(raw.plan).attraction
    : undefined;
  const fund =
    saved.accounts || (order?.authorized && (order.paid ?? 0) < order.months)
      ? (await characterAccounts(db, pc)).find(
          (a) =>
            a.entityId === id &&
            a.kind === "territory" &&
            a.slot === "primary" &&
            a.access?.permission === "owner",
        )
      : undefined;
  const payments: ReturnType<typeof holdingEntry>[] = [];
  const terms =
    saved.accounts &&
    (await monthlyTerms(db, { characterId: pc, territoryId: id, hexId: hex }));
  const rate = domainTaxRateSp(raw);
  const mines =
    terms && (c.row.miners != null || raw.depot)
      ? await mineBook(
          db,
          { characterId: pc, territoryId: id, hexId: hex },
          Date.now(),
        )
      : undefined;
  const tithe = raw.tithe === 1 || String(raw.tithe).toLowerCase() === "true";
  // Read the owner's productive fields once per close run. Reassess
  // against each month's actual taxable roll, including catch-up months.
  const harvest =
    terms && fund
      ? (await localRecord(db, { id, pc, hex }, Date.now())).harvest
      : undefined;
  let paidOrder = false;
  const reports = new Map<number, MonthlyResult>();
  const prior = saved.accounts?.last;
  const priorGrowth =
    saved.lastMonth?.date === prior?.date ? (saved.lastMonth?.paid ?? 0) : 0;
  let balance = fund?.balance;
  let updated = false;
  function post(label: string, note: string, cp: number) {
    if (!fund || !balance || !cp) return;
    const entry = holdingEntry(
      { maxId: fund.maxId + payments.length, balance },
      label,
      note,
      cp,
    );
    balance = addCoins(balance, entry.coins);
    payments.unshift(entry);
  }
  async function assess(
    date: string,
    residents: number,
    roll: RentRow[],
    batch: D1PreparedStatement[],
  ) {
    const last = Date.parse(date) / civilDayMs;
    const end = last + 1;
    const month = campaignMonth(last);
    const window = harvestWindow(calendar, end * civilDayMs + 12 * 3600000);
    if (saved.accounts && month >= saved.accounts.start && terms && balance) {
      const stamp = harvestLabel(calendar, last);
      const statement = closeAccounts(
        saved.accounts,
        terms,
        last,
        stamp,
        roll,
        c.row.controlled ?? undefined,
        rate,
        tithe,
        purseValueInCopper(balance),
        harvest?.goods,
        await mines?.close(month, batch),
        { residents, share: harvest?.rent?.share },
      );
      // Show the expense in the close without debiting a second time.
      await includePostedTransactions(
        db,
        fund!.id,
        id,
        calendar,
        month,
        statement,
        saved.accounts.tradeClose,
      );
      saved.accounts.tradeClose = { month, revision: fund!.revision };
      reports.set(month, { statement });
      post(
        "Domain dues",
        stamp +
          " · " +
          statement.taxable +
          " taxable" +
          (tithe ? " · after tithe" : ""),
        statement.silverSp * coinValueInCopper.sp,
      );
      const cloth = localTextileTotal(statement);
      if (cloth)
        post(
          "Local textile sales",
          stamp + " · 10% of local cotton and wool purchases",
          cloth,
        );
      if (statement.mineSalesCp)
        post(
          "Mine sales",
          stamp +
            " · " +
            statement
              .mines!.filter((m) => m.grossCp)
              .map((m) => m.cell)
              .join(", "),
          statement.mineSalesCp,
        );
      const items = statement.costs.map((r) => r.label);
      if (statement.priorCp) items.unshift("Prior balance");
      post(
        "Holding upkeep",
        stamp + " · " + items.join(", ").slice(0, 380),
        -statement.paidCp,
      );
      updated = true;
    }
    const owner = saved.owner;
    // No retroactive charge or hunger for dates before the first count.
    if (!window || !owner || owner.day > last) return;
    const after = foodThrough(calendar, owner, end)!;
    const dm = saved.dm && foodThrough(calendar, saved.dm, end);
    // Credit after this month's consumption. These are household reserves,
    // not trade flows, taxable harvest, or a recurring source of growth.
    let reserveAdded = 0;
    for (const r of saved.reserves ?? []) {
      if (r.paused || month < r.start || r.months >= 12) continue;
      reserveAdded += reserveInstallment(r, month);
      r.months++;
    }
    if (saved.reserves)
      saved.reserves = saved.reserves.filter((r) => r.months < 12);
    after.amount += reserveAdded;
    if (dm) dm.amount += reserveAdded;
    const flows = (saved.flows ?? []).filter(
      (r) => campaignMonth(r.day) > month - 12,
    );
    const delivered = flows.reduce(
      (n, r) =>
        campaignMonth(r.day) === month && r.amount > 0 ? n + r.amount : n,
      0,
    );
    const leaving = departures(
      residents,
      after.missing,
      new Date(last * civilDayMs).getUTCDate(),
    );
    const room = after.missing
      ? 0
      : growthSpace(
          end,
          residents,
          after.amount,
          after.food,
          window.next,
          window.following,
          flows,
        );
    const report: FoodReport = {
      date: harvestLabel(calendar, last),
      residents,
      missing: after.missing,
      departures: leaving,
      growth: 0,
      paid: 0,
      bonus: 0,
      closing: after.amount,
      ...(reserveAdded ? { reserveAdded } : {}),
      delivered,
    };
    if (
      order?.authorized &&
      month >= order.start &&
      (order.paid ?? 0) < order.months
    ) {
      const estimate = settlers(
        residents,
        c.state.rate,
        room,
        order.gp,
        balance
          ? Math.floor(purseValueInCopper(balance) / coinValueInCopper.gp)
          : 0,
      );
      if (estimate.reason) report.skipped = estimate.reason;
      else if (!fund || !balance || !estimate.funded)
        report.skipped = "The holding treasury could not cover the budget.";
      else {
        post(
          "Attract settlers",
          report.date,
          -estimate.cost * coinValueInCopper.gp,
        );
        paidOrder = true;
        order.paid = (order.paid ?? 0) + 1;
        report.paid = estimate.cost;
        report.bonus = estimate.bonus;
      }
    }
    saved.day = last;
    saved.flows = flows;
    saved.lastMonth = report;
    // advance() fills in the final growth and departures after distribution.
    reports.set(month, { ...reports.get(month), food: report });
    saved.owner = { ...after, closed: true, missing: 0 };
    if (dm) saved.dm = { ...dm, closed: true, missing: 0 };
    updated = true;
    return { room, report };
  }
  function write(batch: D1PreparedStatement[]) {
    if (!updated) return;
    mines?.write(batch);
    // Keep each close with its own growth expense, independent of Inbox
    // retention and future changes to rent or sales. The checkpoint guard
    // below rolls this back too if the month already closed elsewhere.
    const archive = Array.from(reports, ([month, result]) => ({
      month,
      statement: result.statement,
      settlersGp: result.food?.paid ?? 0,
    })).filter((row) => row.statement);
    if (archive.length) {
      const history = archiveKey(id, hex);
      // Upgrade the one prior statement kept by older versions, once.
      if (prior)
        batch.push(
          db
            .prepare(
              "INSERT INTO geo_land_settings(character_id,force_id,actor_id,data) SELECT ?1,?2,?3,?4 WHERE NOT EXISTS(SELECT 1 FROM geo_land_settings WHERE character_id=?1 AND force_id=?2)",
            )
            .bind(
              pc,
              history,
              raw!.actor,
              JSON.stringify({
                month: archive[0].month - 1,
                statement: prior,
                settlersGp: priorGrowth,
              }),
            ),
        );
      batch.push(
        db
          .prepare(
            "INSERT INTO geo_land_settings(character_id,force_id,actor_id,data) SELECT ?,?,?,j.value FROM json_each(?) j ORDER BY CAST(j.key AS INTEGER)",
          )
          .bind(pc, history, raw!.actor, JSON.stringify(archive)),
      );
    }
    // Queue every distinct close in the same guarded transaction. Inbox
    // delivery can resume independently after a crash, without re-posting.
    const notices = Array.from(reports, ([month, result]) => {
      const date = result.statement?.date ?? result.food!.date;
      const place =
        (String(raw!.name ?? "")
          .trim()
          .slice(0, 110) || "Holding") +
        " · " +
        raw!.code;
      return {
        month,
        title: "Monthly report · " + place + " · " + date,
        text: [
          place + " · " + date,
          "",
          ...monthlyLines(result),
          "",
          "One food unit feeds one resident for a day. Net includes rent, mine sales, local textiles, export shares, sales of rent goods, upkeep, food imports and paid settlement growth. Other transfers and shipments are recorded separately in the ledger.",
        ].join("\n"),
      };
    });
    batch.push(
      db
        .prepare(
          `INSERT INTO notice_events(player_id,character_id,territory_id,topic,source_id,revision,ready_ms,payload)
      SELECT ?,?,?,'holding.month',?,json_extract(j.value,'$.month'),?,j.value FROM json_each(?) j
      ORDER BY CAST(j.key AS INTEGER)`,
        )
        .bind(
          raw!.actor,
          pc,
          id,
          JSON.stringify([pc, id, hex]),
          Date.now(),
          JSON.stringify(notices),
        ),
    );
    const guard = crypto.randomUUID();
    batch.push(
      db
        .prepare(
          "INSERT INTO transaction_guards(id,valid) VALUES(?,(SELECT value FROM settings WHERE key=?) IS ?)",
        )
        .bind(guard, key, raw!.value),
      db.prepare("DELETE FROM transaction_guards WHERE id=?").bind(guard),
      db
        .prepare("UPDATE settings SET value=? WHERE key=?")
        .bind(JSON.stringify(saved), key),
    );
    if (fund && payments.length) {
      const command = "game:holding:" + JSON.stringify([id, hex, c.through]);
      batch.push(
        accountPosting(db, fund, raw!.actor, command, command, {
          transactions: payments,
        }),
      );
      if (paidOrder)
        batch.push(
          db
            .prepare(
              `INSERT INTO geo_land_settings(character_id,force_id,actor_id,data)
          VALUES(?1,json_array('forecast',?2,?3),?4,json_set(?5,'$.attraction.paid',?6))`,
            )
            .bind(pc, id, hex, raw!.actor, raw!.plan, order!.paid),
        );
    }
  }
  return { assess, saved, write };
}
