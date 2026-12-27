import { objectKeys } from "../shared/characterSheet";
import {
  afterSpell,
  changeSpell,
  type MagicBook,
  type Spell,
} from "../shared/magic";
import { canonicalJSON } from "../shared/records.mjs";
import { ApiError } from "./errors";
import { loadCharacterSheet } from "./characterSheets";
import { readConditions } from "./conditions";
import { castingSheet } from "../shared/conditions";
import { digest, type SessionAccess } from "./permissions";
import type { Row } from "./ruleContext";

export { read as readMagic };
async function read(
  access: Pick<SessionAccess, "db" | "target">,
): Promise<MagicBook> {
  const characterId = access.target.id;
  const { results } = await access.db
    .prepare(
      `WITH latest AS (
 SELECT spell_id,max(revision) r FROM magic_events WHERE character_id=?1 GROUP BY spell_id)
 SELECT s.revision sheet_revision,e.revision,e.state FROM character_sheets s
 LEFT JOIN latest l ON 1 LEFT JOIN magic_events e ON e.character_id=s.character_id AND e.revision=l.r
 WHERE s.character_id=?1 AND s.revision=(SELECT max(revision) FROM character_sheets WHERE character_id=?1)
 ORDER BY e.revision`,
    )
    .bind(characterId)
    .all<{ revision: number | null; sheet_revision: number; state: string }>();
  if (!results[0]) throw new ApiError(409, "Character sheet unavailable.");
  const entries: Spell[] = [];
  for (const row of results) {
    if (row.revision === null) continue;
    const entry = JSON.parse(row.state);
    if (entry) entries.push(entry);
  }
  return {
    characterId,
    entries,
    revision: results.at(-1)?.revision ?? 0,
    sheetRevision: results[0].sheet_revision,
  };
}
export async function magicAction(access: SessionAccess, input: Row) {
  const { db, player, action, target } = access;
  if (action === "magic.read") return { ok: true, ...(await read(access)) };
  const { sessionToken, accessKey, commandId, ...payload } = input;
  const { expectedRevision, sheetRevision, change } = input;
  if (
    typeof commandId !== "string" ||
    !commandId.trim() ||
    commandId.length > 120 ||
    !Number.isSafeInteger(expectedRevision) ||
    expectedRevision < 0 ||
    !Number.isSafeInteger(sheetRevision) ||
    sheetRevision < 1
  )
    throw new ApiError(400, "Check the sheet, spell revision and request ID.");
  try {
    objectKeys(payload, [
      "characterId",
      "expectedRevision",
      "sheetRevision",
      "change",
      "action",
    ]);
    if (!change || typeof change.kind !== "string") throw Error();
  } catch {
    throw new ApiError(400, "Check the spell command.");
  }
  const hash = await digest(canonicalJSON(payload));
  const replay = async () => {
    const prior = await db
      .prepare(
        "SELECT action,character_id,payload_hash FROM command_receipts WHERE actor_id=? AND mutation_id=?",
      )
      .bind(player.id, commandId)
      .first<Row>();
    if (!prior) return;
    if (
      prior.action !== action ||
      prior.character_id !== target.id ||
      prior.payload_hash !== hash
    )
      throw new ApiError(409, "That spell command was already used.");
    return { ok: true, ...(await read(access)) };
  };
  const conflict = () =>
    new ApiError(
      409,
      "Spells or sheet changed. Refresh magic and check the saved copies before trying again.",
    );
  const book = await read(access);
  if (
    book.revision !== expectedRevision ||
    book.sheetRevision !== sheetRevision
  ) {
    const existing = await replay();
    if (existing) return existing;
    throw conflict();
  }
  const saved = await loadCharacterSheet(access);
  const effects = await readConditions(access, false);
  if (
    saved.revision !== sheetRevision ||
    effects.sheetRevision !== sheetRevision
  )
    throw conflict();
  const sheet = castingSheet(saved, effects.entries, effects.now);
  const id = change.kind === "add" ? crypto.randomUUID() : change.id;
  let state: Spell | null;
  try {
    state = changeSpell(sheet, book.entries, change, id, player.role === "dm");
  } catch (e) {
    throw new ApiError(
      400,
      e instanceof Error ? e.message : "Invalid spell change.",
    );
  }
  // The unique next revision guards concurrent spell use. A stale sheet
  // makes the NOT NULL subquery fail, rolling back the receipt as well.
  const next = afterSpell(book, id, state);
  try {
    await access.batch([
      db
        .prepare(
          `INSERT INTO magic_events(character_id,revision,sheet_revision,spell_id,actor_id,actor_role,command_id,operation,state,condition_revision,evaluated_at)
 VALUES(?1,?2,(SELECT ?3 WHERE ?3=(SELECT max(revision) FROM character_sheets WHERE character_id=?1)),?4,?5,?6,?7,?8,?9,
 (SELECT ?10 WHERE ?10=coalesce((SELECT max(revision) FROM condition_events WHERE character_id=?1),0)),?11)`,
        )
        .bind(
          target.id,
          next.revision,
          sheetRevision,
          id,
          player.id,
          player.role,
          commandId,
          JSON.stringify(change),
          JSON.stringify(state),
          effects.revision,
          effects.now,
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
            revision: next.revision,
            sheetRevision,
            spellId: id,
            conditionRevision: effects.revision,
            evaluatedAt: effects.now,
          }),
          new Date().toISOString(),
        ),
    ]);
  } catch (error) {
    const prior = await replay();
    if (prior) return prior;
    const now = await read(access);
    if (
      now.revision !== book.revision ||
      now.sheetRevision !== sheetRevision ||
      (await readConditions(access, false)).revision !== effects.revision
    )
      throw conflict();
    throw error;
  }
  return { ok: true, ...next };
}
