import {
  coinValueInCopper,
  purseValueInCopper,
  type CoinType,
} from "../shared/coins";
import {
  closeAccounts,
  type AccountState,
  type AccountTerms,
  type Station,
  type UpkeepOrder,
} from "../shared/holdingAccounts";
import type { HoldingRecord } from "../shared/holding";
import type { Holding } from "../shared/legacyScouting";
import { campaignMonth, harvestLabel } from "../shared/harvest";
import { civilDayMs } from "../shared/worldClock";
import { ApiError } from "./errors";
import type { Row } from "./ruleContext";
import { parseCalendar } from "./worldCalendar";
import { mineBook } from "./mining";
import type { MarketNetwork } from "./market";

const enabled = (x: unknown) => x === 1 || String(x).toLowerCase() === "true";
const same = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
type Address = Pick<Holding, "characterId" | "territoryId" | "hexId">;
const key = (h: Address) => JSON.stringify(["upkeep", h.territoryId, h.hexId]);

// The assignment is the retainer's home station. Temporary duty with a
// party or a scouting mission neither moves payroll nor duplicates a wage.
async function costs(db: D1Database, h: Address, includeRoster: boolean) {
  const pc = h.characterId;
  const raw = await db
    .prepare(
      "SELECT data FROM geo_land_settings WHERE character_id=? AND force_id=? ORDER BY id DESC LIMIT 1",
    )
    .bind(pc, key(h))
    .first<{ data: string }>();
  const terms: AccountTerms = raw ? JSON.parse(raw.data) : { expenses: [] };
  const available: Station[] = [];
  const assigned = new Set(terms.expenses.map((e) => e.retainerId));
  const rates = new Map<string, Station>();
  const wallet = new Set<string>();
  const configured = terms.expenses.length > 0;
  if (includeRoster || configured) {
    const row = await db
      .prepare(
        `SELECT
    coalesce((SELECT t.schedules FROM finance_accounts a JOIN account_totals t ON a.id=t.account_id
    WHERE a.kind='character' AND a.entity_id=?1 AND a.slot='primary'),
    (SELECT json_group_array(json(data)) FROM records WHERE character_id=?1 AND kind='recurring')) schedules,
    (SELECT json_group_array(json(data)) FROM records WHERE character_id=?1 AND kind='retainer'
     AND coalesce(json_extract(data,'$.characterId'),character_id)=?1 AND json_extract(data,'$.retainerId')=id
     AND coalesce(json_extract(data,'$.active'),1)=1 ORDER BY id) people,
    (SELECT json_group_array(json_extract(item.value,'$.retainerId')) FROM territories t
     JOIN geo_territories l ON l.territory_id=t.id
     JOIN geo_land_settings s ON s.id=(SELECT max(id) FROM geo_land_settings
       WHERE character_id=?1 AND force_id=json_array('upkeep',t.id,l.hex_id))
     JOIN json_each(s.data,'$.expenses') item
     WHERE t.character_id=?1 AND t.id<>?2 AND t.active=1
     AND EXISTS (SELECT 1 FROM geo_holding_control WHERE territory_id=t.id)) elsewhere`,
      )
      .bind(pc, h.territoryId)
      .first<Row>();
    const schedules: Row[] = JSON.parse(row!.schedules).filter(
      (s: Row) => enabled(s.active) && s.sourceType !== "retainer",
    );
    for (const s of schedules) if (s.label) wallet.add(same(s.label));
    const other = new Set(JSON.parse(row!.elsewhere));
    for (const r of JSON.parse(row!.people)) {
      const id = r.retainerId;
      const name = String(r.name || r.role || "Retainer");
      const unit = coinValueInCopper[(r.costCoin || "gp") as CoinType];
      const free = enabled(r.clericFightingForce) || r.landService === "exempt";
      const cp = free ? 0 : Math.round(Number(r.wageGp ?? 0) * unit);
      const frequency = r.wageFrequency || "monthly";
      const unavailable = other.has(id)
        ? "Stationed at another holding"
        : !Number.isSafeInteger(cp) ||
            cp < 0 ||
            cp > 1e11 ||
            !["monthly", "weekly", "annually"].includes(frequency)
          ? "Check the roster wage"
          : cp > 0 &&
              (wallet.has(same(name)) ||
                schedules.some(
                  (s) => s.scheduleId && s.scheduleId === r.scheduleId,
                ))
            ? "Already on a wallet schedule"
            : undefined;
      const person = {
        id,
        name,
        cp: unavailable ? 0 : cp,
        frequency,
        unavailable,
      };
      rates.set(id, person);
      if (!assigned.has(id)) available.push(person);
    }
  }
  const live: AccountTerms = {
    seat: terms.seat,
    expenses: terms.expenses.map((item) => {
      if (!item.retainerId)
        return wallet.has(same(item.label))
          ? { ...item, warning: "Already on a wallet schedule" }
          : item;
      const person = rates.get(item.retainerId);
      if (!person)
        return { ...item, cp: 0, warning: "No longer on the roster" };
      return {
        ...item,
        label: person.name,
        frequency: person.frequency,
        cp: person.cp,
        warning: person.unavailable,
      };
    }),
  };
  return { terms, live, available, wallet };
}

export async function accountView(
  db: D1Database,
  record: HoldingRecord,
  raw: string,
  snapshot: string | null,
  network?: MarketNetwork,
) {
  const { live, available } = await costs(
    db,
    { ...record, hexId: record.hexId! },
    true,
  );
  const today = record.harvest!.today;
  const state: AccountState = (snapshot && JSON.parse(snapshot).accounts) || {
    start: campaignMonth(today + 1),
  };
  const last = state.last;
  const calendar = parseCalendar(raw);
  const month = Math.max(
    state.start,
    campaignMonth(
      today + (last?.date === harvestLabel(calendar, today) ? 1 : 0),
    ),
  );
  const day =
    Date.UTC(Math.floor(month / 12), (month % 12) + 1, 0) / civilDayMs;
  const mines =
    record.hexId &&
    (record.capacity?.sites.some((s) => s.kind === "mine" && s.deposit) ||
      (await db
        .prepare(
          "SELECT 1 FROM settings WHERE key=? AND json_array_length(value)>0",
        )
        .bind("jobs.ore.store/" + record.territoryId)
        .first()))
      ? await mineBook(
          db,
          {
            characterId: record.characterId,
            territoryId: record.territoryId,
            hexId: record.hexId,
          },
          Date.now(),
          network,
        )
      : undefined;
  const crewEstimates =
    mines && !record.review && record.heldAt == null ? {} : undefined;
  const dwarvenEstimates = crewEstimates ? {} : undefined;
  const next = closeAccounts(
    state,
    live,
    day,
    harvestLabel(calendar, day),
    record.rentRoll ?? [],
    record.workforce?.controlled,
    record.taxRateSp ?? 0,
    !!record.payChurchTithe,
    record.treasury ? purseValueInCopper(record.treasury.balance) : 0,
    record.harvest?.goods,
    await mines?.close(month, undefined, crewEstimates, dwarvenEstimates),
  );
  return { ...live, available, last, next, crewEstimates, dwarvenEstimates };
}

export async function monthlyTerms(db: D1Database, h: Address) {
  return (await costs(db, h, false)).live;
}

export async function saveUpkeep(
  db: D1Database,
  h: Holding,
  actor: string,
  dm: boolean,
  today: number,
  o: UpkeepOrder,
) {
  const { terms, live, available, wallet } = await costs(db, h, true);
  const invalid = (message: string): never => {
    throw new ApiError(400, message);
  };
  if (o.op === "seat") {
    if (!dm) throw new ApiError(403, "Only the DM can set the ruling seat.");
    if (!h.cells.includes(o.cell))
      return invalid("Select a controlled subhex.");
    if (o.valueGp === null) {
      if (terms.seat?.cell !== o.cell)
        return invalid("Select the current ruling seat.");
      delete terms.seat;
    } else {
      if (!Number.isSafeInteger(o.valueGp) || o.valueGp < 1 || o.valueGp > 1e9)
        return invalid("Enter the value in whole gold pieces.");
      terms.seat = { cell: o.cell, valueGp: o.valueGp, since: today };
    }
  } else {
    if (dm)
      throw new ApiError(
        403,
        "Only the lord can authorize recurring expenses.",
      );
    if (o.action === "stop") {
      if (!terms.expenses.some((e) => e.id === o.id))
        return invalid("Choose an active cost.");
      terms.expenses = terms.expenses.filter((e) => e.id !== o.id);
    } else {
      const base = { id: crypto.randomUUID(), since: today };
      if (o.action === "station") {
        const person = available.find((a) => a.id === o.retainerId);
        if (!person || person.unavailable)
          return invalid(
            person?.unavailable ?? "Choose an unassigned retainer.",
          );
        if (
          live.expenses.some(
            (e) => !e.retainerId && same(e.label) === same(person.name),
          )
        )
          return invalid("A matching bill already exists.");
        terms.expenses.push({
          ...base,
          label: person.name,
          retainerId: person.id,
          cp: 0,
        });
      } else if (o.action === "bill") {
        if (
          typeof o.label !== "string" ||
          !o.label.trim() ||
          o.label.length > 80 ||
          !Number.isSafeInteger(o.cp) ||
          o.cp < 1 ||
          o.cp > 1e11
        )
          return invalid("Enter a name and a positive monthly cost.");
        if (
          wallet.has(same(o.label)) ||
          live.expenses.some((e) => same(e.label) === same(o.label))
        )
          return invalid("A bill with that name already exists.");
        terms.expenses.push({ ...base, label: o.label.trim(), cp: o.cp });
      } else return invalid("Choose a recurring expense.");
    }
  }
  return [
    ...(o.op !== "seat" && o.action === "station"
      ? [
          db
            .prepare(
              "DELETE FROM geo_troop_stops WHERE character_id=? AND force_id=?",
            )
            .bind(h.characterId, o.retainerId),
        ]
      : []),
    db
      .prepare(
        "INSERT INTO geo_land_settings(character_id,force_id,actor_id,data) VALUES(?,?,?,?)",
      )
      .bind(h.characterId, key(h), actor, JSON.stringify(terms)),
    db
      .prepare(
        "INSERT INTO campaign_clocks(character_id,revision) VALUES(?,1) ON CONFLICT(character_id) DO UPDATE SET revision=revision+1",
      )
      .bind(h.characterId),
  ];
}
