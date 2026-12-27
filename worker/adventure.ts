import {
  adventureThread,
  openingText,
  sceneLimits,
  type Scene,
  type AdventureDesk,
} from "../shared/adventure";
import type { SessionAccess } from "./permissions";
import type { Row } from "./ruleContext";
import { ApiError } from "./errors";
import { mapAdventureGuard } from "./availability";
import { characterCommand } from "./characterCommand";
import { guard, roster } from "./parties";
import type { AdventureParty } from "../shared/adventure";
import { turnStatement } from "./adventureTurns";
import { requests, submit, decline, decision } from "./adventureRequests";
import { finishAdventure, followUp } from "./adventureFinish";

const conflict =
  "The scene or participant changed. Check Active chats and reload the setup before trying again.";
function clean(raw: Row, open: boolean) {
  const scene = {} as Scene;
  for (const key of Object.keys(sceneLimits) as (keyof Scene)[]) {
    const value = raw[key];
    if (
      typeof value !== "string" ||
      value.length > sceneLimits[key] ||
      value.includes("\0")
    )
      throw new ApiError(400, "Check the scene text.");
    scene[key] = value.trim();
  }
  if (!scene.title || (open && !scene.body))
    throw new ApiError(
      400,
      "Give the scene a title and write the opening before starting.",
    );
  return scene;
}
const groupChanged = () =>
  new ApiError(
    409,
    "The party or character owner changed. Refresh the roster and review the participants again.",
  );

// The selected PC anchors the command receipt. Invitations, squads and
// other characters owned by a participating player never grant entry.
async function participants(access: SessionAccess, party?: AdventureParty) {
  const { db, target } = access;
  const first = { id: target.id, ownerId: target.player_id };
  if (party === undefined)
    return { members: [first], checks: [], leader: first.id };
  if (
    !party ||
    typeof party.id !== "string" ||
    !party.id ||
    !Number.isSafeInteger(party.revision) ||
    !Array.isArray(party.members) ||
    !party.members.length
  )
    throw new ApiError(400, "Check the selected party.");
  const current = await roster(db, party.id);
  const ids = new Set<string>();
  const members = party.members.map((member) => {
    if (
      !member ||
      typeof member.id !== "string" ||
      !current.some(
        (c) => c.id === member.id && c.player_id === member.ownerId,
      ) ||
      ids.has(member.id)
    )
      throw groupChanged();
    ids.add(member.id);
    return { id: member.id, ownerId: member.ownerId };
  });
  if (!ids.has(first.id)) throw groupChanged();
  const check =
    "EXISTS(SELECT 1 FROM geo_party_groups WHERE id=? AND revision=?)";
  const group = await db
    .prepare("SELECT leader FROM geo_party_groups WHERE id=? AND revision=?")
    .bind(party.id, party.revision)
    .first<{ leader: string }>();
  if (!group) throw groupChanged();
  return {
    members,
    checks: guard(db, check, party.id, party.revision),
    leader: ids.has(group.leader) ? group.leader : undefined,
  };
}
export async function adventureAction(access: SessionAccess, input: Row) {
  const { db, player, action } = access;
  if (action === "adventure.requests") return requests(access);
  if (action === "adventure.request") return submit(access, input);
  if (action === "adventure.decline") return decline(access, input);
  if (action === "adventure.finish" || action === "adventure.preview")
    return finishAdventure(access, input);
  if (action === "adventure.discuss" || action === "adventure.return")
    return followUp(access, input);
  if (action === "adventure.notes") {
    const { thread, notes, expectedVersion } = input;
    if (
      !adventureThread(thread) ||
      typeof notes !== "string" ||
      notes.includes("\0") ||
      notes.length > sceneLimits.notes
    )
      throw new ApiError(400, "Check the adventure and private notes.");
    const version = expectedVersion + 1;
    try {
      await access.run(
        db
          .prepare(
            `INSERT INTO adventure_notes(opening,author,version,notes)
         VALUES((SELECT opening FROM adventure_latest WHERE thread=? AND thread_rank=1 AND kind<>'end'),?,?,?)`,
          )
          .bind(thread, player.id, version, notes),
      );
    } catch (error) {
      if (/constraint|notes changed/i.test(String(error)))
        throw new ApiError(
          409,
          "These notes changed or the adventure ended. Check the saved notes before trying again.",
        );
      throw error;
    }
    return { ok: true, version, notes };
  }
  if (action === "adventure.desk") {
    const [drafts, characters, active] = await Promise.all([
      db
        .prepare(
          "SELECT subject id,version,data FROM adventure_current s WHERE state='draft' AND author=? ORDER BY s.id DESC",
        )
        .bind(player.id)
        .all<{ id: string; version: number; data: string }>(),
      db
        .prepare(
          `SELECT o.character_id id,o.name,o.player_id ownerId,coalesce(json_extract(u.data,'$.displayName'),'Player') owner,h.code hex,
   g.id partyId,g.revision partyRevision,g.leader
   FROM notice_owners o JOIN players u ON u.id=o.player_id LEFT JOIN geo_presence p ON p.character_id=o.character_id LEFT JOIN geo_hexes h ON h.id=p.hex_id
   LEFT JOIN geo_party_members m ON m.character_id=o.character_id LEFT JOIN geo_party_groups g ON g.id=m.party_id
   WHERE u.role='player' ORDER BY o.name COLLATE NOCASE,owner`,
        )
        .all<AdventureDesk["characters"][number]>(),
      db
        .prepare(
          `SELECT d.thread,d.character_id characterId,d.speaker title,
            (SELECT saved_ms FROM adventure_scenes WHERE id=d.opening) openedMs,
            (SELECT group_concat(coalesce(c.character_name,o.name),', ') FROM adventure_cast c WHERE c.opening=d.opening) name,
            s.due_ms due,s.last_post_ms lastPostAt,
            (SELECT count(*) FROM adventure_dice_pending p WHERE p.thread=d.thread) pendingRolls,
            EXISTS(SELECT 1 FROM adventure_dice_review r WHERE r.thread=d.thread) reviewRoll,
            d.kind='say' playerPosted
           FROM adventure_latest d JOIN notice_owners o USING(character_id,player_id)
           LEFT JOIN adventure_leader_clock s ON s.thread=d.thread
           WHERE d.kind<>'end' AND d.thread_rank=1 ORDER BY d.id DESC`,
        )
        .all<
          AdventureDesk["active"][number] & {
            due: number | null;
            lastPostAt: number | null;
          }
        >(),
    ]);
    return {
      ok: true,
      characters: characters.results,
      active: active.results.map(({ due, lastPostAt, ...item }) => ({
        ...item,
        reviewRoll: !!item.reviewRoll,
        playerPosted: !!item.playerPosted,
        ...(due != null ? { responses: { due, lastPostAt } } : {}),
      })),
      drafts: drafts.results.map(({ id, version, data }) => ({
        id,
        version,
        scene: JSON.parse(data),
      })),
    };
  }
  const { id, expectedVersion } = input;
  if (!/^[a-zA-Z0-9_-]{1,90}$/.test(id))
    throw new ApiError(400, "Check the scene ID.");
  const version = expectedVersion + 1;
  const open = action === "adventure.open";
  const state = open ? "open" : input.state;
  if (!open && state !== "discard" && state !== "draft")
    throw new ApiError(400, "Check the draft action.");
  const scene = clean(input.scene, open);
  const save = db
    .prepare(
      "INSERT INTO adventure_scenes(subject,version,author,state,data) VALUES(?,?,?,?,?)",
    )
    .bind(id, version, player.id, state, JSON.stringify(scene));
  if (!open) {
    try {
      await access.run(save);
    } catch (e) {
      if (/constraint|scene changed/i.test(String(e)))
        throw new ApiError(409, conflict);
      throw e;
    }
    return { ok: true, id, version };
  }
  return characterCommand(
    access,
    input,
    async () => {
      const { target } = access;
      if (input.ownerId !== target.player_id) throw new ApiError(409, conflict);
      const thread = "adventure:" + id;
      const approval = id.startsWith("request_")
        ? await decision(access, id)
        : undefined;
      const { members, checks, leader } = await participants(
        access,
        approval ? approval.party : input.party,
      );
      const leaderId = input.leaderId ?? leader ?? target.id;
      if (
        (leader && leaderId !== leader) ||
        !members.some((c) => c.id === leaderId) ||
        input.responders !== undefined
      )
        throw new ApiError(400, "Review the adventure leader before opening.");
      const ask = scene.prompt
        ? turnStatement(db, thread, 1, leaderId, { operation: "ask" })
        : undefined;
      const availability = await Promise.all(
        members.map(async (member) => {
          const key = crypto.randomUUID();
          const scoped = {
            db,
            action,
            target: { id: member.id, player_id: member.ownerId },
          };
          return [
            await mapAdventureGuard(scoped, key),
            db.prepare("DELETE FROM transaction_guards WHERE id=?").bind(key),
          ];
        }),
      );
      return {
        result: { thread, revision: 1 },
        statements: [
          ...checks,
          ...availability.flat(),
          ...(approval?.statements ?? []),
          save,
          db
            .prepare(
              `INSERT INTO adventure_cast(opening,character_id,player_id,character_name)
              SELECT (SELECT id FROM adventure_scenes WHERE subject=? AND version=?),
               json_extract(j.value,'$.id'),json_extract(j.value,'$.ownerId'),o.name
              FROM json_each(?) j LEFT JOIN notice_owners o ON o.character_id=json_extract(j.value,'$.id') AND o.player_id=json_extract(j.value,'$.ownerId')`,
            )
            .bind(id, version, JSON.stringify(members)),
          db
            .prepare(
              "INSERT INTO adventure_leaders(opening,character_id) SELECT id,? FROM adventure_scenes WHERE subject=? AND version=?",
            )
            .bind(leaderId, id, version),
          db
            .prepare(
              `INSERT INTO adventure_lines(thread,revision,opening,player_id,actor_id,kind,body,zone)
    VALUES(?,1,(SELECT id FROM adventure_scenes WHERE subject=? AND version=?),?,?,'reply',?,coalesce((SELECT value FROM settings WHERE key='campaignTimeZone'),'UTC'))`,
            )
            .bind(
              thread,
              id,
              version,
              target.player_id,
              player.id,
              openingText(scene),
            ),
          ...(ask ? [ask] : []),
        ],
      };
    },
    conflict,
  );
}
