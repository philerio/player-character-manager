import { operations } from "../shared/apiContracts";
import { timeLockMessage, type TimeLock } from "../shared/availability";
import type { ApiAction } from "../shared/apiTypes";
import { ApiError } from "./errors";
import type { SessionAccess } from "./permissions";
import type { Row } from "./ruleContext";

// This applies to the acting PC, never an entire account or a recipient.
// Edits to the paper record remain possible, including XP corrections.
// Issuing training requests, casting, moving coins and using supplies are play.
export function requiresPlay(action: ApiAction, input: Row) {
  if (operations[action].effect !== "command") return false;
  switch (action) {
    case "sheet.update":
    case "character.update":
    case "character.portrait.upload":
    case "character.portrait.delete":
    case "conditions.change":
    case "loyalty.save":
    case "chat.seen":
    case "adventure.discuss":
    case "adventure.return":
    case "encounter.seen":
    // Read the purse and honor previously scheduled payments.
    case "finance.read":
    case "finance.open":
      return false;
    case "progress.change":
      return !["start", "adjust", "award", "remove"].includes(
        input.change?.kind,
      );
    case "gear.change":
    case "magic.change":
      return !["add", "edit", "remove"].includes(input.change?.kind);
    default:
      return true;
  }
}
export const playableSQL =
  "NOT EXISTS(SELECT 1 FROM adventure_availability WHERE character_id=? AND release_ms>?)";
export function readTimeLock(db: D1Database, id: string, now: number) {
  return db
    .prepare(
      "SELECT release_ms AS until,available AS day,release_label AS label FROM adventure_availability WHERE character_id=? AND release_ms>? ORDER BY release_ms DESC LIMIT 1",
    )
    .bind(id, now)
    .first<TimeLock>();
}
export async function requirePlayable(access: SessionAccess, id: string) {
  if (access.player.role === "dm") return;
  const now = Date.now();
  const locked = await readTimeLock(access.db, id, now);
  if (locked) throw new ApiError(409, timeLockMessage(locked));
  access.requireCurrent(playableSQL, id, now);
  if (
    [
      "magic.change",
      "encounter.turn",
      "progress.change",
      "world.recruit",
      "world.changeCoins",
      "world.walk",
      "world.scout",
      "world.transport.change",
    ].includes(access.action)
  ) {
    const active =
      "SELECT 1 FROM hospitality_rests WHERE character_id=? AND ended_ms IS NULL";
    if (await access.db.prepare(active).bind(id).first())
      throw new ApiError(409, "End bedrest in World before resuming activity.");
    access.requireCurrent("NOT EXISTS(" + active + ")", id);
  }
}

// Mail and schedule actions use account credentials. Always use the
// authenticated thread member, even when another PC is currently selected.
export async function requireThreadPlayable(
  access: SessionAccess,
  threadId: string,
) {
  if (access.player.role === "dm") return;
  const member = await access.db
    .prepare(
      "SELECT character_id FROM mail_active_members WHERE thread_id=? AND player_id=?",
    )
    .bind(threadId, access.player.id)
    .first<{ character_id: string | null }>();
  if (member?.character_id) await requirePlayable(access, member.character_id);
}
