import type { Recipient, SheetEffect } from "../shared/rulings";
import { applyFields } from "../shared/characterSheet";
import { advance, type ProgressChange } from "../shared/progression";
import { canonicalJSON } from "../shared/records.mjs";
import { ApiError } from "./errors";
import { digest, type SessionAccess } from "./permissions";
import { append, loadCharacterSheet } from "./characterSheets";
import { plan, snapshot } from "./progression";

export function checkedEffect(e: SheetEffect): SheetEffect {
  if (
    !e ||
    !Number.isSafeInteger(e.hp) ||
    !Number.isSafeInteger(e.xp) ||
    !Number.isSafeInteger(e.slot) ||
    e.slot < 1 ||
    e.slot > 3 ||
    (!e.hp && !e.xp)
  )
    throw new ApiError(
      400,
      "Choose a whole HP or XP change and a valid class for XP loss.",
    );
  return { hp: e.hp, xp: e.xp, slot: e.slot };
}

export async function prepareEffect(
  access: SessionAccess,
  recipient: Pick<Recipient, "characterId" | "playerId" | "effect">,
  title?: string,
) {
  const { db, player } = access,
    { characterId, playerId } = recipient;
  const effect = checkedEffect(recipient.effect!);
  const ctx = { db, target: { id: characterId, player_id: playerId } };
  const actor = { id: player.id, role: "dm" as const };
  const now = new Date(),
    statements: D1PreparedStatement[] = [];
  let sheet = await loadCharacterSheet(ctx);
  const sheetRevision = sheet.revision;
  const lines: string[] = [];
  let gained = 0;
  let progressRevision = 0,
    xpCommand: string | null = null,
    hpCommand: string | null = null;
  try {
    if (effect.xp) {
      const book = await snapshot(ctx, false, now);
      if (book.sheetRevision !== sheetRevision)
        throw new ApiError(409, "The sheet changed. Review the ruling again.");
      progressRevision = book.revision;
      const change: ProgressChange = {
        ...(effect.xp > 0
          ? { kind: "award" as const, amount: effect.xp }
          : { kind: "remove" as const, amount: -effect.xp, slot: effect.slot }),
        dmReason: "Ruling · " + (title || "Preview"),
      };
      const next = advance(sheet, book.state, change, actor, "preview");
      gained = next.allocation.reduce((sum, row) => sum + row.gain, 0);
      lines.push(next.message);
      if (title) {
        xpCommand = "ruling-xp-" + crypto.randomUUID();
        const hash = await digest(
          canonicalJSON({
            action: "progress.change",
            characterId,
            expectedRevision: progressRevision,
            sheetRevision,
            change,
          }),
        );
        statements.push(
          ...plan(ctx, sheet, book, actor, change, xpCommand, hash, now),
        );
      }
      if (next.changed)
        sheet = {
          ...sheet,
          revision: sheetRevision + 1,
          classes: next.classes,
          exceptions: next.exceptions,
        };
    }
    if (effect.hp) {
      const hp = sheet.fields.currentHp;
      if (hp === undefined || sheet.fields.maximumHp === undefined)
        throw new Error("Record current and maximum HP on the sheet first.");
      const changes = { currentHp: hp + effect.hp };
      const fields = applyFields(sheet.fields, changes);
      lines.push("Current HP " + hp + " → " + changes.currentHp + ".");
      if (title) {
        hpCommand = "ruling-hp-" + crypto.randomUUID();
        const revision = sheet.revision + 1;
        const payload = {
          action: "sheet.update",
          characterId,
          expectedRevision: sheet.revision,
          section: "basics",
          changes,
        };
        const hash = Array.from(
          new Uint8Array(
            await crypto.subtle.digest(
              "SHA-256",
              new TextEncoder().encode(canonicalJSON(payload)),
            ),
          ),
          (n) => n.toString(16).padStart(2, "0"),
        ).join("");
        statements.push(
          ...append(
            { db, player, action: "sheet.update" },
            { ...sheet, fields, revision },
            hpCommand,
          ),
          db
            .prepare(
              "INSERT INTO command_receipts(actor_id,mutation_id,action,character_id,payload_hash,response,created_at) VALUES(?,?,'sheet.update',?,?,?,?)",
            )
            .bind(
              player.id,
              hpCommand,
              characterId,
              hash,
              JSON.stringify({ ok: true, characterId, revision, changes }),
              now.toISOString(),
            ),
        );
      }
    }
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError(
      400,
      sheet.name +
        " · " +
        (e instanceof Error ? e.message : "Check the HP and XP changes."),
    );
  }
  return {
    preview: { sheetRevision, progressRevision, summary: lines.join("\n") },
    gained,
    statements,
    xpCommand,
    hpCommand,
  };
}
