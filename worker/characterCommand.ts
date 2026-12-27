import { ApiError } from "./errors";
import { commandHash } from "./game";
import type { SessionAccess } from "./permissions";
import type { Row } from "./ruleContext";

// Keep the receipt and all effects together even on retry after a lost response.
export async function characterCommand(
  access: Pick<SessionAccess, "action" | "db" | "target" | "batch"> & {
    player: { id: string };
  },
  input: Row,
  prepare: (
    hash: string,
  ) => Promise<{ result: Row; statements: D1PreparedStatement[] }>,
  conflict = "The purse or inventory changed. Check it before trying again.",
) {
  const { db, player, target, action } = access;
  const id = input.commandId;
  if (typeof id !== "string" || !id.trim() || id.length > 200)
    throw new ApiError(400, "Check the command ID.");
  const hash = await commandHash(input);
  async function replay() {
    const saved = await db
      .prepare(
        "SELECT action,character_id,payload_hash,response FROM command_receipts WHERE actor_id=? AND mutation_id=?",
      )
      .bind(player.id, id)
      .first<Row>();
    if (!saved) return;
    if (
      saved.action !== action ||
      saved.character_id !== target.id ||
      saved.payload_hash !== hash
    )
      throw new ApiError(
        409,
        "That command was already used for another change.",
      );
    return JSON.parse(saved.response);
  }
  const existing = await replay();
  if (existing) return existing;
  try {
    const { result, statements } = await prepare(hash);
    const response = { ok: true, characterId: target.id, ...result };
    await access.batch([
      ...statements,
      db
        .prepare(
          "INSERT INTO command_receipts(actor_id,mutation_id,action,character_id,payload_hash,response,created_at) VALUES(?,?,?,?,?,?,?)",
        )
        .bind(
          player.id,
          id,
          action,
          target.id,
          hash,
          JSON.stringify(response),
          new Date().toISOString(),
        ),
    ]);
    return response;
  } catch (e) {
    const prior = await replay();
    if (prior) return prior;
    // Adventure triggers can detect a competing turn before SQLite checks
    // the unique revision. Report the same conflict either way.
    if (
      /constraint|Adventure (?:dice )?changed|Scene changed|Invalid adventure turn/i.test(
        String(e),
      )
    )
      throw new ApiError(409, conflict);
    throw e;
  }
}
