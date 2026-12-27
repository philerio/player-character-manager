import { adventureThread, npcNameLimit } from "../shared/adventure";
import { diceText, type AdventureDice } from "../shared/adventureDice";
import { pendingRolls, prepareDice } from "./adventureDice";
import { sceneProgress, turnInfo, nextTurn } from "./adventureTurns";
import { ApiError } from "./errors";
import { characterCommand } from "./characterCommand";
import type { SessionAccess, CampaignReader } from "./permissions";
import type { Row } from "./ruleContext";
import type { ChatPage } from "../shared/dialogue";
import { diplomacyThread } from "../shared/diplomacy";
const tables = (thread: string) =>
  adventureThread(thread)
    ? "adventure"
    : diplomacyThread(thread)
      ? "diplomacy"
      : "order_chat";

const conflict =
  "This conversation changed. Read the latest message before sending.";
const invalid = () => new ApiError(400, "Check the message and try again.");
const positive = (v: unknown) => Number.isSafeInteger(v) && Number(v) > 0;

export async function orderHead(
  access: CampaignReader,
  thread: string,
  pc?: string,
) {
  const adventure = adventureThread(thread);
  const playerView = adventure && access.player.role !== "dm";
  const selected = adventure
    ? pc === undefined
      ? " AND d.thread_rank=1"
      : " AND d.character_id=?"
    : "";
  const head = await access.db
    .prepare(
      `SELECT d.*,o.name${adventure && !playerView ? ",(SELECT private_pc FROM adventure_lines WHERE id=d.id) private_pc,(SELECT max(version) FROM adventure_notes n WHERE n.opening=d.opening AND n.author=?) notes_version" : ""}
       FROM ${playerView ? "adventure_player" : tables(thread)}_latest d JOIN notice_owners o USING(character_id,player_id) WHERE d.thread=?${selected}`,
    )
    .bind(
      ...(adventure && !playerView ? [access.player.id] : []),
      thread,
      ...(adventureThread(thread) && pc !== undefined ? [pc] : []),
    )
    .first<Row>();
  if (
    !head ||
    (pc !== undefined && head.character_id !== pc) ||
    (access.player.role !== "dm" && head.player_id !== access.player.id)
  )
    throw new ApiError(403, "That discussion is unavailable.");
  access.requireCurrent(
    `EXISTS(SELECT 1 FROM ${tables(thread)}_latest WHERE thread=? AND character_id=? AND player_id=?)`,
    thread,
    head.character_id,
    head.player_id,
  );
  return head;
}

export async function adventureRoster(
  db: D1Database,
  opening: number,
  viewer?: string,
) {
  const { results } = await db
    .prepare(
      `SELECT c.character_id id,coalesce(c.character_name,o.name,'Character') name,
   (o.player_id=?) mine FROM adventure_cast c LEFT JOIN notice_owners o USING(character_id,player_id)
   WHERE c.opening=? ORDER BY name COLLATE NOCASE,c.character_id`,
    )
    .bind(viewer ?? null, opening)
    .all<{ id: string; name: string; mine: number }>();
  return results.map(({ id, name, mine }) => ({
    id,
    name,
    ...(mine ? { mine: true as const } : {}),
  }));
}
export function orderLines(
  db: D1Database,
  thread: string,
  through: number,
  before: number,
  limit: number,
  notesFor: string | null,
  viewer?: string,
) {
  const projected = adventureThread(thread) && viewer !== undefined;
  const cursor = projected ? "d.ordinal" : "l.revision";
  return db
    .prepare(
      `SELECT ${cursor} revision,kind,body,saved_ms AS at,zone,actor_id=player_id AS visitor,
 ${adventureThread(thread) ? "t.operation,t.targets,l.dice,l.npc_name," : ""}
 ${adventureThread(thread) ? "is_action,private_pc,CASE WHEN kind='say' THEN coalesce(speaking_pc,(SELECT character_id FROM adventure_cast WHERE opening=l.opening AND player_id=l.player_id LIMIT 1)) END speaking_pc," : ""}
 EXISTS(SELECT 1 FROM bot_actions b WHERE b.kind='chat' AND b.subject=l.thread AND b.result=l.revision) bot,
 CASE WHEN actor_id=? THEN private_note END note FROM ${tables(thread)}_lines l
 ${adventureThread(thread) ? "LEFT JOIN adventure_turns t ON t.thread=l.thread AND t.revision=l.revision" : ""}
 ${projected ? "JOIN adventure_delivery d ON d.thread=l.thread AND d.revision=l.revision AND d.viewer=?" : ""}
 WHERE l.thread=? AND ${cursor}<=? AND ${cursor}<? ORDER BY ${cursor} DESC LIMIT ?`,
    )
    .bind(
      notesFor,
      ...(projected ? [viewer] : []),
      thread,
      through,
      before,
      limit,
    )
    .all<Row>();
}

// Both human and authorized assistant replies use an immutable, sequential
// line. A ruling can only record text against the original pending order.
export function orderWrites(
  db: D1Database,
  head: Row,
  actor: string,
  kind: string,
  body: string,
  note?: string,
  mode?: "declare" | "whisper",
  dice?: AdventureDice,
  npcName?: string,
) {
  if (
    npcName !== undefined &&
    (!adventureThread(head.thread) ||
      kind !== "reply" ||
      actor === head.player_id ||
      dice ||
      typeof npcName !== "string" ||
      !npcName.trim() ||
      npcName.length > npcNameLimit ||
      /[\x00-\x1f\x7f]/.test(npcName))
  )
    throw new ApiError(
      400,
      "Give the NPC a single-line name of up to 80 characters.",
    );
  if (
    head.status !== "requested" ||
    head.held ||
    head.kind === "resolve" ||
    (head.kind === "end") !== (kind === "reopen")
  )
    throw new ApiError(409, conflict);
  if (
    adventureThread(head.thread) &&
    !(actor === head.player_id ? ["say"] : ["reply", "end"]).includes(kind)
  )
    throw new ApiError(403, "Only the DM can conclude an adventure.");
  const message =
    kind === "end"
      ? adventureThread(head.thread)
        ? body.trim() || "Adventure concluded."
        : diplomacyThread(head.thread)
          ? "Audience closed."
          : "Discussion closed. The order is still pending."
      : kind === "reopen"
        ? "Discussion reopened."
        : body.trim();
  const adventure = adventureThread(head.thread);
  const projected = adventure && kind === "say";
  // Recheck the player's own cursor inside the write. An intervening
  // private exchange involving another login does not invalidate a send.
  const next = projected
    ? "(SELECT max(revision)+1 FROM adventure_lines WHERE thread=?)"
    : "?";
  const statements = [
    db
      .prepare(
        `INSERT INTO ${tables(head.thread)}_lines(thread,revision,opening,player_id,actor_id,kind,body,private_note,zone${adventure ? ",speaking_pc,is_action,private_pc,dice,npc_name" : ""})
 VALUES(?,${next},(SELECT opening FROM ${projected ? "adventure_player" : tables(head.thread)}_latest WHERE thread=? AND revision=? AND land_revision=? AND held=0 AND status='requested' AND character_id=?),?,?,?,?,?,coalesce((SELECT value FROM settings WHERE key='campaignTimeZone'),'UTC')${adventure ? ",?,?,?,?,?" : ""})`,
      )
      .bind(
        head.thread,
        projected ? head.thread : head.revision + 1,
        head.thread,
        head.revision,
        head.land_revision,
        head.character_id,
        head.player_id,
        actor,
        kind,
        dice ? diceText(dice, kind === "say") : message,
        note?.trim() || null,
        ...(adventure
          ? [
              projected ? head.character_id : null,
              Number(mode === "declare"),
              mode === "whisper" ? head.character_id : null,
              dice ? JSON.stringify(dice) : null,
              npcName?.trim() ?? null,
            ]
          : []),
      ),
  ];
  if (kind === "resolve" && !diplomacyThread(head.thread)) {
    statements.push(
      db
        .prepare(
          `INSERT INTO geo_land_log(project,character_id,territory_id,hex_id,cell_key,actor_id,operation,data,private_data)
   SELECT project,character_id,territory_id,hex_id,cell_key,?,'ruling',
   json_set(data,'$.status','done','$.closedAt',CAST(unixepoch('subsec')*1000 AS INTEGER),'$.result',?),private_data
   FROM geo_land_log WHERE id=?`,
        )
        .bind(actor, message, head.land_revision),
    );
  }
  return statements;
}

export async function orderDialogue(access: SessionAccess, input: Row) {
  const { thread, before, since, revision } = input;
  const { db, player, target, action } = access;
  const dm = player.role === "dm";
  if (
    input.at !== undefined ||
    input.research !== undefined ||
    input.encounter ||
    thread.length > 128
  )
    throw invalid();
  if (action === "chat.send") {
    return characterCommand(
      access,
      input,
      async () => {
        const { body, note, expectedRevision } = input;
        const mode =
          adventureThread(thread) &&
          (input.kind === "whisper" || (!dm && input.kind === "declare"))
            ? input.kind
            : undefined;
        const kind = mode ? (dm ? "reply" : "say") : input.kind;
        if (
          !(
            dm
              ? ["reply", "resolve", "end", "reopen"]
              : ["say", "end", "reopen"]
          ).includes(kind) ||
          (note !== undefined &&
            (!dm ||
              typeof note !== "string" ||
              note.length > 2000 ||
              note.includes("\0"))) ||
          typeof body !== "string" ||
          body.length > 2000 ||
          body.includes("\0") ||
          (["end", "reopen"].includes(kind) || input.dice !== undefined
            ? !!body.trim()
            : !body.trim())
        )
          throw invalid();
        const head = await orderHead(access, thread, target.id);
        if (head.revision !== expectedRevision)
          throw new ApiError(409, conflict);
        const dice =
          input.dice === undefined
            ? undefined
            : await prepareDice(db, head, input.dice, dm);
        if (dice?.private && !adventureThread(thread))
          return {
            result: { thread, revision: head.revision, privateRoll: dice },
            statements: [],
          };
        const statements = orderWrites(
          db,
          head,
          player.id,
          kind,
          body,
          note,
          mode,
          dice,
          input.npcName,
        );
        if (input.sceneTurn !== undefined)
          statements.push(
            await nextTurn(db, thread, head.revision, input.sceneTurn),
          );
        return {
          result: { thread, revision: head.revision + 1 },
          statements,
        };
      },
      conflict,
    );
  }
  const head = await orderHead(access, thread, target.id);
  if (action === "chat.seen") {
    if (!positive(revision) || revision > head.revision) throw invalid();
    const projected = !dm && adventureThread(thread);
    await access.run(
      db
        .prepare(
          `INSERT INTO ${tables(thread)}_seen(viewer,thread,revision) VALUES(?1,?2,${projected ? "(SELECT revision FROM adventure_delivery WHERE viewer=?1 AND thread=?2 AND ordinal=?3)" : "?3"})
    ON CONFLICT(viewer,thread) DO UPDATE SET revision=max(revision,excluded.revision)`,
        )
        .bind(player.id, thread, revision),
    );
    return { ok: true, characterId: target.id };
  }
  if (action !== "chat.read" || (before !== undefined && !positive(before)))
    throw invalid();
  // The setup switch and a cancellation can change without a new message.
  if (
    !before &&
    since === head.revision &&
    (!dm ||
      !adventureThread(thread) ||
      input.notesVersion === undefined ||
      input.notesVersion === (head.notes_version ?? 0)) &&
    (adventureThread(thread) ||
      diplomacyThread(thread) ||
      input.orderState === head.status + ":" + head.held)
  )
    return { ok: true, unchanged: true };
  const { results } = await orderLines(
    db,
    thread,
    head.revision,
    before ?? Number.MAX_SAFE_INTEGER,
    31,
    dm ? player.id : null,
    dm ? undefined : player.id,
  );
  const refereeNotes =
    dm && adventureThread(thread)
      ? head.notes_version
        ? await db
            .prepare(
              "SELECT version,notes FROM adventure_notes WHERE opening=? AND author=? AND version=?",
            )
            .bind(head.opening, player.id, head.notes_version)
            .first<NonNullable<ChatPage["refereeNotes"]>>()
        : { version: 0, notes: "" }
      : null;
  const preparation =
    dm && adventureThread(thread)
      ? await db
          .prepare(
            "SELECT json_extract(data,'$.location') location,json_extract(data,'$.cue') cue,json_extract(data,'$.notes') notes FROM adventure_scenes WHERE id=? AND author=?",
          )
          .bind(head.opening, player.id)
          .first<NonNullable<ChatPage["preparation"]>>()
      : null;
  const conclusion =
    adventureThread(thread) && head.kind === "end"
      ? await db
          .prepare("SELECT data FROM adventure_endings WHERE opening=?")
          .bind(head.opening)
          .first<{ data: string }>()
      : null;
  const returnOptions =
    conclusion && !dm
      ? (
          await db
            .prepare(
              `SELECT r.character_id id FROM adventure_current_returns r
    JOIN adventure_cast c USING(opening,character_id) JOIN notice_owners o USING(character_id,player_id)
    WHERE r.opening=? AND c.player_id=? AND NOT EXISTS(
      SELECT 1 FROM adventure_choices x WHERE x.opening=r.opening AND x.character_id=r.character_id)`,
            )
            .bind(head.opening, player.id)
            .all<{ id: string }>()
        ).results.map((row) => row.id)
      : undefined;
  const participants = adventureThread(thread)
    ? await adventureRoster(db, head.opening, dm ? undefined : player.id)
    : undefined;
  const page: ChatPage = {
    characterId: target.id,
    thread,
    name: head.name,
    place: head.place,
    speaker: head.speaker,
    kind: head.status === "cancelled" ? "end" : head.kind,
    revision: head.revision,
    ...(adventureThread(thread)
      ? {
          adventure: true as const,
          ...(conclusion ? { conclusion: JSON.parse(conclusion.data) } : {}),
          ...(returnOptions ? { returnOptions } : {}),
          scene: await sceneProgress(db, thread, dm ? undefined : player.id),
          rollRequests: await pendingRolls(db, thread),
          participants,
          ...(preparation ? { preparation } : {}),
          ...(refereeNotes ? { refereeNotes } : {}),
        }
      : diplomacyThread(thread)
        ? { audience: true as const }
        : {
            order: {
              project: head.project,
              proposal: head.proposal,
              status: head.status,
              held: !!head.held,
            },
          }),
    more: results.length > 30,
    lines: results
      .slice(0, 30)
      .reverse()
      .map((r) => ({
        revision: r.revision,
        kind: r.kind,
        body: r.body,
        fromPlayer: !!r.visitor,
        ...turnInfo(r),
        ...(r.npc_name ? { npcName: r.npc_name } : {}),
        ...(r.dice ? { dice: JSON.parse(r.dice) } : {}),
        ...(r.is_action ? { declaration: true as const } : {}),
        ...(r.private_pc ? { privateWith: r.private_pc } : {}),
        ...(r.speaking_pc
          ? {
              characterId: r.speaking_pc,
              mine: !!participants?.some(
                (p) => p.id === r.speaking_pc && p.mine,
              ),
            }
          : {}),
        at: r.at,
        zone: r.zone,
        ...(dm && r.bot ? { bot: true as const } : {}),
        ...(dm && r.note ? { note: r.note } : {}),
      })),
  };
  return { ok: true, ...page };
}
