import { ended } from "../shared/dialogue";
import { ApiError } from "./errors";
import type { SessionAccess } from "./permissions";
import { guard } from "./parties";

export type EventTurn = { thread: string; revision: number };
export type EventHead = EventTurn & {
  character_id: string;
  player_id: string;
  name: string;
  site_id: string;
  service_id: string;
  place: string;
  speaker: string;
  directory_version: number;
};
export const staleEvent = () =>
  new ApiError(409, "This conversation or property changed. Review it again.");

// The recipient is always the original visitor, even when completing
// a negotiation after departure. A new visit never replaces that identity.
export async function eventHead(
  access: SessionAccess,
  pc: string,
  turn: EventTurn,
) {
  if (access.player.role !== "dm")
    throw new ApiError(403, "Only the DM can grant property.");
  if (typeof turn?.thread !== "string" || !Number.isSafeInteger(turn.revision))
    throw staleEvent();
  const row = await access.db
    .prepare(
      `SELECT d.*,o.name FROM geo_dialogue_latest d
 JOIN notice_owners o USING(character_id,player_id)
 WHERE d.thread=? AND d.revision=? AND d.character_id=?`,
    )
    .bind(turn.thread, turn.revision, pc)
    .first<EventHead & { kind: import("../shared/dialogue").ChatKind }>();
  if (!row || ended(row.kind)) throw staleEvent();
  return row;
}

export function eventTerms(value: unknown) {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.length > 500 ||
    value.includes("\0")
  )
    throw new ApiError(400, "Enter agreed terms of up to 500 characters.");
  return value.trim();
}

// Enforce the same turn under the write lock and keep a public receipt
// in the original conversation. Do not copy any referee notes into it.
export function eventReply(access: SessionAccess, h: EventHead, body: string) {
  const { db, player } = access;
  return [
    ...guard(
      db,
      `EXISTS(SELECT 1 FROM geo_dialogue_latest d JOIN notice_owners o USING(character_id,player_id)
   WHERE d.thread=? AND d.revision=? AND d.character_id=? AND d.player_id=? AND o.name=?)`,
      h.thread,
      h.revision,
      h.character_id,
      h.player_id,
      h.name,
    ),
    db
      .prepare(
        `INSERT INTO geo_dialogue_lines(thread,encounter,revision,character_id,player_id,visit,site_id,directory_version,service_id,place,speaker,actor_id,kind,body,zone)
   SELECT thread,encounter,revision+1,character_id,player_id,visit,site_id,directory_version,service_id,place,speaker,?,'reply',?,coalesce((SELECT value FROM settings WHERE key='campaignTimeZone'),'UTC')
   FROM geo_dialogue_latest WHERE thread=? AND revision=?`,
      )
      .bind(player.id, body, h.thread, h.revision),
  ];
}
