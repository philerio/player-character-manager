import {
  changeCondition,
  visibleCondition,
  type Condition,
  type ConditionBook,
} from "../shared/conditions";
import { objectKeys } from "../shared/characterSheet";
import { canonicalJSON } from "../shared/records.mjs";
import { ApiError } from "./errors";
import {
  digest,
  type SessionAccess,
  type CharacterReader,
} from "./permissions";
import type { Row } from "./ruleContext";

// Return open and scheduled effects plus the last 20 closed records. Keep
// earlier history in D1. The shelf life of an effect is independent of a job.
export async function readConditions(
  access: CharacterReader,
  history = true,
): Promise<ConditionBook> {
  const id = access.target.id,
    now = Date.now();
  const { results } = await access.db
    .prepare(
      `WITH selected AS (
 SELECT revision,state FROM open_conditions WHERE character_id=?1 AND (json_extract(state,'$.until') IS NULL OR json_extract(state,'$.until')>?2)
 ${
   history
     ? `UNION ALL SELECT revision,state FROM (
 SELECT revision,state FROM (SELECT revision,state,recorded_at finished FROM condition_events WHERE character_id=?1 AND kind='end'
 UNION ALL SELECT revision,state,json_extract(state,'$.until') finished FROM open_conditions WHERE character_id=?1 AND json_extract(state,'$.until')<=?2)
 ORDER BY finished DESC,revision DESC LIMIT 20)`
     : ""
 })
 SELECT s.revision sheet_revision,coalesce((SELECT max(revision) FROM condition_events WHERE character_id=?1),0) revision,
 selected.state FROM character_sheets s LEFT JOIN selected ON 1 WHERE s.character_id=?1 AND s.revision=(SELECT max(revision) FROM character_sheets WHERE character_id=?1)
 ORDER BY selected.revision DESC`,
    )
    .bind(id, now)
    .all<{ revision: number; sheet_revision: number; state: string | null }>();
  if (!results[0]) throw new ApiError(409, "The saved sheet is unavailable.");
  return {
    characterId: id,
    revision: results[0].revision,
    sheetRevision: results[0].sheet_revision,
    now,
    entries: results.flatMap((r) =>
      r.state
        ? [visibleCondition(JSON.parse(r.state), access.player.role === "dm")]
        : [],
    ),
  };
}

export async function conditionsAction(access: SessionAccess, input: Row) {
  const { db, action, player, target } = access;
  const fresh = async () => ({ ok: true, ...(await readConditions(access)) });
  if (action === "conditions.read") return fresh();
  const { commandId, sessionToken, accessKey, ...payload } = input;
  const { expectedRevision, sheetRevision, change } = payload;
  if (
    typeof commandId !== "string" ||
    !commandId.trim() ||
    commandId.length > 120 ||
    !Number.isSafeInteger(expectedRevision) ||
    expectedRevision < 0 ||
    !Number.isSafeInteger(sheetRevision) ||
    sheetRevision < 1 ||
    !change ||
    typeof change.kind !== "string"
  )
    throw new ApiError(400, "Check condition, revisions and command.");
  const hash = await digest(canonicalJSON(payload));
  const conflict = () =>
    new ApiError(
      409,
      "The sheet or conditions changed. Refresh and check the current effects.",
    );
  const replay = async () => {
    const saved = await db
      .prepare(
        "SELECT character_id,action,payload_hash FROM command_receipts WHERE actor_id=? AND mutation_id=?",
      )
      .bind(player.id, commandId)
      .first<Row>();
    if (!saved) return false;
    if (
      saved.character_id !== target.id ||
      saved.action !== action ||
      saved.payload_hash !== hash
    )
      throw conflict();
    return true;
  };
  const book = await readConditions(access, false);
  if (
    book.revision !== expectedRevision ||
    book.sheetRevision !== sheetRevision
  ) {
    if (await replay()) return fresh();
    throw conflict();
  }
  if (
    player.role !== "dm" &&
    (change.blocks ||
      change.privateNote !== undefined ||
      (change.kind === "end" &&
        book.entries.some((c) => c.id === change.id && c.by === "dm")))
  )
    throw new ApiError(403, "Only the DM may make this change.");
  let state: Condition;
  try {
    objectKeys(payload, [
      "action",
      "characterId",
      "expectedRevision",
      "sheetRevision",
      "change",
    ]);
    state = changeCondition(
      book.entries,
      change,
      player.role,
      crypto.randomUUID(),
      book.now,
    );
  } catch (e) {
    throw new ApiError(
      400,
      e instanceof Error ? e.message : "Invalid condition.",
    );
  }
  const revision = book.revision + 1;
  try {
    await access.batch([
      db
        .prepare(
          `INSERT INTO condition_events(character_id,revision,sheet_revision,condition_id,actor_id,actor_role,command_id,operation,state,recorded_at,kind)
 VALUES(?1,?2,(SELECT ?3 WHERE ?3=(SELECT max(revision) FROM character_sheets WHERE character_id=?1)),?4,?5,?6,?7,?8,?9,?10,?11)`,
        )
        .bind(
          target.id,
          revision,
          sheetRevision,
          state.id,
          player.id,
          player.role,
          commandId,
          JSON.stringify(change),
          JSON.stringify(state),
          book.now,
          change.kind,
        ),
      db
        .prepare(
          "INSERT INTO command_receipts(actor_id,mutation_id,action,character_id,payload_hash,response,created_at) VALUES(?,?,?,?,?,?,?)",
        )
        .bind(
          player.id,
          commandId,
          action,
          target.id,
          hash,
          JSON.stringify({
            ok: true,
            characterId: target.id,
            revision,
            sheetRevision,
            conditionId: state.id,
            role: player.role,
          }),
          new Date(book.now).toISOString(),
        ),
    ]);
  } catch (e) {
    if (e instanceof ApiError) throw e;
    if (!(await replay())) throw conflict();
  }
  return fresh();
}
