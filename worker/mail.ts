// Internal storage only. The API must authorize contacts, resolve the audience
// and validate input before building these records. Never bind a client actor.
import { canonicalJSON } from "../shared/records.mjs";
import { scheduleColumns } from "./mailDispatch";
import {
  dispatchPostage,
  postalPair,
  stampStatements,
  type Stamp,
} from "./postage";
import type { Postage } from "../shared/mail";
import { ApiError } from "./errors";
import { digest, type SessionAccess, type CampaignReader } from "./permissions";

export type MailMember = { playerId: string } & (
  | { voice: "account" | "dm" }
  | { voice: "character"; characterId: string }
  | { voice: "npc"; npcId: string; mask?: { name: string; title: string } }
);
type Opening = {
  kind: "announcement" | "letter" | "notice";
  subject: string;
  members: MailMember[];
};
type Message = {
  stamp?: Stamp;
  threadId: string;
  commandId: string;
  body: string;
  releaseMs?: number;
  decision?: { choices: string[] } | { choice: number | null };
};
type Letter = Message & {
  opening?: Opening & { kind: "announcement" | "letter" };
  replyTo?: number;
};
type Source = { kind: string; id: string; revision: number };
type Notice = Message & {
  recipient: MailMember;
  subject?: string;
  source: Source;
};

function memberRow(m: MailMember) {
  return [
    m.playerId,
    m.voice,
    m.voice === "character" ? m.characterId : null,
    m.voice === "npc" ? m.npcId : null,
  ] as const;
}
function audience(members: MailMember[]) {
  return members
    .map(memberRow)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

// Even after delivery a former territory owner must not retain access.
export function canReadNotice(
  thread: "a.thread_id" | "i.thread_id" | "mail_deliveries.thread_id",
) {
  return `NOT EXISTS(SELECT 1 FROM notice_events restricted
   WHERE restricted.thread_id=${thread} AND restricted.territory_id IS NOT NULL
   AND NOT EXISTS(SELECT 1 FROM notice_allowed ok WHERE ok.id=restricted.id))`;
}

export async function messageReceipt(
  message: Message,
  opening: Opening | undefined,
  author: string | null,
  replyTo: number | null,
  notice: Notice | null,
) {
  const { threadId, commandId, body, releaseMs = null } = message;
  const members = opening ? audience(opening.members) : null;
  const source = notice?.source ?? null;
  const recipient = notice?.recipient.playerId ?? null;
  const hash = await digest(
    canonicalJSON({
      threadId,
      commandId,
      body,
      releaseMs,
      ...(message.stamp ? { postage: message.stamp } : {}),
      ...(message.decision ? { decision: message.decision } : {}),
      replyTo,
      author,
      recipient,
      source,
      opening: opening
        ? { kind: opening.kind, subject: opening.subject, members }
        : null,
    }),
  );
  return { members, source, recipient, hash };
}

async function prepare(
  db: D1Database,
  message: Message,
  opening: Opening | undefined,
  author: string | null,
  replyTo: number | null,
  notice: Notice | null,
) {
  const { threadId, commandId, body, releaseMs = null } = message;
  const { members, source, recipient, hash } = await messageReceipt(
    message,
    opening,
    author,
    replyTo,
    notice,
  );
  const statements: D1PreparedStatement[] = [];
  if (opening) {
    statements.push(
      db
        .prepare("INSERT INTO mail_threads(id,kind,subject) VALUES(?,?,?)")
        .bind(threadId, opening.kind, opening.subject),
      db
        .prepare(
          `INSERT INTO mail_members(thread_id,player_id,voice,character_id,npc_id)
      SELECT ?,json_extract(value,'$[0]'),json_extract(value,'$[1]'),json_extract(value,'$[2]'),json_extract(value,'$[3]') FROM json_each(?)`,
        )
        .bind(threadId, JSON.stringify(members)),
    );
  }
  // Take the display snapshot in the same statement that checks membership.
  statements.push(
    db
      .prepare(
        `INSERT INTO mail_messages
 (thread_id,author_id,notice_for,sender_name,sender_title,sender_portrait,body,sent_ms,release_ms,reply_to,command_id,request_hash,source_kind,source_id,source_revision)
 SELECT ?,?,(SELECT player_id FROM mail_active_members
   WHERE thread_id=? AND player_id=? AND voice=? AND character_id IS ? AND npc_id IS ?),
   CASE WHEN ? IS NULL THEN 'Campaign' ELSE a.display_name END,a.title,a.portrait_ref,?,?,?,?,?,?,?,?,?
 FROM (SELECT 1) LEFT JOIN mail_active_members a ON a.thread_id=? AND a.player_id=?
 RETURNING id`,
      )
      .bind(
        threadId,
        author,
        threadId,
        ...(notice ? memberRow(notice.recipient) : [null, null, null, null]),
        author,
        body,
        Date.now(),
        releaseMs,
        replyTo,
        commandId,
        hash,
        source?.kind ?? null,
        source?.id ?? null,
        source?.revision ?? null,
        threadId,
        author,
      ),
  );
  return { statements, hash };
}

// Add these statements to the source transaction. A replay of that command
// uses its existing receipt. Never create an independent billing decision.
export async function noticeStatements(db: D1Database, notice: Notice) {
  const opening: Opening | undefined =
    notice.subject === undefined
      ? undefined
      : {
          kind: "notice",
          subject: notice.subject,
          members: [notice.recipient],
        };
  return (await prepare(db, notice, opening, null, null, notice)).statements;
}

export async function letterStatements(
  db: D1Database,
  author: string,
  letter: Letter,
) {
  const { hash, statements } = await prepare(
    db,
    letter,
    letter.opening,
    author,
    letter.replyTo ?? null,
    null,
  );
  // A typed signature belongs only to this conversation. Save it and the
  // first delivery together, so an invalid or retried send leaves no orphan.
  const sender = letter.opening?.members.find((m) => m.playerId === author);
  if (sender?.voice === "npc" && sender.mask) {
    statements.unshift(
      db
        .prepare("INSERT INTO mail_npcs(id,dm_id,name,title) VALUES(?,?,?,?)")
        .bind(sender.npcId, author, sender.mask.name, sender.mask.title),
    );
  }
  const messageIndex = statements.length - 1;
  if (letter.decision) {
    const opening = "choices" in letter.decision;
    const sql = opening
      ? "INSERT INTO npc_decisions(thread_id,message_id,choices)"
      : "INSERT INTO npc_answers(thread_id,message_id,choice)";
    statements.push(
      db
        .prepare(
          sql +
            " SELECT thread_id,id,? FROM mail_messages WHERE author_id=? AND command_id=?",
        )
        .bind(
          "choices" in letter.decision
            ? JSON.stringify(letter.decision.choices)
            : letter.decision.choice,
          author,
          letter.commandId,
        ),
    );
  }
  return { hash, statements, messageIndex };
}
// Resolve the delivery only once. A retry must never get a new arrival
// or need the character to still be at the place where the letter was sent.
export async function postLetter(
  access: SessionAccess,
  letter: Letter,
  postage?: Postage,
  approval?: D1PreparedStatement,
) {
  const { player, db } = access;
  const pair = await postalPair(db, letter);
  if (!pair) {
    if (postage) throw new ApiError(400, "Only NPC letters use postage.");
    return { messageId: await storeLetter(access, letter, approval) };
  }
  const saved = () =>
    db
      .prepare(
        `SELECT m.release_ms,p.method,p.price,p.arrival,p.requested FROM mail_messages m LEFT JOIN mail_postage p ON p.message_id=m.id WHERE m.author_id=? AND m.command_id=?`,
      )
      .bind(player.id, letter.commandId)
      .first<Stamp & { release_ms: number | null }>();
  const sender = pair.pcOwner === player.id ? access : undefined;
  async function replay(prior: Stamp & { release_ms: number | null }) {
    let original = letter;
    if (prior.method) {
      const { method, price, arrival, requested } = prior;
      if (
        (sender && !postage) ||
        method !== (postage?.method ?? "foot") ||
        (postage && price !== postage.price) ||
        requested !== (letter.releaseMs ?? null)
      )
        throw new ApiError(409, "Message command already used.");
      original = {
        ...letter,
        stamp: { method, price, arrival, requested },
        releaseMs: prior.release_ms ?? undefined,
      };
    } else if (postage)
      throw new ApiError(409, "Message command already used.");
    const messageId = await storeLetter(access, original, approval);
    return {
      messageId,
      ...(original.releaseMs ? { arrival: original.releaseMs } : {}),
    };
  }
  const prior = await saved();
  if (prior) return replay(prior);
  if (letter.releaseMs !== undefined && letter.releaseMs <= Date.now())
    throw new ApiError(400, "Choose a future delivery time.");
  try {
    const delivery = await dispatchPostage(access, pair, {
      input: postage,
      requested: letter.releaseMs,
      sender,
    });
    const messageId = await storeLetter(
      access,
      { ...letter, ...delivery },
      approval,
      pair,
    );
    return {
      messageId,
      ...(delivery.releaseMs ? { arrival: delivery.releaseMs } : {}),
    };
  } catch (error) {
    // Concurrent estimates can differ by milliseconds. Verify all original
    // inputs against the winning receipt before acknowledging a retry.
    const winner = await saved();
    if (winner) return replay(winner);
    throw error;
  }
}
export async function storeLetter(
  access: SessionAccess,
  letter: Letter,
  approval?: D1PreparedStatement,
  pair?: NonNullable<Awaited<ReturnType<typeof postalPair>>>,
) {
  const { db, player } = access;
  const { hash, statements, messageIndex } = await letterStatements(
    db,
    player.id,
    letter,
  );
  const existing = async () => {
    const prior = await db
      .prepare(
        `SELECT m.id,m.request_hash,a.player_id FROM mail_messages m
    LEFT JOIN mail_active_members a ON a.thread_id=m.thread_id AND a.player_id=m.author_id
    WHERE m.author_id=? AND m.command_id=?`,
      )
      .bind(player.id, letter.commandId)
      .first<{ id: number; request_hash: string; player_id: string | null }>();
    if (!prior) return;
    if (!prior.player_id)
      throw new ApiError(403, "Sender no longer available.");
    if (prior.request_hash !== hash)
      throw new ApiError(409, "Message command already used.");
    return prior.id;
  };
  const prior = await existing();
  if (prior) return prior;
  // Retried sends can be acknowledged even after their scheduled time.
  if (letter.releaseMs !== undefined && letter.releaseMs <= Date.now())
    throw new ApiError(400, "Choose a future delivery time.");
  try {
    if (letter.stamp && pair)
      statements.push(
        ...(await stampStatements(
          db,
          player.id,
          letter.commandId,
          hash,
          letter.stamp,
          pair,
        )),
      );
    if (approval) statements.push(approval);
    const result = await access.batch(statements);
    return (result[messageIndex].results[0] as { id: number }).id;
  } catch (error) {
    // A second device may already have committed this exact send.
    const saved = await existing();
    if (saved) return saved;
    if (
      letter.decision &&
      "choice" in letter.decision &&
      (await db
        .prepare("SELECT 1 FROM npc_answers WHERE thread_id=?")
        .bind(letter.threadId)
        .first())
    )
      throw new ApiError(
        409,
        "This request is already closed. Refresh to see the outcome.",
      );
    throw error;
  }
}

export type MailCursor = { deliveredMs: number; messageId: number };

// The caller supplies a verified login, never a selected character or a DM override.
export function inboxPage(
  access: CampaignReader,
  before?: MailCursor,
  archived = false,
  characterId?: string,
  decisions = false,
  replies = false,
  category?: "letters" | "reports",
  unreadOnly = false,
  search = "",
) {
  // For replies, start with the latest arrival per DM conversation. Otherwise
  // an empty queue can require walking every delivery in the DM's history.
  const source = replies
    ? "pending_replies CROSS JOIN mail_inbox i USING(player_id,thread_id,message_id)"
    : "mail_inbox i";
  const filter = replies
    ? "1"
    : decisions
      ? "pending=1"
      : `archived_ms IS ${archived ? "NOT " : ""}NULL`;
  return access.db
    .prepare(
      `${replies ? "WITH pending_replies AS MATERIALIZED (SELECT * FROM mail_reply_queue WHERE player_id=?1)" : ""}
 SELECT message_id,thread_id,subject,kind,i.character_id,i.npc_id,a.voice,(SELECT name FROM mail_npcs WHERE id=i.npc_id) npc_name,
  sender_name,sender_title,sender_portrait,sent_ms,delivered_ms,read_ms,archived_ms,version,
  EXISTS(SELECT 1 FROM npc_decisions q WHERE q.message_id=i.message_id AND NOT EXISTS(SELECT 1 FROM npc_answers r WHERE r.thread_id=q.thread_id)) pending
 FROM ${source} JOIN mail_members a USING(thread_id,player_id)
 WHERE player_id=?1 AND (?2 IS NULL OR i.character_id=?3) AND ${filter}
 AND ${canReadNotice("i.thread_id")}
 AND (?6 IS NULL OR (i.kind='letter')=?6) AND (?7=0 OR i.read_ms IS NULL)
 AND (?8='' OR instr(lower(i.subject||' '||i.sender_name||' '||coalesce(i.sender_title,'')||' '||coalesce(npc_name,'')),lower(?8))>0)
 AND (delivered_ms,message_id)<(?4,?5) ORDER BY delivered_ms DESC,message_id DESC LIMIT 21`,
    )
    .bind(
      access.player.id,
      characterId ?? null,
      characterId ?? null,
      before?.deliveredMs ?? Number.MAX_SAFE_INTEGER,
      before?.messageId ?? Number.MAX_SAFE_INTEGER,
      category ? Number(category === "letters") : null,
      Number(unreadOnly),
      search.trim(),
    );
}

// Only the author gets an address line. Ownership and active identity still
// apply. Omit the label if the addressee is no longer an active participant.
const destination = `CASE WHEN m.author_id=a.player_id AND t.kind='letter'
 AND (SELECT count(*) FROM mail_members b WHERE b.thread_id=m.thread_id)=2
 THEN (SELECT b.display_name FROM mail_active_members b WHERE b.thread_id=m.thread_id AND b.player_id<>m.author_id)
 END recipient_name,
 CASE WHEN m.author_id=a.player_id AND t.kind='announcement'
 THEN (SELECT count(*) FROM mail_deliveries d WHERE d.message_id=m.id) END recipient_count`;
// The queue is ordered by due time. Start there for scheduled mail so an
// empty queue stays cheap even for an author with years of sent messages.
export function sentPage(
  access: CampaignReader,
  before?: { time: number; messageId: number },
  characterId?: string,
  decisions = false,
  scheduled = false,
  search = "",
) {
  return access.db
    .prepare(
      `SELECT m.id message_id,m.thread_id,t.subject,t.kind,a.voice,a.character_id,a.npc_id,
    a.display_name npc_name,m.sender_name,m.sender_title,m.sender_portrait,m.sent_ms,${destination},${scheduleColumns},
    EXISTS(SELECT 1 FROM npc_decisions q WHERE q.message_id=m.id AND EXISTS(SELECT 1 FROM mail_deliveries d WHERE d.message_id=m.id AND d.delivered_ms IS NOT NULL) AND NOT EXISTS(SELECT 1 FROM npc_answers r WHERE r.thread_id=q.thread_id)) pending
 FROM ${
   scheduled
     ? "mail_dispatch s CROSS JOIN mail_messages m ON m.id=s.message_id"
     : "mail_messages m LEFT JOIN mail_dispatch s ON s.message_id=m.id"
 }
 JOIN mail_threads t ON t.id=m.thread_id
 JOIN mail_active_members a ON a.thread_id=m.thread_id AND a.player_id=m.author_id
 WHERE ${scheduled ? "s.state='scheduled'" : "s.state IS NOT 'scheduled'"} AND m.author_id=? AND (? IS NULL OR a.character_id=?) ${decisions ? "AND pending=1" : ""}
 AND (?6='' OR instr(lower(t.subject||' '||m.sender_name||' '||coalesce(recipient_name,'')),lower(?6))>0)
 AND ${scheduled ? "(s.due_ms,s.message_id)>(?4,?5) ORDER BY s.due_ms,s.message_id" : "(m.sent_ms,m.id)<(?4,?5) ORDER BY m.sent_ms DESC,m.id DESC"} LIMIT 21`,
    )
    .bind(
      access.player.id,
      characterId ?? null,
      characterId ?? null,
      before?.time ?? (scheduled ? 0 : Number.MAX_SAFE_INTEGER),
      before?.messageId ?? (scheduled ? 0 : Number.MAX_SAFE_INTEGER),
      search.trim(),
    );
}

// A participant only sees their own sends and messages actually released to
// them. Omit the author account, other recipients, source keys and send receipt.
export function threadPage(
  access: CampaignReader,
  threadId: string,
  beforeId = Number.MAX_SAFE_INTEGER,
) {
  return access.db
    .prepare(
      `SELECT m.id message_id,m.thread_id,t.subject,t.kind,a.voice,a.character_id,a.npc_id,
 EXISTS(SELECT 1 FROM mail_members n WHERE n.thread_id=m.thread_id AND n.voice='npc') AS npc_mail,
 a.display_name npc_name,m.sent_ms,m.sender_name,m.sender_title,m.sender_portrait,${destination},${scheduleColumns},
 EXISTS(SELECT 1 FROM bot_actions b WHERE b.kind='letter' AND b.subject=m.thread_id AND b.result=m.id) bot,
 EXISTS(SELECT 1 FROM bot_actions b WHERE b.kind='letter' AND b.subject=m.thread_id AND b.turn=m.id) bot_answered,
 m.body,CASE WHEN r.author_id=a.player_id OR rd.delivered_ms IS NOT NULL THEN m.reply_to END reply_to,
 m.author_id IS a.player_id AS mine,d.read_ms,d.delivered_ms,d.archived_ms,d.version
 FROM mail_active_members a JOIN mail_messages m ON m.thread_id=a.thread_id
 JOIN mail_threads t ON t.id=m.thread_id
 LEFT JOIN mail_dispatch s ON s.message_id=m.id AND m.author_id=a.player_id
 LEFT JOIN mail_deliveries d ON d.message_id=m.id AND d.player_id=a.player_id
 LEFT JOIN mail_messages r ON r.id=m.reply_to
 LEFT JOIN mail_deliveries rd ON rd.message_id=r.id AND rd.player_id=a.player_id
 WHERE a.thread_id=? AND a.player_id=? AND m.id<?
 AND ${canReadNotice("a.thread_id")}
 AND (m.author_id=a.player_id OR d.delivered_ms IS NOT NULL)
 ORDER BY m.id DESC LIMIT 21`,
    )
    .bind(threadId, access.player.id, beforeId);
}

// Count unread deliveries first, then check the login's current access once
// per thread. A single conversation can contain thousands of messages.
export function inboxCounts(access: SessionAccess) {
  return access.db
    .prepare(
      `SELECT coalesce((SELECT version FROM mail_versions WHERE player_id=?),0) version, coalesce(sum(u.n),0) unread,coalesce(sum(u.n) FILTER(WHERE t.kind='letter'),0) letters, coalesce(sum(u.n) FILTER(WHERE t.kind<>'letter'),0) reports FROM (
        SELECT thread_id,count(*) n FROM mail_deliveries
        WHERE player_id=? AND delivered_ms IS NOT NULL AND read_ms IS NULL AND archived_ms IS NULL
        GROUP BY thread_id
      ) u CROSS JOIN mail_active_members a ON a.thread_id=u.thread_id AND a.player_id=?
      JOIN mail_threads t ON t.id=u.thread_id WHERE ${canReadNotice("a.thread_id")}`,
    )
    .bind(access.player.id, access.player.id, access.player.id);
}

// No receipt is an instruction to collect money, reveal a hex or post a reply.
// A stale version affects zero rows. Refresh instead of reverting another device.
export function changeDelivery(
  access: SessionAccess,
  messageId: number,
  version: number,
  field: "read" | "archived",
  on: boolean,
) {
  const column = field === "read" ? "read_ms" : "archived_ms";
  return access.db
    .prepare(
      `UPDATE mail_deliveries SET ${column}=?,version=version+1
 WHERE player_id=? AND message_id=? AND version=? AND delivered_ms IS NOT NULL
 AND ${canReadNotice("mail_deliveries.thread_id")}
 AND ${column} IS ${on ? "" : "NOT "}NULL
 AND EXISTS(SELECT 1 FROM mail_active_members m WHERE m.thread_id=mail_deliveries.thread_id AND m.player_id=mail_deliveries.player_id)
 RETURNING version`,
    )
    .bind(on ? Date.now() : null, access.player.id, messageId, version);
}
