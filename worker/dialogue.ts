import { adventureThread } from "../shared/adventure";
import { responseSummaries } from "./adventureTurns";
import {
  ended,
  orderThread,
  type ChatList,
  type ChatPage,
} from "../shared/dialogue";
import { diceText } from "../shared/adventureDice";
import { prepareDice } from "./adventureDice";
import { orderDialogue } from "./orderDialogue";
import { diplomacyThread } from "../shared/diplomacy";
import { ApiError } from "./errors";
import { guard } from "./parties";
import { characterCommand } from "./characterCommand";
import { commandHash } from "./game";
import type { SessionAccess, CampaignReader } from "./permissions";
import type { Row } from "./ruleContext";
import { currentSpeaker } from "./settlement";
import { researchMessage } from "./library";
import { worldMoment } from "../shared/worldClock";
import { readWorldCalendar } from "./worldCalendar";
import {
  chatContext,
  chatContexts,
  routeLabel,
  visitorNames,
} from "./chatContext";

const unavailable = () =>
  new ApiError(403, "This conversation is unavailable.");
const invalid = () => new ApiError(400, "Check the conversation and message.");
const changed = "The chat changed. Check the latest message before sending.";
const positive = (n: unknown) => Number.isSafeInteger(n) && Number(n) > 0;
const header = (r: Row) => ({
  characterId: r.character_id,
  name: r.name,
  thread: r.thread,
  speaker: r.speaker,
  place: r.place,
  kind: r.kind,
  revision: r.revision,
});

// One badge per conversation, including a final unread reply. Never use a
// global change counter for a player or expose other characters' activity.
export async function listChats(
  access: CampaignReader,
  { view, before, forCharacter, search = "" }: Row,
): Promise<ChatList & { ok: true }> {
  if (
    !["active", "past", "badge"].includes(view) ||
    typeof search !== "string" ||
    search.length > 120 ||
    (forCharacter !== undefined && typeof forCharacter !== "string") ||
    (before !== undefined && !positive(before))
  )
    throw invalid();
  const { db, player } = access;
  const dm = player.role === "dm";
  const { results } = await db
    .prepare(
      `
 WITH visible AS (
 SELECT i.id,d.thread,d.revision,d.kind,d.character_id,d.player_id,0 encounter,d.place,d.speaker,o.name,NULL leader,NULL due,NULL fled,
   d.kind NOT IN ('resolve','end') active,
   ((d.actor_id=d.player_id)=?2 AND coalesce(s.revision,0)<d.revision) unread
 FROM geo_dialogue_latest d JOIN notice_owners o USING(character_id,player_id)
 JOIN travel_chat_index x ON x.dialogue=d.id
 JOIN order_chat_index z ON z.previous=x.id JOIN diplomacy_index di ON di.previous=z.id JOIN adventure_index i ON i.previous=di.id
 LEFT JOIN geo_dialogue_seen s ON s.thread=d.thread AND s.viewer=?1
 WHERE ${dm ? "1" : "d.player_id=?1"}
 UNION ALL
 SELECT i.id,d.thread,d.revision,CASE WHEN d.status='cancelled' THEN 'end' ELSE d.kind END,
 d.character_id,d.player_id,0,d.place,d.speaker,o.name,NULL,NULL,NULL,
 d.kind NOT IN ('end','resolve') AND d.status='requested',
 ((d.actor_id=d.player_id)=?2 AND coalesce(s.revision,0)<d.revision)
 FROM order_chat_latest d JOIN notice_owners o USING(character_id,player_id)
 JOIN order_chat_index z ON z.message=d.id JOIN diplomacy_index di ON di.previous=z.id JOIN adventure_index i ON i.previous=di.id
 LEFT JOIN order_chat_seen s ON s.thread=d.thread AND s.viewer=?1
 WHERE ${dm ? "1" : "d.player_id=?1"}
 UNION ALL
 SELECT i.id,d.thread,d.revision,d.kind,d.character_id,d.player_id,0,d.place,d.speaker,o.name,NULL,NULL,NULL,
 d.kind NOT IN ('end','resolve'),((d.actor_id=d.player_id)=?2 AND coalesce(s.revision,0)<d.revision)
 FROM diplomacy_latest d JOIN notice_owners o USING(character_id,player_id)
 JOIN diplomacy_index di ON di.message=d.id JOIN adventure_index i ON i.previous=di.id LEFT JOIN diplomacy_seen s ON s.thread=d.thread AND s.viewer=?1
 WHERE ${dm ? "1" : "d.player_id=?1"}
 UNION ALL
 SELECT i.id,d.thread,d.revision,d.kind,d.character_id,d.player_id,0,d.place,d.speaker,o.name,NULL,NULL,NULL,
 d.kind<>'end' OR (?2=0 AND coalesce(s.revision,0)<${dm ? "d.revision" : "d.source_revision"}),
 ((CASE WHEN ?2=1 THEN d.kind='say' ELSE d.actor_id<>?1 END) AND coalesce(s.revision,0)<${dm ? "d.revision" : "d.source_revision"})
 FROM ${dm ? "adventure_latest" : "adventure_player_latest"} d JOIN notice_owners o USING(character_id,player_id)
 JOIN adventure_index i ON i.message=d.id LEFT JOIN adventure_seen s ON s.thread=d.thread AND s.viewer=?1
 WHERE ${dm ? "d.thread_rank=1" : "d.player_id=?1 AND d.owner_rank=1"}
 UNION ALL
 SELECT i.id,e.id,e.revision,CASE WHEN e.state='closed' THEN 'end' WHEN l.character_id IS NULL THEN 'reply' ELSE 'say' END,
 min(p.character_id),p.player_id,1,e.place,'Encounter',o.name,leader.name,r.due_ms,r.fled_ms,e.state='contact' OR (?2=0 AND coalesce(s.revision,0)<e.revision),
 (l.actor IS NOT ?1 AND coalesce(s.revision,0)<e.revision)
 FROM travel_encounters e JOIN travel_party p ON p.encounter=e.id
 JOIN notice_owners o ON o.character_id=p.character_id AND o.player_id=p.player_id
 JOIN travel_response r ON r.encounter=e.id
 LEFT JOIN notice_owners leader ON leader.character_id=r.leader
 JOIN travel_lines l ON l.encounter=e.id AND l.revision=e.revision
 JOIN travel_chat_index x ON x.line=l.id
 JOIN order_chat_index z ON z.previous=x.id JOIN diplomacy_index di ON di.previous=z.id JOIN adventure_index i ON i.previous=di.id
 LEFT JOIN travel_seen s ON s.encounter=e.id AND s.viewer=?1
 WHERE e.state IN ('closed','contact')
 AND ${dm ? "1" : "p.player_id=?1"} GROUP BY e.id
 ), scoped AS (SELECT * FROM visible v WHERE (?5 IS NULL OR v.character_id=?5 OR
 (v.encounter AND EXISTS(SELECT 1 FROM travel_party p JOIN notice_owners o USING(character_id,player_id) WHERE p.encounter=v.thread AND p.character_id=?5 AND (?2=1 OR p.player_id=?1))) OR
 (v.thread LIKE 'adventure:%' AND EXISTS(SELECT 1 FROM adventure_cast c JOIN notice_owners o USING(character_id,player_id) JOIN adventure_scenes a ON a.id=c.opening WHERE 'adventure:'||a.subject=v.thread AND c.character_id=?5 AND (?2=1 OR c.player_id=?1))))
 AND (?6='' OR instr(lower(v.name||' '||v.place||' '||v.speaker),lower(?6))>0)
 ), totals AS (
 SELECT coalesce(sum(unread),0) unreadCount, coalesce(sum(active),0) activeCount,
 coalesce(sum(unread) FILTER(WHERE NOT active),0) pastUnread,coalesce(max(id),0) latest,
 ${
   dm
     ? `(SELECT count(*) FROM travel_encounters WHERE state='waiting')+
 (SELECT count(*) FROM diplomacy_current d JOIN notice_owners o USING(character_id,player_id)
 WHERE d.kind='mission' AND d.version=1 AND json_extract(d.data,'$.arrival')<=unixepoch('subsec')*1000)+
 (SELECT count(*) FROM records r JOIN notice_owners o ON o.character_id=r.character_id
 WHERE r.kind='library-research' AND json_extract(r.data,'$.due')<=unixepoch('subsec')*1000)`
     : "0"
 } waiting, (SELECT count(*) FROM records r JOIN notice_owners o ON o.character_id=r.character_id AND o.player_id=json_extract(r.data,'$.owner') WHERE ?2=1 AND r.kind='adventure-request' AND json_extract(r.data,'$.status')='pending') requests FROM scoped
 ), page AS (
 SELECT v.*,EXISTS(SELECT 1 FROM bot_actions b WHERE NOT v.encounter AND b.kind='chat' AND b.subject=v.thread AND b.result=v.revision) bot FROM scoped v
 WHERE v.active=?3 AND v.id<?4 ORDER BY v.id DESC LIMIT 13
 ) SELECT * FROM totals LEFT JOIN page ON 1 ORDER BY id DESC`,
    )
    .bind(
      player.id,
      Number(dm),
      view === "badge" ? -1 : Number(view === "active"),
      before ?? Number.MAX_SAFE_INTEGER,
      forCharacter ?? null,
      search.trim(),
    )
    .all<Row>();
  const { unreadCount, activeCount, latest } = results[0];
  const rows = results.filter((r) => r.thread).slice(0, 12);
  // Encounters awaiting the DM’s first line have no message index yet.
  // Pin them above page one without changing the message cursor.
  if (dm && view === "active" && !before && results[0].waiting) {
    const pending = await db
      .prepare(
        `SELECT e.id thread, -e.rowid id,e.revision,e.place,'Encounter' speaker,1 encounter,min(t.character_id) character_id,o.name,o.player_id
 FROM travel_encounters e JOIN travel_party t ON t.encounter=e.id JOIN notice_owners o ON o.character_id=t.character_id AND o.player_id=t.player_id
 WHERE e.state='waiting' AND e.deadline_ms>? AND (?2 IS NULL OR t.character_id=?2)
 AND instr(lower('Encounter '||e.place||' '||o.name),lower(?3))>0 GROUP BY e.id ORDER BY e.queued_ms`,
      )
      .bind(Date.now(), forCharacter ?? null, search.trim())
      .all<Row>();
    rows.unshift(...pending.results);
  }
  const summaries = await responseSummaries(
    db,
    rows.filter((r) => adventureThread(r.thread)).map((r) => r.thread),
    dm ? undefined : player.id,
  );
  const threads = rows
    .filter(
      (r) =>
        !r.encounter &&
        !adventureThread(r.thread) &&
        !orderThread(r.thread) &&
        !diplomacyThread(r.thread),
    )
    .map((r) => r.thread);
  const details = dm ? await chatContexts(access, threads) : [];
  const names = dm ? undefined : await visitorNames(access, threads);
  if (rows.length)
    access.requireCurrent(
      `NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(
 SELECT 1 FROM notice_owners o WHERE o.character_id=json_extract(j.value,'$[0]') AND o.player_id=json_extract(j.value,'$[1]')))`,
      JSON.stringify(rows.map((r) => [r.character_id, r.player_id])),
    );
  return {
    ok: true,
    active: activeCount,
    ...(results[0].requests ? { requests: results[0].requests } : {}),
    unread: unreadCount,
    pastUnread: results[0].pastUnread,
    latest,
    ...(dm && results[0].waiting ? { waiting: results[0].waiting } : {}),
    items: rows.map((r) => {
      const context = details.find((d) => d.thread === r.thread);
      const npc = names?.get(r.thread);
      return {
        ...header(r),
        ...(summaries.has(r.thread)
          ? { responses: summaries.get(r.thread) }
          : {}),
        ...(r.encounter
          ? {
              encounter: true,
              leader: r.leader ?? "Party leader",
              due: r.due ?? undefined,
              fled: r.fled ?? undefined,
            }
          : {}),
        ...(npc ? { npc } : {}),
        id: r.id,
        unread: !!r.unread,
        ...(dm && r.bot ? { bot: true as const } : {}),
        ...(context ? { routing: routeLabel(context) } : {}),
      };
    }),
    more: results.length > 12,
  };
}

const conversation = `SELECT d.*,(SELECT data FROM records r WHERE r.kind='library-research' AND r.id=d.thread) research FROM geo_dialogue_lines d`;
// A fresh conversation requires an exact visit. An existing one carries
// only its original participants and label, never remote settlement access.
async function address(access: SessionAccess, { at, thread }: Row) {
  const { target, db } = access;
  const owner = await db
    .prepare(
      "SELECT name FROM notice_owners WHERE character_id=? AND player_id=?",
    )
    .bind(target.id, target.player_id)
    .first<Row>();
  if (!owner) throw unavailable();
  access.requireCurrent(
    "EXISTS(SELECT 1 FROM notice_owners WHERE character_id=? AND player_id=?)",
    target.id,
    target.player_id,
  );
  const identity = {
    character_id: target.id,
    player_id: target.player_id,
    name: owner.name,
  };
  if (at !== undefined) {
    if (
      !at ||
      typeof at.hexId !== "string" ||
      !positive(at.visit) ||
      typeof at.serviceId !== "string" ||
      typeof at.key !== "string"
    )
      throw invalid();
    const source = await currentSpeaker(access, at);
    const previous = await db
      .prepare(conversation + " WHERE encounter=? ORDER BY id DESC LIMIT 1")
      .bind(source.encounter)
      .first<Row>();
    if (previous && !ended(previous.kind)) return { ...previous, ...identity };
    return {
      ...identity,
      ...source,
      thread: await commandHash({
        encounter: source.encounter,
        after: previous?.id ?? 0,
      }),
      revision: 0,
    };
  }
  if (typeof thread !== "string" || !thread || thread.length > 128)
    throw invalid();
  const latest = await db
    .prepare(
      conversation +
        " WHERE thread=? AND character_id=? AND player_id=? ORDER BY revision DESC LIMIT 1",
    )
    .bind(thread, target.id, target.player_id)
    .first<Row>();
  if (!latest) throw unavailable();
  return { ...latest, ...identity };
}

// The in-world exchange belongs to the first line, even after the PC leaves.
// Use the immutable first revision independently of chat history pagination.
async function meetingTime(db: D1Database, thread: string) {
  const [at, { calendar: c }] = await Promise.all([
    db
      .prepare(
        "SELECT saved_ms FROM geo_dialogue_lines WHERE thread=? AND revision=1",
      )
      .bind(thread)
      .first<{ saved_ms: number }>(),
    readWorldCalendar(db),
  ]);
  if (at === null) return;
  const d = worldMoment(c, at.saved_ms);
  return (
    c.months[d.month - 1] +
    " " +
    d.day +
    ", " +
    c.era +
    " " +
    d.year +
    " · " +
    String(d.hour).padStart(2, "0") +
    ":" +
    String(d.minute).padStart(2, "0")
  );
}
async function read(
  access: SessionAccess,
  input: Row,
): Promise<({ ok: true } & ChatPage) | { ok: true; unchanged: true }> {
  const { before, since } = input;
  if (before !== undefined && !positive(before)) throw invalid();
  const head: Row = await address(access, input);
  if (!before && head.revision && since === head.revision)
    return { ok: true, unchanged: true };
  const { player, db } = access,
    dm = player.role === "dm";
  const { results } = await db
    .prepare(
      `SELECT revision,kind,body,saved_ms,zone,actor_id=player_id AS visitor,
 EXISTS(SELECT 1 FROM bot_actions b WHERE b.kind='chat' AND b.subject=geo_dialogue_lines.thread AND b.result=geo_dialogue_lines.revision) bot,
 CASE WHEN actor_id=? THEN private_note END note
 FROM geo_dialogue_lines WHERE thread=? AND revision<=? AND revision<? ORDER BY revision DESC LIMIT 31`,
    )
    .bind(
      player.id,
      head.thread,
      head.revision,
      before ?? Number.MAX_SAFE_INTEGER,
    )
    .all<Row>();
  const detail = dm ? await chatContext(access, head.thread) : null;
  const npc = dm
    ? detail?.npc
    : head.revision
      ? (await visitorNames(access, [head.thread])).get(head.thread)
      : head.npc;
  return {
    ok: true,
    ...header(head),
    ...(detail?.service === "Library" ? { library: true as const } : {}),
    ...(head.research ? { research: JSON.parse(head.research) } : {}),
    ...(head.revision ? { meeting: await meetingTime(db, head.thread) } : {}),
    ...(dm &&
    !head.research &&
    head.actor_id !== player.id &&
    head.actor_id !== head.player_id
      ? { answeredByOther: true as const }
      : {}),
    ...(npc ? { npc } : {}),
    ...(detail?.profile ? { profile: detail.profile } : {}),
    ...(detail?.location ? { location: detail.location } : {}),
    more: results.length > 30,
    lines: results
      .slice(0, 30)
      .reverse()
      .map((r) => ({
        revision: r.revision,
        kind: r.kind,
        body: r.body,
        fromPlayer: !!r.visitor,
        ...(dm && r.bot ? { bot: true as const } : {}),
        at: r.saved_ms,
        zone: r.zone,
        ...(dm && r.note ? { note: r.note } : {}),
      })),
  };
}

// Direct DM events share the ordinary chat history, unread index, dice and
// grant receipts. The dialogue FK needs a directory revision. Use one hidden
// counter at the regional capital for correspondence, with no visit, location
// in the public metadata, NPC, storefront, or travel requirement.
function startEvent(access: SessionAccess, input: Row) {
  const { player, db, target } = access;
  if (player.role !== "dm") throw unavailable();
  return characterCommand(
    access,
    input,
    async () => {
      const title = input.title.trim(),
        body = input.body.trim();
      if (
        !title ||
        title.length > 120 ||
        /[\x00-\x1f\x7f]/.test(title) ||
        body.length > 2000 ||
        body.includes("\0")
      )
        throw invalid();
      const eligible =
        "SELECT 1 FROM notice_owners o JOIN players p ON p.id=o.player_id WHERE p.role='player' AND o.character_id=? AND o.player_id=?";
      const owner = [target.id, target.player_id];
      if (
        !(await db
          .prepare(eligible)
          .bind(...owner)
          .first())
      )
        throw unavailable();
      const thread = "dm-event:" + crypto.randomUUID();
      return {
        result: { thread, revision: 1 },
        statements: [
          ...guard(db, "EXISTS(" + eligible + ")", ...owner),
          db.prepare(
            "INSERT INTO geo_sites(id,hex_id,kind,name) VALUES('counter/dm-events','damocles/I5','counter','Dungeon Master') ON CONFLICT(id) DO NOTHING",
          ),
          db
            .prepare(
              `INSERT INTO geo_directory_revisions(site_id,version,actor_id,command_id,details)
          VALUES('counter/dm-events',1,?,'counter/dm-events','{"name":"Dungeon Master"}')
          ON CONFLICT(site_id,version) DO NOTHING`,
            )
            .bind(player.id),
          db
            .prepare(
              `INSERT INTO geo_dialogue_lines(thread,encounter,revision,character_id,player_id,visit,site_id,directory_version,service_id,place,speaker,actor_id,kind,body,zone)
          VALUES(?,?,1,?,?,0,'counter/dm-events',1,'@dm-event',?,'Dungeon Master',?,'reply',?,coalesce((SELECT value FROM settings WHERE key='campaignTimeZone'),'UTC'))`,
            )
            .bind(thread, thread, ...owner, title, player.id, body || title),
        ],
      };
    },
    "The recipient changed. Check the character before starting the chat.",
  );
}

function send(access: SessionAccess, input: Row) {
  return characterCommand(
    access,
    input,
    async (hash) => {
      const { db, player, target } = access;
      const dm = player.role === "dm";
      const { kind, expectedRevision, thread, note, body } = input;
      if (
        !(
          dm
            ? ["reply", "clarify", "defer", "resolve", "end"]
            : ["say", "request", "end"]
        ).includes(kind) ||
        (!dm && note !== undefined) ||
        (note !== undefined &&
          (typeof note !== "string" || note.length > 2000)) ||
        (kind !== "end" &&
          input.research === undefined &&
          input.dice === undefined &&
          !body.trim()) ||
        body.length > 2000 ||
        body.includes("\0")
      )
        throw invalid();
      const head: Row = await address(access, input);
      if (
        thread !== head.thread ||
        expectedRevision !== head.revision ||
        ended(head.kind)
      )
        throw new ApiError(409, changed);
      if (!head.revision && (dm || kind === "end")) throw invalid();
      if (kind === "request" && !input.at)
        throw new ApiError(
          409,
          "Start a new service request at the establishment.",
        );
      if (
        dm &&
        !head.research &&
        kind !== "end" &&
        head.actor_id !== player.id &&
        head.actor_id !== head.player_id
      )
        throw new ApiError(409, "This message has already been answered.");
      const revision = head.revision + 1;
      const dice =
        input.dice === undefined
          ? undefined
          : await prepareDice(db, head, input.dice, dm);
      if (dice?.private)
        return {
          result: { thread, revision: head.revision, privateRoll: dice },
          statements: [],
        };
      const message = dice
        ? { body: diceText(dice, !dm), statements: [] }
        : await researchMessage(access, input, head, hash);
      // The unique thread/revision enforces first response wins inside the receipt transaction.
      const insert = db
        .prepare(
          `INSERT INTO geo_dialogue_lines
 (thread,encounter,revision,character_id,player_id,visit,site_id,directory_version,service_id,place,speaker,actor_id,kind,body,private_note,zone)
 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,coalesce((SELECT value FROM settings WHERE key='campaignTimeZone'),'UTC'))`,
        )
        .bind(
          thread,
          head.encounter,
          revision,
          target.id,
          target.player_id,
          head.visit,
          head.site_id,
          head.directory_version,
          head.service_id,
          head.place,
          head.speaker,
          player.id,
          kind,
          kind === "end" ? "Conversation ended." : message.body,
          note?.trim() || null,
        );
      return {
        result: { thread, revision },
        statements: [
          ...(head.counterStatements ?? []),
          insert,
          ...message.statements,
        ],
      };
    },
    changed,
  );
}

export async function dialogue(access: SessionAccess, input: Row) {
  if (
    input.npcName !== undefined &&
    (!adventureThread(input.thread) ||
      access.action !== "chat.send" ||
      access.player.role !== "dm" ||
      !["reply", "whisper"].includes(input.kind) ||
      input.dice !== undefined ||
      input.sceneTurn !== undefined)
  )
    throw invalid();
  if (
    input.dice !== undefined &&
    (input.research !== undefined ||
      access.action !== "chat.send" ||
      input.kind !== (access.player.role === "dm" ? "reply" : "say") ||
      input.body !== "" ||
      input.sceneTurn !== undefined ||
      input.note !== undefined)
  )
    throw invalid();
  if (
    input.sceneTurn !== undefined &&
    (!adventureThread(input.thread) ||
      access.action !== "chat.send" ||
      access.player.role !== "dm" ||
      input.kind !== "reply")
  )
    throw invalid();
  if (
    access.action !== "chat.list" &&
    (adventureThread(input.thread) ||
      orderThread(input.thread) ||
      diplomacyThread(input.thread))
  )
    return orderDialogue(access, input);
  switch (access.action) {
    case "chat.list":
      return listChats(access, input);
    case "chat.start":
      return startEvent(access, input);
    case "chat.read":
      return read(access, input);
    case "chat.send":
      return send(access, input);
    case "chat.seen": {
      const { revision, thread } = input;
      const head: Row = await address(access, { thread });
      if (!positive(revision) || revision > head.revision) throw invalid();
      await access.run(
        access.db
          .prepare(
            `INSERT INTO geo_dialogue_seen(viewer,thread,revision) VALUES(?,?,?)
 ON CONFLICT(viewer,thread) DO UPDATE SET revision=max(revision,excluded.revision)`,
          )
          .bind(access.player.id, thread, revision),
      );
      return { ok: true, characterId: access.target.id };
    }
    default:
      throw invalid();
  }
}
