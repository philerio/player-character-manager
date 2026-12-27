import type { BotDraft, DraftAudience } from "../shared/botDrafts";
import { expenseName } from "../shared/progression";
import { canonicalJSON } from "../shared/records.mjs";
import { checkedEffect } from "./rulingEffects";
import { exactCoins } from "./transfers";
import { readRulings } from "./rulings";
import type { CampaignReader } from "./permissions";
import { ApiError } from "./errors";
import type { Row } from "./ruleContext";

export const invalid = () =>
  new ApiError(400, "Check the draft type, recipients, text and consequences.");
export const stale = () =>
  new ApiError(
    409,
    "The draft, audience or original matter changed. Reopen it and check the latest records.",
  );
export function only(row: Row, ...keys: string[]) {
  if (
    !row ||
    Array.isArray(row) ||
    typeof row !== "object" ||
    Object.keys(row).some((k) => !keys.includes(k))
  )
    throw invalid();
}
export function text(
  s: unknown,
  max = 120,
  multi = false,
): asserts s is string {
  if (
    typeof s !== "string" ||
    !s.trim() ||
    s.length > max ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(s) ||
    (!multi && (s.trim() !== s || /[\r\n\t]/.test(s)))
  )
    throw invalid();
}
const positive = (v: number) => Number.isSafeInteger(v) && v > 0;
export function validateDraft(d: BotDraft) {
  if (
    !d ||
    typeof d !== "object" ||
    Array.isArray(d) ||
    new TextEncoder().encode(JSON.stringify(d)).length > 48000
  )
    throw invalid();
  if (d.kind === "ruling") {
    only(d, "kind", "title", "matter", "recipients");
    text(d.title, 240);
    if (d.matter !== undefined) {
      only(d.matter, "id", "revision", "answerId");
      text(d.matter.id);
      if (
        !Number.isSafeInteger(d.matter.revision) ||
        d.matter.revision < 0 ||
        !(d.matter.answerId === null || positive(d.matter.answerId))
      )
        throw invalid();
    }
    if (
      !Array.isArray(d.recipients) ||
      !d.recipients.length ||
      d.recipients.length > 12
    )
      throw invalid();
    const seen = new Set();
    for (const r of d.recipients) {
      only(r, "characterId", "playerId", "outcome", "fee", "effect");
      text(r.characterId);
      text(r.playerId);
      text(r.outcome, 4000, true);
      if (seen.has(r.characterId)) throw invalid();
      seen.add(r.characterId);
      if (r.effect !== undefined) {
        only(r.effect, "hp", "xp", "slot");
        checkedEffect(r.effect);
      }
      if (r.fee !== null) {
        only(r.fee, "coins", "destination", "payee");
        exactCoins(r.fee.coins);
        text(r.fee.payee, 240);
        if (r.fee.destination !== null) text(r.fee.destination);
        else if (r.fee.payee !== expenseName) throw invalid();
      }
    }
    return;
  }
  text(d.body, 16000, true);
  if (d.kind === "reply") {
    only(d, "kind", "threadId", "replyTo", "body");
    text(d.threadId);
    if (!positive(d.replyTo)) throw invalid();
    return;
  }
  text(d.subject, 240);
  if (d.kind === "letter") {
    only(d, "kind", "from", "playerId", "characterId", "subject", "body");
    text(d.characterId);
    text(d.playerId);
    if (d.from?.voice === "npc") {
      only(d.from, "voice", "npcId");
      text(d.from.npcId);
    } else if (d.from?.voice === "mask") {
      only(d.from, "voice", "name", "title");
      text(d.from.name);
      if (d.from.title !== undefined) text(d.from.title, 160);
    } else if (d.from?.voice === "dm") only(d.from, "voice");
    else throw invalid();
  } else if (d.kind === "announcement") {
    only(d, "kind", "audience", "subject", "body");
    if (!d.audience || typeof d.audience !== "object") throw invalid();
    if ("all" in d.audience) {
      only(d.audience, "all");
      if (d.audience.all !== true) throw invalid();
    } else {
      only(d.audience, "playerIds");
      const ids = d.audience.playerIds;
      if (
        !Array.isArray(ids) ||
        !ids.length ||
        new Set(ids).size !== ids.length
      )
        throw invalid();
      for (const id of ids) text(id);
    }
  } else throw invalid();
}

// Text and proposed consequences can change. A draft never silently moves
// to a different audience, conversation, sender or ruling.
export function route(d: BotDraft) {
  if (d.kind === "ruling")
    return canonicalJSON([
      d.kind,
      d.matter ?? null,
      d.recipients.map((r) => [r.characterId, r.playerId]),
    ]);
  const { body, ...rest } = d;
  return canonicalJSON({ ...rest, subject: undefined });
}

export async function resolveAudience(access: CampaignReader, d: BotDraft) {
  const {
    db,
    player: { id: dm },
  } = access;
  const audience: DraftAudience = { from: "DM", targets: [] };
  // Check the same display names, identity and membership again at commit.
  async function snapshot(sql: string, params: unknown[]) {
    const query =
      "SELECT json_group_array(json(v)) snapshot FROM (" + sql + ")";
    const raw = (
      await db
        .prepare(query)
        .bind(...params)
        .first<{ snapshot: string }>()
    )?.snapshot;
    if (!raw) throw stale();
    access.requireCurrent("(" + query + ")=?", ...params, raw);
    return JSON.parse(raw) as {
      id: string;
      label: string;
      subject?: string;
      sender?: string;
    }[];
  }
  if (d.kind === "announcement") {
    const ids = "playerIds" in d.audience ? d.audience.playerIds : null;
    audience.targets = await snapshot(
      `SELECT json_object('id',id,'label',coalesce(nullif(trim(json_extract(data,'$.displayName')),''),id)) v
     FROM players WHERE active=1 AND role='player' ${ids ? "AND id IN(SELECT value FROM json_each(?))" : ""} ORDER BY id`,
      ids ? [JSON.stringify(ids)] : [],
    );
    if (
      !audience.targets.length ||
      (ids && ids.length !== audience.targets.length)
    )
      throw stale();
  } else if (d.kind === "reply") {
    // Use the same latest delivered letter as DM Home, including scheduled
    // arrivals, dismissals and replies already queued by the DM.
    const [row] = await snapshot(
      `SELECT json_object('id',other.player_id,'label',other.display_name,
      'subject',i.subject,'sender',mine.display_name||coalesce(' · '||nullif(mine.title,''),'')) v
      FROM mail_inbox i JOIN mail_active_members mine ON mine.thread_id=i.thread_id AND mine.player_id=i.player_id
      JOIN mail_active_members other ON other.thread_id=i.thread_id AND other.player_id<>i.player_id
      JOIN mail_messages m ON m.id=i.message_id AND m.author_id=other.player_id
      JOIN mail_reply_queue q ON q.player_id=i.player_id AND q.thread_id=i.thread_id AND q.message_id=i.message_id
      WHERE i.thread_id=? AND i.player_id=? AND i.message_id=?`,
      [d.threadId, dm, d.replyTo],
    );
    if (!row) throw stale();
    audience.targets = [{ id: row.id, label: row.label }];
    audience.from = row.sender!;
    audience.subject = row.subject;
  } else {
    const group = d.kind === "letter" ? [d] : d.recipients;
    audience.targets = await snapshot(
      `SELECT json_object('id',o.character_id,'label',o.name||' · '||coalesce(nullif(trim(json_extract(u.data,'$.displayName')),''),o.player_id)) v
     FROM json_each(?) r JOIN notice_owners o ON o.character_id=json_extract(r.value,'$[0]') AND o.player_id=json_extract(r.value,'$[1]')
     JOIN players u ON u.id=o.player_id AND u.role='player' ORDER BY r.key`,
      [JSON.stringify(group.map((r) => [r.characterId, r.playerId]))],
    );
    if (audience.targets.length !== group.length) throw stale();
    if (d.kind === "letter" && d.from.voice === "npc") {
      const [npc] = await snapshot(
        `SELECT json_object('id',n.id,'label',n.name||coalesce(' · '||nullif(n.title,''),'')) v
       FROM mail_npcs n WHERE n.id=? AND n.active=1 AND n.dm_id=? AND n.id NOT GLOB 'mask-*'
       AND NOT EXISTS(SELECT 1 FROM npc_sources s WHERE s.npc_id=n.id AND s.missing=1)`,
        [d.from.npcId, dm],
      );
      if (!npc) throw stale();
      audience.from = npc.label;
    }
    if (d.kind === "letter" && d.from.voice === "mask")
      audience.from = [d.from.name, d.from.title].filter(Boolean).join(" · ");
  }
  // Do not let identical display names obscure which accounts will receive a message.
  const labels = new Set<string>(),
    duplicates = new Set<string>();
  for (const t of audience.targets) {
    if (labels.has(t.label)) duplicates.add(t.label);
    labels.add(t.label);
  }
  for (const t of audience.targets)
    if (duplicates.has(t.label)) t.label += " · " + t.id;
  if (d.kind === "ruling" && d.matter) {
    const { id, revision, answerId } = d.matter;
    const [source] = (
      await readRulings(access, { state: "needs", offset: 0, matterId: id })
    ).items;
    if (
      !source ||
      source.revision !== revision ||
      source.answerId !== answerId ||
      source.title !== d.title ||
      route({ ...d, recipients: [source, ...(source.others ?? [])] }) !==
        route(d)
    )
      throw stale();
    audience.subject = source.title;
    return { audience, source };
  }
  return { audience };
}
