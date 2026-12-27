import { applyFields } from "../shared/characterSheet";
import { append, type loadCharacterSheet } from "./characterSheets";
import { commandHash } from "./game";
// Record a sheet change in the same batch as the action that caused it.
export async function sheetChange(
  db: D1Database,
  actor: string,
  sheet: Awaited<ReturnType<typeof loadCharacterSheet>>,
  changes: { currentHp: number } | { weightLb: number },
  source: "bedrest" | "temple" | "ride",
  now: number,
) {
  const { characterId } = sheet;
  const revision = sheet.revision + 1,
    command = source + "-" + crypto.randomUUID();
  const hash = await commandHash({
    action: "sheet.update",
    characterId,
    expectedRevision: sheet.revision,
    section: "basics",
    changes,
  });
  return [
    ...append(
      {
        db,
        player: { id: actor, role: "player" },
        action: "sheet.update",
      },
      { ...sheet, fields: applyFields(sheet.fields, changes), revision },
      command,
    ),
    db
      .prepare(
        "INSERT INTO command_receipts(actor_id,mutation_id,action,character_id,payload_hash,response,created_at) VALUES(?,?,'sheet.update',?,?,?,?)",
      )
      .bind(
        actor,
        command,
        characterId,
        hash,
        JSON.stringify({ ok: true, characterId, revision, changes }),
        new Date(now).toISOString(),
      ),
  ];
}
