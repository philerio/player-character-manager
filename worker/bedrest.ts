import { abilityModifiers } from "../shared/abilityModifiers";
import { recovery } from "../shared/hospitality";
import { loadCharacterSheet } from "./characterSheets";
import { sheetChange } from "./sheetChange";
import { guard, notice } from "./parties";
import type { Row } from "./ruleContext";

export const restDay = 86400000;
// A cure and a completed day of rest both append a normal sheet revision.
// The caller commits it with the service receipt in one database batch.
export async function restoreHp(
  db: D1Database,
  actor: string,
  sheet: Awaited<ReturnType<typeof loadCharacterSheet>>,
  restored: number,
  source: "bedrest" | "temple",
  now: number,
) {
  const {
    fields: { currentHp: hp, maximumHp: max },
  } = sheet;
  if (
    hp == null ||
    max == null ||
    hp <= 0 ||
    restored <= 0 ||
    hp + restored > max
  )
    throw new Error("Invalid HP recovery.");
  return sheetChange(
    db,
    actor,
    sheet,
    { currentHp: hp + restored },
    source,
    now,
  );
}
export async function restProgress(
  db: D1Database,
  rest: Row,
  now: number,
  stop = false,
) {
  const {
    id,
    started_ms: start,
    character_id: characterId,
    player_id: actor,
    completed,
  } = rest;
  const days = Math.min(rest.days, Math.floor((now - start) / restDay));
  const done = stop || days === rest.days;
  const batch = guard(
    db,
    "SELECT completed=? AND ended_ms IS NULL FROM hospitality_rests WHERE id=?",
    completed,
    id,
  );
  let restored = 0;
  if (days > completed) {
    const sheet = await loadCharacterSheet({
      db,
      target: { id: characterId, player_id: actor },
    });
    const { currentHp: hp, maximumHp: max } = sheet.fields;
    const mods = abilityModifiers(
      sheet.fields,
      sheet.classes,
    ).constitution?.dice.map((x) => x.adjustment);
    const bonus = mods?.length ? Math.max(...mods) : 0;
    if (hp != null && max != null && hp > 0 && hp < max) {
      restored = Math.min(
        max - hp,
        days >= 28 ? max : recovery(days, bonus) - recovery(completed, bonus),
      );
      if (restored)
        batch.push(
          ...(await restoreHp(db, actor, sheet, restored, "bedrest", now)),
        );
    }
    if (!restored)
      batch.push(
        ...guard(
          db,
          "SELECT max(revision)=? FROM character_sheets WHERE character_id=?",
          sheet.revision,
          characterId,
        ),
      );
  }
  batch.push(
    db
      .prepare(
        "UPDATE hospitality_rests SET completed=?,next_ms=?,ended_ms=? WHERE id=?",
      )
      .bind(
        days,
        done ? null : start + (days + 1) * restDay,
        done ? now : null,
        id,
      ),
  );
  if (done)
    batch.push(
      notice(
        db,
        characterId,
        "Bedrest ended",
        "Completed " +
          days +
          " full day(s) at the inn. Check your character sheet for current HP.",
      ),
    );
  return batch;
}
export async function advanceBedrest(db: D1Database, now: number) {
  const rows = await db
    .prepare(
      "SELECT r.*,o.player_id FROM hospitality_rests r JOIN notice_owners o USING(character_id) WHERE r.ended_ms IS NULL AND r.next_ms<=? ORDER BY r.next_ms LIMIT 24",
    )
    .bind(now)
    .all<Row>();
  let failed = 0;
  for (const rest of rows.results) {
    try {
      await db.batch(await restProgress(db, rest, now));
    } catch {
      if (
        await db
          .prepare(
            "SELECT 1 FROM hospitality_rests WHERE id=? AND ended_ms IS NULL AND completed=?",
          )
          .bind(rest.id, rest.completed)
          .first()
      )
        failed++;
    }
  }
  return failed;
}
