import { checkedEffect, prepareEffect } from "./rulingEffects";
import { guard } from "./parties";
import { ApiError } from "./errors";
import { digest, type SessionAccess, type CampaignReader } from "./permissions";
import { canonicalJSON } from "../shared/records.mjs";
import {
  publishedText,
  rulingLimit,
  type Ruling,
  type RulingForm,
  type RulingFee,
  type Recipient,
} from "../shared/rulings";
import { validTiming } from "../shared/eventTiming";
import { expenseId, expenseName } from "../shared/progression";
import { exactCoins } from "./transfers";
import type { Row } from "./ruleContext";

const conflict = () =>
  new ApiError(
    409,
    "The matter, response or account changed. Refresh the queue before continuing.",
  );
const invalid = () =>
  new ApiError(400, "Check the character, event, outcome and payment details.");
const source = `FROM dm_ruling_queue q JOIN notice_owners p ON p.character_id=q.character_id AND p.player_id=q.player_id WHERE q.dm_id=? AND NOT EXISTS(SELECT 1 FROM event_schedules s WHERE s.id=q.id)`;
function guardOwner(access: SessionAccess, character: string, owner: string) {
  access.requireCurrent(
    "EXISTS(SELECT 1 FROM notice_owners o JOIN players u ON u.id=o.player_id WHERE o.character_id=? AND o.player_id=? AND u.role='player')",
    character,
    owner,
  );
}
export async function payment(
  access: SessionAccess,
  f: RulingFee | null,
  character: string,
  owner: string,
  publish: boolean,
) {
  const { db } = access;
  let fee: RulingFee | null = null;
  let debtorId: string | undefined,
    payeeOwner: string | null = null;
  if (f !== null) {
    if (
      !f ||
      !(f.destination === null || typeof f.destination === "string") ||
      typeof f.payee !== "string" ||
      !f.payee.trim() ||
      f.payee.length > 240
    )
      throw invalid();
    const coins = exactCoins(f.coins);
    const removed = f.destination === null;
    if (removed && f.payee !== expenseName) throw invalid();
    fee = { coins, destination: f.destination, payee: f.payee };
    if (publish) {
      const debtor = await db
        .prepare(
          "SELECT account_id FROM payment_purses WHERE character_id=? AND player_id=?",
        )
        .bind(character, owner)
        .first<Row>();
      if (!debtor)
        throw new ApiError(
          409,
          "Open the affected purse in Players and wallets first. The draft is still editable.",
        );
      const creditor = removed ? expenseId : f.destination;
      debtorId = debtor.account_id;
      if (!removed) {
        const payee = await db
          .prepare(
            "SELECT account_id,player_id FROM payment_purses WHERE account_id=? AND character_id<>? AND name=?",
          )
          .bind(creditor, character, f.payee)
          .first<Row>();
        if (!payee) throw conflict();
        payeeOwner = payee.player_id;
        access.requireCurrent(
          "EXISTS(SELECT 1 FROM payment_purses WHERE account_id=? AND character_id<>? AND name=? AND player_id=?)",
          creditor,
          character,
          f.payee,
          payeeOwner,
        );
      }
    }
  }

  return { fee, debtorId, payeeOwner };
}
const additionalColumns = `(SELECT json_group_array(json_object(
'characterId',a.character_id,'playerId',a.player_id,'outcome',a.outcome,'fee',json(a.fee),
'effect',json(a.effect),'preview',json(a.preview),
'billStatus',(SELECT status FROM current_obligations WHERE id=a.bill_id)))
 FROM (SELECT * FROM additional_outcomes WHERE parent_id=q.id AND parent_revision=q.revision ORDER BY position) a) others`;
function project(r: Row): Ruling {
  return {
    ...(r.effect ? { effect: JSON.parse(r.effect) } : {}),
    ...(r.preview ? { preview: JSON.parse(r.preview) } : {}),
    others: JSON.parse(r.others).map((o: Recipient) => ({
      ...o,
      effect: o.effect ?? undefined,
      preview: o.preview ?? undefined,
    })),
    id: r.id,
    revision: r.revision,
    answerId: r.answer_id,
    characterId: r.character_id,
    playerId: r.player_id,
    title: r.title,
    situation: r.situation,
    location: r.location,
    notes: r.notes,
    outcome: r.outcome,
    fee: r.fee ? JSON.parse(r.fee) : null,
    response: r.response,
    state: r.state,
    billStatus: r.bill_status ?? null,
  };
}
export async function readRulings({ db, player }: CampaignReader, input: Row) {
  if (player.role !== "dm") throw new ApiError(403, "DM only.");
  const { matterId } = input;
  if (
    (matterId !== undefined &&
      (typeof matterId !== "string" ||
        !matterId.trim() ||
        input.offset !== 0 ||
        input.summary)) ||
    !["active", "needs", "waiting", "resolved"].includes(input.state) ||
    !Number.isSafeInteger(input.offset) ||
    input.offset < 0
  )
    throw invalid();
  const groups = await db
    .prepare("SELECT q.state,count(*) n " + source + " GROUP BY q.state")
    .bind(player.id)
    .all<Row>();
  const counts = { needs: 0, waiting: 0, resolved: 0 };
  for (const r of groups.results) counts[r.state as keyof typeof counts] = r.n;
  const rows =
    input.summary === true
      ? []
      : (
          await db
            .prepare(
              `SELECT q.*,${additionalColumns},(SELECT effect FROM ruling_effects WHERE id=q.id AND revision=q.revision) effect,(SELECT preview FROM ruling_effects WHERE id=q.id AND revision=q.revision) preview,(SELECT status FROM current_obligations WHERE id=q.bill_id) bill_status ${source} AND (q.state=? OR (?='active' AND q.state IN ('needs','waiting'))) ${matterId ? "AND q.id=?" : ""} ORDER BY q.sent_ms ${input.state === "resolved" ? "DESC" : "ASC"},q.id LIMIT ? OFFSET ?`,
            )
            .bind(
              player.id,
              input.state,
              input.state,
              ...(matterId ? [matterId] : []),
              rulingLimit + 1,
              input.offset,
            )
            .all<Row>()
        ).results;
  return {
    ok: true,
    items: rows.slice(0, rulingLimit).map(project),
    more: rows.length > rulingLimit,
    counts,
  };
}

export async function rulings(
  access: SessionAccess,
  input: Row,
  approval?: D1PreparedStatement,
  editing?: { version: number },
) {
  const { db, player } = access;
  if (player.role !== "dm") throw new ApiError(403, "DM only.");
  if (access.action === "rulings.preview") {
    const { characterId, playerId, effect } = input;
    guardOwner(access, characterId, playerId);
    if (
      !(await db
        .prepare(
          "SELECT 1 FROM notice_owners WHERE character_id=? AND player_id=?",
        )
        .bind(characterId, playerId)
        .first())
    )
      throw conflict();
    const { preview } = await prepareEffect(access, {
      characterId,
      playerId,
      effect,
    });
    return { ok: true, ...preview };
  }
  if (access.action === "rulings.list") return readRulings(access, input);
  const { record: r, commandId, publish } = input;
  if (
    !r ||
    typeof r !== "object" ||
    typeof publish !== "boolean" ||
    typeof commandId !== "string" ||
    !commandId.trim() ||
    commandId.length > 120 ||
    typeof r.id !== "string" ||
    !/^((scout-[1-9][0-9]{0,16})|(event-[a-zA-Z0-9-]{1,80})|(decision-[1-9][0-9]{0,16}))$/.test(
      r.id,
    ) ||
    !Number.isSafeInteger(r.revision) ||
    r.revision < 0 ||
    !(r.answerId === null || Number.isSafeInteger(r.answerId))
  )
    throw invalid();
  function field(name: string, max: number, required = false) {
    const s = r[name];
    if (typeof s !== "string" || s.length > max || (required && !s.trim()))
      throw invalid();
    return s.trim();
  }
  const character = field("characterId", 120, true),
    owner = field("playerId", 120, true);
  const scout = r.id.startsWith("scout-");
  const closeOnly = input.closeOnly === true;
  if (
    input.closeOnly !== undefined &&
    (!closeOnly ||
      !scout ||
      !publish ||
      r.effect ||
      r.fee ||
      r.others?.length ||
      r.outcome !== "")
  )
    throw invalid();
  const title = field("title", 240, true),
    situation = field("situation", 16000),
    location = field("location", 160),
    notes = field("notes", 4000),
    outcome = field("outcome", 4000, publish && !closeOnly);
  const schedule = input.schedule;
  if (
    schedule !== undefined &&
    (!publish || !r.id.startsWith("event-") || !validTiming(schedule?.timing))
  )
    throw invalid();
  const hash = await digest(
    canonicalJSON({
      record: r,
      publish,
      ...(closeOnly ? { closeOnly } : {}),
      ...(schedule ? { schedule } : {}),
    }),
  );
  const replay = async () => {
    const found = await db
      .prepare(
        "SELECT id,revision,published,request_hash FROM ruling_events WHERE dm_id=? AND command_id=?",
      )
      .bind(player.id, commandId)
      .first<Row>();
    if (!found) return;
    if (found.request_hash !== hash) throw conflict();
    return {
      ok: true,
      id: found.id,
      revision: found.revision,
      published: !!found.published,
    };
  };
  const done = await replay();
  if (done) return done;
  const previous = editing
    ? await db
        .prepare(
          `SELECT e.*,null answer_id FROM group_calendar e WHERE e.id=? AND e.dm_id=?
    AND e.state='scheduled' AND e.available=1 AND e.version=? AND e.due_ms>CAST(unixepoch('subsec')*1000 AS INTEGER)`,
        )
        .bind(r.id, player.id, editing.version)
        .first<Row>()
    : await db
        .prepare(`SELECT q.* ${source} AND q.id=?`)
        .bind(player.id, r.id)
        .first<Row>();
  const npc = r.id.startsWith("decision-");
  if (previous) {
    if (
      previous.character_id !== character ||
      previous.player_id !== owner ||
      previous.revision !== r.revision ||
      previous.answer_id !== r.answerId ||
      previous.state === "resolved" ||
      (publish && previous.state === "waiting") ||
      (scout && previous.situation.trim() !== situation) ||
      (npc &&
        (previous.title.trim() !== title ||
          previous.situation.trim() !== situation))
    )
      throw conflict();
  } else if (npc || scout || r.revision || r.answerId !== null)
    throw conflict();
  if (scout)
    access.requireCurrent(
      "EXISTS(SELECT 1 FROM scouting_followups WHERE id=? AND character_id=? AND player_id=?)",
      r.id,
      character,
      owner,
    );
  if (npc)
    access.requireCurrent(
      "EXISTS(SELECT 1 FROM ruling_questions WHERE id=? AND dm_id=? AND character_id=? AND player_id=? AND answer_id IS ?)",
      r.id,
      player.id,
      character,
      owner,
      r.answerId,
    );
  const revision = r.revision + 1;
  const choices = schedule?.choices;
  if (schedule && !editing && schedule.timing.firstMs <= Date.now())
    throw new ApiError(400, "Choose a future delivery time.");
  if (
    choices !== undefined &&
    ((!editing && r.revision !== 0) ||
      r.fee !== null ||
      !Array.isArray(choices) ||
      choices.length < 2 ||
      choices.length > 6 ||
      choices.some(
        (v: unknown) =>
          typeof v !== "string" || v.trim() !== v || !v || v.length > 120,
      ) ||
      new Set(choices.map((v: string) => v.toLowerCase())).size !==
        choices.length)
  )
    throw invalid();
  const published = publish && !schedule;
  const others = r.others === undefined ? [] : r.others;
  if (!Array.isArray(others) || (choices && others.length)) throw invalid();
  const seen = new Set<string>(),
    statements: D1PreparedStatement[] = [];
  let payeeOwner: string | null = null;
  for (const [index, recipient] of [r, ...others].entries()) {
    if (!recipient || typeof recipient !== "object") throw invalid();
    const { characterId, playerId } = recipient;
    if (
      typeof characterId !== "string" ||
      !characterId.trim() ||
      characterId.length > 120 ||
      typeof playerId !== "string" ||
      !playerId.trim() ||
      playerId.length > 120 ||
      typeof recipient.outcome !== "string" ||
      recipient.outcome.length > 4000 ||
      (publish && !closeOnly && !recipient.outcome.trim()) ||
      seen.has(characterId)
    )
      throw invalid();
    seen.add(characterId);
    guardOwner(access, characterId, playerId);
    const funds = await payment(
      access,
      recipient.fee,
      characterId,
      playerId,
      publish,
    );
    if (!index) payeeOwner = funds.payeeOwner;
    const id = index ? "participant-" + crypto.randomUUID() : r.id;
    const version = index ? 1 : revision;
    const effect =
      recipient.effect === undefined
        ? undefined
        : checkedEffect(recipient.effect);
    if ((schedule && effect) || (!effect && recipient.preview)) throw invalid();
    const prepared =
      effect && published
        ? await prepareEffect(access, recipient, title)
        : undefined;
    if (
      prepared &&
      (!recipient.preview ||
        canonicalJSON(prepared.preview) !== canonicalJSON(recipient.preview))
    )
      throw new ApiError(
        409,
        "A sheet or XP record changed. Edit and review the ruling again.",
      );
    const record: RulingForm = {
      id,
      revision: version,
      answerId: index ? null : r.answerId,
      characterId,
      playerId,
      title,
      situation: index ? "" : situation,
      location: index ? "" : location,
      notes: index ? "" : notes,
      outcome: index ? recipient.outcome.trim() : outcome,
      fee: funds.fee,
      preview: prepared?.preview,
    };
    statements.push(
      ...rulingStatements(
        db,
        player.id,
        record,
        published,
        index ? "part:" + crypto.randomUUID() : commandId,
        hash,
        funds.debtorId,
      ),
    );
    if (index)
      statements.push(
        linkParticipant(db, r.id, revision, index, id, funds.payeeOwner),
      );
    if (effect) {
      if (prepared) statements.push(...prepared.statements);
      statements.push(
        db
          .prepare(
            "INSERT INTO ruling_effects(id,revision,effect,preview,xp_command,hp_command) VALUES(?,?,?,?,?,?)",
          )
          .bind(
            id,
            version,
            JSON.stringify(effect),
            prepared ? JSON.stringify(prepared.preview) : null,
            prepared?.xpCommand ?? null,
            prepared?.hpCommand ?? null,
          ),
      );
    }
  }
  if (published && !closeOnly) statements.push(campaignDraft(db, r.id));
  if (editing) {
    if (!schedule || !previous || access.action !== "events.change")
      throw conflict();
    statements.unshift(
      ...guard(
        db,
        "EXISTS(SELECT 1 FROM group_calendar WHERE id=? AND version=? AND state='scheduled' AND available=1 AND due_ms>CAST(unixepoch('subsec')*1000 AS INTEGER))",
        r.id,
        editing.version,
      ),
    );
    statements.push(
      db
        .prepare(
          "UPDATE event_schedules SET revision=?,choices=?,payee_owner=?,version=version+1 WHERE id=? AND version=?",
        )
        .bind(
          revision,
          choices ? JSON.stringify(choices) : null,
          payeeOwner,
          r.id,
          editing.version,
        ),
    );
  } else if (schedule)
    statements.push(
      db
        .prepare(
          "INSERT INTO event_schedules(id,revision,choices,payee_owner,timing,position,due_ms,version,state) VALUES(?,?,?,?,?,0,?,1,'scheduled')",
        )
        .bind(
          r.id,
          revision,
          choices ? JSON.stringify(choices) : null,
          payeeOwner,
          JSON.stringify(schedule.timing),
          schedule.timing.firstMs,
        ),
    );
  if (approval) statements.push(approval);
  try {
    await access.batch(statements);
  } catch (e) {
    const saved = await replay();
    if (saved) return saved;
    if (/constraint/i.test(String(e))) throw conflict();
    throw e;
  }
  return { ok: true, id: r.id, revision, published };
}
// Must run after the last participant, inside the same publication batch.
export function campaignDraft(db: D1Database, id: string) {
  return db
    .prepare(
      `INSERT INTO campaign_entries(id,revision,source_id,actor_id,saved_ms,state,day,world_day,title,body,people)
 SELECT 'ruling-'||source_id,1,source_id,dm_id,saved_ms,'draft',date(saved_ms/1000,'unixepoch'),'',title,'',people
 FROM campaign_sources WHERE source_id=?`,
    )
    .bind(id);
}
export function linkParticipant(
  db: D1Database,
  parent: string,
  revision: number,
  position: number,
  child: string,
  owner: string | null,
) {
  return db
    .prepare(
      "INSERT INTO ruling_participants(parent_id,parent_revision,position,child_id,payee_owner) VALUES(?,?,?,?,?)",
    )
    .bind(parent, revision, position, child, owner);
}
// The scheduler and immediate DM action use the same publication transaction.
export function rulingStatements(
  db: D1Database,
  actor: string,
  record: RulingForm,
  publish: boolean,
  commandId: string,
  hash: string,
  debtorId?: string,
) {
  const {
    characterId: character,
    playerId: owner,
    title,
    situation,
    location,
    notes,
    outcome,
    fee,
    revision,
  } = record;
  const now = Date.now(),
    at = new Date(now).toISOString();
  const statements: D1PreparedStatement[] = [];
  let billId: string | null = null;
  if (publish && fee) {
    if (!debtorId) throw conflict();
    const removed = fee.destination === null,
      creditor = fee.destination ?? expenseId;
    if (removed)
      statements.push(
        db
          .prepare(
            "INSERT INTO finance_accounts(id,kind,entity_id,label) VALUES(?,'npc',?,?) ON CONFLICT(id) DO NOTHING",
          )
          .bind(expenseId, expenseId, expenseName),
      );

    billId = crypto.randomUUID();
    statements.push(
      db
        .prepare(
          "INSERT INTO obligations(id,creditor,debtor,description,requested,created_at) VALUES(?,?,?,?,?,?)",
        )
        .bind(
          billId,
          creditor,
          debtorId,
          ("Ruling · " + title).slice(0, 120),
          JSON.stringify(fee.coins),
          at,
        ),
    );
  }
  statements.push(
    db
      .prepare(
        `INSERT INTO ruling_events(id,revision,dm_id,character_id,player_id,answer_id,title,situation,location,notes,outcome,fee,bill_id,published,command_id,request_hash,saved_ms)
 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .bind(
        record.id,
        revision,
        actor,
        character,
        owner,
        record.answerId,
        title,
        situation,
        location,
        notes,
        outcome,
        fee ? JSON.stringify(fee) : null,
        billId,
        Number(publish),
        commandId,
        hash,
        now,
      ),
  );
  if (publish && outcome) {
    if (fee && billId) {
      for (const [n, kind, status] of [
        [0, "request", "pending"],
        [1, "approve", "open"],
      ] as const) {
        statements.push(
          db
            .prepare(
              `INSERT INTO obligation_events(obligation_id,revision,actor_id,command_id,request_hash,kind,status,remaining,created_at) VALUES(?,?,?,?,?,?,?,?,?)`,
            )
            .bind(
              billId,
              n,
              actor,
              "ruling:" + billId + ":" + kind,
              hash,
              kind,
              status,
              JSON.stringify(fee.coins),
              at,
            ),
        );
      }
    }
    // Never serialize a draft or referee notes into the mail outbox.
    statements.push(
      db
        .prepare(
          "INSERT INTO notice_events(player_id,character_id,topic,source_id,revision,payload) VALUES(?,?,?,?,?,?)",
        )
        .bind(
          owner,
          character,
          billId ? "bill.ruling" : "ruling",
          billId ?? record.id,
          revision,
          JSON.stringify({
            title,
            outcome: publishedText(outcome, fee, record.preview),
          }),
        ),
    );
  }

  return statements;
}
