import { postalPair, quotePostage, updatePostalSettings } from "./postage";
import { requirePlayable, requireThreadPlayable } from "./timeLock";
import type {
  MailCounts,
  MailCursor,
  MailEntry,
  MailIdentity,
  MailPage,
  MailReceipt,
  ThreadPage,
} from "../shared/mail";
import { canonicalJSON } from "../shared/records.mjs";
import { ApiError } from "./errors";
import { releaseDueEvents } from "./eventSchedules";
import type { Row } from "./ruleContext";
import {
  digest,
  requireDm,
  type SessionAccess,
  type CampaignReader,
} from "./permissions";
import {
  changeSchedule,
  releaseDueMail,
  releaseTime,
  scheduleFor,
} from "./mailDispatch";
import { preferences, savePreferences, alertCounts } from "./mailAlerts";
import { publishNotices } from "./campaignNotices";
import { directorySource, type DirectoryBinding } from "./npcSheets";
import {
  directory,
  contacts,
  setContact,
  createNpc,
  suggestNpcs,
} from "./npcDirectory";
import { noticeStatus } from "./noticeStatus";
import {
  inboxCounts,
  canReadNotice,
  inboxPage,
  threadPage,
  sentPage,
  changeDelivery,
  postLetter,
  type MailMember,
} from "./mail";

function invalid(): never {
  throw new ApiError(400, "Check the message fields and try again.");
}
function unavailable(): never {
  throw new ApiError(404, "This message is unavailable.");
}
function noContact(): never {
  throw new ApiError(
    404,
    "No unique active recipient. Check the exact name or contact the DM.",
  );
}
function keys(row: Row, ...allowed: string[]) {
  if (
    !row ||
    typeof row !== "object" ||
    Array.isArray(row) ||
    Object.keys(row).some((k) => !allowed.includes(k))
  )
    invalid();
}
function fields(input: Row, ...allowed: string[]) {
  keys(input, "sessionToken", "accessKey", "action", ...allowed);
}
function positive(n: unknown): number {
  if (typeof n !== "number" || !Number.isSafeInteger(n) || n < 1) invalid();
  return n;
}
function text(value: unknown, max = 120, multiline = false) {
  if (
    typeof value !== "string" ||
    value.length > max ||
    !value.trim() ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value) ||
    (!multiline && (/[\t\n\r]/.test(value) || value !== value.trim()))
  )
    invalid();
  return value;
}
function identity(row: Row): MailIdentity {
  if (row.voice === "character")
    return { voice: "character", characterId: row.character_id };
  if (row.voice === "npc") return { voice: "npc", npcId: row.npc_id };
  return { voice: row.voice };
}
function sender(row: Row) {
  return {
    name: row.sender_name,
    title: row.sender_title || undefined,
    portraitRef: row.sender_portrait ?? undefined,
  };
}
function destination(row: Row) {
  if (row.recipient_name) return { name: row.recipient_name };
  if (row.recipient_count) return { count: row.recipient_count };
}
function delivery(row: Row) {
  if (row.delivered_ms == null) return;
  return {
    deliveredMs: row.delivered_ms,
    read: row.read_ms != null,
    archived: row.archived_ms != null,
    version: row.version,
  };
}
// Check every returned conversation again in the final session check. Include
// the lookahead because even a continuation cursor reveals more mail exists.
function guardThreads(access: CampaignReader, ids: string[]) {
  if (ids.length)
    access.requireCurrent(
      `NOT EXISTS (SELECT 1 FROM json_each(?) ids
    WHERE NOT EXISTS (SELECT 1 FROM mail_active_members a
    WHERE a.thread_id=ids.value AND a.player_id=p.id AND ${canReadNotice("a.thread_id")}))`,
      JSON.stringify([...new Set(ids)]),
    );
}
export async function readMailPage(
  access: CampaignReader,
  input: Row,
  refresh = false,
): Promise<MailPage> {
  fields(
    input,
    "folder",
    "before",
    "forCharacter",
    "category",
    "unreadOnly",
    "search",
  );
  if (
    (input.category !== undefined &&
      !["letters", "reports"].includes(input.category)) ||
    (input.unreadOnly !== undefined && typeof input.unreadOnly !== "boolean") ||
    (input.search !== undefined &&
      (typeof input.search !== "string" || input.search.length > 120))
  )
    invalid();
  const { folder = "inbox", before, forCharacter } = input;
  if (
    ![
      "inbox",
      "archived",
      "sent",
      "decisions",
      "scheduled",
      "replies",
    ].includes(folder)
  )
    invalid();
  if (folder === "replies") {
    requireDm(access.player);
    if (forCharacter !== undefined) invalid();
  }
  if (forCharacter !== undefined) text(forCharacter);
  let cursor: MailCursor | undefined;
  if (before !== undefined) {
    keys(before, "time", "messageId");
    if (!Number.isSafeInteger(before.time) || before.time < 0) invalid();
    cursor = { time: before.time, messageId: positive(before.messageId) };
  }
  if (refresh) {
    await releaseDueMail(access.db, true);
    await releaseDueEvents(access.db, true);
    if (folder === "inbox") await publishNotices(access.db, access.player.id);
  }
  const query =
    folder === "sent" ||
    folder === "scheduled" ||
    (folder === "decisions" && access.player.role === "dm")
      ? sentPage(
          access,
          cursor,
          forCharacter,
          folder === "decisions",
          folder === "scheduled",
          input.search,
        )
      : inboxPage(
          access,
          cursor && { deliveredMs: cursor.time, messageId: cursor.messageId },
          folder === "archived",
          forCharacter,
          folder === "decisions",
          folder === "replies",
          input.category,
          input.unreadOnly,
          input.search,
        );
  const { results } = await query.all<Row>();
  guardThreads(
    access,
    results.map((row) => row.thread_id),
  );
  const items = results.slice(0, 20).map((r): MailEntry => ({
    messageId: r.message_id,
    pendingDecision: r.pending ? true : undefined,
    schedule: scheduleFor(r),
    threadId: r.thread_id,
    kind: r.kind,
    subject: r.subject,
    identity: identity(r),
    npcName: r.voice === "npc" ? r.npc_name : undefined,
    sender: sender(r),
    destination: destination(r),
    sentMs: r.sent_ms,
    delivery: delivery(r),
  }));
  const last = items.at(-1);
  const next =
    last && results.length > 20
      ? {
          time:
            folder === "scheduled"
              ? last.schedule!.dueMs
              : (last.delivery?.deliveredMs ?? last.sentMs),
          messageId: last.messageId,
        }
      : undefined;
  return { folder, items, next };
}
export async function readConversation(
  access: CampaignReader,
  input: Row,
): Promise<ThreadPage> {
  fields(input, "threadId", "beforeId");
  const threadId = text(input.threadId);
  const before =
    input.beforeId === undefined ? undefined : positive(input.beforeId);
  const { results } = await threadPage(access, threadId, before).all<Row>();
  const first = results[0];
  if (!first) unavailable();
  guardThreads(access, [threadId]);
  const pending =
    first.kind === "letter" && access.player.role === "dm"
      ? await access.db
          .prepare(
            "SELECT message_id FROM mail_reply_queue WHERE player_id=? AND thread_id=?",
          )
          .bind(access.player.id, threadId)
          .first<{ message_id: number }>()
      : null;
  return {
    threadId,
    needsReply: pending?.message_id,
    ...(first.npc_mail ? { npcMail: true as const } : {}),
    decision:
      first.kind === "letter" ? await decisionFor(access, threadId) : undefined,
    subject: first.subject,
    kind: first.kind,
    identity: identity(first),
    npcName: first.voice === "npc" ? first.npc_name : undefined,
    messages: results.slice(0, 20).map((r) => ({
      messageId: r.message_id,
      sender: sender(r),
      destination: destination(r),
      mine: !!r.mine,
      ...(access.player.role === "dm" && r.bot ? { bot: true as const } : {}),
      ...(access.player.role === "dm" && r.bot_answered
        ? { botAnswered: true as const }
        : {}),
      schedule: scheduleFor(r),
      body: r.body,
      sentMs: r.sent_ms,
      delivery: delivery(r),
      replyTo: r.reply_to ?? undefined,
    })),
    next: results.length > 20 ? results[19].message_id : undefined,
  };
}
async function dismissReply(access: SessionAccess, input: Row) {
  requireDm(access.player);
  fields(input, "threadId", "messageId");
  const threadId = text(input.threadId),
    messageId = positive(input.messageId);
  guardThreads(access, [threadId]);
  // Compare against the current arrival inside the write. A retry can only
  // acknowledge this same delivery, even after another letter has arrived.
  const keys = [access.player.id, threadId, messageId];
  const result = await access.run(
    access.db
      .prepare(
        `INSERT INTO mail_reply_dismissals(player_id,thread_id,message_id,dismissed_ms)
     SELECT player_id,thread_id,message_id,? FROM mail_reply_queue
     WHERE player_id=? AND thread_id=? AND message_id=?`,
      )
      .bind(Date.now(), ...keys),
  );
  if (
    !result.meta.changes &&
    !(await access.db
      .prepare(
        "SELECT 1 FROM mail_reply_dismissals WHERE player_id=? AND thread_id=? AND message_id=?",
      )
      .bind(...keys)
      .first())
  )
    throw new ApiError(
      409,
      "This letter is no longer awaiting a reply. Refresh the conversation.",
    );
  return { ok: true, threadId, messageId };
}
async function change(access: SessionAccess, input: Row) {
  fields(input, "messageId", "expectedVersion", "field", "on");
  const messageId = positive(input.messageId),
    version = positive(input.expectedVersion);
  if (
    !["read", "archived"].includes(input.field) ||
    typeof input.on !== "boolean"
  )
    invalid();
  const saved = await access.first(
    changeDelivery(access, messageId, version, input.field, input.on),
  );
  if (!saved) {
    const visible = await access.db
      .prepare(
        `SELECT 1 FROM mail_inbox i WHERE player_id=? AND message_id=? AND ${canReadNotice("i.thread_id")}`,
      )
      .bind(access.player.id, messageId)
      .first();
    if (!visible) unavailable();
    throw new ApiError(
      409,
      "Refresh this message to see the current read and archive state.",
    );
  }
  return { messageId, version: saved.version };
}

// One complete, case-sensitive name. The returned confirmation is scoped to
// this session, name and owner. It neither contains nor substitutes for an ID.
const exactName = `SELECT c.id,c.player_id FROM characters c JOIN players u ON u.id=c.player_id
 WHERE c.active=1 AND u.active=1 AND json_extract(c.data,'$.name')=?`;
async function lookup(access: SessionAccess, name: string) {
  const { results } = await access.db
    .prepare(exactName + " LIMIT 2")
    .bind(name)
    .all<{ id: string; player_id: string }>();
  if (results.length !== 1 || results[0].player_id === access.player.id)
    noContact();
  const { id, player_id } = results[0];
  const confirmation = await digest(
    canonicalJSON(["mail.lookup", access.sessionHash, name, id, player_id]),
  );
  access.requireCurrent(
    `(SELECT count(*) FROM (${exactName}))=1 AND EXISTS(
    SELECT 1 FROM (${exactName}) who WHERE who.id=? AND who.player_id=?)`,
    name,
    name,
    id,
    player_id,
  );
  return {
    contact: { name, confirmation },
    member: {
      playerId: player_id,
      voice: "character" as const,
      characterId: id,
    },
  };
}
export async function lookupLimit(access: SessionAccess) {
  // Share the durable request limiter, with an independent per-login bucket.
  const now = new Date().toISOString();
  const result = await access.db
    .prepare(
      `INSERT INTO login_attempts(key,attempts,expires_at) VALUES(?,1,?)
    ON CONFLICT(key) DO UPDATE SET attempts=CASE WHEN expires_at<=? THEN 1 ELSE attempts+1 END,
    expires_at=CASE WHEN expires_at<=? THEN excluded.expires_at ELSE expires_at END RETURNING attempts,expires_at`,
    )
    .bind(
      await digest("mail.lookup:" + access.player.id),
      new Date(Date.now() + 60000).toISOString(),
      now,
      now,
    )
    .first<{ attempts: number; expires_at: string }>();
  if (result && result.attempts > 20)
    throw new ApiError(
      429,
      "Wait a minute before looking up more names.",
      Math.max(
        1,
        Math.ceil((Date.parse(result.expires_at) - Date.now()) / 1000),
      ),
    );
}
async function senderIdentity(
  access: SessionAccess,
  from: Row,
  commandId: string,
): Promise<MailMember> {
  const { db, player } = access,
    playerId = player.id;
  if (from.voice === "character") {
    keys(from, "voice", "characterId");
    const characterId = text(from.characterId);
    if (
      !(await db
        .prepare(
          "SELECT 1 FROM characters WHERE id=? AND active=1 AND player_id=?",
        )
        .bind(characterId, playerId)
        .first())
    )
      throw new ApiError(403, "Use your own active character.");
    await requirePlayable(access, characterId);
    return { voice: "character", playerId, characterId };
  }
  if (from.voice === "mask") {
    requireDm(player);
    keys(from, "voice", "name", "title");
    const name = text(from.name),
      title = from.title === undefined ? "" : text(from.title, 160);
    // The immutable send receipt includes the internal member ID, which
    // binds both signature fields to this DM and this command.
    const npcId =
      "mask-" +
      (await digest(JSON.stringify([playerId, commandId, name, title])));
    return { voice: "npc", playerId, npcId, mask: { name, title } };
  }
  if (from.voice === "npc") {
    requireDm(player);
    keys(from, "voice", "npcId");
    const npcId = text(from.npcId);
    if (
      !(await db
        .prepare(
          "SELECT 1 FROM mail_npcs n WHERE id=? AND active=1 AND dm_id=? AND id NOT GLOB 'mask-*' AND NOT EXISTS(SELECT 1 FROM npc_sources WHERE npc_id=n.id AND missing=1)",
        )
        .bind(npcId, playerId)
        .first())
    )
      throw new ApiError(403, "Select an NPC you control.");
    return { voice: "npc", playerId, npcId };
  }
  keys(from, "voice");
  if (from.voice === "dm") requireDm(player);
  else if (from.voice !== "account") invalid();
  return { playerId, voice: from.voice };
}
async function recipient(
  access: SessionAccess,
  to: Row,
  from: MailMember,
): Promise<MailMember> {
  const { db, player } = access;
  if ("npcId" in to) {
    keys(to, "npcId");
    const npcId = text(to.npcId);
    if (from.voice !== "character") noContact();
    const dm = await db
      .prepare(
        `SELECT n.dm_id FROM mail_npcs n JOIN npc_contacts c ON c.npc_id=n.id JOIN players d ON d.id=n.dm_id
     WHERE n.id=? AND n.id NOT GLOB 'mask-*' AND n.active=1 AND d.active=1 AND d.role='dm' AND c.player_id=? AND c.character_id=? AND c.mode='contact'
     AND NOT EXISTS(SELECT 1 FROM npc_sources s WHERE s.npc_id=n.id AND s.missing=1)`,
      )
      .bind(npcId, player.id, from.characterId)
      .first<Row>();
    if (!dm || dm.dm_id === player.id) noContact();
    return { voice: "npc", npcId, playerId: dm.dm_id };
  }
  if (to.dm === true) {
    keys(to, "dm");
    const sql = "SELECT id FROM players WHERE role='dm' AND active=1";
    const { results } = await db
      .prepare(sql + " LIMIT 2")
      .all<{ id: string }>();
    if (results.length !== 1 || results[0].id === player.id) noContact();
    access.requireCurrent(`(SELECT count(*) FROM (${sql}))=1`);
    return { voice: "dm", playerId: results[0].id };
  }
  if ("playerId" in to || "characterId" in to) {
    requireDm(player);
    keys(to, "characterId", "playerId");
    const characterId = text(to.characterId),
      playerId = text(to.playerId);
    if (
      playerId === player.id ||
      !(await db
        .prepare(
          `SELECT 1 FROM characters c JOIN players u ON u.id=c.player_id
      WHERE c.active=1 AND c.id=? AND c.player_id=? AND u.active=1`,
        )
        .bind(characterId, playerId)
        .first())
    )
      noContact();
    return { voice: "character", characterId, playerId };
  }
  keys(to, "name", "confirmation");
  const name = text(to.name),
    confirmation = text(to.confirmation);
  const match = await lookup(access, name);
  if (confirmation !== match.contact.confirmation) noContact();
  return match.member;
}

// The same command always opens the same thread, including after a lost response.
// No message text or recipients are embedded in the public thread identifier.
function newThread(access: SessionAccess, commandId: string, mode: string) {
  return digest(
    canonicalJSON(["mail", access.player.id, access.action, commandId, mode]),
  );
}
async function announcement(
  access: SessionAccess,
  input: Row,
  commandId: string,
  body: string,
) {
  requireDm(access.player);
  fields(input, "subject", "body", "commandId", "audience", "releaseMs");
  const subject = text(input.subject, 240),
    { audience } = input;
  const whole = audience.all === true;
  keys(audience, whole ? "all" : "playerIds");
  const { playerIds } = audience;
  if (
    !whole &&
    (!Array.isArray(playerIds) ||
      !playerIds.length ||
      new Set(playerIds).size !== playerIds.length)
  )
    invalid();
  const threadId = await newThread(
    access,
    commandId,
    whole ? "all" : "selected",
  );
  const { db, player } = access;
  // A retry must use the original snapshot even if players joined or left.
  const prior = await db
    .prepare(
      `SELECT a.player_id id FROM mail_members a JOIN mail_messages m ON m.thread_id=a.thread_id
    WHERE m.thread_id=? AND m.author_id=? AND m.command_id=? AND a.player_id<>m.author_id`,
    )
    .bind(threadId, player.id, commandId)
    .all<{ id: string }>();
  const selected: string[] | null = whole
    ? null
    : playerIds.map((id: unknown) => text(id));
  let ids = whole ? prior.results.map((r) => r.id) : selected!;
  if (!prior.results.length) {
    const eligible = "SELECT id FROM players WHERE active=1 AND role='player'";
    const filter = whole ? "" : " AND id IN (SELECT value FROM json_each(?))";
    const params = whole ? [] : [JSON.stringify(selected)];
    const rows = await db
      .prepare(eligible + filter)
      .bind(...params)
      .all<{ id: string }>();
    if (
      !rows.results.length ||
      (selected && rows.results.length !== selected.length)
    )
      noContact();
    ids = rows.results.map((r) => r.id);
    access.requireCurrent(
      `(SELECT count(*) FROM (${eligible}) u WHERE u.id IN (SELECT value FROM json_each(?)))=?`,
      JSON.stringify(ids),
      ids.length,
    );
  }
  const members: MailMember[] = [
    { playerId: player.id, voice: "dm" },
    ...ids.map((playerId) => ({ playerId, voice: "account" as const })),
  ];
  return {
    threadId,
    commandId,
    body,
    opening: { kind: "announcement" as const, subject, members },
  };
}
async function reply(
  access: SessionAccess,
  input: Row,
  commandId: string,
  body: string,
) {
  fields(
    input,
    "commandId",
    "body",
    "threadId",
    "replyTo",
    "releaseMs",
    "postage",
  );
  const threadId = text(input.threadId),
    replyTo = positive(input.replyTo);
  const row = await access.db
    .prepare(
      `SELECT i.kind,i.subject,m.author_id FROM mail_inbox i JOIN mail_messages m ON m.id=i.message_id
    WHERE i.player_id=? AND i.thread_id=? AND i.message_id=?`,
    )
    .bind(access.player.id, threadId, replyTo)
    .first<Row>();
  if (!row) unavailable();
  if (row.kind === "notice")
    throw new ApiError(403, "Campaign notices do not accept replies.");
  if (access.player.role === "dm") {
    const handled =
      "SELECT 1 FROM bot_actions WHERE kind='letter' AND subject=? AND turn=?";
    if (await access.db.prepare(handled).bind(threadId, replyTo).first())
      throw new ApiError(
        409,
        "Campaign Bot already replied. Refresh this conversation.",
      );
    access.requireCurrent("NOT EXISTS(" + handled + ")", threadId, replyTo);
  }
  guardThreads(access, [threadId]);
  if (row.kind === "announcement") {
    // Start a private exchange with the original DM. Never copy the audience.
    const members: MailMember[] = [
      { voice: "account", playerId: access.player.id },
      { voice: "dm", playerId: row.author_id },
    ];
    const subject = ("Re: " + row.subject).slice(0, 240).trimEnd();
    return {
      commandId,
      body,
      threadId: await newThread(access, commandId, "private:" + replyTo),
      opening: { kind: "letter" as const, subject, members },
    };
  }
  return { threadId, replyTo, commandId, body };
}
async function send(
  access: SessionAccess,
  input: Row,
  commandId: string,
  body: string,
) {
  fields(
    input,
    "commandId",
    "body",
    "subject",
    "from",
    "to",
    "choices",
    "releaseMs",
    "postage",
  );
  const subject = text(input.subject, 240);
  const from = await senderIdentity(access, input.from, commandId);
  if (from.voice === "account" && input.to.dm !== true)
    throw new ApiError(403, "Choose a character to write to another player.");
  const to = await recipient(access, input.to, from);
  let decision: { choices: string[] } | undefined;
  if (input.choices !== undefined) {
    requireDm(access.player);
    if (
      (from.voice !== "dm" && from.voice !== "npc") ||
      to.voice !== "character" ||
      !Array.isArray(input.choices) ||
      input.choices.length < 2 ||
      input.choices.length > 6
    )
      invalid();
    const choices = input.choices.map((v: unknown) => text(v));
    if (
      new Set(choices.map((v: string) => v.toLowerCase())).size !==
      choices.length
    )
      invalid();
    decision = { choices };
  }
  return {
    threadId: await newThread(access, commandId, "letter"),
    decision,
    commandId,
    body,
    opening: { kind: "letter" as const, subject, members: [from, to] },
  };
}
async function decisionFor(
  access: CampaignReader,
  threadId: string,
): Promise<ThreadPage["decision"]> {
  const row = await access.db
    .prepare(
      `SELECT q.message_id,q.choices,r.message_id outcome_id,r.choice,m.author_id
 FROM npc_decisions q LEFT JOIN npc_answers r USING(thread_id)
 JOIN mail_messages m ON m.id=q.message_id
 WHERE q.thread_id=? AND EXISTS(SELECT 1 FROM mail_deliveries d WHERE d.message_id=m.id AND d.delivered_ms IS NOT NULL) AND (m.author_id=? OR EXISTS(SELECT 1 FROM mail_inbox WHERE message_id=m.id AND player_id=?))`,
    )
    .bind(threadId, access.player.id, access.player.id)
    .first<Row>();
  if (!row) return;
  // Only the issuing DM sees the state. Never put draft text in a thread.
  const ruling =
    access.player.role === "dm" &&
    row.author_id === access.player.id &&
    row.choice != null
      ? await access.db
          .prepare(
            `SELECT q.state FROM ruling_queue q JOIN notice_owners o USING(character_id,player_id)
      WHERE q.dm_id=? AND q.id=? AND q.answer_id=?`,
          )
          .bind(access.player.id, "decision-" + row.message_id, row.outcome_id)
          .first<{ state: "needs" | "resolved" }>()
      : null;
  return {
    messageId: row.message_id,
    ...(ruling ? { ruling: ruling.state } : {}),
    choices: JSON.parse(row.choices),
    outcome: row.outcome_id ? (row.choice ?? "withdrawn") : undefined,
  };
}
async function decide(access: SessionAccess, input: Row, commandId: string) {
  fields(input, "threadId", "messageId", "choice", "commandId");
  const threadId = text(input.threadId);
  const q = await decisionFor(access, threadId);
  if (!q || q.messageId !== input.messageId) unavailable();
  const actor = (
    await access.db
      .prepare(
        "SELECT voice FROM mail_active_members WHERE thread_id=? AND player_id=?",
      )
      .bind(threadId, access.player.id)
      .first<Row>()
  )?.voice;
  const choice = input.choice === "withdraw" ? null : input.choice;
  if (choice === null) {
    if (input.choice !== "withdraw" || (actor !== "npc" && actor !== "dm"))
      invalid();
    requireDm(access.player);
  } else if (
    actor !== "character" ||
    !Number.isSafeInteger(choice) ||
    choice < 0 ||
    choice >= q.choices.length
  )
    invalid();
  guardThreads(access, [threadId]);
  return {
    threadId,
    commandId,
    decision: { choice },
    replyTo: choice === null ? undefined : q.messageId,
    body:
      choice === null
        ? "Decision withdrawn."
        : "Decision: " + q.choices[choice],
  };
}
export async function write(
  access: SessionAccess,
  input: Row,
  approval?: D1PreparedStatement,
): Promise<MailReceipt> {
  const commandId = text(input.commandId, 200),
    body = access.action === "mail.decide" ? "" : text(input.body, 16000, true);
  const releaseMs =
    input.releaseMs === undefined ? undefined : releaseTime(input.releaseMs);
  const letter =
    access.action === "mail.decide"
      ? await decide(access, input, commandId)
      : access.action === "mail.reply"
        ? await reply(access, input, commandId, body)
        : access.action === "mail.announce"
          ? await announcement(access, input, commandId, body)
          : await send(access, input, commandId, body);
  try {
    if (access.action === "mail.reply" || access.action === "mail.decide")
      await requireThreadPlayable(access, letter.threadId);
    if (input.postage !== undefined) {
      keys(input.postage, "method", "price");
      if (
        !["foot", "mounted", "magic"].includes(input.postage.method) ||
        !Number.isSafeInteger(input.postage.price)
      )
        invalid();
    }
    const receipt = await postLetter(
      access,
      { ...letter, releaseMs },
      input.postage,
      approval,
    );
    guardThreads(access, [letter.threadId]);
    return { ...receipt, threadId: letter.threadId, commandId };
  } catch (e) {
    if (e instanceof ApiError) throw e;
    if (
      /No NPC introduction|Invalid or closed audience|Invalid message sender or recipients|Reply requires a delivered message/.test(
        String(e),
      )
    )
      throw new ApiError(
        409,
        "A participant is unavailable. Check the recipient before sending.",
      );
    throw e;
  }
}
export async function mailAction(
  access: SessionAccess,
  input: Row,
  env: DirectoryBinding,
) {
  switch (access.action) {
    case "mail.rates":
    case "mail.address":
      requireDm(access.player);
      if (access.action === "mail.rates")
        fields(input, "expectedVersion", "foot", "mounted", "magic");
      else fields(input, "expectedVersion", "npcId", "code");
      return updatePostalSettings(access, input);
    case "mail.postage": {
      const isReply = "threadId" in input;
      if (isReply) fields(input, "threadId", "replyTo");
      else {
        fields(input, "from", "to");
        if (!input.from || !input.to || typeof input.to !== "object") invalid();
      }
      const probe = isReply
        ? await reply(access, input, "quote", "quote")
        : await send(access, { ...input, subject: "quote" }, "quote", "quote");
      if (isReply) await requireThreadPlayable(access, probe.threadId);
      const pair = await postalPair(access.db, probe);
      if (!pair) return { ok: true, options: [] };
      return {
        ok: true,
        ...(await quotePostage(
          access,
          pair,
          pair.pcOwner === access.player.id ? access : undefined,
        )),
      };
    }
    case "mail.suggest":
      fields(input, "query");
      return {
        ok: true,
        matches: await suggestNpcs(access, text(input.query)),
      };
    case "mail.directory":
    case "mail.sync":
      fields(input);
      return {
        ok: true,
        ...(await directory(
          access,
          access.action === "mail.sync",
          directorySource(env),
        )),
      };
    case "mail.contacts":
      fields(input, "characterId");
      return { ok: true, ...(await contacts(access, text(input.characterId))) };
    case "mail.contact":
      fields(
        input,
        "npcId",
        "characterId",
        "playerId",
        "mode",
        "expectedVersion",
      );
      return {
        ok: true,
        ...(await setContact(access, {
          npcId: text(input.npcId),
          characterId: text(input.characterId),
          playerId: text(input.playerId),
          mode: input.mode,
          expectedVersion: input.expectedVersion,
        })),
      };
    case "mail.npc":
      fields(input, "commandId", "name", "title", "portraitRef");
      return {
        ok: true,
        ...(await createNpc(access, {
          commandId: text(input.commandId, 200),
          name: text(input.name),
          title: input.title === "" ? "" : text(input.title, 160),
          portraitRef: input.portraitRef,
        })),
      };
    case "mail.decide":
      return { ok: true, ...(await write(access, input)) };
    case "mail.lookup": {
      fields(input, "name");
      const name = text(input.name);
      await lookupLimit(access);
      return { ok: true, contact: (await lookup(access, name)).contact };
    }
    case "mail.preferences":
      fields(input);
      return { ok: true, ...(await preferences(access)) };
    case "mail.preferences.save":
      fields(input, "expectedVersion", "banners", "topics");
      return { ok: true, ...(await savePreferences(access, input)) };
    case "mail.counts": {
      fields(input, "afterAlert");
      await releaseDueMail(access.db, true);
      await releaseDueEvents(access.db, true);
      await publishNotices(access.db, access.player.id);
      const counts =
        input.afterAlert === undefined
          ? await inboxCounts(access).first<MailCounts>()
          : await alertCounts(access, input.afterAlert);
      if (!counts) throw Error("Mailbox count unavailable.");
      return { ok: true, ...counts };
    }
    case "mail.inbox":
      return { ok: true, ...(await readMailPage(access, input, true)) };
    case "mail.thread":
      return { ok: true, ...(await readConversation(access, input)) };
    case "mail.notice": {
      fields(input, "messageId", "threadId");
      const messageId = positive(input.messageId),
        threadId = text(input.threadId);
      const status = await noticeStatus(access, messageId, threadId);
      return { ok: true, messageId, threadId, status };
    }
    case "mail.schedule":
      fields(
        input,
        "messageId",
        "expectedVersion",
        "operation",
        ...(input.operation === "reschedule" ? ["releaseMs"] : []),
      );
      return {
        ok: true,
        ...(await changeSchedule(
          access,
          positive(input.messageId),
          positive(input.expectedVersion),
          input.operation,
          input.releaseMs,
        )),
      };
    case "mail.dismiss":
      return dismissReply(access, input);
    case "mail.change":
      return { ok: true, ...(await change(access, input)) };
    case "mail.send":
    case "mail.reply":
    case "mail.announce":
      return { ok: true, ...(await write(access, input)) };
    default:
      return invalid();
  }
}
