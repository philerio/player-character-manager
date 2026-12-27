import {
  applyFields,
  abilities,
  planClasses,
} from "../shared/characterSheet.ts";
import { afterGear, gearEvent, validateHoldings } from "../shared/gear.ts";
import { cargoWeight, wagonLimit } from "../shared/transport.ts";
import { afterSpell, changeSpell } from "../shared/magic.ts";
import { castingSheet, changeCondition } from "../shared/conditions.ts";
import { canonicalJSON } from "../shared/records.mjs";
import { calendarDay, startOfWorldDay } from "../shared/worldClock.ts";
import { schemaText } from "../worker/schemaText.ts";
import { diceExpression } from "../shared/encounters.ts";
import { diceText } from "../shared/adventureDice.ts";
import { advance, initialProgress } from "../shared/progression.ts";
import { coinValueInCopper, purseValueInCopper } from "../shared/coins.ts";
import { isDeepStrictEqual } from "node:util";
import { reviewRules } from "../shared/characterRules.ts";
import { createHash, randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import {
  chmodSync,
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const qi = (s) => '"' + s.replaceAll('"', '""') + '"';
const hash = (value) => createHash("sha256").update(value).digest("hex");
const appTable = (name) =>
  !name.startsWith("sqlite_") && !name.startsWith("_cf_");
function tables(db) {
  return db
    .prepare(
      "SELECT name,sql FROM sqlite_master WHERE type='table' AND sql IS NOT NULL ORDER BY name",
    )
    .all()
    .filter((r) => appTable(r.name));
}
function rows(db, table) {
  const columns = db.prepare(`PRAGMA table_info(${qi(table)})`).all();
  const keys = columns
    .filter((c) => c.pk)
    .sort((a, b) => a.pk - b.pk)
    .map((c) => qi(c.name));
  const statement = db.prepare(
    `SELECT * FROM ${qi(table)} ORDER BY ${keys.length ? keys.join(",") : "rowid"}`,
  );
  statement.setReadBigInts(true);
  return statement.iterate();
}
function summary(db) {
  const result = {};
  for (const table of tables(db)) {
    const digest = createHash("sha256");
    let count = 0;
    for (const row of rows(db, table.name)) {
      digest.update(
        JSON.stringify(row, (_, v) =>
          typeof v === "bigint" ? { $integer: v.toString() } : v,
        ) + "\n",
      );
      count++;
    }
    result[table.name] = { rows: count, sha256: digest.digest("hex") };
  }
  return result;
}
// Replay one account at a time independently of the SQL rollup triggers.
function verifyLedgers(db, names) {
  // A one-sided transfer can have internally consistent balances. Check the
  // counterpart and all four denominations independently of the rollups.
  for (const row of db
    .prepare(
      `SELECT a.operation_id,a.changes debit,b.changes credit,
      a.actor_id=b.actor_id AND a.request_hash=b.request_hash AND a.created_at=b.created_at AS same_event
   FROM account_events a LEFT JOIN account_events b
   ON b.account_id=a.counterparty_id AND b.operation_id=a.operation_id AND b.counterparty_id=a.account_id
   WHERE a.counterparty_id IS NOT NULL AND (b.account_id IS NULL OR a.account_id<b.account_id)`,
    )
    .iterate()) {
    const left = JSON.parse(row.debit).transactions;
    const right = row.credit && JSON.parse(row.credit).transactions;
    if (
      !row.same_event ||
      left?.length !== 1 ||
      right?.length !== 1 ||
      left[0].transferId !== right[0].transferId ||
      (left[0].transferId !== undefined &&
        left[0].transferId !== row.operation_id) ||
      ["pp", "gp", "sp", "cp"].some(
        (c) => left[0].coins[c] !== -right[0].coins[c],
      )
    )
      throw Error("Unbalanced transfer " + row.operation_id);
  }
  const events = db.prepare(
    "SELECT version,changes FROM account_events WHERE account_id=? ORDER BY version",
  );
  const entries = db.prepare(
    names.has("ledger_links")
      ? "SELECT l.*,m.version FROM ledger_entries l LEFT JOIN ledger_links m USING(account_id,seq) WHERE l.account_id=? ORDER BY l.seq"
      : "SELECT * FROM ledger_entries WHERE account_id=? ORDER BY seq",
  );
  const totals = db.prepare("SELECT * FROM account_totals WHERE account_id=?");
  const original = db.prepare(
    "SELECT entry,seq FROM ledger_entries WHERE account_id=? AND local_id=?",
  );
  for (const { id, kind } of db
    .prepare("SELECT id,kind FROM finance_accounts")
    .iterate()) {
    const fail = () => {
      throw Error("Ledger mismatch for account " + id);
    };
    const history = entries.iterate(id);
    let revision = 0,
      seq = 0,
      maxId = 0,
      schedules = [];
    const balance = { pp: 0, gp: 0, sp: 0, cp: 0 };
    for (const event of events.iterate(id)) {
      if (event.version !== revision++) fail();
      const change = JSON.parse(event.changes);
      schedules = change.recurringExpenses ?? schedules;
      for (const tx of (change.transactions ?? []).reverse()) {
        const row = history.next().value;
        if (
          !row ||
          row.seq !== ++seq ||
          (names.has("ledger_links") && row.version !== event.version) ||
          JSON.stringify(JSON.parse(row.entry)) !== JSON.stringify(tx)
        )
          fail();
        if (kind === "character") {
          maxId = Math.max(maxId, tx.id ?? 0);
          if (
            !Number.isSafeInteger(tx.id) ||
            row.local_id !== tx.id ||
            row.reverses !== (tx.reverses ?? null) ||
            row.external_id !==
              (tx.transactionId ?? (tx.id == null ? null : String(tx.id)))
          )
            fail();
          if (tx.reverses !== undefined) {
            const prior = original.get(id, tx.reverses);
            if (!prior || prior.seq >= seq) fail();
            const target = JSON.parse(prior.entry);
            if (
              target.reverses !== undefined ||
              Object.keys(balance).some((c) => tx.coins[c] !== -target.coins[c])
            )
              fail();
          }
        }
        for (const c of Object.keys(balance)) {
          balance[c] += tx.coins[c];
          if (
            !Number.isSafeInteger(tx.coins[c]) ||
            !Number.isSafeInteger(balance[c]) ||
            balance[c] < 0 ||
            row[c] !== balance[c]
          )
            fail();
        }
        if (
          !Number.isSafeInteger(
            balance.pp * 1000 + balance.gp * 200 + balance.sp * 10 + balance.cp,
          )
        )
          fail();
      }
    }
    const t = totals.get(id);
    if (!history.next().done) fail();
    if (!revision) {
      if (t) fail();
      continue;
    }
    if (
      !t ||
      t.revision !== revision ||
      t.entries !== seq ||
      t.max_id !== maxId ||
      JSON.stringify(JSON.parse(t.schedules)) !== JSON.stringify(schedules) ||
      Object.keys(balance).some((c) => balance[c] !== t[c])
    )
      fail();
  }
}
function verifyObligations(db, names) {
  const expense = db.prepare(
    "SELECT d.*,f.kind FROM account_events d JOIN finance_accounts f ON f.id=d.account_id WHERE d.operation_id=? AND d.counterparty_id IS NULL",
  );
  const events = db.prepare(
    "SELECT * FROM obligation_events WHERE obligation_id=? ORDER BY revision",
  );
  const receipt = db.prepare(
    `SELECT credit.changes, debit.actor_id, debit.command_id, debit.request_hash, debit.account_id,source.kind
      FROM account_events credit JOIN account_events debit
        ON debit.operation_id=credit.operation_id AND debit.account_id=credit.counterparty_id
      JOIN finance_accounts source ON source.id=debit.account_id
      WHERE credit.operation_id=? AND credit.account_id=?`,
  );
  const units = ["pp", "gp", "sp", "cp"];
  const validAmount = (amount) =>
    units.every((c) => Number.isSafeInteger(amount[c]) && amount[c] >= 0) &&
    units.some((c) => amount[c] > 0) &&
    Number.isSafeInteger(
      amount.pp * 1000 + amount.gp * 200 + amount.sp * 10 + amount.cp,
    );
  // A truncated history can leave both sides of a settlement intact.
  if (
    db
      .prepare(
        `SELECT 1 FROM account_events a LEFT JOIN obligation_events e ON e.transfer_id=a.operation_id
    WHERE a.account_id='training:expense' OR ((a.command_id GLOB 'transfer:obligation:*' OR a.command_id GLOB 'expense:training:*' OR a.command_id GLOB 'expense:ruling:*') AND coalesce(json_extract(a.changes,'$.transactions[0].category'),'payment')='payment'
    AND e.transfer_id IS NULL) LIMIT 1`,
      )
      .get()
  )
    throw Error("Obligation mismatch: missing payment decision.");
  for (const row of db.prepare("SELECT * FROM obligations").iterate()) {
    const fail = () => {
      throw Error("Obligation mismatch for " + row.id);
    };
    const remaining = JSON.parse(row.requested);
    if (!validAmount(remaining)) fail();
    let revision = 0;
    let previous;
    for (const e of events.iterate(row.id)) {
      if (
        e.revision !== revision++ ||
        (e.revision === 0) !== (e.kind === "request")
      )
        fail();
      const allowed = !previous
        ? ["request"]
        : previous.status === "pending"
          ? ["approve", "reject", "cancel"]
          : previous.status !== "open"
            ? []
            : previous.scheduled_for
              ? ["release", "unschedule", "scheduled"]
              : ["release", "schedule", "pay"];
      if (!allowed.includes(e.kind)) fail();
      if (
        e.kind === "scheduled" &&
        (previous.actor_id !== e.actor_id ||
          previous.scheduled_for > e.created_at.slice(0, 10))
      )
        fail();
      const recorded = JSON.parse(e.remaining);
      if (e.transfer_id) {
        const removed = row.creditor === "training:expense";
        const credit = removed
          ? expense.get(e.transfer_id)
          : receipt.get(e.transfer_id, row.creditor);
        if (
          !credit ||
          credit.actor_id !== e.actor_id ||
          credit.request_hash !== e.request_hash ||
          credit.command_id !==
            (removed
              ? names.has("ruling_events") &&
                db
                  .prepare("SELECT 1 FROM ruling_events WHERE bill_id=?")
                  .get(row.id)
                ? "expense:ruling:"
                : "expense:training:"
              : "transfer:obligation:") +
              e.command_id ||
          (credit.account_id !== row.debtor &&
            (credit.kind !== "territory" || e.kind === "scheduled"))
        )
          fail();
        const tx = JSON.parse(credit.changes).transactions[0];
        const paid = JSON.parse(e.paid);
        if (
          !validAmount(paid) ||
          (removed
            ? !tx.gameAction ||
              tx.category !== "payment" ||
              tx.transactionId !== e.transfer_id ||
              JSON.parse(credit.changes).transactions.length !== 1
            : tx.transferId !== e.transfer_id) ||
          // Before 02.6, the transfer ID and command linked each installment
          // to its decision, but entries did not yet carry a category.
          (tx.category !== undefined && tx.category !== "payment") ||
          (e.kind === "scheduled" &&
            units.some((c) => paid[c] !== remaining[c]))
        )
          fail();
        for (const c of units) {
          if (paid[c] !== (removed ? -1 : 1) * tx.coins[c] || paid[c] < 0)
            fail();
          remaining[c] -= paid[c];
        }
      }
      if (
        units.some(
          (c) =>
            !Number.isSafeInteger(remaining[c]) ||
            remaining[c] < 0 ||
            recorded[c] !== remaining[c],
        )
      )
        fail();
      const status =
        {
          request: "pending",
          cancel: "cancelled",
          reject: "rejected",
          release: "released",
        }[e.kind] ??
        (units.every((c) => remaining[c] === 0) ? "settled" : "open");
      if (e.status !== status) fail();
      previous = e;
    }
    if (!revision) fail();
  }
}
// Replay the historical class rules instead of trusting a stored XP balance.
function verifyProgress(db, names) {
  const fail = () => {
    throw Error("Invalid progression, training or linked bill history.");
  };
  const verified = new Set();
  if (!names.has("progress_events")) {
    if (
      names.has("command_receipts") &&
      db
        .prepare(
          "SELECT 1 FROM command_receipts WHERE action='progress.change' LIMIT 1",
        )
        .get()
    )
      fail();
    return verified;
  }
  const classes = db.prepare(
    "SELECT slot,label,level,kind,xp FROM character_classes WHERE character_id=? AND revision=? ORDER BY slot",
  );
  const snapshot = db.prepare(
    "SELECT * FROM character_sheets WHERE character_id=? AND revision=?",
  );
  const bill = db.prepare(
    "SELECT o.*,a.entity_id FROM obligations o JOIN finance_accounts a ON a.id=o.debtor WHERE o.id=?",
  );
  const commitment = db.prepare(
    "SELECT * FROM character_commitments WHERE character_id=? AND source_id=? AND kind='training'",
  );
  const release = db.prepare(
    "SELECT * FROM obligation_events WHERE command_id=? AND actor_id=?",
  );
  const approval = db.prepare(
    "SELECT * FROM progress_events WHERE character_id=? AND bill_id=?",
  );
  let current, revision, state, saved;
  for (const e of db
    .prepare(
      `SELECT e.*,r.payload_hash,r.response FROM progress_events e LEFT JOIN command_receipts r ON r.action='progress.change' AND r.character_id=e.character_id AND r.actor_id=e.actor_id AND r.mutation_id=e.command_id ORDER BY e.character_id,e.revision`,
    )
    .iterate()) {
    const id = e.character_id;
    if (id !== current) {
      current = id;
      revision = 0;
      state = initialProgress();
      saved = 0;
    }
    if (!e.response || e.revision !== ++revision || e.sheet_revision < saved)
      fail();
    const response = JSON.parse(e.response),
      op = JSON.parse(e.operation);
    const hash =
      createHash("sha256")
        .update(
          canonicalJSON({
            action: "progress.change",
            characterId: id,
            sheetRevision: e.sheet_revision,
            expectedRevision: revision - 1,
            change: op,
          }),
        )
        .digest("base64url") + "=";
    if (
      e.payload_hash !== hash ||
      !response.ok ||
      response.characterId !== id ||
      response.revision !== e.saved_revision ||
      response.eventId !== e.event_id ||
      response.progressRevision !== revision
    )
      fail();
    const before = snapshot.get(id, e.sheet_revision);
    const sheet = {
      name: before.name,
      classes: classes.all(id, e.sheet_revision),
      fields: JSON.parse(before.fields),
      exceptions: JSON.parse(before.rule_exceptions),
    };
    const result = advance(
      sheet,
      state,
      op,
      { id: e.actor_id, role: e.actor_role },
      e.event_id,
    );
    state = result.state;
    saved = e.saved_revision;
    if (
      !isDeepStrictEqual(state, JSON.parse(e.state)) ||
      saved !== e.sheet_revision + Number(result.changed) ||
      e.course_id !== (result.course?.id ?? null) ||
      e.notice !== Number(result.notice)
    )
      fail();
    if (result.changed) {
      const after = snapshot.get(id, saved);
      if (
        after.source !== "sheet.update" ||
        after.actor_id !== e.actor_id ||
        after.command_id !== e.command_id ||
        after.actor_role !==
          (e.actor_role === "scheduler" ? "dm" : e.actor_role) ||
        after.fields !== before.fields ||
        JSON.stringify(result.classes) !==
          JSON.stringify(classes.all(id, saved)) ||
        !isDeepStrictEqual(result.exceptions, JSON.parse(after.rule_exceptions))
      )
        fail();
      verified.add(e.event_id);
    }
    if (["approve", "complete", "cancel"].includes(e.kind)) {
      const k = commitment.get(id, e.course_id);
      if (!k || !k.due_at) fail();
      if (e.kind === "approve") {
        if (k.started_at !== e.created_at || !!op.fee !== !!e.bill_id) fail();
        if (op.fee) {
          const terms = bill.get(e.bill_id);
          if (
            terms.entity_id !== id ||
            terms.creditor !== op.payee ||
            e.bill_id !== e.event_id ||
            !isDeepStrictEqual(JSON.parse(terms.requested), {
              pp: 0,
              gp: op.fee,
              sp: 0,
              cp: 0,
            })
          )
            fail();
          for (const [i, kind] of ["request", "approve"].entries()) {
            const evt = release.get(
              "training:" + e.event_id + ":" + kind,
              e.actor_id,
            );
            if (
              !evt ||
              evt.obligation_id !== e.bill_id ||
              evt.kind !== kind ||
              evt.revision !== i ||
              evt.request_hash !== hash
            )
              fail();
          }
        }
      } else if (
        k.released_at !== e.created_at ||
        (e.kind === "complete") !== e.created_at >= k.due_at
      )
        fail();
    }
    if (e.kind === "waive") {
      const evt = release.get(
        "training:" + e.event_id + ":release",
        e.actor_id,
      );
      if (
        !approval.get(id, op.id) ||
        !evt ||
        evt.obligation_id !== op.id ||
        evt.kind !== "release" ||
        evt.revision !== op.billRevision + 1 ||
        evt.request_hash !== hash
      )
        fail();
    }
  }
  if (
    db
      .prepare(
        `SELECT 1 FROM command_receipts r WHERE action='progress.change' AND NOT EXISTS(SELECT 1 FROM progress_events e WHERE r.actor_id=e.actor_id AND r.mutation_id=e.command_id)
 UNION ALL SELECT 1 FROM progress_events e JOIN character_commitments k ON k.character_id=e.character_id AND k.source_id=e.course_id AND k.kind='training'
 WHERE e.kind='approve' AND (k.released_at IS NOT NULL)<>EXISTS(SELECT 1 FROM progress_events f WHERE f.course_id=e.course_id AND f.kind IN ('cancel','complete'))
 UNION ALL SELECT 1 FROM obligation_events o JOIN progress_events e ON e.bill_id=o.obligation_id WHERE o.kind='release' AND NOT EXISTS(SELECT 1 FROM progress_events w WHERE w.kind='waive' AND json_extract(w.operation,'$.id')=o.obligation_id AND w.actor_id=o.actor_id) LIMIT 1`,
      )
      .get()
  )
    fail();
  return verified;
}
function verifySheetReviews(db) {
  const fail = () => {
    throw Error("Invalid sheet review or activity history.");
  };
  const rows =
    db.prepare(`SELECT d.*,s.decision,s.source,s.actor_role,r.response,r.payload_hash FROM sheet_review_details d JOIN character_sheets s USING(character_id,revision)
 LEFT JOIN command_receipts r ON r.actor_id=s.actor_id AND r.mutation_id=s.command_id ORDER BY d.character_id,d.revision`);
  const cursor = db.prepare(
    "SELECT character_id FROM sheet_activity WHERE id=?",
  );
  let last,
    through = 0;
  for (const row of rows.iterate()) {
    if (last !== row.character_id) {
      last = row.character_id;
      through = 0;
    }
    if (
      row.source !== "sheet.review" ||
      row.actor_role !== "dm" ||
      !row.response ||
      JSON.parse(row.response).through !== row.through_id ||
      row.through_id < through ||
      (row.through_id && cursor.get(row.through_id)?.character_id !== last)
    )
      fail();
    through = row.through_id;
    const payload = {
      action: "sheet.review",
      characterId: last,
      decision: row.decision,
      expectedRevision: row.revision - 1,
      details: {
        through,
        feedback: row.feedback,
        privateNote: row.private_note,
      },
    };
    if (
      createHash("sha256").update(canonicalJSON(payload)).digest("hex") !==
      row.payload_hash
    )
      fail();
  }
  if (
    db
      .prepare(
        `SELECT 1 FROM command_receipts r WHERE r.action='sheet.review' AND json_type(r.response,'$.through') IS NOT NULL
 AND NOT EXISTS(SELECT 1 FROM sheet_review_details d WHERE d.character_id=r.character_id AND d.revision=json_extract(r.response,'$.revision')) LIMIT 1`,
      )
      .get()
  )
    fail();
  for (const [area, table] of Object.entries({
    sheet: "character_sheets",
    magic: "magic_events",
    gear: "gear_events",
    conditions: "condition_events",
    progress: "progress_events",
  })) {
    if (
      db
        .prepare(
          `SELECT 1 FROM sheet_activity a LEFT JOIN ${table} t ON t.character_id=a.character_id AND t.revision=a.revision
    WHERE a.area=? AND (t.revision IS NULL ${area === "gear" ? "" : " OR t.actor_role IS NOT a.actor_role"} ${area === "sheet" ? " OR t.source IN ('legacy','sheet.review')" : ""}) LIMIT 1`,
        )
        .get(area)
    )
      fail();
  }
  if (
    db
      .prepare(
        `SELECT 1 FROM sheet_bot_checks b JOIN sheet_activity a ON a.id=b.activity_id JOIN sheet_activity t ON t.id=b.through_id
 LEFT JOIN character_sheets s ON s.character_id=a.character_id AND s.revision=b.sheet_revision
 WHERE t.character_id<>a.character_id OR a.actor_role<>'player' OR a.id>t.id OR s.revision IS NULL LIMIT 1`,
      )
      .get()
  )
    fail();
}
function verifySheets(db, progress) {
  const fail = () => {
    throw Error(
      "Character sheet history does not match the roster, class progressions or saved receipts.",
    );
  };
  const history = db.prepare(
    "SELECT * FROM character_sheets WHERE character_id=? ORDER BY revision",
  );
  const careers = db.prepare(
    "SELECT slot,label,level,kind,xp FROM character_classes WHERE character_id=? AND revision=? ORDER BY slot",
  );
  const receipt = db.prepare(
    "SELECT * FROM command_receipts WHERE actor_id=? AND mutation_id=?",
  );
  for (const row of db.prepare("SELECT * FROM characters").iterate()) {
    const versions = history.all(row.id);
    if (!versions.length) fail();
    let previous, classes;
    for (const [i, s] of versions.entries()) {
      if (
        s.revision !== i + 1 ||
        s.rules_version !== 1 ||
        (i === 0) !== ["legacy", "character.register"].includes(s.source)
      )
        fail();
      const fields = JSON.parse(s.fields);
      if (JSON.stringify(applyFields({}, fields)) !== s.fields) fail();
      const next = careers.all(row.id, s.revision);
      let exception;
      if (
        !next.length ||
        next.some(
          (c, j) =>
            c.slot !== j + 1 ||
            (next.length > 1
              ? c.kind === "legacy" || c.kind !== next[0].kind
              : c.kind === "simultaneous"),
        )
      )
        fail();
      if (
        s.source === "character.register" &&
        (row.creation_player_id !== s.actor_id ||
          row.creation_mutation_id !== s.command_id ||
          !row.creation_payload_hash ||
          abilities.some((k) => fields[k] === undefined))
      )
        fail();
      if (i > 0) {
        if (
          s.source !== "character.update" &&
          (s.name !== previous.name ||
            (s.source !== "sheet.update" &&
              JSON.stringify(next) !== JSON.stringify(classes)))
        )
          fail();
        if (s.source !== "sheet.update" && s.fields !== previous.fields) fail();
        if (s.source === "sheet.update" || s.source === "sheet.review") {
          const saved = receipt.get(s.actor_id, s.command_id);
          if (saved?.action === "progress.change") {
            const response = JSON.parse(saved.response);
            if (
              s.source !== "sheet.update" ||
              response.characterId !== row.id ||
              response.revision !== s.revision ||
              !progress.delete(response.eventId)
            )
              fail();
            previous = s;
            classes = next;
            continue;
          }
          if (
            !saved ||
            saved.action !== s.source ||
            saved.character_id !== row.id
          )
            fail();
          const response = JSON.parse(saved.response);
          if (s.source === "sheet.update") {
            exception = response.exception;
            if (
              exception !== undefined &&
              (s.actor_role !== "dm" ||
                response.careers !== undefined ||
                Object.keys(response.changes).length)
            )
              fail();
            const expected =
              response.careers === undefined
                ? classes
                : planClasses(response.careers, classes);
            if (JSON.stringify(next) !== JSON.stringify(expected)) fail();
          }
          if (
            response.ok !== true ||
            response.characterId !== row.id ||
            response.revision !== s.revision
          )
            fail();
          if (
            s.source === "sheet.review"
              ? response.decision !== s.decision
              : JSON.stringify(
                  applyFields(JSON.parse(previous.fields), response.changes),
                ) !== s.fields
          )
            fail();
        }
      }
      if (
        s.rule_exceptions !== undefined &&
        JSON.stringify(
          reviewRules(
            fields,
            next,
            JSON.parse(previous?.rule_exceptions ?? "[]"),
            exception,
          ),
        ) !== s.rule_exceptions
      )
        fail();
      previous = s;
      classes = next;
    }
    const identity = JSON.parse(row.data);
    if (
      previous.name !== (identity.name ?? "") ||
      classes.map((c) => c.label).join(" / ") !== (identity.class ?? "")
    )
      fail();
    if (classes[0].level !== null && classes[0].level !== identity.level)
      fail();
    if (
      classes.length > 1 &&
      JSON.stringify(classes.map((c) => c.level)) !==
        JSON.stringify(identity.classLevels)
    )
      fail();
  }
  if (
    db
      .prepare(
        `SELECT 1 FROM command_receipts r WHERE r.action IN ('sheet.update','sheet.review') AND NOT EXISTS
   (SELECT 1 FROM character_sheets s WHERE s.actor_id=r.actor_id AND s.command_id=r.mutation_id AND s.character_id=r.character_id AND s.source=r.action) LIMIT 1`,
      )
      .get()
  )
    fail();
}
// Gear history is authoritative. Check links against the actual historical
// payment, not current catalog prices or the item's remaining quantity.
function verifyGear(db) {
  const wagons = !!db
    .prepare("SELECT 1 FROM sqlite_master WHERE name='geo_transport_wagons'")
    .get();
  const cargo = wagons
    ? db.prepare(
        "SELECT details,operation FROM geo_transport_history WHERE actor=? AND character_id=? AND command_id=? AND operation IN ('load','unload')",
      )
    : null;
  const fail = () => {
    throw Error("Invalid gear history or purchase receipt.");
  };
  const payment =
    db.prepare(`SELECT l.entry FROM finance_accounts a JOIN ledger_entries l ON l.account_id=a.id
 JOIN account_events p ON p.account_id=a.id AND p.actor_id=? AND p.command_id=?
 WHERE a.kind='character' AND a.slot='primary' AND a.entity_id=? AND l.local_id=?
 AND EXISTS(SELECT 1 FROM json_each(p.changes,'$.transactions') t WHERE json_extract(t.value,'$.transactionId')=l.external_id)`);
  const receipt = db.prepare(
    "SELECT action,response FROM command_receipts WHERE actor_id=? AND mutation_id=? AND character_id=? AND action IN ('gear.change','world.sell','world.transport.change')",
  );
  let book;
  for (const row of db
    .prepare("SELECT * FROM gear_events ORDER BY character_id,revision")
    .iterate()) {
    const {
      character_id: characterId,
      item_id: id,
      kind,
      revision,
      entry_id: entry,
    } = row;
    if (book?.characterId !== characterId)
      book = {
        characterId,
        revision: 0,
        items: [],
        carried: null,
        purse: Number.MAX_SAFE_INTEGER,
      };
    if (revision !== book.revision + 1) fail();
    const state = JSON.parse(row.state);
    const event = { id, kind, state };
    const move = cargo?.get(row.actor_id, characterId, row.command_id);
    if (move) {
      const { events, revision: start, moved } = JSON.parse(move.details);
      if (!events || !isDeepStrictEqual(events[revision - start - 1], event))
        fail();
      const old = book.items.find((i) => i.id === id);
      if (move.operation === "load") {
        if (!old || !["remove", "edit"].includes(kind)) fail();
        if (kind === "remove" && !moved.some((i) => isDeepStrictEqual(i, old)))
          fail();
        if (
          kind === "edit" &&
          (!isDeepStrictEqual(
            { ...old, quantity: old.quantity - moved[0].quantity },
            state,
          ) ||
            !isDeepStrictEqual(
              { ...old, id: moved[0].id, quantity: moved[0].quantity },
              moved[0],
            ))
        )
          fail();
      } else if (
        old ||
        kind !== "add" ||
        !moved.some((i) => isDeepStrictEqual(i, state))
      )
        fail();
      book = afterGear(book, event);
      continue;
    }
    if (kind === "purchase") {
      const p = state?.purchase;
      if (!p || p.entry !== entry || book.items.some((i) => i.id === id))
        fail();
      const saved = payment.get(
        row.actor_id,
        row.command_id,
        characterId,
        entry,
      );
      if (!saved) fail();
      const tx = JSON.parse(saved.entry);
      if (
        tx.transactionId !== id ||
        tx.gameAction !== true ||
        tx.category !== "purchase" ||
        tx.catalogId !== state.catalogId ||
        tx.quantity !== p.quantity ||
        -purseValueInCopper(tx.coins) !== p.price * coinValueInCopper[p.coin]
      )
        fail();
    } else {
      const saved = receipt.get(row.actor_id, row.command_id, characterId);
      if (!saved) fail();
      const r = JSON.parse(saved.response);
      if (saved.action === "world.transport.change") {
        if (
          !Array.isArray(r.events) ||
          !Number.isInteger(r.start) ||
          !isDeepStrictEqual(r.events[revision - r.start - 1], event)
        )
          fail();
        book = afterGear(book, event);
        continue;
      }
      if (
        r.itemId !== id ||
        r.revision !== revision ||
        r.characterId !== characterId
      )
        fail();
      const old = book.items.find((i) => i.id === id);
      if (saved.action === "world.sell") {
        const paid = payment.get(
          row.actor_id,
          "resale:" + row.command_id,
          characterId,
          r.entry,
        );
        if (
          !paid ||
          !old ||
          kind !== "use" ||
          !Number.isSafeInteger(r.percent) ||
          r.percent < 1 ||
          r.percent > 100 ||
          r.quantity !== old.quantity - (state?.quantity ?? 0) ||
          r.name !== old.name
        )
          fail();
        const tx = JSON.parse(paid.entry);
        if (
          tx.transactionId !== r.transactionId ||
          tx.gameAction !== true ||
          tx.kind !== "income" ||
          !isDeepStrictEqual(tx.coins, r.proceeds) ||
          purseValueInCopper(tx.coins) <= 0
        )
          fail();
      }
      const item = { ...state };
      delete item.id;
      delete item.purchase;
      const change =
        kind === "coins"
          ? { kind, carried: state }
          : kind === "remove"
            ? { kind, id }
            : kind === "use"
              ? { kind, id, quantity: old?.quantity - (state?.quantity ?? 0) }
              : kind === "add"
                ? { kind, item }
                : { kind, id, item };
      if (
        (old && kind === "add") ||
        !isDeepStrictEqual(gearEvent(book, change, id), event)
      )
        fail();
    }
    book = afterGear(book, event);
  }
  if (
    db
      .prepare(
        `SELECT 1 FROM ledger_entries l JOIN finance_accounts a ON a.id=l.account_id
 LEFT JOIN gear_events e ON e.character_id=a.entity_id AND e.entry_id=l.local_id
 WHERE json_extract(l.entry,'$.catalogId') IS NOT NULL AND e.item_id IS NULL
 ${wagons ? "AND NOT (json_extract(l.entry,'$.catalogId')='wagon' AND EXISTS(SELECT 1 FROM geo_transport_wagons w WHERE w.id=l.external_id AND w.owner=a.entity_id))" : ""} LIMIT 1`,
      )
      .get() ||
    db
      .prepare(
        `SELECT 1 FROM command_receipts r LEFT JOIN gear_events e ON e.character_id=r.character_id AND e.actor_id=r.actor_id AND e.command_id=r.mutation_id
 WHERE r.action IN ('gear.change','world.sell') AND e.item_id IS NULL LIMIT 1`,
      )
      .get()
  )
    fail();
}
function verifyConditions(db) {
  const fail = () => {
    throw Error("Invalid condition history or receipt.");
  };
  const history =
    db.prepare(`SELECT e.*,r.response,r.payload_hash,r.created_at FROM condition_events e
 LEFT JOIN command_receipts r ON r.action='conditions.change' AND r.actor_id=e.actor_id AND r.mutation_id=e.command_id AND r.character_id=e.character_id ORDER BY e.character_id,e.revision`);
  let last, revision, saved, entries;
  for (const e of history.iterate()) {
    const {
      character_id: characterId,
      sheet_revision: sheetRevision,
      condition_id: id,
    } = e;
    if (characterId !== last) {
      last = characterId;
      revision = 0;
      saved = 0;
      entries = new Map();
    }
    if (
      !e.response ||
      e.revision !== revision + 1 ||
      sheetRevision < saved ||
      Date.parse(e.created_at) !== e.recorded_at
    )
      fail();
    const receipt = JSON.parse(e.response),
      change = JSON.parse(e.operation);
    const hash =
      createHash("sha256")
        .update(
          canonicalJSON({
            action: "conditions.change",
            characterId,
            sheetRevision,
            expectedRevision: revision,
            change,
          }),
        )
        .digest("base64url") + "=";
    if (
      hash !== e.payload_hash ||
      !receipt.ok ||
      receipt.characterId !== characterId ||
      receipt.sheetRevision !== sheetRevision ||
      receipt.conditionId !== id ||
      receipt.revision !== e.revision ||
      receipt.role !== e.actor_role ||
      (change.kind === "add" ? entries.has(id) : change.id !== id)
    )
      fail();
    const result = changeCondition(
      [...entries.values()],
      change,
      e.actor_role,
      id,
      e.recorded_at,
    );
    if (!isDeepStrictEqual(result, JSON.parse(e.state))) fail();
    entries.set(id, result);
    revision++;
    saved = sheetRevision;
  }
  if (
    db
      .prepare(
        `SELECT 1 FROM command_receipts r LEFT JOIN condition_events e ON e.actor_id=r.actor_id AND e.command_id=r.mutation_id AND e.character_id=r.character_id WHERE r.action='conditions.change' AND e.command_id IS NULL LIMIT 1`,
      )
      .get()
  )
    fail();
  // Query the old interval, including effects that were subsequently ended.
  const at =
    db.prepare(`SELECT state FROM condition_events e WHERE character_id=? AND revision<=? AND kind='add' AND NOT EXISTS(
 SELECT 1 FROM condition_events f WHERE f.character_id=e.character_id AND f.condition_id=e.condition_id AND f.kind='end' AND f.revision<=?)`);
  const limit = db.prepare(
    "SELECT max(revision) n FROM condition_events WHERE character_id=?",
  );
  return (sheet, id, revision, now) => {
    if (revision > (limit.get(id).n ?? 0) || !Number.isSafeInteger(now)) fail();
    return castingSheet(
      sheet,
      at.all(id, revision, revision).map((r) => JSON.parse(r.state)),
      now,
    );
  };
}
// Replay each action against its historical class and Wisdom snapshot.
// A later level loss can leave a valid preparation over current capacity.
function verifyMagic(db, conditions) {
  const fail = () => {
    throw Error("Invalid spell history or missing magic receipt.");
  };
  const classes = db.prepare(
    "SELECT slot,label,level,kind,xp FROM character_classes WHERE character_id=? AND revision=? ORDER BY slot",
  );
  const history =
    db.prepare(`SELECT m.*,s.fields,s.rule_exceptions,r.response,r.payload_hash
 FROM magic_events m JOIN character_sheets s ON s.character_id=m.character_id AND s.revision=m.sheet_revision
 LEFT JOIN command_receipts r ON r.character_id=m.character_id AND r.actor_id=m.actor_id AND r.mutation_id=m.command_id AND r.action='magic.change'
 ORDER BY m.character_id,m.revision`);
  let book, sheet;
  for (const row of history.iterate()) {
    const {
      character_id: characterId,
      revision,
      sheet_revision: sheetRevision,
      spell_id: id,
    } = row;
    if (book?.characterId !== characterId)
      book = { characterId, revision: 0, sheetRevision: 0, entries: [] };
    if (
      !row.response ||
      revision !== book.revision + 1 ||
      sheetRevision < book.sheetRevision
    )
      fail();
    if (book.sheetRevision !== sheetRevision) {
      sheet = {
        fields: JSON.parse(row.fields),
        classes: classes.all(characterId, sheetRevision),
        exceptions: JSON.parse(row.rule_exceptions),
      };
      book.sheetRevision = sheetRevision;
    }
    const change = JSON.parse(row.operation),
      receipt = JSON.parse(row.response);
    const hash =
      createHash("sha256")
        .update(
          canonicalJSON({
            action: "magic.change",
            characterId,
            sheetRevision,
            expectedRevision: book.revision,
            change,
          }),
        )
        .digest("base64url") + "=";
    if (
      row.payload_hash !== hash ||
      !receipt.ok ||
      receipt.characterId !== characterId ||
      receipt.spellId !== id ||
      receipt.revision !== revision ||
      receipt.sheetRevision !== sheetRevision ||
      (change.kind === "add"
        ? book.entries.some((s) => s.id === id)
        : change.id !== id)
    )
      fail();
    if (
      (receipt.conditionRevision ?? 0) !== (row.condition_revision ?? 0) ||
      (receipt.evaluatedAt ?? null) !== (row.evaluated_at ?? null) ||
      (row.condition_revision && !row.evaluated_at) ||
      (row.evaluated_at && !conditions)
    )
      fail();
    const state = changeSpell(
      row.condition_revision
        ? conditions(
            sheet,
            characterId,
            row.condition_revision,
            row.evaluated_at,
          )
        : sheet,
      book.entries,
      change,
      id,
      row.actor_role === "dm",
    );
    if (!isDeepStrictEqual(state, JSON.parse(row.state))) fail();
    book = afterSpell(book, id, state);
  }
  if (
    db
      .prepare(
        `SELECT 1 FROM command_receipts r LEFT JOIN magic_events m ON m.character_id=r.character_id AND m.actor_id=r.actor_id AND m.command_id=r.mutation_id
 WHERE r.action='magic.change' AND m.spell_id IS NULL LIMIT 1`,
      )
      .get()
  )
    fail();
}
// Rebuild the immutable send receipts independently. Later renames, retirement
// and role changes must not invalidate a legitimate historical message.
function requireDefinitions(db, area, names, prior = {}) {
  const manifest = JSON.parse(
    readFileSync(join(root, "worker/schemaManifest.json"), "utf8"),
  );
  const definition = db.prepare(
    "SELECT type,sql FROM sqlite_master WHERE name=?",
  );
  for (const name of names) {
    const row = definition.get(name);
    if (
      !row ||
      createHash("sha256").update(schemaText(row.sql)).digest("base64url") +
        "=" !==
        (prior[row.type + ":" + name] ??
          manifest.objects[row.type + ":" + name])
    )
      throw Error("Incomplete " + area + " schema. Check " + name + ".");
  }
}
function verifyTabletop(db, adventureEndings) {
  const calendar = JSON.parse(
    db.prepare("SELECT value FROM settings WHERE key='world.calendar'").get()
      ?.value ?? "null",
  );
  if (!calendar || calendar.zone !== "America/New_York")
    throw Error("Missing tabletop calendar.");
  const dates = new Map();
  for (const { available, release_label, release_ms } of db
    .prepare(
      "SELECT DISTINCT available,release_label,release_ms FROM geo_tabletop" +
        (adventureEndings
          ? " UNION SELECT json_extract(data,'$.date'),json_extract(data,'$.label'),release_ms FROM adventure_endings"
          : ""),
    )
    .iterate()) {
    const day = calendarDay(calendar, available);
    if (!day || day.label !== release_label)
      throw Error("Inconsistent tabletop release date.");
    if (!dates.has(available))
      dates.set(available, startOfWorldDay(calendar, day.index));
    if (release_ms !== dates.get(available))
      throw Error("Inconsistent tabletop release time.");
  }
  if (
    db
      .prepare(
        `SELECT 1 WHERE EXISTS (
    SELECT 1 FROM geo_tabletop t JOIN geo_movements m ON m.character_id=t.character_id AND m.version=t.visit
    JOIN command_receipts r ON r.actor_id=t.actor_id AND r.mutation_id=t.command_id
    WHERE m.operation='depart' OR r.action<>'world.tabletop' OR (t.revision>1 AND NOT EXISTS (
      SELECT 1 FROM geo_tabletop prior WHERE prior.character_id=t.character_id AND prior.visit=t.visit AND prior.revision=t.revision-1)))
    OR EXISTS (SELECT 1 FROM command_receipts r LEFT JOIN geo_tabletop t ON t.actor_id=r.actor_id AND t.command_id=r.mutation_id
      WHERE r.action='world.tabletop' GROUP BY r.actor_id,r.mutation_id
      HAVING count(t.character_id) IS NOT json_extract(r.response,'$.count') OR max(t.character_id=r.character_id) IS NOT 1)`,
      )
      .get()
  )
    throw Error("Inconsistent tabletop placement history.");
}
function verifyTransport(db) {
  const fail = () => {
    throw Error("Inconsistent wagon cargo, purchase or journey history.");
  };
  const events = db.prepare(
    "SELECT * FROM geo_transport_history WHERE wagon=? ORDER BY seq",
  );
  const ge = db.prepare(
    "SELECT count(*) n FROM gear_events WHERE actor_id=? AND command_id=? AND character_id=?",
  );
  const posting = db.prepare(
    "SELECT changes FROM account_events WHERE account_id=? AND operation_id=?",
  );
  for (const row of db
    .prepare(
      `SELECT w.*,coalesce(t.pp+t.gp+t.sp+t.cp,0) coins FROM geo_transport_wagons w LEFT JOIN account_totals t ON t.account_id=w.id`,
    )
    .iterate()) {
    if (
      !db
        .prepare(
          `SELECT 1 FROM finance_accounts a JOIN ledger_entries l ON l.account_id=a.id
   JOIN finance_accounts e ON e.id=l.external_id AND e.kind='escrow' AND e.slot='cargo' AND e.entity_id=e.id
   WHERE a.kind='character' AND a.slot='primary' AND a.entity_id=? AND l.external_id=? AND json_extract(l.entry,'$.catalogId')='wagon'`,
        )
        .get(row.owner, row.id)
    )
      fail();
    let items = [],
      visit;
    for (const h of events.iterate(row.id)) {
      const d = JSON.parse(h.details);
      if (h.operation === "purchase") visit = d.visit;
      if (h.operation === "depart") visit = d.departure;
      if (h.operation === "feed") {
        if (
          h.character_id !== row.owner ||
          !Array.isArray(d.used) ||
          !d.used.length
        )
          fail();
        for (const u of d.used) {
          const src = items.find((i) => i.id === u.id);
          if (
            src?.catalogId !== "e136" ||
            !Number.isSafeInteger(u.quantity) ||
            u.quantity < 1 ||
            u.quantity > src.quantity
          )
            fail();
          src.quantity -= u.quantity;
        }
        items = items.filter((i) => i.quantity);
        validateHoldings(items);
      }
      if (!["load", "unload"].includes(h.operation)) continue;
      if (
        !db
          .prepare(
            "SELECT 1 FROM command_receipts WHERE actor_id=? AND mutation_id=? AND action='world.transport.change' AND character_id=?",
          )
          .get(h.actor, h.command_id, h.character_id)
      )
        fail();
      if (d.transferId) {
        const p = posting.get(row.id, d.transferId);
        if (!p) fail();
        const coins = JSON.parse(p.changes).transactions[0].coins;
        for (const c of ["pp", "gp", "sp", "cp"])
          if (coins[c] !== d.coins[c] * (h.operation === "load" ? 1 : -1))
            fail();
      } else {
        if (
          !d.events?.length ||
          ge.get(h.actor, h.command_id, h.character_id).n !== d.events.length
        )
          fail();
        if (h.operation === "load") items.push(...d.moved);
        else if (d.source === d.moved[0].id) {
          for (const item of d.moved)
            if (!items.some((i) => isDeepStrictEqual(i, item))) fail();
          items = items.filter((i) => !d.moved.some((m) => m.id === i.id));
        } else {
          const src = items.find((i) => i.id === d.source),
            piece = d.moved[0];
          if (
            !src ||
            !isDeepStrictEqual(
              { ...src, id: piece.id, quantity: piece.quantity },
              piece,
            )
          )
            fail();
          src.quantity -= piece.quantity;
        }
        validateHoldings(items);
      }
    }
    const weight = cargoWeight(items);
    if (
      !isDeepStrictEqual(items, JSON.parse(row.items)) ||
      weight === null ||
      weight + row.coins > wagonLimit
    )
      fail();
    const journey = db
      .prepare(
        "SELECT closed_by FROM geo_journeys WHERE character_id=? AND departure=?",
      )
      .get(row.owner, visit);
    if (row.visit !== (journey?.closed_by ?? visit)) fail();
  }
}
function verifyGeography(db, names) {
  const resume =
    (names.has("d1_migrations") &&
      db
        .prepare(
          "SELECT 1 FROM d1_migrations WHERE name='0073_paused_journeys.sql'",
        )
        .get()) ||
    db
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE name='geo_travel_edit_check' AND instr(sql,'coalesce(w.arrival_ms,0)')>0",
      )
      .get();
  const oversight =
    names.has("geo_travel_edits") ||
    db
      .prepare("SELECT 1 FROM sqlite_master WHERE name='geo_effective_moves'")
      .get() ||
    (names.has("d1_migrations") &&
      db
        .prepare(
          "SELECT 1 FROM d1_migrations WHERE name='0072_travel_oversight.sql'",
        )
        .get());
  const water =
    [...names].some((name) => name.startsWith("geo_water_")) ||
    (names.has("d1_migrations") &&
      db
        .prepare("SELECT 1 FROM d1_migrations WHERE name='0067_water.sql'")
        .get()) ||
    (names.has("geo_walks") &&
      db
        .prepare(
          "SELECT 1 FROM geo_walks WHERE json_extract(plan,'$.voyage') IS NOT NULL LIMIT 1",
        )
        .get());
  const transport =
    db
      .prepare("SELECT 1 FROM sqlite_master WHERE name GLOB 'geo_transport_*'")
      .get() ||
    (names.has("d1_migrations") &&
      db
        .prepare("SELECT 1 FROM d1_migrations WHERE name='0066_transport.sql'")
        .get()) ||
    (names.has("command_receipts") &&
      db
        .prepare(
          "SELECT 1 FROM command_receipts WHERE action='world.transport.change' LIMIT 1",
        )
        .get());
  const parties =
    db
      .prepare("SELECT 1 FROM sqlite_master WHERE name GLOB 'geo_party_*'")
      .get() ||
    (names.has("d1_migrations") &&
      db
        .prepare(
          "SELECT 1 FROM d1_migrations WHERE name='0065_travel_parties.sql'",
        )
        .get()) ||
    (names.has("command_receipts") &&
      db
        .prepare(
          "SELECT 1 FROM command_receipts WHERE action='world.party.change' LIMIT 1",
        )
        .get());
  const walks =
    db
      .prepare("SELECT 1 FROM sqlite_master WHERE name GLOB 'geo_walk*'")
      .get() ||
    (names.has("d1_migrations") &&
      db
        .prepare(
          "SELECT 1 FROM d1_migrations WHERE name='0064_timed_walks.sql'",
        )
        .get()) ||
    (names.has("command_receipts") &&
      db
        .prepare(
          "SELECT 1 FROM command_receipts WHERE action='world.walk' LIMIT 1",
        )
        .get());
  const tabletop =
    db
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE name IN ('geo_journeys','geo_travel_reservations','geo_current_tabletop','geo_tabletop')",
      )
      .get() ||
    (names.has("d1_migrations") &&
      db
        .prepare(
          "SELECT 1 FROM d1_migrations WHERE name='0063_tabletop_placements.sql'",
        )
        .get()) ||
    (names.has("command_receipts") &&
      db
        .prepare(
          "SELECT 1 FROM command_receipts WHERE action='world.tabletop' LIMIT 1",
        )
        .get());
  const dialogue =
    db
      .prepare("SELECT 1 FROM sqlite_master WHERE name GLOB 'geo_dialogue_*'")
      .get() ||
    (names.has("d1_migrations") &&
      db
        .prepare("SELECT 1 FROM d1_migrations WHERE name='0060_dialogue.sql'")
        .get());
  const land =
    db
      .prepare("SELECT 1 FROM sqlite_master WHERE name GLOB 'geo_land_*'")
      .get() ||
    (names.has("d1_migrations") &&
      db
        .prepare(
          "SELECT 1 FROM d1_migrations WHERE name='0059_land_projects.sql'",
        )
        .get());
  const holdings =
    db
      .prepare("SELECT 1 FROM sqlite_master WHERE name GLOB 'geo_holding_*'")
      .get() ||
    (names.has("d1_migrations") &&
      db
        .prepare(
          "SELECT 1 FROM d1_migrations WHERE name='0058_legacy_scouting.sql'",
        )
        .get());
  const targeted =
    db
      .prepare(
        "SELECT 1 FROM pragma_table_info('geo_sight_memory') WHERE name='disclosure'",
      )
      .get() ||
    db
      .prepare("SELECT 1 FROM sqlite_master WHERE name='geo_targeted_by_pc'")
      .get() ||
    (names.has("d1_migrations") &&
      db
        .prepare(
          "SELECT 1 FROM d1_migrations WHERE name='0057_targeted_discoveries.sql'",
        )
        .get());
  const routes =
    db
      .prepare("SELECT 1 FROM sqlite_master WHERE name GLOB 'geo_route_*'")
      .get() ||
    (names.has("d1_migrations") &&
      db
        .prepare("SELECT 1 FROM d1_migrations WHERE name='0056_routes.sql'")
        .get());
  const directory =
    names.has("geo_directory_revisions") ||
    db
      .prepare("SELECT 1 FROM sqlite_master WHERE name GLOB 'geo_directory_*'")
      .get() ||
    (names.has("d1_migrations") &&
      db
        .prepare(
          "SELECT 1 FROM d1_migrations WHERE name='0055_site_directory.sql'",
        )
        .get());
  const discovery =
    [...names].some((name) => name.startsWith("geo_discovery_")) ||
    db
      .prepare("PRAGMA table_info(geo_sight_facts)")
      .all()
      .some((row) => row.name === "discovery") ||
    (names.has("d1_migrations") &&
      db
        .prepare(
          "SELECT 1 FROM d1_migrations WHERE name='0054_discoveries.sql'",
        )
        .get());
  const editor =
    names.has("geo_editor_maps") ||
    db
      .prepare("PRAGMA table_info(geo_sight_facts)")
      .all()
      .some((row) => row.name === "drawing") ||
    (names.has("d1_migrations") &&
      db
        .prepare("SELECT 1 FROM d1_migrations WHERE name='0053_map_editor.sql'")
        .get());
  // A genuine pre-0052 backup has the original fact table and no
  // migration receipt. Never accept a partial upgrade as that schema.
  const symbols =
    editor ||
    db
      .prepare("PRAGMA table_info(geo_sight_facts)")
      .all()
      .some((row) => row.name === "terrain" || row.name === "landmark") ||
    (names.has("d1_migrations") &&
      db
        .prepare(
          "SELECT 1 FROM d1_migrations WHERE name='0052_local_symbols.sql'",
        )
        .get());
  const hasKnowledge =
    symbols ||
    [...names].some((name) => name.startsWith("geo_sight_")) ||
    (names.has("d1_migrations") &&
      db
        .prepare(
          "SELECT 1 FROM d1_migrations WHERE name='0051_character_knowledge.sql'",
        )
        .get());
  const hasPresence =
    hasKnowledge ||
    names.has("geo_movements") ||
    (names.has("d1_migrations") &&
      db
        .prepare(
          "SELECT 1 FROM d1_migrations WHERE name='0050_character_presence.sql'",
        )
        .get());
  if (
    !hasPresence &&
    ![...names].some((name) => name.startsWith("geo_")) &&
    !(
      names.has("d1_migrations") &&
      db
        .prepare("SELECT 1 FROM d1_migrations WHERE name='0049_geography.sql'")
        .get()
    )
  )
    return;
  const { objects } = JSON.parse(
    readFileSync(join(root, "worker/schemaManifest.json"), "utf8"),
  );
  // A pre-upgrade backup may legitimately lack a whole feature. A partial
  // installation still has to pass the full checks for its schema version.
  const present = new Set(
    db
      .prepare("SELECT name FROM sqlite_master")
      .all()
      .map((row) => row.name),
  );
  const hasFeature = (file, pattern) =>
    [...present].some((name) => pattern.test(name)) ||
    (names.has("d1_migrations") &&
      !!db.prepare("SELECT 1 FROM d1_migrations WHERE name=?").get(file));
  const censusNames = /^(geo_(census_|published_counts)|census_)/;
  const setupNames = /^geo_(initial_holds|paused_holdings)/;
  const controlNames =
    /^geo_(parcel_grants|grant_owner|custody|domain_cells|control_|change_owner|razed_fields)/;
  const visitObjects = /^geo_(exploration_|walk_end)/;
  const visits = hasFeature("0093_world_visits.sql", visitObjects);
  const directGrants =
    !!db
      .prepare(
        "SELECT 1 FROM pragma_table_info('enterprise_deeds') WHERE name='hex_id'",
      )
      .get() ||
    hasFeature("0096_direct_business_grants.sql", /^npc_chat_links$/);
  const troopObjects = /^geo_troops?_/;
  const troopStops =
    directGrants || hasFeature("0095_troop_stops.sql", troopObjects);
  const adventures = hasFeature("0083_adventures.sql", /^adventure_/);
  const shareObjects = /^adventure_(share|choice|discussion)/;
  const shares = hasFeature("0091_adventure_shares.sql", shareObjects);
  const indexedHistory = hasFeature(
    "0092_adventure_history.sql",
    /^adventure_history_end$/,
  );
  if (indexedHistory && !shares)
    throw Error("Incomplete adventure history schema.");
  if (adventures) {
    const parties = hasFeature(
      "0084_adventure_parties.sql",
      /^adventure_(roster_sealed|opening_lines)$/,
    );
    const conversationObjects =
      /^adventure_(delivery|conversation_check|player_latest)/;
    const conversation = hasFeature(
      "0085_adventure_conversation.sql",
      conversationObjects,
    );
    const turnObjects = /^adventure_(turns|responses|response_summary)/;
    const turns = hasFeature("0086_adventure_turns.sql", turnObjects);
    const leaderObjects = /^adventure_leader/;
    const leaders = hasFeature("0087_adventure_leaders.sql", leaderObjects);
    const diceObjects = /^adventure_dice_/;
    const dice = hasFeature("0088_adventure_dice.sql", diceObjects);
    const refereeObjects = /^adventure_notes/;
    const referee = hasFeature("0089_adventure_referee.sql", refereeObjects);
    const endingObjects =
      /^adventure_(ending|return|current_returns|availability)/;
    const endings = hasFeature("0090_adventure_conclusions.sql", endingObjects);
    if (turns && !leaders)
      requireDefinitions(
        db,
        "adventure",
        ["adventure_response_summary", "adventure_responses"],
        {
          "view:adventure_response_summary":
            "eVzfk00tiG_AozFt4Sa3FS_CjKxWPDG52H-SRmzS8bY=",
          "view:adventure_responses":
            "vT9vaomCtGLZV5tbgFq9qmmfH-u7rXfS7-row7rz_8E=",
        },
      );
    const soloDefinitions = {
      "table:adventure_cast": "GfDQqxTw92XZIbBe0dNBkXZo9r5mHsKUz2GH-tRa1kU=",
      "table:adventure_lines": "71Z79bOV5Zqvqr58ZBSDzSML1q_A9l0BBgrogN6HNmQ=",
      "trigger:adventure_line_check":
        "1E83vZJyksp-Kbed8xCqWZXDZQaZEhL_rwmOQULWI-Y=",
      "view:adventure_latest": "RCOaCg2YS8eEuRKooteYJU4GB_Cciac1iMImw9qR-1M=",
    };
    requireDefinitions(
      db,
      "adventure",
      Object.keys(objects)
        .map((k) => k.split(":")[1])
        .filter(
          (n) =>
            n.startsWith("adventure_") &&
            (indexedHistory || n !== "adventure_history_end") &&
            (shares || !shareObjects.test(n)) &&
            (endings || !endingObjects.test(n)) &&
            (referee || !refereeObjects.test(n)) &&
            (dice || !diceObjects.test(n)) &&
            (leaders || !leaderObjects.test(n)) &&
            (turns || !turnObjects.test(n)) &&
            (conversation || !conversationObjects.test(n)) &&
            (parties ||
              !["adventure_roster_sealed", "adventure_opening_lines"].includes(
                n,
              )),
        ),
      {
        ...(shares && !indexedHistory
          ? {
              "view:adventure_latest":
                "husrapcPeY4o6F7tVme4FZo3X3BRoeHeOp71v5elO-c=",
              "view:adventure_player_latest":
                "E3bYIRFUjKLyjQgClyRR5B_eZpb6t7v9QsVogO71Uzk=",
            }
          : {}),
        ...(shares
          ? {}
          : {
              "trigger:adventure_line_check":
                "DTDOP_5CFy8seqvFQww5Ofzy82-KwNSmxjy-iocl54E=",
              "view:adventure_latest":
                "zsQzi4Kfqh_thZUHE9Wde2lymsxhkCLFCuUTNdCdAfU=",
              "view:adventure_player_latest":
                "saBd2-G7jFgwBaosqcehAuutmDUS7IO1AmWiuEpW9jU=",
              "view:adventure_current_returns":
                "LiRJQ5f7W9OFJugJo8ID64_0Qafa5YLniWIDWFkQs78=",
            }),
        ...(!parties
          ? soloDefinitions
          : conversation
            ? dice
              ? referee
                ? {}
                : {
                    "table:adventure_lines":
                      "COJ1enMbm59cwoxTfA45_gkNON9kCzcVkbZfjpjASjE=",
                  }
              : {
                  "table:adventure_lines":
                    "K1Qw8RKwfzuqQcU9p_jl4Qm8UTunWqaQebmEg2Bfj9w=",
                  "trigger:adventure_delivery_add":
                    "_u6VwjTk1GoBfGHuowVwRlCLSEBbBWAdVN656lCSZk4=",
                  "view:adventure_leader_clock":
                    "ovfOS7s7d97maL-S4L7hZv4zbLlDNiEc_E7WDFrgOWk=",
                }
            : {
                "table:adventure_lines":
                  "TFtUCrV1x78fUPZPxLETMWYf-dK6gQUApljw--MppGk=",
              }),
      },
    );
    if (
      referee &&
      (!dice ||
        db
          .prepare(
            `SELECT 1 FROM adventure_notes n
      JOIN adventure_scenes s ON s.id=n.opening
      WHERE s.state<>'open' OR (n.version>1 AND NOT EXISTS(
        SELECT 1 FROM adventure_notes p WHERE p.opening=n.opening AND p.author=n.author AND p.version=n.version-1))
      UNION ALL SELECT 1 FROM adventure_lines l WHERE l.npc_name IS NOT NULL AND
       (l.kind<>'reply' OR l.dice IS NOT NULL OR EXISTS(SELECT 1 FROM adventure_turns t WHERE t.thread=l.thread AND t.revision=l.revision))
      LIMIT 1`,
          )
          .get())
    )
      throw Error("Invalid adventure referee record.");
    if (
      endings &&
      (!referee ||
        db
          .prepare(
            `SELECT 1 FROM adventure_endings e
      JOIN adventure_lines m ON m.id=e.line
      JOIN adventure_cast c ON c.opening=e.opening
      LEFT JOIN adventure_returns r ON r.opening=e.opening AND r.character_id=c.character_id
      WHERE m.opening<>e.opening OR m.kind<>'end' OR r.opening IS NULL
      OR (r.version>0 AND NOT EXISTS(SELECT 1 FROM geo_movements g WHERE g.character_id=r.character_id AND g.version=r.version))
      OR m.body<>coalesce(nullif(json_extract(e.data,'$.ending'),''),'Adventure concluded.')
      OR EXISTS(SELECT 1 FROM json_each(e.data,'$.coins') WHERE key NOT IN ('pp','gp','sp','cp') OR type<>'integer' OR value<0)
      OR (SELECT count(*) FROM json_each(e.data,'$.coins'))<>4
      OR (SELECT count(DISTINCT key) FROM json_each(e.data,'$.coins'))<>4
      OR json_type(e.data,'$.shares') IS NOT 'array' OR json_type(e.data,'$.ending') IS NOT 'text'
      OR json_type(e.data,'$.label') IS NOT 'text' OR length(trim(json_extract(e.data,'$.label')))=0
      LIMIT 1`,
          )
          .get())
    )
      throw Error("Invalid adventure ending.");
    if (
      shares &&
      (!endings ||
        db
          .prepare(
            `
      SELECT 1 FROM adventure_choices x JOIN adventure_returns r USING(opening,character_id)
      JOIN adventure_cast c USING(opening,character_id)
      WHERE x.actor_id<>c.player_id OR (x.visit IS NOT NULL AND
        (x.visit<>r.version+1 OR NOT EXISTS(SELECT 1 FROM geo_movements m WHERE
         m.character_id=x.character_id AND m.version=x.visit AND m.actor_id=x.actor_id
         AND m.operation='place' AND m.command_id=x.command_id AND m.hex_id=x.hex_id AND m.site_id IS x.site_id)))
      UNION ALL SELECT 1 FROM adventure_endings e JOIN adventure_lines l ON l.id=e.line
        JOIN adventure_returns r ON r.opening=e.opening
        LEFT JOIN adventure_shares s ON s.opening=r.opening AND s.character_id=r.character_id
        LEFT JOIN progress_events p ON p.command_id=s.command_id AND p.character_id=r.character_id
        WHERE json_array_length(e.data,'$.shares') IS NOT (SELECT count(*) FROM adventure_returns x WHERE x.opening=e.opening)
          OR NOT EXISTS(SELECT 1 FROM json_each(e.data,'$.shares') j WHERE json_extract(j.value,'$.characterId')=r.character_id
            AND json_type(j.value,'$.name')='text' AND json_type(j.value,'$.xp')='integer'
            AND json_extract(j.value,'$.xp') BETWEEN 0 AND json_extract(e.data,'$.xp')/json_array_length(e.data,'$.shares'))
          OR (json_extract(e.data,'$.xp')>=json_array_length(e.data,'$.shares'))<>(s.command_id IS NOT NULL)
          OR (s.command_id IS NOT NULL AND (p.kind IS NOT 'award' OR p.actor_id IS NOT l.actor_id OR
           json_extract(p.operation,'$.amount') IS NOT json_extract(e.data,'$.xp')/json_array_length(e.data,'$.shares')))
      UNION ALL SELECT 1 FROM adventure_lines m JOIN adventure_endings e ON e.opening=m.opening
       JOIN adventure_lines l ON l.id=e.line WHERE m.revision>l.revision AND
        (m.kind='end' OR m.dice IS NOT NULL OR m.private_pc IS NOT NULL OR m.private_note IS NOT NULL OR m.npc_name IS NOT NULL OR m.is_action<>0)
      LIMIT 1`,
          )
          .get())
    )
      throw Error("Invalid adventure awards or return.");
    if (
      leaders &&
      (!turns ||
        db
          .prepare(
            `SELECT 1 FROM adventure_scenes s
      LEFT JOIN adventure_leaders l ON l.opening=s.id
      LEFT JOIN adventure_cast c ON c.opening=s.id AND c.character_id=l.character_id
      WHERE s.state='open' AND c.character_id IS NULL LIMIT 1`,
          )
          .get())
    )
      throw Error("Invalid adventure leader.");
    if (
      turns &&
      (!conversation ||
        db
          .prepare(
            `
      SELECT 1 FROM adventure_turns t LEFT JOIN adventure_lines l USING(thread,revision)
      WHERE l.id IS NULL OR l.kind<>'reply' OR l.private_pc IS NOT NULL OR (t.revision=1 AND t.operation<>'ask')
      OR json_array_length(t.targets)<>(SELECT count(DISTINCT c.character_id) FROM json_each(t.targets) j
        JOIN adventure_cast c ON c.opening=l.opening AND c.character_id=j.value WHERE j.type='text') LIMIT 1`,
          )
          .get())
    )
      throw Error("Invalid adventure response request.");
    if (dice) {
      if (!leaders) throw Error("Missing adventure leaders.");
      const requests = new Map();
      for (const row of db
        .prepare(
          `SELECT m.*,c.character_id participant,c.character_name,
         (SELECT max(t.revision) FROM adventure_turns t WHERE t.thread=m.thread AND t.operation='rule' AND t.revision<=m.revision) boundary
        FROM adventure_lines m LEFT JOIN adventure_cast c ON c.opening=m.opening AND c.character_id=json_extract(m.dice,'$.characterId')
        WHERE m.dice IS NOT NULL ORDER BY m.thread,m.revision`,
        )
        .iterate()) {
        const d = JSON.parse(row.dice),
          expr = diceExpression(d?.expression);
        const player = row.kind === "say";
        const key = JSON.stringify([row.thread, d?.requestId]);
        if (
          !expr ||
          d.expression !== expr.label ||
          d.modifier !== expr.modifier ||
          typeof d.purpose !== "string" ||
          d.purpose.length > 120 ||
          typeof d.private !== "boolean" ||
          (d.characterId !== undefined &&
            (!row.participant ||
              (row.character_name &&
                row.character_name !== d.characterName))) ||
          (player && (d.private || row.speaking_pc !== d.characterId)) ||
          row.body !== diceText(d, player)
        )
          throw Error("Invalid adventure dice.");
        if (d.kind === "request") {
          if (
            !row.participant ||
            !d.requestId ||
            !d.purpose ||
            player ||
            d.private
          )
            throw Error("Invalid adventure roll request.");
          requests.set(key, { ...d, boundary: row.boundary });
        } else {
          if (
            d.kind !== "roll" ||
            !Array.isArray(d.faces) ||
            d.faces.length !== expr.count ||
            d.faces.some(
              (n) => !Number.isInteger(n) || n < 1 || n > expr.sides,
            ) ||
            d.total !== d.faces.reduce((sum, n) => sum + n, expr.modifier)
          )
            throw Error("Invalid adventure dice result.");
          if (d.requestId !== undefined) {
            const req = requests.get(key);
            if (
              !req ||
              d.private ||
              req.characterId !== d.characterId ||
              req.expression !== d.expression ||
              req.purpose !== d.purpose ||
              req.boundary !== row.boundary
            )
              throw Error("Invalid adventure roll fulfillment.");
            requests.delete(key);
          }
        }
      }
    }
    // Recompute the exact audience and visible revision of every line.
    // A missing or extra delivery could change who reads a private exchange.
    if (
      conversation &&
      db
        .prepare(
          `
      WITH audience AS (
        SELECT DISTINCT c.player_id viewer,m.thread,m.revision FROM adventure_lines m JOIN adventure_cast c ON c.opening=m.opening
        WHERE (m.private_pc IS NULL OR (c.player_id=m.player_id AND c.character_id=m.private_pc))
        ${dice ? "AND (m.dice IS NULL OR json_extract(m.dice,'$.private')=0)" : ""}
      ), ordered AS (
        SELECT *,row_number() OVER(PARTITION BY viewer,thread ORDER BY revision) ordinal FROM audience
      )
      SELECT 1 WHERE (SELECT count(*) FROM ordered)<>(SELECT count(*) FROM adventure_delivery)
      OR EXISTS(SELECT 1 FROM ordered o LEFT JOIN adventure_delivery d USING(viewer,thread,revision,ordinal) WHERE d.viewer IS NULL)
      OR EXISTS(SELECT 1 FROM adventure_lines m WHERE m.private_pc IS NOT NULL AND
       (m.revision=1 OR m.kind='end' OR m.is_action OR (m.kind='say' AND m.speaking_pc IS NOT m.private_pc)
       OR NOT EXISTS(SELECT 1 FROM adventure_cast c WHERE c.opening=m.opening AND c.player_id=m.player_id AND c.character_id=m.private_pc)))`,
        )
        .get()
    )
      throw Error("Invalid adventure message audience.");
    if (
      db
        .prepare(
          `SELECT 1 WHERE EXISTS(SELECT 1 FROM adventure_scenes s WHERE
     (s.version>1 AND NOT EXISTS(SELECT 1 FROM adventure_scenes p WHERE p.subject=s.subject AND p.author=s.author AND p.version=s.version-1 AND p.state='draft'))
     OR (s.state='open')<>EXISTS(SELECT 1 FROM adventure_cast c WHERE c.opening=s.id))
    OR EXISTS(SELECT 1 FROM adventure_cast c JOIN adventure_scenes s ON s.id=c.opening
     LEFT JOIN character_commitments k ON k.character_id=c.character_id AND k.kind='adventure' AND k.source_id='adventure:'||s.subject
     WHERE k.character_id IS NULL OR k.due_at IS NOT NULL
     OR NOT EXISTS(SELECT 1 FROM adventure_lines m WHERE m.opening=c.opening AND m.revision=1 AND m.actor_id=s.author ${parties ? "" : "AND m.player_id=c.player_id"})
     ${parties ? "OR (c.character_name IS NULL AND (SELECT count(*) FROM adventure_cast d WHERE d.opening=c.opening)>1)" : ""}
     OR (k.released_at IS NOT NULL)<>EXISTS(SELECT 1 FROM adventure_lines m WHERE m.opening=c.opening AND m.kind='end'))
    OR EXISTS(SELECT 1 FROM diplomacy_index z LEFT JOIN adventure_index i ON i.previous=z.id WHERE i.id IS NULL)
    OR EXISTS(SELECT 1 FROM adventure_lines m JOIN adventure_scenes s ON s.id=m.opening LEFT JOIN adventure_index i ON i.message=m.id
     WHERE i.id IS NULL OR m.thread<>'adventure:'||s.subject OR NOT EXISTS(SELECT 1 FROM adventure_cast c WHERE c.opening=m.opening AND c.player_id=m.player_id)
     ${
       parties
         ? `OR (m.speaking_pc IS NOT NULL AND (m.kind<>'say' OR NOT EXISTS(SELECT 1 FROM adventure_cast c WHERE c.opening=m.opening AND c.player_id=m.player_id AND c.character_id=m.speaking_pc)))
     OR (m.speaking_pc IS NULL AND m.kind='say' AND EXISTS(SELECT 1 FROM adventure_cast c WHERE c.opening=m.opening AND c.character_name IS NOT NULL))`
         : ""
     }
     OR (m.revision>1 AND NOT EXISTS(SELECT 1 FROM adventure_lines p WHERE p.thread=m.thread AND p.revision=m.revision-1 AND p.opening=m.opening AND (p.kind<>'end' ${shares ? "OR EXISTS(SELECT 1 FROM adventure_endings e WHERE e.line=p.id)" : ""}))))`,
        )
        .get()
    )
      throw Error("Invalid adventure history.");
  }
  const diplomacy =
    adventures || hasFeature("0082_diplomacy.sql", /^diplomacy_/);
  if (diplomacy) {
    requireDefinitions(
      db,
      "diplomacy",
      Object.keys(objects)
        .map((k) => k.split(":")[1])
        .filter((n) => n.startsWith("diplomacy_")),
    );
    if (
      db
        .prepare(
          `SELECT 1 WHERE EXISTS(SELECT 1 FROM diplomacy_log d WHERE version>1 AND NOT EXISTS(SELECT 1 FROM diplomacy_log p WHERE p.subject=d.subject AND p.version=d.version-1 AND p.kind=d.kind))
       OR EXISTS(SELECT 1 FROM order_chat_index z LEFT JOIN diplomacy_index i ON i.previous=z.id WHERE i.id IS NULL)
       OR EXISTS(SELECT 1 FROM diplomacy_lines m JOIN diplomacy_log a ON a.id=m.opening LEFT JOIN diplomacy_index i ON i.message=m.id WHERE i.id IS NULL OR m.thread<>'audience:'||a.subject OR m.player_id<>a.player_id OR a.version<>1 OR a.kind<>'mission'
         OR (m.revision>1 AND NOT EXISTS(SELECT 1 FROM diplomacy_lines p WHERE p.thread=m.thread AND p.revision=m.revision-1 AND p.opening=m.opening)))`,
        )
        .get()
    )
      throw Error("Invalid diplomatic history.");
  }
  const orders =
    diplomacy || hasFeature("0081_order_chats.sql", /^order_chat_/);
  if (orders) {
    requireDefinitions(
      db,
      "order discussions",
      Object.keys(objects)
        .map((k) => k.split(":")[1])
        .filter((n) => n.startsWith("order_chat_")),
    );
    // Check the immutable proposal even when ownership has changed and the
    // discussion no longer appears in the current owner's chat list.
    if (
      db
        .prepare(
          `SELECT 1 WHERE EXISTS(
      SELECT 1 FROM order_chat_lines m JOIN geo_land_log a ON a.id=m.opening
      LEFT JOIN order_chat_lines p ON p.thread=m.thread AND p.revision=m.revision-1
      LEFT JOIN order_chat_index i ON i.message=m.id
      WHERE i.id IS NULL OR a.operation<>'create' OR json_extract(a.data,'$.discussion') IS NOT m.thread
      OR a.actor_id<>m.player_id
      OR (m.revision=1 AND json_extract(a.data,'$.request') IS NOT m.body)
      OR (m.revision>1 AND (p.opening IS NOT m.opening OR p.player_id<>m.player_id OR p.kind='resolve' OR (p.kind='end')<>(m.kind='reopen')))
      OR (m.kind='resolve' AND NOT EXISTS(SELECT 1 FROM geo_land_log l WHERE l.project=a.project AND l.operation='ruling' AND l.actor_id=m.actor_id AND json_extract(l.data,'$.result')=m.body))
    ) OR EXISTS(SELECT 1 FROM geo_land_log l WHERE l.operation IN ('create','ruling') AND json_extract(l.data,'$.discussion') IS NOT NULL
      AND NOT EXISTS(SELECT 1 FROM order_chat_lines m WHERE m.thread=json_extract(l.data,'$.discussion')
      AND m.kind=CASE WHEN l.operation='create' THEN 'request' ELSE 'resolve' END))
    OR EXISTS(SELECT 1 FROM travel_chat_index t LEFT JOIN order_chat_index i ON i.previous=t.id WHERE i.id IS NULL)`,
        )
        .get()
    )
      throw Error("Invalid order discussion history.");
  }
  const stables = orders || hasFeature("0079_stables.sql", /^stable_/);
  const hospitality =
    stables || hasFeature("0078_hospitality.sql", /^hospitality_/);
  if (stables) {
    requireDefinitions(
      db,
      "stables",
      Object.keys(objects)
        .map((k) => k.split(":")[1])
        .filter((n) => n.startsWith("stable_")),
    );
    if (
      db
        .prepare(
          `SELECT 1 FROM stable_boardings b LEFT JOIN settings s ON s.key='jobs.park.'||json_array(b.character_id,b.mount)
     WHERE (b.picked_day IS NULL AND json_extract(s.value,'$.boarded') IS NOT 1)
     OR b.prepaid_cp<>(julianday(b.through_day)-julianday(b.start_day)+1)*b.daily_cp
     OR b.extra_cp<>max(0,julianday(b.picked_day)-julianday(b.through_day))*b.daily_cp LIMIT 1`,
        )
        .get()
    )
      throw Error("Invalid stable stay");
    if (
      db
        .prepare(
          `SELECT 1 FROM stable_nights s JOIN geo_walk_nights n USING(character_id,departure,night_ms) WHERE (s.source='inn' AND n.lodging<>'inn') OR (s.source='wagon' AND NOT EXISTS(SELECT 1 FROM geo_transport_history h WHERE h.command_id=s.wagon_command AND h.character_id=s.character_id AND h.operation='feed')) LIMIT 1`,
        )
        .get()
    )
      throw Error("Invalid animal feeding receipt");
  }
  const enterprises =
    hospitality || hasFeature("0077_enterprises.sql", /^enterprise_/);
  if (hospitality) {
    requireDefinitions(
      db,
      "hospitality",
      Object.keys(objects)
        .map((k) => k.split(":")[1])
        .filter((n) => n.startsWith("hospitality_")),
    );
    if (
      db
        .prepare(
          "SELECT 1 FROM hospitality_nights h JOIN geo_walk_nights n USING(character_id,departure,night_ms) WHERE h.kind='inn' AND n.lodging<>'inn' LIMIT 1",
        )
        .get()
    )
      throw Error("Invalid roadside inn receipt");
  }
  const control =
    enterprises || hasFeature("0076_changes_of_control.sql", controlNames);
  const setup = control || hasFeature("0075_holding_setup.sql", setupNames);
  const census = setup || hasFeature("0074_census.sql", censusNames);
  if (enterprises) {
    requireDefinitions(
      db,
      "business accounts",
      Object.keys(objects)
        .map((k) => k.split(":")[1])
        .filter((n) => n.startsWith("enterprise_")),
      directGrants
        ? {}
        : {
            "table:enterprise_deeds":
              "rRlPLDONsGbwtQwgevEbexoXqIfSKdkA4qpURWXEJB8=",
          },
    );
    if (
      db
        .prepare(
          `SELECT 1 FROM enterprise_deeds d
      JOIN finance_accounts a ON a.id=d.account_id LEFT JOIN geo_dialogue_lines l ON l.thread=d.thread AND l.revision=d.turn
      WHERE a.kind<>'enterprise' OR (d.thread IS NOT NULL AND (l.id IS NULL OR l.character_id<>d.character_id OR l.actor_id<>d.actor_id
      OR l.site_id<>d.site_id OR l.service_id<>d.service_id OR l.kind<>'reply'))
      OR NOT EXISTS(SELECT 1 FROM enterprise_rates r WHERE r.deed_id=d.id)
      OR EXISTS(SELECT 1 FROM enterprise_deeds o WHERE o.account_id=d.account_id AND (d.site_id IS NOT o.site_id OR d.service_id<>o.service_id))
      LIMIT 1`,
        )
        .get()
    )
      throw Error("Invalid business ownership or account history.");
  }
  if (
    [...names].some((n) => n.startsWith("travel_")) ||
    (names.has("d1_migrations") &&
      db
        .prepare("SELECT 1 FROM d1_migrations WHERE name='0070_encounters.sql'")
        .get())
  ) {
    const current =
      names.has("travel_response") ||
      (names.has("d1_migrations") &&
        db
          .prepare(
            "SELECT 1 FROM d1_migrations WHERE name='0071_encounter_responses.sql'",
          )
          .get());
    const definitions = Object.keys(objects)
      .map((k) => k.split(":")[1])
      .filter((n) => n.startsWith("travel_"));
    const prior = {
      "index:travel_watch_hold": "gWoF2tttbndOuAy9W_CoXTgiLVhQxTAGFS4PJYq6eck=",
      "table:travel_watch": "Mb4p1xASCOs2Y_VRSyDdPTb33IY0jpxr39JrqWQnJpY=",
      "trigger:travel_release": "F1tPrCDDMAm-WDkM4fHbMPbKY5o3RF2pGsaUYwPEXWk=",
    };
    if (current) requireDefinitions(db, "travel encounters", definitions);
    else
      requireDefinitions(
        db,
        "travel encounters",
        definitions
          .filter(
            (n) =>
              ![
                "travel_response",
                "travel_response_due",
                "travel_finish",
                "travel_flight",
                "travel_member_trip",
              ].includes(n),
          )
          .concat("travel_release", "travel_watch_hold"),
        prior,
      );
    if (
      db
        .prepare(
          `SELECT 1 WHERE EXISTS(
      SELECT 1 FROM travel_watch t JOIN geo_walks w USING(character_id,departure)
      WHERE t.next_ms IS NOT NULL AND (w.state<>'walking' OR t.next_ms<=w.anchor_ms OR t.next_ms>=w.arrival_ms))
     ${
       current
         ? `OR EXISTS(SELECT 1 FROM travel_encounters e LEFT JOIN travel_response r ON r.encounter=e.id
       WHERE r.encounter IS NULL OR (r.due_ms IS NOT NULL AND e.state<>'contact')
       OR (r.fled_ms IS NOT NULL AND e.state NOT IN ('contact','closed')))`
         : ""
     }
     OR EXISTS(SELECT 1 FROM travel_encounters e WHERE
      NOT EXISTS(SELECT 1 FROM travel_party p WHERE p.encounter=e.id)
      OR e.revision<>(SELECT count(revision) FROM travel_lines l WHERE l.encounter=e.id)
      OR e.revision<>coalesce((SELECT max(revision) FROM travel_lines l WHERE l.encounter=e.id),0))
     OR EXISTS(SELECT 1 FROM travel_lines l LEFT JOIN travel_chat_index i ON i.line=l.id WHERE (l.revision IS NULL)<>(i.id IS NULL))
     OR EXISTS(SELECT 1 FROM geo_dialogue_lines d LEFT JOIN travel_chat_index i ON i.dialogue=d.id WHERE i.id IS NULL)`,
        )
        .get()
    )
      throw Error("Inconsistent travel encounter or conversation history.");
  }
  const timedScouts =
    db
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE name IN ('map_scout_due','map_scout_review')",
      )
      .get() ||
    (names.has("d1_migrations") &&
      db
        .prepare("SELECT 1 FROM d1_migrations WHERE name='0069_scouting.sql'")
        .get());
  if (timedScouts) {
    requireDefinitions(db, "scouting", ["map_scout_due", "map_scout_review"]);
    if (
      db
        .prepare(
          `WITH orders AS (
      SELECT id,character_id,hex_key,data,json_extract(data,'$.trip') trip,
       json_extract(data,'$.status') status FROM records WHERE kind='map-scout' AND json_type(data,'$.trip') IS NOT NULL)
      SELECT 1 FROM orders r LEFT JOIN character_commitments k ON k.character_id=r.character_id
       AND k.source_id='scout:'||r.id AND k.released_at IS NULL AND k.kind='adventure'
      WHERE r.id IS NOT json_extract(data,'$.id') OR r.character_id IS NOT json_extract(data,'$.characterId')
      OR r.hex_key IS NOT json_extract(data,'$.hexId')
      OR NOT EXISTS(SELECT 1 FROM geo_hexes WHERE id=r.hex_key)
      OR NOT EXISTS(SELECT 1 FROM geo_grid WHERE cell_key=json_extract(r.data,'$.cellKey'))
      OR NOT EXISTS(SELECT 1 FROM geo_grid WHERE cell_key=json_extract(r.trip,'$.origin'))
      OR coalesce(status,'') NOT IN ('active','review','recalled','reported','closed')
      OR json_type(trip,'$.departure') IS NOT 'integer' OR json_type(trip,'$.arrival') IS NOT 'integer'
      OR json_type(trip,'$.searched') IS NOT 'integer' OR json_type(trip,'$.due') IS NOT 'integer'
      OR json_extract(trip,'$.departure')>json_extract(trip,'$.arrival')
      OR json_extract(trip,'$.arrival')>=json_extract(trip,'$.searched')
      OR json_extract(trip,'$.searched')>json_extract(trip,'$.due')
      OR (status='active' AND json_extract(data,'$.personal')=1) IS NOT (k.source_id IS NOT NULL)
      OR (k.source_id IS NOT NULL AND round(unixepoch(k.due_at,'subsec')*1000) IS NOT json_extract(trip,'$.due'))
      LIMIT 1`,
        )
        .get()
    )
      throw Error("Inconsistent World scouting trip.");
  }
  requireDefinitions(
    db,
    "geography",
    Object.keys(objects)
      .map((key) => key.split(":")[1])
      .filter(
        (name) =>
          (name.startsWith("geo_") || name.startsWith("census_")) &&
          (troopStops || !troopObjects.test(name)) &&
          (visits || !visitObjects.test(name)) &&
          (census || !censusNames.test(name)) &&
          (setup || !setupNames.test(name)) &&
          (control || !controlNames.test(name)) &&
          (oversight || !/^geo_(travel_edit|effective_moves)/.test(name)) &&
          (water || !name.startsWith("geo_water_")) &&
          (transport || !name.startsWith("geo_transport_")) &&
          (parties || !name.startsWith("geo_party_")) &&
          (walks || !name.startsWith("geo_walk")) &&
          (tabletop ||
            !/^geo_(tabletop|current_tabletop|journeys|travel_reservations)/.test(
              name,
            )) &&
          (dialogue || !name.startsWith("geo_dialogue_")) &&
          (land || !name.startsWith("geo_land_")) &&
          (holdings || !name.startsWith("geo_holding_")) &&
          (targeted || name !== "geo_targeted_by_pc") &&
          (routes || !name.startsWith("geo_route_")) &&
          (directory || !name.startsWith("geo_directory_")) &&
          (discovery || !name.startsWith("geo_discovery_")) &&
          (editor || !name.startsWith("geo_editor_")) &&
          (hasKnowledge || !name.startsWith("geo_sight_")) &&
          (hasPresence || !/^geo_(move|latest|presence|by_hex)/.test(name)),
      ),
    {
      ...(!visits && oversight
        ? {
            "view:geo_effective_moves":
              "UGbRKLrPVvNKg03d8DdBj_nj0DAoFB3MMGL5YZ8kve4=",
          }
        : {}),
      ...(control
        ? {}
        : {
            "view:geo_holding_control":
              "nM2vtjCbSaqzXOtfcSruvYmxQFoVjHVPN2T8Lsk67aY=",
            "trigger:census_chain":
              "6I5xlCdtRSWqwbsVKfVplQxHiMsDaUPlHiexiTFFxnA=",
          }),
      ...(resume
        ? {}
        : {
            "trigger:geo_travel_edit_apply":
              "of3zJe2V2DNeQKGVA4DQv5yvTYUPoYF2yEPMQo3oYJc=",
            "trigger:geo_travel_edit_check":
              "ZKLhasc05IAT9GxsuQRGOc8264_4v0pImAsZUHadTUE=",
          }),
      ...(!shares
        ? {
            "trigger:geo_move_check":
              "bFkPP0rCOyXBYFNLhn0USSMZcMqyKZNQ1JKACSXh0Ec=",
          }
        : {}),
      ...(oversight
        ? {}
        : {
            "trigger:geo_move_check":
              "VyVvfltyvy6Rp-khmXL3xU7B9t4qkenqbvrpM3J6tbY=",
            "trigger:geo_walk_fixed":
              "4onSHnqrulTQElS_FK0_8Yg8LLfTY3BM_OMq5goyx4s=",
            "view:geo_journeys": "uQRxg6lIsnCTZRlV9f7uPHIAUKlyMcb2RraIWtbGn0o=",
          }),
      ...(timedScouts
        ? {}
        : {
            "trigger:geo_discovery_finish":
              "-F8o93ms8D8jPVIO16rNN_3IGaOpFESqr-DP86lBKeo=",
          }),
      ...(targeted
        ? {}
        : discovery
          ? {
              "table:geo_sight_memory":
                "dBPCBwZNFqf9ABI_vbg1eZNpht9TSGf-oYeqcfpfFAs=",
            }
          : {
              "table:geo_sight_memory":
                "MDYv7FoYLyBDKfvQT_aUyN7nJ4cEZfcHsPL4xc040bQ=",
              ...(editor
                ? {
                    "table:geo_sight_facts":
                      "xhaPQBog-7upzJuN7zn6cvZ3oECmbFSECoAbenm-ctE=",
                  }
                : symbols
                  ? {
                      "table:geo_sight_facts":
                        "4o3LLTLAIzYVh9FlJHO5lVJJNudd7uPZrUxCEdKZpWM=",
                    }
                  : {
                      "table:geo_sight_facts":
                        "-Ft84Zux5GrQ0tVhtDDbHvwUB2iA-IoYUHDWK5ibgoE=",
                    }),
            }),
    },
  );
  if (
    hasPresence &&
    db
      .prepare(
        `SELECT 1 FROM geo_movements m
    LEFT JOIN ${oversight ? "geo_effective_moves" : "geo_movements"} p ON p.character_id=m.character_id AND p.version=m.version-1
    WHERE (m.version>1 AND p.version IS NULL)
      OR (m.operation='depart' AND (p.version IS NULL OR p.operation='depart' OR
         (m.hex_id=p.hex_id AND m.cell_key IS p.cell_key AND m.site_id IS p.site_id)))
      OR (m.operation='arrive' AND (p.operation IS NOT 'depart' OR m.hex_id<>p.hex_id
         OR m.cell_key IS NOT p.cell_key OR m.site_id IS NOT p.site_id)) LIMIT 1`,
      )
      .get()
  )
    throw Error("Inconsistent character movement history.");
  if (tabletop) verifyTabletop(db, present.has("adventure_endings"));
  if (oversight) {
    requireDefinitions(db, "schedule edits", [
      "event_schedule_update",
      "event_template_fixed",
    ]);
    if (
      db
        .prepare(
          `SELECT 1 FROM geo_travel_edits e JOIN geo_walks w USING(character_id,departure)
      LEFT JOIN geo_travel_edits n ON n.character_id=e.character_id AND n.departure=e.departure AND n.revision=(
        SELECT min(x.revision) FROM geo_travel_edits x WHERE x.character_id=e.character_id AND x.departure=e.departure AND x.revision>e.revision)
      JOIN geo_movements m ON m.character_id=e.character_id AND m.version=e.departure
      JOIN command_receipts r ON r.actor_id=e.actor_id AND r.mutation_id=e.command_id
      WHERE r.action<>'dates.travel' OR e.revision>w.revision OR e.plan IS NOT coalesce(n.previous_plan,w.plan)
      OR (NOT EXISTS(SELECT 1 FROM geo_travel_edits a WHERE a.character_id=e.character_id AND a.departure=e.departure AND a.revision<e.revision)
        AND (m.hex_id IS NOT json_extract(e.previous_plan,'$.destination.hexId') OR m.cell_key IS NOT json_extract(e.previous_plan,'$.destination.cellKey')
        OR m.site_id IS NOT json_extract(e.previous_plan,'$.destination.siteId'))) LIMIT 1`,
        )
        .get()
    )
      throw Error("Inconsistent travel revision history.");
  }
  if (transport) verifyTransport(db);
  const originalPlan = (alias) =>
    oversight
      ? `coalesce((SELECT previous_plan FROM geo_travel_edits e WHERE e.character_id=${alias}.character_id AND e.departure=${alias}.departure ORDER BY revision LIMIT 1),${alias}.plan)`
      : alias + ".plan";
  if (
    parties &&
    db
      .prepare(
        `SELECT 1 WHERE EXISTS(
    SELECT 1 FROM geo_party_groups g WHERE NOT EXISTS(
      SELECT 1 FROM geo_party_members m WHERE m.party_id=g.id AND m.character_id=g.leader))
    OR EXISTS(SELECT 1 FROM geo_party_invites i JOIN geo_party_members m USING(character_id,party_id))
    OR EXISTS(SELECT 1 FROM geo_party_members m LEFT JOIN notice_owners o USING(character_id)
       WHERE o.character_id IS NULL)
    OR EXISTS(SELECT 1 FROM geo_party_squads s,json_each(s.data,'$.allocations') a
       WHERE json_type(a.value,'$.men') IS NOT 'integer' OR json_extract(a.value,'$.men')<10
       OR json_extract(a.value,'$.men')%10<>0 OR coalesce(json_extract(a.value,'$.inches'),0) NOT IN (6,9,12))
    OR EXISTS(SELECT 1 FROM geo_party_legs l LEFT JOIN geo_party_legs h ON h.leg_id=l.leg_id AND h.character_id=l.leader
       JOIN geo_walks w ON w.character_id=l.character_id AND w.departure=l.departure
       LEFT JOIN geo_walks v ON v.character_id=h.character_id AND v.departure=h.departure
       WHERE h.leader IS NOT l.leader OR h.actor_id IS NOT l.actor_id OR h.party_id IS NOT l.party_id
       OR json_extract(${originalPlan("v")},'$.path') IS NOT json_extract(${originalPlan("w")},'$.path')
       OR json_extract(${originalPlan("v")},'$.legs') IS NOT json_extract(${originalPlan("w")},'$.legs'))`,
      )
      .get()
  )
    throw Error("Inconsistent travel party, squad or shared journey.");
  if (
    water &&
    db
      .prepare(
        `SELECT 1 WHERE EXISTS(
     SELECT 1 FROM geo_water_boats b LEFT JOIN geo_walks w ON b.owner=w.character_id AND b.departure=w.departure
     WHERE b.departure IS NOT NULL AND (w.state IS NOT 'walking' OR NOT EXISTS(
       SELECT 1 FROM geo_water_bookings t WHERE t.boat=b.id AND t.leader=b.owner AND t.departure=b.departure)))
     OR EXISTS(SELECT 1 FROM geo_water_bookings t JOIN geo_walks w ON w.character_id=t.leader AND w.departure=t.departure
       LEFT JOIN geo_water_boats b ON b.id=t.boat
       WHERE json_extract(w.plan,'$.voyage.route') IS NOT t.route OR json_extract(w.plan,'$.voyage.aboard') IS NOT t.passengers
       OR json_extract(w.plan,'$.voyage.bookedFor') IS NOT t.slot
       OR (t.boat IS NOT NULL AND w.state='walking' AND (b.owner IS NOT t.leader OR b.departure IS NOT t.departure)))
     OR EXISTS(SELECT 1 FROM geo_water_bookings WHERE boat IS NULL GROUP BY route,origin,slot
       HAVING sum(passengers)>min(capacity) OR min(roll)<>max(roll) OR min(revision)<>max(revision))
     OR EXISTS(SELECT 1 FROM geo_walks w LEFT JOIN geo_party_legs m USING(character_id,departure)
       LEFT JOIN geo_party_legs l ON l.leg_id=m.leg_id AND l.character_id=m.leader
       WHERE json_extract(w.plan,'$.voyage') IS NOT NULL AND (w.state='paused' OR (json_extract(w.plan,'$.voyage.route')='chart' AND (json_extract(w.plan,'$.voyage.scheduled') IS NOT 0 OR (w.state='walking' AND NOT EXISTS(SELECT 1 FROM geo_water_boats b WHERE b.owner=coalesce(l.character_id,w.character_id) AND json_extract(b.details,'$.course.walk')=coalesce(l.departure,w.departure))))) OR (json_extract(w.plan,'$.voyage.route') IS NOT 'chart' AND NOT EXISTS(SELECT 1 FROM geo_water_bookings t WHERE t.leader=coalesce(l.character_id,w.character_id)
       AND t.departure=coalesce(l.departure,w.departure) AND t.route=json_extract(w.plan,'$.voyage.route')))))`,
      )
      .get()
  )
    throw Error("Inconsistent water passage, vessel or passenger booking.");
  if (
    walks &&
    db
      .prepare(
        `SELECT 1 FROM geo_walks w LEFT JOIN geo_journeys j
    ON j.character_id=w.character_id AND j.departure=w.departure
    WHERE j.status IS NULL OR (w.state IN ('walking','paused'))<>(j.status='travelling')
      OR (w.state='arrived' AND (j.status<>'arrived' OR j.ended_ms<>w.arrival_ms))
      OR (w.state='replaced' AND j.status<>'superseded')
      OR (${visits ? "NOT EXISTS(SELECT 1 FROM geo_walk_ends e WHERE e.character_id=w.character_id AND e.departure=w.departure)" : "1"} AND (
        json_extract(w.plan,'$.destination.hexId') IS NOT j.destination_hex
      OR json_extract(w.plan,'$.destination.cellKey') IS NOT j.destination_cell
      OR json_extract(w.plan,'$.destination.siteId') IS NOT j.destination_site))
      ${
        visits
          ? `OR EXISTS(SELECT 1 FROM geo_walk_ends e WHERE e.character_id=w.character_id AND e.departure=w.departure
        AND (w.state<>'arrived' OR json_extract(w.plan,'$.voyage') IS NOT NULL
          OR NOT EXISTS(SELECT 1 FROM json_each(w.plan,'$.path') p WHERE p.value=substr(e.hex_id,instr(e.hex_id,'/')+1) OR p.value=e.cell_key)))`
          : ""
      }
      OR json_array_length(w.plan,'$.legs') IS NOT 2*(json_array_length(w.plan,'$.path')-1)
      OR EXISTS(SELECT 1 FROM json_each(w.plan,'$.legs') l
        WHERE coalesce(json_extract(l.value,'$.miles'),0)<=0 OR coalesce(json_extract(l.value,'$.milesPerDay'),0)<=0)
      OR EXISTS(SELECT 1 FROM geo_walk_nights n WHERE n.character_id=w.character_id AND n.departure=w.departure
        AND (n.night_ms<j.started_ms OR n.night_ms>=coalesce(w.next_ms,w.arrival_ms,j.ended_ms)))
      LIMIT 1`,
      )
      .get()
  )
    throw Error("Inconsistent timed walk or overnight history.");
  if (
    hasKnowledge &&
    db
      .prepare(
        `SELECT 1 WHERE EXISTS (
    SELECT 1 FROM geo_sight_grants g JOIN geo_movements v ON v.character_id=g.character_id AND v.version=g.visit
    JOIN geo_sight_facts f ON f.id=g.fact_id
    WHERE v.operation='depart' OR v.hex_id<>f.hex_id OR v.cell_key IS NOT NULL OR v.site_id IS NOT NULL
    OR (g.enabled=1 AND f.observable=0))
    OR EXISTS(SELECT 1 FROM geo_sight_memory m JOIN geo_sight_facts f ON f.id=m.fact_id
    JOIN geo_movements v ON v.character_id=m.character_id AND v.version=m.visit
    WHERE f.observable=0 OR v.operation='depart' OR v.hex_id<>m.hex_id OR m.hex_id<>f.hex_id
    OR m.cell_key IS NOT f.cell_key OR m.site_id IS NOT f.site_id
    OR CASE WHEN v.cell_key IS NULL AND v.site_id IS NULL THEN NOT EXISTS(
      SELECT 1 FROM geo_sight_grants g JOIN geo_sight_facts d ON d.id=g.fact_id WHERE g.character_id=m.character_id
      AND g.visit=m.visit AND g.enabled=1 AND d.cell_key IS m.cell_key AND d.site_id IS m.site_id)
      ELSE v.cell_key IS NOT m.cell_key OR v.site_id IS NOT m.site_id END)`,
      )
      .get()
  )
    throw Error("Inconsistent character knowledge history.");
  if (
    db
      .prepare(
        `SELECT 1 WHERE
      (SELECT count(*) FROM geo_campaign)<>1 OR
      (SELECT count(*) FROM geo_hexes WHERE region_id='damocles')<>424 OR
      (SELECT count(*) FROM geo_printed_labels p JOIN geo_hexes h ON h.id=p.hex_id WHERE h.region_id='damocles')<>40 OR
      EXISTS(SELECT 1 FROM geo_local_maps m WHERE
       (SELECT count(*) FROM geo_cells c WHERE c.hex_id=m.hex_id)<>61) OR
      EXISTS(SELECT 1 FROM geo_cells WHERE cell_key NOT IN (SELECT cell_key FROM geo_grid))`,
      )
      .get()
  )
    throw Error("Incomplete geographical data or invalid local coordinates.");
}
function verifyBotDelegation(db, names) {
  if (
    !names.has("bot_delegations") &&
    !(
      names.has("d1_migrations") &&
      db
        .prepare(
          "SELECT 1 FROM d1_migrations WHERE name='0047_campaign_bot.sql'",
        )
        .get()
    )
  )
    return;
  requireDefinitions(db, "Campaign Bot", [
    "bot_delegations",
    "bot_grant_next",
    "bot_grant_keep",
    "bot_grant_fixed",
    "bot_approved_versions",
    "bot_approved_sequence",
    "bot_approved_events",
  ]);
  if (
    db
      .prepare(
        `SELECT 1 FROM bot_delegations g LEFT JOIN bot_delegations p
    ON p.revision=g.revision-1 WHERE (g.revision>1 AND p.revision IS NULL)
    OR g.enabled=coalesce(p.enabled,0) LIMIT 1`,
      )
      .get()
  )
    throw Error("Inconsistent Campaign Bot delegation history.");
}
function verifyBotDrafts(db, names) {
  if (
    names.has("bot_actions") ||
    (names.has("d1_migrations") &&
      db
        .prepare(
          "SELECT 1 FROM d1_migrations WHERE name='0061_bot_actions.sql'",
        )
        .get())
  ) {
    requireDefinitions(db, "Campaign Bot activity", [
      "bot_actions",
      "bot_actions_recent",
      "bot_actions_keep",
      "bot_actions_fixed",
    ]);
    if (
      db
        .prepare(
          `SELECT 1 FROM bot_actions b
    LEFT JOIN bot_delegations g ON g.revision=b.grant_revision
    WHERE g.actor_id IS NOT b.dm_id OR g.enabled IS NOT 1 OR
    (b.kind='chat' AND NOT EXISTS(SELECT 1 FROM geo_dialogue_lines d WHERE d.thread=b.subject AND d.revision=b.result AND d.actor_id=b.dm_id AND b.turn+1=b.result)
      ${names.has("order_chat_lines") ? "AND NOT EXISTS(SELECT 1 FROM order_chat_lines d WHERE d.thread=b.subject AND d.revision=b.result AND d.actor_id=b.dm_id AND b.turn+1=b.result)" : ""}
      ${names.has("adventure_lines") ? "AND NOT EXISTS(SELECT 1 FROM adventure_lines d WHERE d.thread=b.subject AND d.revision=b.result AND d.actor_id=b.dm_id AND b.turn+1=b.result)" : ""}
      ${names.has("diplomacy_lines") ? "AND NOT EXISTS(SELECT 1 FROM diplomacy_lines d WHERE d.thread=b.subject AND d.revision=b.result AND d.actor_id=b.dm_id AND b.turn+1=b.result)" : ""}) OR
    (b.kind='letter' AND NOT EXISTS(SELECT 1 FROM mail_messages m WHERE m.thread_id=b.subject AND m.id=b.result AND m.reply_to=b.turn AND m.author_id=b.dm_id)) OR
    (b.kind='map' AND NOT EXISTS(SELECT 1 FROM geo_editor_maps m WHERE m.hex_id=b.subject AND m.version>=b.result AND b.turn+1=b.result)) LIMIT 1`,
        )
        .get()
    )
      throw Error("Invalid Campaign Bot activity.");
  }
  if (
    !names.has("bot_drafts") &&
    !(
      names.has("d1_migrations") &&
      db
        .prepare(
          "SELECT 1 FROM d1_migrations WHERE name='0048_campaign_drafts.sql'",
        )
        .get()
    )
  )
    return;
  requireDefinitions(db, "Campaign Bot drafts", [
    "bot_drafts",
    "open_bot_drafts",
    "bot_drafts_queue",
    "bot_draft_next",
    "bot_draft_fixed",
    "bot_draft_keep",
  ]);
  if (
    db
      .prepare(
        `SELECT 1 FROM bot_drafts d
 LEFT JOIN bot_delegations g ON g.revision=d.grant_revision
 LEFT JOIN bot_drafts p ON p.id=d.id AND p.revision=d.revision-1
 WHERE g.actor_id IS NOT d.dm_id OR g.enabled IS NOT 1
 OR (d.revision=1 AND (d.origin<>'bot' OR d.state<>'pending'))
 OR (d.revision>1 AND (d.origin<>'dm' OR p.state IS NOT 'pending' OR p.dm_id<>d.dm_id OR p.grant_revision<>d.grant_revision
     OR p.audience<>d.audience OR p.seq>=d.seq OR (d.state<>'pending' AND d.draft<>p.draft)))
 OR (d.state='approved' AND CASE json_extract(d.draft,'$.kind') WHEN 'ruling'
   THEN NOT EXISTS(SELECT 1 FROM ruling_events r WHERE r.dm_id=d.dm_id AND r.command_id=d.delivery_id AND r.published=1)
   ELSE NOT EXISTS(SELECT 1 FROM mail_messages m WHERE m.author_id=d.dm_id AND m.command_id=d.delivery_id) END)
 LIMIT 1`,
      )
      .get()
  )
    throw Error("Inconsistent Campaign Bot draft history or missing delivery.");
}
function verifyChronicle(db, names) {
  if (
    !["campaign_entries", "dm_notes", "dm_actions"].some((name) =>
      names.has(name),
    ) &&
    !(
      names.has("d1_migrations") &&
      db
        .prepare(
          "SELECT 1 FROM d1_migrations WHERE name='0046_campaign_log.sql'",
        )
        .get()
    )
  )
    return;
  requireDefinitions(
    db,
    "campaign log",
    [
      "campaign_entries",
      "campaign_days",
      "campaign_entry_check",
      "campaign_entry_fixed",
      "campaign_entry_keep",
      "current_campaign_entries",
      "campaign_sources",
      "dm_notes",
      "dm_note_author",
      "dm_note_subject",
      "dm_note_revision",
      "dm_note_fixed",
      "dm_note_keep",
      "current_dm_notes",
      "dm_actions",
      "dm_action_time",
      "dm_action_fixed",
      "dm_action_keep",
      "log_schedule_created",
      "log_schedule_changed",
    ],
    names.has("geo_travel_edits")
      ? {}
      : {
          "trigger:log_schedule_changed":
            "JY95CjEvg7L8gjVcF3HIBLOqUeEQValLfJHAZfpytFM=",
        },
  );
  if (
    db
      .prepare(
        `SELECT 1 FROM dm_notes n LEFT JOIN dm_notes p
    ON p.actor_id=n.actor_id AND p.id=n.id AND p.revision=n.revision-1
    WHERE (n.revision=1 AND n.archived=1) OR (n.revision>1 AND (p.seq IS NULL OR p.seq>=n.seq)) LIMIT 1`,
      )
      .get()
  )
    throw Error("Inconsistent private note history.");
  // Reconcile the first draft to the sent outcomes. A PC can change names
  // later, so only compare the saved names across the log's own revisions.
  if (
    db
      .prepare(
        `SELECT 1 FROM campaign_sources s LEFT JOIN campaign_entries e
    ON e.id='ruling-'||s.source_id AND e.revision=1
    WHERE e.seq IS NULL OR e.actor_id<>s.dm_id OR e.command_id IS NOT NULL OR e.saved_ms<>s.saved_ms
    OR e.title<>s.title OR e.body<>'' OR e.world_day<>'' OR e.day<>date(s.saved_ms/1000,'unixepoch')
    OR json_array_length(e.people)<>json_array_length(s.people) OR EXISTS (
      SELECT 1 FROM json_each(s.people) a LEFT JOIN json_each(e.people) b ON a.key=b.key
      WHERE json_extract(a.value,'$.id') IS NOT json_extract(b.value,'$.id')
      OR json_extract(a.value,'$.outcome') IS NOT json_extract(b.value,'$.outcome')
    ) LIMIT 1`,
      )
      .get() ||
    db
      .prepare(
        `SELECT 1 FROM campaign_entries e
    LEFT JOIN campaign_entries p ON p.id=e.id AND p.revision=e.revision-1
    WHERE (e.revision=1 AND e.source_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM campaign_sources s WHERE s.source_id=e.source_id))
    OR (e.revision>1 AND (p.seq IS NULL OR p.seq>=e.seq OR p.source_id IS NOT e.source_id
      OR json_array_length(e.people)<>json_array_length(p.people)))
    OR EXISTS (SELECT 1 FROM json_each(e.people) a LEFT JOIN json_each(p.people) b ON a.key=b.key
      WHERE json_type(a.value,'$.name') IS NOT 'text' OR json_type(a.value,'$.outcome') IS NOT 'text'
      OR (e.revision>1 AND (json_extract(a.value,'$.id') IS NOT json_extract(b.value,'$.id')
      OR json_extract(a.value,'$.name') IS NOT json_extract(b.value,'$.name'))))
    LIMIT 1`,
      )
      .get()
  )
    throw Error("Inconsistent campaign log history or missing event draft.");
}
function verifyReminders(db, names) {
  if (
    !names.has("dm_reminders") &&
    !(
      names.has("d1_migrations") &&
      db
        .prepare(
          "SELECT 1 FROM d1_migrations WHERE name='0045_dm_reminders.sql'",
        )
        .get()
    )
  )
    return;
  requireDefinitions(db, "DM reminder", [
    "dm_reminders",
    "dm_reminder_version",
    "dm_reminder_fixed",
    "dm_reminder_keep",
    "dm_reminder_date",
    "open_dm_reminders",
  ]);
  if (
    db
      .prepare(
        `SELECT 1 FROM dm_reminders r LEFT JOIN dm_reminders p
     ON p.dm_id=r.dm_id AND p.id=r.id AND p.version=r.version-1
     WHERE (r.version>1 AND (p.id IS NULL OR p.done=1))
     OR (r.done=1 AND (p.id IS NULL OR r.title<>p.title OR r.note<>p.note OR r.due_ms<>p.due_ms))
     LIMIT 1`,
      )
      .get()
  )
    throw Error("Inconsistent private reminder history.");
}
function verifyEventResolution(db, names) {
  const upgraded =
    names.has("ruling_participants") ||
    names.has("ruling_effects") ||
    (names.has("d1_migrations") &&
      db
        .prepare(
          "SELECT 1 FROM d1_migrations WHERE name='0044_event_resolution.sql'",
        )
        .get());
  if (!upgraded) return;
  requireDefinitions(db, "event resolution", [
    "ruling_participants",
    "ruling_effects",
    "ruling_participant_check",
    "ruling_participant_fixed",
    "ruling_participant_keep",
    "ruling_effect_fixed",
    "ruling_effect_keep",
    "notice_scouting",
    "scouting_followups",
    "dm_ruling_queue",
    "additional_outcomes",
    "group_calendar",
    "group_release_guard",
  ]);
  if (
    db
      .prepare(
        `
    SELECT 1 FROM ruling_events c
    LEFT JOIN ruling_participants a ON a.child_id=c.id AND a.child_revision=c.revision
    LEFT JOIN ruling_events p ON p.id=a.parent_id AND p.revision=a.parent_revision
    WHERE c.id GLOB 'participant-*' AND (p.id IS NULL OR p.dm_id<>c.dm_id OR p.title<>c.title
      OR p.published<>c.published OR p.character_id=c.character_id OR p.id GLOB 'participant-*')
    UNION ALL
    SELECT 1 FROM ruling_participants a JOIN ruling_events c ON c.id=a.child_id
    GROUP BY a.parent_id,a.parent_revision,c.character_id HAVING count(*)>1
    UNION ALL
    SELECT 1 FROM ruling_effects e JOIN ruling_events r USING(id,revision)
    WHERE r.published<>(e.preview IS NOT NULL)
      OR (r.published AND (
        (json_extract(e.effect,'$.xp')<>0) IS NOT (e.xp_command IS NOT NULL)
        OR (json_extract(e.effect,'$.hp')<>0) IS NOT (e.hp_command IS NOT NULL)
        OR (e.xp_command IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM progress_events x WHERE x.actor_id=r.dm_id AND x.character_id=r.character_id AND x.command_id=e.xp_command))
        OR (e.hp_command IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM command_receipts h WHERE h.actor_id=r.dm_id AND h.character_id=r.character_id
          AND h.action='sheet.update' AND h.mutation_id=e.hp_command))))
    LIMIT 1`,
      )
      .get()
  )
    throw Error("Inconsistent event resolution history.");
}
function verifyMail(db, names) {
  const quietReviews =
    names.has("geo_troop_stops") ||
    (names.has("d1_migrations") &&
      db
        .prepare(
          "SELECT 1 FROM d1_migrations WHERE name='0094_quiet_sheet_reviews.sql'",
        )
        .get());
  const hasProprietors =
    names.has("npc_chat_links") ||
    db
      .prepare(
        "SELECT 1 FROM pragma_table_info('npc_sources') WHERE name='assignment'",
      )
      .get() ||
    (names.has("d1_migrations") &&
      db
        .prepare(
          "SELECT 1 FROM d1_migrations WHERE name='0097_service_proprietors.sql'",
        )
        .get());
  const pricedMagic =
    (names.has("mail_rates") &&
      db
        .prepare(
          "SELECT 1 FROM pragma_table_info('mail_rates') WHERE name='magic'",
        )
        .get()) ||
    (names.has("d1_migrations") &&
      db
        .prepare(
          "SELECT 1 FROM d1_migrations WHERE name='0080_magical_postage.sql'",
        )
        .get());
  const hasPostage =
    names.has("mail_postage") ||
    names.has("mail_rates") ||
    names.has("mail_addresses") ||
    (names.has("d1_migrations") &&
      db
        .prepare(
          "SELECT 1 FROM d1_migrations WHERE name='0068_correspondence.sql'",
        )
        .get());
  const objects = db
    .prepare(
      "SELECT name,type,sql FROM sqlite_master WHERE name GLOB 'mail_*' OR name GLOB 'notice_*' OR name GLOB 'npc_*'",
    )
    .all();
  if (
    !objects.length &&
    !(
      names.has("d1_migrations") &&
      db
        .prepare(
          "SELECT 1 FROM d1_migrations WHERE name='0033_communications.sql'",
        )
        .get()
    )
  )
    return;
  const fail = () => {
    throw Error("Incomplete or inconsistent correspondence history.");
  };
  const definitions = new Map(
    objects.map((o) => [o.type + ":" + o.name, o.sql]),
  );
  const manifest = JSON.parse(
    readFileSync(join(root, "worker/schemaManifest.json"), "utf8"),
  );
  const hasDispatch =
    objects.some((o) => o.name.startsWith("mail_dispatch")) ||
    (names.has("d1_migrations") &&
      db
        .prepare(
          "SELECT 1 FROM d1_migrations WHERE name='0036_delivery_scheduling.sql'",
        )
        .get());
  const playerDispatch =
    hasDispatch &&
    names.has("d1_migrations") &&
    db
      .prepare(
        "SELECT 1 FROM d1_migrations WHERE name='0037_player_delivery.sql'",
      )
      .get();
  const replyObject = (name) =>
    name.startsWith("mail_reply_") ||
    name === "mail_dm_threads" ||
    name === "mail_latest_arrival";
  const hasReplies =
    objects.some((o) => replyObject(o.name)) ||
    (names.has("d1_migrations") &&
      db
        .prepare(
          "SELECT 1 FROM d1_migrations WHERE name='0043_mail_replies.sql'",
        )
        .get());
  const hasHistoryIndexes =
    objects.some((o) => o.name.startsWith("mail_history_")) ||
    (names.has("d1_migrations") &&
      db
        .prepare(
          "SELECT 1 FROM d1_migrations WHERE name='0039_mail_history.sql'",
        )
        .get());
  const hasAlerts =
    objects.some((o) => o.name.startsWith("mail_alert_")) ||
    (names.has("d1_migrations") &&
      db
        .prepare(
          "SELECT 1 FROM d1_migrations WHERE name='0038_mail_alerts.sql'",
        )
        .get());
  const hasNpcs =
    objects.some((o) => o.name.startsWith("npc_")) ||
    (names.has("d1_migrations") &&
      db
        .prepare(
          "SELECT 1 FROM d1_migrations WHERE name='0035_npc_correspondence.sql'",
        )
        .get());
  const hasNotices =
    objects.some((o) => o.name.startsWith("notice_")) ||
    (names.has("d1_migrations") &&
      db
        .prepare(
          "SELECT 1 FROM d1_migrations WHERE name='0034_campaign_notices.sql'",
        )
        .get());
  for (const [key, expected] of Object.entries(manifest.objects)) {
    const name = key.split(":")[1];
    // Checked with the event tables so backups made before 0044 still restore.
    if (name === "notice_scouting") continue;
    if (!hasProprietors && /^npc_(service_|chat_link)/.test(name)) continue;
    if (!hasReplies && replyObject(name)) continue;
    if (!hasHistoryIndexes && name.startsWith("mail_history_")) continue;
    if (!hasAlerts && name.startsWith("mail_alert_")) continue;
    if (!hasDispatch && name.startsWith("mail_dispatch")) continue;
    if (!hasPostage && /^mail_(postage|rates|addresses)/.test(name)) continue;
    if (
      !name.startsWith("mail_") &&
      !(hasNpcs && name.startsWith("npc_")) &&
      !(hasNotices && name.startsWith("notice_"))
    )
      continue;
    const sql = definitions.get(key);
    // Verify older backups against the exact pre-0080 pair of table definitions.
    if (
      !pricedMagic &&
      (key === "table:mail_rates" || key === "table:mail_postage")
    ) {
      const original =
        key === "table:mail_rates"
          ? "TLGFEUX9_YUEXcNYLnTg0xCLa7kMp_GoUuu7AJq_Lm4="
          : "l5FUMGlMCuoZOIv_Itfrt492hwdGZuF5wLqYyayWlfg=";
      if (
        !sql ||
        createHash("sha256").update(schemaText(sql)).digest("base64url") +
          "=" !==
          original
      )
        fail();
      continue;
    }
    // Keep pre-0036 backups verifiable against their original release guard.
    if (
      !playerDispatch &&
      name === "mail_dispatch_targets" &&
      sql &&
      createHash("sha256").update(schemaText(sql)).digest("base64url") + "=" ===
        "wRvjsTkFlSw8qMQ_B1Z1sEzbX4VPDX-9FuW4PxEbfvY="
    )
      continue;
    if (
      !quietReviews &&
      name === "notice_decision" &&
      sql &&
      createHash("sha256").update(schemaText(sql)).digest("base64url") + "=" ===
        "Tsi1VSWBgxM0fApT5SoeNV9RG_CBXWq1n7Xz-YveDIU="
    )
      continue;
    const fingerprint =
      !hasProprietors && name === "npc_sources"
        ? "Rt7BmRljQBtlem6HuamLEWOwubb3mo24oPTtYt-mUW4="
        : !names.has("ruling_events") && name === "notice_bill"
          ? "ynPDNFl3fDyq1oJ0Qvqo9ZRkw-dcsK8XpAJWhE3pnxM="
          : !hasHistoryIndexes && name === "mail_unread"
            ? "RuZ870kii8WY7hEU_whueQXq-dMNwpNTHVJ91t4CAl0="
            : !hasDispatch && name === "mail_delivery_change"
              ? "As4kdfsUC0a4KKMRh0pPpCdsOfUaLgGdF_YAGKjOLAg="
              : expected;
    if (
      !sql ||
      createHash("sha256").update(schemaText(sql)).digest("base64url") + "=" !==
        fingerprint
    )
      fail();
  }
  if (
    hasAlerts &&
    db
      .prepare(
        `SELECT 1 FROM mail_alert_events e
    LEFT JOIN mail_deliveries d USING(message_id,player_id)
    LEFT JOIN mail_alert_preferences p USING(player_id)
    WHERE d.delivered_ms IS NULL OR p.version IS NULL OR e.pref_version>p.version
    UNION ALL SELECT 1 FROM mail_alert_events GROUP BY player_id HAVING max(seq)<>count(*) LIMIT 1`,
      )
      .get()
  )
    fail();
  if (hasPostage) {
    if (!db.prepare("SELECT 1 FROM mail_rates WHERE id=1").get()) fail();
    const paid =
      db.prepare(`SELECT p.*,m.release_ms,m.request_hash,a.voice,s.due_ms,s.state,
     e.request_hash AS expense_hash,e.changes
     FROM mail_postage p JOIN mail_messages m ON m.id=p.message_id
     JOIN mail_members a ON a.thread_id=m.thread_id AND a.player_id=m.author_id
     LEFT JOIN mail_dispatch s ON s.message_id=m.id
     LEFT JOIN finance_accounts f ON f.kind='character' AND f.entity_id=a.character_id AND f.slot='primary'
     LEFT JOIN account_events e ON e.account_id=f.id AND e.actor_id=m.author_id AND e.command_id='post:'||m.command_id`);
    for (const p of paid.iterate()) {
      if (
        p.release_ms !== (Math.max(p.arrival ?? 0, p.requested ?? 0) || null) ||
        (p.arrival && p.due_ms < p.arrival) ||
        (p.voice === "character" && p.price > 0) !== (p.transaction_id !== null)
      )
        fail();
      if (p.transaction_id) {
        const tx = p.changes && JSON.parse(p.changes).transactions?.[0];
        if (
          !tx ||
          p.expense_hash !== p.request_hash ||
          tx.transactionId !== p.transaction_id ||
          !tx.gameAction ||
          -purseValueInCopper(tx.coins) !== p.price * coinValueInCopper.sp
        )
          fail();
      }
    }
  }
  if (hasDispatch) {
    // Reconcile initial receipts, each later edit, and the materialized queue.
    if (
      db
        .prepare(
          `SELECT 1 FROM mail_messages m LEFT JOIN mail_dispatch s ON s.message_id=m.id
       WHERE (m.release_ms IS NULL)<>(s.message_id IS NULL)
       OR s.version<>(SELECT count(*) FROM mail_dispatch_log l WHERE l.message_id=m.id)
       OR (s.message_id IS NOT NULL AND NOT EXISTS(
          SELECT 1 FROM mail_dispatch_log l WHERE l.message_id=m.id AND l.version=s.version
          AND l.due_ms=s.due_ms AND l.changed_ms=s.changed_ms AND l.state=s.state))
       UNION ALL
       SELECT 1 FROM mail_dispatch_log l JOIN mail_messages m ON m.id=l.message_id
       LEFT JOIN mail_dispatch_log p ON p.message_id=l.message_id AND p.version=l.version-1
       WHERE l.state NOT IN ('scheduled','released','canceled')
         OR (l.version=1 AND (l.due_ms<>m.release_ms OR l.changed_ms<>m.sent_ms OR l.state<>'scheduled'))
         OR (l.version>1 AND (p.state IS NOT 'scheduled' OR l.changed_ms<p.changed_ms
           OR (l.state='scheduled' AND l.due_ms<=l.changed_ms)
           OR (l.state='canceled' AND l.due_ms<>p.due_ms)
           OR (l.state='released' AND (l.due_ms>l.changed_ms OR l.due_ms NOT IN (p.due_ms,l.changed_ms)))))
       UNION ALL
       SELECT 1 FROM mail_deliveries d JOIN mail_dispatch s ON s.message_id=d.message_id
       WHERE d.delivered_ms IS NOT NULL AND (s.state<>'released' OR d.delivered_ms>s.changed_ms OR d.delivered_ms<s.due_ms)
       UNION ALL
       SELECT 1 FROM npc_decisions q JOIN npc_answers a USING(thread_id)
       WHERE NOT EXISTS (SELECT 1 FROM mail_deliveries d JOIN mail_messages m ON m.id=a.message_id
          WHERE d.message_id=q.message_id AND d.delivered_ms<=m.sent_ms)
       LIMIT 1`,
        )
        .get()
    )
      fail();
  }
  // Restore inserts rows before triggers. Check the complete, fixed audience,
  // including held messages and the absence of a copy for the sender.
  if (
    db
      .prepare(
        `SELECT 1 FROM mail_messages m
  WHERE (SELECT count(*) FROM mail_deliveries d WHERE d.message_id=m.id)
     <> (SELECT count(*) FROM mail_members a WHERE a.thread_id=m.thread_id AND a.player_id IS NOT m.author_id)
  OR (m.reply_to IS NOT NULL AND NOT EXISTS(
       SELECT 1 FROM mail_deliveries d WHERE d.message_id=m.reply_to AND d.player_id=m.author_id AND d.delivered_ms<=m.sent_ms))
  LIMIT 1`,
      )
      .get() ||
    db
      .prepare(
        `SELECT 1 FROM mail_deliveries d JOIN mail_messages m ON m.id=d.message_id
  WHERE d.player_id=m.author_id OR (m.release_ms IS NULL AND d.delivered_ms IS NOT m.sent_ms)
    ${hasDispatch ? "" : "OR d.delivered_ms<m.release_ms"} LIMIT 1`,
      )
      .get()
  )
    fail();
  // A dismissal increments the mailbox cursor without editing a delivery.
  // Check the immutable participants, even for a now archived character.
  if (
    hasReplies &&
    db
      .prepare(
        `SELECT 1 FROM mail_reply_dismissals x
    JOIN mail_deliveries d USING(message_id,player_id,thread_id)
    JOIN mail_members a USING(thread_id,player_id)
    JOIN mail_threads t ON t.id=x.thread_id
    WHERE d.delivered_ms IS NULL OR t.kind<>'letter' OR a.voice NOT IN ('npc','dm')
       OR EXISTS(SELECT 1 FROM npc_answers n WHERE n.message_id=x.message_id)
    LIMIT 1`,
      )
      .get()
  )
    fail();
  const totals = `WITH changes AS (SELECT player_id,version FROM mail_deliveries
    ${hasReplies ? "UNION ALL SELECT player_id,1 FROM mail_reply_dismissals" : ""}),
    totals AS (SELECT player_id,sum(version) n FROM changes GROUP BY player_id HAVING sum(version)>0)`;
  if (
    db
      .prepare(
        `${totals}
    SELECT player_id,n FROM totals EXCEPT SELECT player_id,version FROM mail_versions`,
      )
      .get() ||
    db
      .prepare(
        `${totals} SELECT player_id,version FROM mail_versions EXCEPT SELECT player_id,n FROM totals`,
      )
      .get()
  )
    fail();
  if (
    hasNotices &&
    db
      .prepare(
        `SELECT 1 FROM notice_events n LEFT JOIN mail_messages m ON m.thread_id=n.thread_id
     LEFT JOIN mail_members a ON a.thread_id=n.thread_id AND a.player_id=n.player_id
     WHERE n.message_id IS NOT m.id OR (n.message_id IS NOT NULL AND (
       n.player_id IS NOT m.notice_for OR n.topic IS NOT m.source_kind OR cast(n.id AS TEXT) IS NOT m.source_id
       OR n.revision IS NOT m.source_revision OR n.character_id IS NOT a.character_id OR n.ready_ms IS NOT m.sent_ms))
     UNION ALL SELECT 1 FROM mail_messages m WHERE m.thread_id GLOB 'event-*' AND m.author_id IS NULL
       AND NOT EXISTS (SELECT 1 FROM notice_events n WHERE n.message_id=m.id) LIMIT 1`,
      )
      .get()
  )
    fail();
  const decisions = new Map();
  if (
    hasProprietors &&
    db
      .prepare(
        `SELECT 1 FROM npc_chat_links c JOIN npc_sources s ON s.npc_id=c.npc_id
      JOIN geo_dialogue_lines l ON l.id=c.first_line
      WHERE s.dm_id<>c.dm_id OR l.revision<>1 OR l.service_id IS NULL LIMIT 1`,
      )
      .get()
  )
    fail();
  if (hasNpcs) {
    for (const d of db.prepare("SELECT * FROM npc_decisions").iterate())
      decisions.set(d.message_id, {
        thread: d.thread_id,
        decision: { choices: JSON.parse(d.choices) },
      });
    for (const a of db.prepare("SELECT * FROM npc_answers").iterate())
      decisions.set(a.message_id, {
        thread: a.thread_id,
        decision: { choice: a.choice },
      });
    if (
      db
        .prepare(
          "SELECT 1 FROM npc_sources s JOIN mail_npcs n ON n.id=s.npc_id WHERE s.dm_id<>n.dm_id",
        )
        .get()
    )
      fail();
  }
  if (hasNpcs) {
    // A conversation-only NPC cannot be reused as a contact, or change
    // signatures between messages. Its address is bound to the opening send.
    for (const n of db
      .prepare(
        `SELECT n.*,m.thread_id,m.author_id,m.command_id,
      (SELECT count(*) FROM mail_members WHERE npc_id=n.id) uses,
      EXISTS(SELECT 1 FROM npc_contacts WHERE npc_id=n.id) granted,
      EXISTS(SELECT 1 FROM npc_sources WHERE npc_id=n.id) linked
      FROM mail_npcs n LEFT JOIN mail_members a ON a.npc_id=n.id
      LEFT JOIN mail_messages m ON m.id=(SELECT min(id) FROM mail_messages WHERE thread_id=a.thread_id)
      WHERE n.id GLOB 'mask-*'`,
      )
      .iterate()) {
      const key =
        createHash("sha256")
          .update(JSON.stringify([n.dm_id, n.command_id, n.name, n.title]))
          .digest("base64url") + "=";
      if (
        n.uses !== 1 ||
        n.granted ||
        n.linked ||
        n.author_id !== n.dm_id ||
        n.id !== "mask-" + key ||
        n.portrait_ref !== null ||
        db
          .prepare(
            "SELECT 1 FROM mail_messages WHERE thread_id=? AND author_id=? AND (sender_name<>? OR sender_title IS NOT ? OR sender_portrait IS NOT NULL)",
          )
          .get(n.thread_id, n.dm_id, n.name, n.title)
      )
        fail();
    }
  }
  const getMembers = db.prepare(
    "SELECT player_id,voice,character_id,npc_id FROM mail_members WHERE thread_id=?",
  );
  const getMessages = db.prepare(
    "SELECT * FROM mail_messages WHERE thread_id=? ORDER BY id",
  );
  const readPostage = hasPostage
    ? db.prepare(
        "SELECT method,price,arrival,requested FROM mail_postage WHERE message_id=?",
      )
    : null;
  for (const thread of db.prepare("SELECT * FROM mail_threads").iterate()) {
    const members = getMembers
      .all(thread.id)
      .map((m) => [m.player_id, m.voice, m.character_id, m.npc_id])
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    if (thread.kind === "notice" ? members.length !== 1 : members.length < 2)
      fail();
    let first = true;
    for (const m of getMessages.iterate(thread.id)) {
      if (
        (decisions.has(m.id) && decisions.get(m.id).thread !== m.thread_id) ||
        (thread.kind === "notice") !== (m.author_id === null) ||
        (thread.kind === "announcement" &&
          (!first ||
            !members.some(
              ([id, voice]) => id === m.author_id && voice === "dm",
            )))
      )
        fail();
      const postage = readPostage?.get(m.id);
      const request = {
        threadId: m.thread_id,
        ...(postage ? { postage } : {}),
        ...(decisions.has(m.id)
          ? { decision: decisions.get(m.id).decision }
          : {}),
        commandId: m.command_id,
        body: m.body,
        releaseMs: m.release_ms,
        replyTo: m.reply_to,
        author: m.author_id,
        recipient: m.notice_for,
        source:
          m.source_kind === null
            ? null
            : {
                kind: m.source_kind,
                id: m.source_id,
                revision: m.source_revision,
              },
        opening: first
          ? { kind: thread.kind, subject: thread.subject, members }
          : null,
      };
      if (
        createHash("sha256")
          .update(canonicalJSON(request))
          .digest("base64url") +
          "=" !==
        m.request_hash
      )
        fail();
      first = false;
    }
    if (first) fail();
  }
}
function validate(db) {
  if (db.prepare("PRAGMA integrity_check").get().integrity_check !== "ok")
    throw Error("SQLite integrity check failed.");
  if (db.prepare("PRAGMA foreign_key_check").all().length)
    throw Error("Backup contains broken foreign-key references.");
  const names = new Set(tables(db).map((t) => t.name));
  verifyEventResolution(db, names);
  verifyReminders(db, names);
  verifyChronicle(db, names);
  verifyBotDelegation(db, names);
  verifyBotDrafts(db, names);
  verifyGeography(db, names);
  verifyMail(db, names);
  const conditions = names.has("condition_events")
    ? verifyConditions(db)
    : undefined;
  if (
    !conditions &&
    ((names.has("command_receipts") &&
      db
        .prepare(
          "SELECT 1 FROM command_receipts WHERE action='conditions.change' LIMIT 1",
        )
        .get()) ||
      (names.has("magic_events") &&
        db
          .prepare(
            "SELECT 1 FROM pragma_table_info('magic_events') WHERE name='condition_revision'",
          )
          .get()))
  )
    throw Error("Missing condition history.");
  if (names.has("magic_events")) verifyMagic(db, conditions);
  else if (
    db.prepare("SELECT 1 FROM sqlite_master WHERE name='magic_keep'").get() ||
    (names.has("command_receipts") &&
      db
        .prepare(
          "SELECT 1 FROM command_receipts WHERE action='magic.change' LIMIT 1",
        )
        .get())
  )
    throw Error("Missing magic history.");
  if (names.has("gear_events")) verifyGear(db);
  else if (
    db.prepare("SELECT 1 FROM sqlite_master WHERE name='gear_keep'").get() ||
    (names.has("ledger_entries") &&
      db
        .prepare(
          "SELECT 1 FROM ledger_entries WHERE json_extract(entry,'$.catalogId') IS NOT NULL LIMIT 1",
        )
        .get()) ||
    (names.has("command_receipts") &&
      db
        .prepare(
          "SELECT 1 FROM command_receipts WHERE action IN ('gear.change','world.sell') LIMIT 1",
        )
        .get())
  )
    throw Error("Missing gear history.");
  if (
    names.has("character_sheets") ||
    names.has("character_classes") ||
    db.prepare("SELECT 1 FROM sqlite_master WHERE name='sheet_import'").get()
  ) {
    if (!names.has("character_classes") || !names.has("character_sheets"))
      throw Error("Incomplete character sheet backup.");
    const verified = verifyProgress(db, names);
    verifySheets(db, verified);
    if (
      names.has("sheet_activity") ||
      names.has("sheet_review_details") ||
      names.has("sheet_bot_checks") ||
      db
        .prepare("SELECT 1 FROM sqlite_master WHERE name='activity_sheet'")
        .get()
    ) {
      if (
        !["sheet_activity", "sheet_review_details", "sheet_bot_checks"].every(
          (t) => names.has(t),
        )
      )
        throw Error("Missing sheet review data.");
      verifySheetReviews(db);
    }
    if (verified.size) throw Error("Missing progression snapshot.");
  }
  if (names.has("character_commitments")) {
    const bad = db
      .prepare(
        `SELECT 1 FROM character_commitments k JOIN characters c ON c.id=k.character_id
      WHERE k.released_at IS NULL GROUP BY k.character_id HAVING count(*)>1 OR min(c.active)<>1 LIMIT 1`,
      )
      .get();
    if (
      bad ||
      !db
        .prepare(
          "SELECT 1 FROM sqlite_master WHERE type='index' AND name='one_active_commitment' AND tbl_name='character_commitments'",
        )
        .get()
    )
      throw Error("Invalid character commitment or missing exclusivity index.");
  }
  if (names.has("account_totals") || names.has("ledger_entries"))
    verifyLedgers(db, names);
  if (
    names.has("posting_origins") &&
    db
      .prepare(
        "SELECT 1 FROM account_events e LEFT JOIN posting_origins k USING(account_id,version) WHERE k.origin IS NOT json_extract(e.changes,'$.origin') LIMIT 1",
      )
      .get()
  )
    throw Error("Ledger source mismatch.");
  if (names.has("obligations") || names.has("obligation_events"))
    verifyObligations(db, names);
  for (const table of [
    "players",
    "characters",
    "territories",
    "records",
    "wallet_backups",
    "command_receipts",
    "media_files",
    "media_file_parts",
  ])
    if (!names.has(table))
      throw Error(
        `Backup is incomplete: missing ${table}. Apply file-storage migrations before making a full backup.`,
      );
  for (const file of db
    .prepare("SELECT * FROM media_files WHERE storage='d1'")
    .iterate()) {
    const parts = db
      .prepare(
        "SELECT part,data FROM media_file_parts WHERE file_id=? ORDER BY part",
      )
      .all(file.id);
    if (parts.length !== file.part_count || parts.some((p, i) => p.part !== i))
      throw Error(`File ${file.id} has missing content parts.`);
    const encoded = parts.map((p) => p.data).join("");
    const bytes = Buffer.from(encoded, "base64");
    if (
      encoded.length !== file.encoded_length ||
      bytes.length !== file.byte_length ||
      hash(bytes) !== file.sha256
    )
      throw Error(`File ${file.id} failed its integrity check.`);
  }
  if (names.has("club_documents") && names.has("club_document_parts")) {
    for (const document of db
      .prepare(
        "SELECT id,part_count,encoded_length FROM club_documents WHERE part_count>0",
      )
      .iterate()) {
      const parts = db
        .prepare(
          "SELECT part,data FROM club_document_parts WHERE document_id=? ORDER BY part",
        )
        .all(document.id);
      if (
        parts.length !== document.part_count ||
        parts.some((part, index) => part.part !== index) ||
        parts.reduce((total, part) => total + part.data.length, 0) !==
          document.encoded_length
      )
        throw Error(
          `Club document ${document.id} has missing or incomplete content parts.`,
        );
    }
  }
  for (const table of ["characters", "territories"]) {
    for (const row of db
      .prepare(
        `SELECT id,${table === "characters" ? "id AS character_id" : "character_id"},data FROM ${qi(table)} WHERE active=1`,
      )
      .iterate()) {
      const data = JSON.parse(row.data);
      for (const field of table === "characters"
        ? ["portraitFileId"]
        : ["mapFileId", "poiMapFileId", "workbookFileId"]) {
        if (!String(data[field] || "").startsWith("d1:")) continue;
        const file = db
          .prepare(
            "SELECT id FROM media_files WHERE id=? AND character_id=? AND active=1 AND storage='d1'",
          )
          .get(data[field].slice(3), row.character_id);
        if (!file)
          throw Error(
            `Record ${row.id} references a missing or incorrectly owned D1 file.`,
          );
      }
    }
  }
  const triggers = new Set(
    db
      .prepare("SELECT name FROM sqlite_master WHERE type='trigger'")
      .all()
      .map((t) => t.name),
  );
  // Verify the objects that will process the *next* write as well as the
  // historical rows. Preserve compatibility with pre-finance snapshots.
  const requireObject = (type, name) => {
    if (
      !db
        .prepare("SELECT 1 FROM sqlite_master WHERE type=? AND name=?")
        .get(type, name)
    )
      throw Error("Backup is missing finance " + type + " " + name + ".");
    if (type === "view")
      db.prepare("SELECT * FROM " + qi(name) + " LIMIT 0").all();
  };
  if (names.has("finance_accounts")) {
    requireObject("table", "account_events");
    if (
      db
        .prepare(
          `SELECT 1 FROM (
      SELECT 'character' kind,id FROM characters UNION ALL SELECT 'territory',id FROM territories
    ) entity LEFT JOIN finance_accounts a ON a.entity_id=entity.id AND a.kind=entity.kind AND a.slot='primary'
    WHERE a.id IS NULL LIMIT 1`,
        )
        .get()
    )
      throw Error("Backup is missing a primary finance account.");
  }
  if (names.has("account_access_events")) {
    requireObject("table", "account_totals");
    requireObject("table", "ledger_entries");
    requireObject("view", "current_account_grants");
    requireObject("view", "treasury_access");
  }
  if (
    names.has("obligations") ||
    db
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE name IN ('transfer_command','payment_purses')",
      )
      .get()
  ) {
    requireObject("index", "transfer_command");
    requireObject("view", "payment_purses");
  }
  if (names.has("obligations")) requireObject("view", "current_obligations");
  if (names.has("sheet_activity")) {
    requireObject("index", "activity_latest");
    requireObject("index", "activity_players");
  }
  if (conditions) {
    requireObject("view", "open_conditions");
    requireObject("index", "condition_restrictions");
  }
  if (names.has("ledger_links") || names.has("posting_origins")) {
    requireObject("table", "ledger_links");
    requireObject("view", "ledger_provenance");
    requireObject("view", "traced_ledger");
  }
  for (const name of [
    ...(names.has("finance_events")
      ? ["finance_no_update", "finance_no_delete"]
      : []),
    ...(names.has("account_events")
      ? [
          "finance_new_character",
          "finance_new_territory",
          "finance_fixed_identity",
          "finance_keep_account",
          "finance_legacy_closed",
          "account_events_no_update",
          "account_events_no_delete",
        ]
      : []),
    ...(names.has("ledger_entries")
      ? ["account_event_rollup", "ledger_rollup"]
      : []),
    ...(names.has("account_access_events")
      ? [
          "access_no_update",
          "access_no_delete",
          "access_characters_update",
          "access_characters_delete",
          "access_territories_update",
          "access_territories_delete",
        ]
      : []),
    ...(names.has("obligations")
      ? [
          "obligation_fixed",
          "obligation_keep",
          "obligation_events_fixed",
          "obligation_events_keep",
          "obligation_event_check",
        ]
      : []),
    ...(names.has("ledger_links")
      ? ["ledger_link_insert", "ledger_link_keep", "ledger_link_fixed"]
      : []),
    ...(names.has("posting_origins") ? ["posting_origin_insert"] : []),
    ...(names.has("character_commitments")
      ? [
          "commitment_active",
          "commitment_release",
          "commitment_keep",
          "character_committed",
        ]
      : []),
    ...(names.has("gear_events") ? ["gear_fixed", "gear_keep"] : []),
    ...(names.has("magic_events") ? ["magic_fixed", "magic_keep"] : []),
    ...(conditions ? ["condition_fixed", "condition_keep"] : []),
    ...(names.has("sheet_activity")
      ? [
          "activity_sheet",
          "activity_gear",
          "activity_conditions",
          "activity_magic",
          "activity_progress",
          "activity_fixed",
          "activity_keep",
          "review_match",
          "review_fixed",
          "review_keep",
          "bot_fixed",
          "bot_keep",
        ]
      : []),
    ...(names.has("progress_events")
      ? ["progress_fixed", "progress_keep"]
      : []),
    ...(names.has("finance_accounts") &&
    db
      .prepare("SELECT 1 FROM finance_accounts WHERE id='training:expense'")
      .get()
      ? ["training_no_balance"]
      : []),
    ...(names.has("character_sheets")
      ? [
          "sheet_import",
          "sheet_legacy_class",
          "sheet_keep",
          "sheet_fixed",
          "career_keep",
          "career_fixed",
        ]
      : []),
    "records_clock_insert",
    "records_clock_update",
    "records_clock_delete",
    "territories_clock_insert",
    "territories_clock_update",
    "territories_clock_delete",
    "characters_clock_insert",
    "characters_clock_update",
  ])
    if (!triggers.has(name))
      throw Error(`Backup is missing write-protection trigger ${name}.`);
}
function literal(v) {
  if (v === null) return "NULL";
  if (typeof v === "bigint") return v.toString();
  if (typeof v === "number") {
    if (!Number.isFinite(v)) throw Error("Non-finite number in backup.");
    return String(v);
  }
  if (v instanceof Uint8Array)
    return "X'" + Buffer.from(v).toString("hex") + "'";
  if (typeof v === "string")
    return v.includes("\0")
      ? "CAST(X'" + Buffer.from(v).toString("hex") + "' AS TEXT)"
      : "'" + v.replaceAll("'", "''") + "'";
  throw Error("Unsupported value in database backup.");
}
/** Generate D1-compatible SQL without oversized inline JSON or base64 INSERTs. */
function writeRestore(db, path) {
  const fd = openSync(path, "wx", 0o600);
  let token = 0;
  const write = (sql) => {
    if (Buffer.byteLength(sql) > 90000)
      throw Error("A restore statement exceeds the conservative D1 limit.");
    writeSync(fd, sql + ";\n");
  };
  try {
    write("PRAGMA defer_foreign_keys=ON");
    const all = tables(db);
    if (all.some((t) => t.name === "_pcm_restore_parts"))
      throw Error("Reserved restore staging table exists in the backup.");
    for (const table of all) write(table.sql);
    write(
      'CREATE TABLE "_pcm_restore_parts" (value_id INTEGER,part INTEGER,data TEXT,PRIMARY KEY(value_id,part))',
    );
    for (const table of all)
      for (const row of rows(db, table.name)) {
        const staged = [];
        const values = Object.values(row).map((v) => {
          const text = literal(v);
          if (Buffer.byteLength(text) <= 16000) return text;
          if (typeof v !== "string")
            throw Error(
              "Large binary cells need a separate recovery plan; campaign uploads use text parts.",
            );
          const id = ++token;
          staged.push(id);
          let part = 0;
          for (let offset = 0; offset < v.length;) {
            let end = Math.min(v.length, offset + 8000);
            if (end < v.length && /[\uD800-\uDBFF]/.test(v[end - 1])) end--;
            write(
              `INSERT INTO "_pcm_restore_parts" VALUES(${id},${part++},${literal(v.slice(offset, end))})`,
            );
            offset = end;
          }
          return `(SELECT group_concat(data,'') FROM (SELECT data FROM "_pcm_restore_parts" WHERE value_id=${id} ORDER BY part))`;
        });
        write(
          `INSERT INTO ${qi(table.name)} (${Object.keys(row).map(qi).join(",")}) VALUES(${values.join(",")})`,
        );
        if (staged.length)
          write(
            `DELETE FROM "_pcm_restore_parts" WHERE value_id IN(${staged.join(",")})`,
          );
      }
    write('DROP TABLE "_pcm_restore_parts"');
    // Restore clocks before enabling triggers, so replay cannot change saved revisions.
    for (const object of db
      .prepare(
        "SELECT sql FROM sqlite_master WHERE type IN('index','trigger','view') AND sql IS NOT NULL ORDER BY type,name",
      )
      .all())
      write(object.sql);
    write("PRAGMA defer_foreign_keys=OFF");
  } finally {
    closeSync(fd);
  }
}
/** Both databases are disposable, on disk, and never point at campaign state. */
export function verifyBackup(file, outputDir, expectedHash) {
  const sql = readFileSync(file, "utf8");
  if (expectedHash && hash(sql) !== expectedHash)
    throw Error(
      "Export checksum differs from the original manifest. Restore verification was stopped.",
    );
  const temp = mkdtempSync(join(tmpdir(), "pcm-backup-check-"));
  const source = new DatabaseSync(join(temp, "source.sqlite"));
  let restored;
  try {
    // This command accepts trusted SQL exports, not arbitrary downloaded scripts.
    source.exec("PRAGMA foreign_keys=OFF");
    // Miniflare emits bare statements. Group them in the scratch database
    // to avoid a disk commit per row. Preserve dumps with their own BEGIN.
    const localDump =
      /^\s*PRAGMA\s+defer_foreign_keys\s*=\s*TRUE\s*;\s*CREATE TABLE\b/i.test(
        sql,
      );
    if (localDump) source.exec("BEGIN");
    source.exec(sql);
    if (localDump) source.exec("COMMIT");
    source.exec("PRAGMA foreign_keys=ON");
    validate(source);
    const before = summary(source);
    mkdirSync(outputDir, { mode: 0o700 });
    const restore = join(outputDir, "restore.sql");
    writeRestore(source, restore);
    restored = new DatabaseSync(join(temp, "restored.sqlite"));
    restored.exec("PRAGMA foreign_keys=ON; BEGIN;");
    restored.exec(readFileSync(restore, "utf8"));
    restored.exec("COMMIT");
    validate(restored);
    const after = summary(restored);
    if (JSON.stringify(before) !== JSON.stringify(after))
      throw Error("Restored rows differ from the source backup.");
    const schema = (db) =>
      db
        .prepare(
          "SELECT type,name,tbl_name,sql FROM sqlite_master WHERE sql IS NOT NULL AND type IN('table','index','trigger','view') ORDER BY type,name",
        )
        .all()
        .filter((r) => appTable(r.name));
    if (JSON.stringify(schema(source)) !== JSON.stringify(schema(restored)))
      throw Error("Restored schema differs from the backup.");
    const manifest = {
      format: "pcm-d1-backup",
      version: 1,
      verifiedAt: new Date().toISOString(),
      sourceSha256: hash(sql),
      restoreSha256: hash(readFileSync(restore)),
      tables: before,
    };
    writeFileSync(
      join(outputDir, "manifest.json"),
      JSON.stringify(manifest, null, 2) + "\n",
      { flag: "wx", mode: 0o600 },
    );
    return manifest;
  } catch (error) {
    // No verification manifest means the export must not be used as a verified restore.
    throw error;
  } finally {
    restored?.close();
    source.close();
    rmSync(temp, { recursive: true, force: true });
  }
}
export function parseArgs(argv) {
  const command = argv[0];
  if (!["create", "verify"].includes(command))
    throw Error(
      "Use create --local|--remote [--out DIR] or verify --file trusted-export.sql [--out DIR].",
    );
  const options = {
    command,
    binding: "DB",
    config: join(root, "wrangler.jsonc"),
  };
  for (let i = 1; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--local" || arg === "--remote") {
      if (options.target)
        throw Error("Choose exactly one of --local or --remote.");
      options.target = arg;
    } else if (
      ["--out", "--file", "--binding", "--config", "--manifest"].includes(arg)
    ) {
      const value = argv[++i];
      if (!value || value.startsWith("--"))
        throw Error(`Missing value for ${arg}.`);
      options[arg.slice(2)] = value;
    } else throw Error(`Unknown option ${arg}.`);
  }
  if (command === "create" && !options.target)
    throw Error("Choose --local or --remote explicitly.");
  if (command === "verify" && (!options.file || options.target))
    throw Error(
      "Verification needs --file and does not connect to Cloudflare.",
    );
  if (options.target === "--remote")
    throw Error("Remote backups disabled in local fork.");
  return options;
}
async function main() {
  process.umask(0o077);
  const options = parseArgs(process.argv.slice(2));
  const parent = resolve(root, "migration-output", "backups");
  mkdirSync(parent, { recursive: true, mode: 0o700 });
  const output = resolve(
    options.out ||
      join(
        parent,
        new Date().toISOString().replaceAll(":", "-") +
          "-" +
          randomUUID().slice(0, 8),
      ),
  );
  if (existsSync(output))
    throw Error(
      "Output directory already exists. Choose a new directory; backups are never overwritten.",
    );
  if (options.command === "verify") {
    const file = resolve(options.file);
    const defaultManifest = join(dirname(file), "verified", "manifest.json");
    const manifestFile = options.manifest
      ? resolve(options.manifest)
      : existsSync(defaultManifest)
        ? defaultManifest
        : null;
    let expectedHash;
    if (manifestFile) {
      const manifest = JSON.parse(readFileSync(manifestFile, "utf8"));
      if (
        manifest.format !== "pcm-d1-backup" ||
        manifest.version !== 1 ||
        !/^[a-f0-9]{64}$/.test(manifest.sourceSha256)
      )
        throw Error("Invalid backup manifest.");
      expectedHash = manifest.sourceSha256;
    }
    verifyBackup(file, output, expectedHash);
  } else {
    mkdirSync(output, { mode: 0o700 });
    const raw = join(output, "export.sql");
    const args = [
      join(root, "node_modules/wrangler/bin/wrangler.js"),
      "d1",
      "export",
      options.binding,
      options.target,
      "--config",
      resolve(options.config),
      "--output",
      raw,
    ];
    const result = spawnSync(process.execPath, args, {
      cwd: root,
      stdio: "inherit",
      env: process.env,
    });
    if (result.error || result.status !== 0)
      throw Error("Export failed. No verified backup was created.");
    chmodSync(raw, 0o600);
    if (!statSync(raw).size) throw Error("Export is empty.");
    verifyBackup(raw, join(output, "verified"));
  }
  console.log(
    `Backup verified by restoring into disposable SQLite databases. Files: ${output}`,
  );
  console.log(
    "Keep this directory private. Browser-only wallets, external Drive files and Worker secrets require separate backups.",
  );
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
)
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
