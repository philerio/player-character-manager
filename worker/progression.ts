import {
  advance,
  initialProgress,
  explainedChange,
  type ProgressChange,
  type ProgressBook,
  type Bill,
  type Advancement,
} from "../shared/progression";
import {
  classSummary,
  objectKeys,
  type CharacterSheet,
} from "../shared/characterSheet";
import { canonicalJSON } from "../shared/records.mjs";
import { validDay } from "../shared/obligations";
import {
  campaignZone,
  civilDayMs,
  startOfWorldDay,
} from "../shared/worldClock";
import { append, loadCharacterSheet } from "./characterSheets";
import { ApiError } from "./errors";
import { verifyService } from "./settlement";
import { trainerName } from "../shared/settlement";
import { digest, type SessionAccess } from "./permissions";
import { formatDate, type Row } from "./ruleContext";
import { expenseId, expenseName } from "../shared/progression";

type Target = Pick<SessionAccess, "db" | "target">;
type Actor = { id: string; role: "player" | "dm" | "scheduler" };
const changed = () =>
  new ApiError(
    409,
    "XP, training, bill or sheet changed. Refresh and check before trying again.",
  );
const dayAt = (time: Date, zone: string) =>
  formatDate(time, zone, "yyyy-MM-dd");
// First instant of the selected campaign day, including DST boundaries.
export function startOfDay(day: string, zone: string, now: Date) {
  if (!validDay(day) || day < dayAt(now, zone))
    throw new ApiError(400, "Select today or a later completion date.");
  if (day === dayAt(now, zone)) return now.toISOString();
  return new Date(
    startOfWorldDay({ zone }, Date.parse(day) / civilDayMs),
  ).toISOString();
}
export async function snapshot(
  { db, target }: Target,
  dm: boolean,
  now: Date,
  includePayees = true,
): Promise<ProgressBook> {
  const id = target.id;
  const [head, events, charges, trainers] = await db.batch<Row>([
    db
      .prepare(
        `SELECT (SELECT max(revision) FROM character_sheets WHERE character_id=?1) sheet_revision,
 (SELECT due_at FROM character_commitments WHERE character_id=?1 AND kind='training' AND released_at IS NULL) training_due,
 EXISTS(SELECT 1 FROM payment_purses WHERE character_id=?1) purse`,
      )
      .bind(id),
    db
      .prepare(
        `SELECT revision,state,created_at,actor_role,message ${dm ? ",json_extract(operation,'$.dmReason') reason" : ""} FROM progress_events WHERE character_id=? ORDER BY revision DESC LIMIT 15`,
      )
      .bind(id),
    db
      .prepare(
        `SELECT o.id,e.course_id course,o.description,o.revision,o.status,o.scheduled_for scheduled,
 json_extract(o.requested,'$.gp') fee,json_extract(o.remaining,'$.gp') balance,coalesce(json_extract(c.data,'$.name'),f.label) party
 FROM progress_events e JOIN current_obligations o ON o.id=e.bill_id JOIN finance_accounts f ON f.id=o.creditor LEFT JOIN characters c ON c.id=f.entity_id AND f.kind='character'
 WHERE e.character_id=? AND e.kind='approve' ORDER BY o.status='open' DESC,e.revision DESC LIMIT 10`,
      )
      .bind(id),
    dm && includePayees
      ? db
          .prepare(
            "SELECT account_id id,name FROM payment_purses WHERE character_id<>? ORDER BY name,account_id",
          )
          .bind(id)
      : db.prepare("SELECT 1 WHERE 0"),
  ]);
  const h = head.results[0],
    last = events.results[0];
  if (!h.sheet_revision) throw changed();
  const state: Advancement = last ? JSON.parse(last.state) : initialProgress();
  return {
    characterId: id,
    revision: last?.revision ?? 0,
    sheetRevision: h.sheet_revision,
    state,
    zone: campaignZone,
    today: dayAt(now, campaignZone),
    ...(h.training_due ? { trainingDueAt: h.training_due } : {}),
    purse: !!h.purse,
    payees: trainers.results.map((r) => ({ id: r.id, name: r.name })),
    bills: charges.results.map((r): Bill => ({
      id: r.id,
      course: r.course,
      party: r.party,
      description: r.description,
      revision: r.revision,
      fee: r.fee,
      paid: r.fee - r.balance,
      due: r.status === "open" ? r.balance : 0,
      waived: r.status === "released" ? r.balance : 0,
      scheduled: r.scheduled,
    })),
    history: events.results.map((r) => ({
      at: r.created_at,
      actor: r.actor_role,
      ...(dm && r.reason ? { dmReason: r.reason } : {}),
      message: r.message,
    })),
  };
}
export function plan(
  target: Target,
  sheet: CharacterSheet,
  book: ProgressBook,
  actor: Actor,
  change: ProgressChange,
  command: string,
  hash: string,
  now: Date,
  runId?: string,
) {
  const {
    db,
    target: { id, player_id },
  } = target;
  const eventId = crypto.randomUUID();
  const result = advance(sheet, book.state, change, actor, eventId);
  const {
    state,
    classes,
    changed: edited,
    course,
    exceptions,
    notice,
  } = result;
  const saved = sheet.revision + Number(edited);
  const at = now.toISOString();
  const revision = book.revision + 1;
  const statements: D1PreparedStatement[] = [];
  const guard = (sql: string, ...args: (string | number)[]) => {
    const key = crypto.randomUUID();
    statements.push(
      db
        .prepare(
          "INSERT INTO transaction_guards(id,valid) VALUES(?,coalesce((" +
            sql +
            "),0))",
        )
        .bind(key, ...args),
      db.prepare("DELETE FROM transaction_guards WHERE id=?").bind(key),
    );
  };
  guard(
    "SELECT max(revision)=? FROM character_sheets WHERE character_id=?",
    sheet.revision,
    id,
  );
  if (runId)
    guard(
      "SELECT EXISTS(SELECT 1 FROM settings WHERE key='backend.scheduler' AND json_extract(value,'$.runId')=?) AND EXISTS(SELECT 1 FROM characters WHERE id=? AND active=1 AND player_id=?)",
      runId,
      id,
      player_id,
    );
  let billId: string | null = null;
  let message = result.message;
  const billEvent = (
    key: string,
    v: number,
    kind: "request" | "approve" | "release",
    gp: number,
  ) => {
    statements.push(
      db
        .prepare(
          `INSERT INTO obligation_events(obligation_id,revision,actor_id,command_id,request_hash,kind,status,remaining,created_at) VALUES(?,?,?,?,?,?,?,?,?)`,
        )
        .bind(
          key,
          v,
          actor.id,
          "training:" + eventId + ":" + kind,
          hash,
          kind,
          kind === "request"
            ? "pending"
            : kind === "approve"
              ? "open"
              : "released",
          JSON.stringify({ pp: 0, gp, sp: 0, cp: 0 }),
          at,
        ),
    );
  };
  if (change.kind === "approve") {
    guard(
      "SELECT NOT EXISTS(SELECT 1 FROM geo_travel_reservations WHERE character_id=?)",
      id,
    );
    if (book.bills.some((b) => b.due))
      throw new ApiError(
        409,
        "Pay or cancel the previous training bill before approving another course.",
      );
    const due = startOfDay(change.day, book.zone, now);
    guard(
      "SELECT EXISTS(SELECT 1 FROM settings WHERE key='world.calendar' AND json_extract(value,'$.zone')=?)",
      book.zone,
    );
    guard(
      "SELECT NOT EXISTS(SELECT 1 FROM progress_events e JOIN current_obligations o ON o.id=e.bill_id WHERE e.character_id=? AND o.status='open')",
      id,
    );
    statements.push(
      db
        .prepare(
          "INSERT INTO character_commitments(character_id,kind,source_id,started_at,due_at) VALUES(?,'training',?,?,?)",
        )
        .bind(id, course!.id, at, due),
    );
    if (change.fee) {
      const expense = change.payee === expenseId;
      const payee = expense
        ? { id: expenseId, name: expenseName }
        : book.payees.find((p) => p.id === change.payee);
      if (!payee || !book.purse)
        throw new ApiError(
          400,
          "Open the student and trainer wallets first, then choose a different receiving purse.",
        );
      billId = eventId;
      const title =
        classes[course!.slot - 1].label +
        " level " +
        (course!.level + 1) +
        " training";
      message += expense
        ? " Pay in Wallet. These coins leave play."
        : " Pay " + payee.name + " in Wallet.";
      if (expense)
        statements.push(
          db
            .prepare(
              "INSERT INTO finance_accounts(id,kind,entity_id,label) VALUES(?,'npc',?,?) ON CONFLICT(id) DO NOTHING",
            )
            .bind(expenseId, expenseId, expenseName),
        );
      else
        guard(
          "SELECT EXISTS(SELECT 1 FROM payment_purses WHERE account_id=? AND name=? AND character_id<>?)",
          payee.id,
          payee.name,
          id,
        );
      statements.push(
        db
          .prepare(
            `INSERT INTO obligations(id,creditor,debtor,description,requested,created_at)
      VALUES(?,?,(SELECT account_id FROM payment_purses WHERE character_id=? AND player_id=?),?,?,?)`,
          )
          .bind(
            billId,
            payee.id,
            id,
            player_id,
            title,
            JSON.stringify({ pp: 0, gp: change.fee, sp: 0, cp: 0 }),
            at,
          ),
      );
      billEvent(billId, 0, "request", change.fee);
      billEvent(billId, 1, "approve", change.fee);
    }
  }
  if (change.kind === "cancel" || change.kind === "waive") {
    const bill = book.bills.find((b) =>
      change.kind === "waive" ? b.id === change.id : b.course === change.id,
    );
    if ((bill?.revision ?? 0) !== change.billRevision) throw changed();
    if (bill)
      guard(
        "SELECT revision=? FROM current_obligations WHERE id=?",
        bill.revision,
        bill.id,
      );
    if (change.kind === "waive") {
      if (!bill?.due) throw changed();
      billEvent(bill.id, bill.revision + 1, "release", bill.due);
      message += " " + bill.due + " gp waived. " + bill.paid + " gp paid.";
    }
  }
  if (change.kind === "complete" || change.kind === "cancel") {
    const complete = change.kind === "complete";
    statements.push(
      db
        .prepare(
          "UPDATE character_commitments SET released_at=? WHERE character_id=? AND kind='training' AND source_id=? AND released_at IS NULL AND due_at" +
            (complete ? "<=" : ">") +
            "?",
        )
        .bind(at, id, change.id, at),
    );
    guard("SELECT changes()=1");
  }
  if (edited) {
    const player = {
      id: actor.id,
      role: actor.role === "scheduler" ? ("dm" as const) : actor.role,
    };
    statements.push(
      ...append(
        { db, player, action: "sheet.update" },
        { ...sheet, revision: saved, classes, exceptions },
        command,
      ),
    );
    if (classes.some((c, i) => c.level !== sheet.classes[i].level)) {
      statements.push(
        db
          .prepare(
            "UPDATE characters SET data=json_patch(data,?),version=version+1 WHERE id=? AND active=1",
          )
          .bind(
            JSON.stringify({ classLevels: null, ...classSummary(classes) }),
            id,
          ),
      );
      guard("SELECT changes()=1");
    }
  }
  statements.push(
    db
      .prepare(
        `INSERT INTO progress_events(character_id,revision,sheet_revision,saved_revision,event_id,actor_id,actor_role,command_id,kind,operation,state,course_id,bill_id,message,notice,created_at)
 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .bind(
        id,
        revision,
        sheet.revision,
        saved,
        eventId,
        actor.id,
        actor.role,
        command,
        change.kind,
        JSON.stringify(change),
        JSON.stringify(state),
        course?.id ?? null,
        billId,
        message,
        Number(notice),
        at,
      ),
    db
      .prepare(
        "INSERT INTO command_receipts(actor_id,mutation_id,action,character_id,payload_hash,response,created_at) VALUES(?,?,'progress.change',?,?,?,?)",
      )
      .bind(
        actor.id,
        command,
        id,
        hash,
        JSON.stringify({
          ok: true,
          characterId: id,
          revision: saved,
          progressRevision: revision,
          eventId,
        }),
        at,
      ),
  );
  return statements;
}
export async function progressAction(access: SessionAccess, input: Row) {
  const { db, player, target } = access;
  const read = () => snapshot(access, player.role === "dm", new Date());
  if (access.action === "progress.read") return { ok: true, ...(await read()) };
  const { sessionToken, accessKey, commandId, ...payload } = input;
  const { sheetRevision, expectedRevision, change } = payload;
  if (
    typeof commandId !== "string" ||
    !commandId.trim() ||
    commandId.length > 120 ||
    !Number.isSafeInteger(sheetRevision) ||
    !Number.isSafeInteger(expectedRevision) ||
    typeof change?.kind !== "string"
  )
    throw new ApiError(400, "Check the XP request and revisions.");
  if (
    change.kind === "complete" ||
    (["approve", "decline", "waive", "permit"].includes(change.kind) &&
      player.role !== "dm")
  )
    throw new ApiError(403, "This training decision is unavailable.");
  const hash = await digest(canonicalJSON(payload));
  const replay = async () => {
    const prior = await db
      .prepare(
        "SELECT action,character_id,payload_hash FROM command_receipts WHERE actor_id=? AND mutation_id=?",
      )
      .bind(player.id, commandId)
      .first<Row>();
    if (!prior) return false;
    if (
      prior.action !== "progress.change" ||
      prior.character_id !== target.id ||
      prior.payload_hash !== hash
    )
      throw changed();
    return true;
  };
  const book = await read();
  if (
    book.revision !== expectedRevision ||
    book.sheetRevision !== sheetRevision
  ) {
    if (await replay()) return { ok: true, ...(await read()) };
    throw changed();
  }
  if (
    change.kind === "approve" &&
    (await db
      .prepare("SELECT 1 FROM geo_travel_reservations WHERE character_id=?")
      .bind(target.id)
      .first())
  )
    throw new ApiError(409, "Record arrival before starting training.");
  const sheet = await loadCharacterSheet(access);
  if (sheet.revision !== sheetRevision) throw changed();
  if (change.kind === "request" && change.trainer !== undefined) {
    const trainer = change.trainer;
    if (
      !trainer ||
      typeof trainer.hexId !== "string" ||
      !Number.isSafeInteger(trainer.visit)
    )
      throw new ApiError(400, "Choose a settlement trainer.");
    const { settlement, service } = await verifyService(
      access,
      trainer,
      "Training",
    );
    if (trainer.label !== trainerName(settlement, service))
      throw new ApiError(409, "The trainer changed. Reopen this settlement.");
  }
  if (
    player.role === "dm" &&
    explainedChange(change.kind) &&
    (typeof change.dmReason !== "string" ||
      !change.dmReason.trim() ||
      change.dmReason.length > 300)
  )
    throw new ApiError(
      400,
      "Record a private reason for this DM change (up to 300 characters).",
    );
  let batch: D1PreparedStatement[];
  try {
    objectKeys(payload, [
      "characterId",
      "action",
      "expectedRevision",
      "sheetRevision",
      "change",
    ]);
    batch = plan(
      access,
      sheet,
      book,
      player,
      change,
      commandId,
      hash,
      new Date(),
    );
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError(
      400,
      e instanceof Error ? e.message : "Invalid XP or training request.",
    );
  }
  try {
    await access.batch(batch);
  } catch (e) {
    if (e instanceof ApiError) throw e;
    if (!(await replay())) throw changed();
  }
  return { ok: true, ...(await read()) };
}
// The approver authorizes the specific level. The event records that the server,
// rather than a second DM command, applied it. No session token is synthesized.
export async function completeDueTraining(
  db: D1Database,
  runId: string,
  now: Date,
) {
  const { results } = await db
    .prepare(
      `SELECT c.id,c.player_id,k.source_id,e.actor_id FROM character_commitments k
 JOIN characters c ON c.id=k.character_id JOIN progress_events e ON e.character_id=c.id AND e.kind='approve' AND e.course_id=k.source_id
 WHERE k.kind='training' AND k.released_at IS NULL AND k.due_at<=? AND c.active=1
 ORDER BY k.due_at,k.character_id LIMIT 4`,
    )
    .bind(now.toISOString())
    .all<Row>();
  let failed = 0;
  for (const row of results) {
    try {
      const ctx = { db, target: { id: row.id, player_id: row.player_id } };
      const book = await snapshot(ctx, false, now);
      const sheet = await loadCharacterSheet(ctx);
      if (sheet.revision !== book.sheetRevision) throw changed();
      const change = { kind: "complete" as const, id: row.source_id };
      const hash = await digest(
        canonicalJSON({
          action: "progress.change",
          characterId: row.id,
          sheetRevision: sheet.revision,
          expectedRevision: book.revision,
          change,
        }),
      );
      await db.batch(
        plan(
          ctx,
          sheet,
          book,
          { id: row.actor_id, role: "scheduler" },
          change,
          "completion:" + row.source_id,
          hash,
          now,
          runId,
        ),
      );
    } catch {
      failed++;
    }
  }
  return failed;
}
