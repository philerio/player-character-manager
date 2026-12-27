import {
  samePlace,
  validPlace,
  type TablePlacement,
  type TableRecord,
} from "../shared/presence";
import { calendarDay, startOfWorldDay } from "../shared/worldClock";
import { readWorldCalendar } from "./worldCalendar";
import { ApiError } from "./errors";
import { requireDm, type SessionAccess } from "./permissions";
import { commandHash } from "./game";
import type { Row } from "./ruleContext";

export async function tabletopRecord(
  access: SessionAccess,
): Promise<TableRecord | undefined> {
  const record = await access.db
    .prepare(
      `SELECT revision,arrived,available,release_ms AS until,release_label AS label,saved_ms AS savedMs,
      CASE WHEN actor_id=? AND ?='dm' THEN note END AS private_note
    FROM geo_current_tabletop WHERE character_id=?`,
    )
    .bind(access.player.id, access.player.role, access.target.id)
    .first<TableRecord & { private_note: string | null }>();
  if (!record) return;
  const { private_note, ...times } = record;
  return private_note === null ? times : { ...times, note: private_note };
}

const stale = () =>
  new ApiError(
    409,
    "A location, owner or session date changed. Check the characters again. No placements were saved.",
  );
const validId = (s: string) =>
  typeof s === "string" && s.length > 0 && s.length <= 120 && s.trim() === s;
const counter = (n: number) =>
  Number.isSafeInteger(n) && n >= 0 && n < Number.MAX_SAFE_INTEGER;

export async function recordTabletop(access: SessionAccess, input: Row) {
  const { player, db } = access;
  requireDm(player);
  const entries: TablePlacement[] = input.placements;
  const command = input.commandId;
  if (
    !validId(command) ||
    !Array.isArray(entries) ||
    !entries.length ||
    entries.length > 20 ||
    entries[0]?.characterId !== access.target.id ||
    entries.some(
      (e) =>
        !e ||
        !validId(e.characterId) ||
        !validId(e.ownerId) ||
        !counter(e.expectedVersion) ||
        !counter(e.expectedRevision) ||
        !validPlace(e.target) ||
        typeof e.note !== "string" ||
        e.note.length > 1000,
    ) ||
    new Set(entries.map((p) => p.characterId)).size !== entries.length
  )
    throw new ApiError(
      400,
      "Choose 1–20 different player characters, valid locations and notes up to 1,000 characters.",
    );
  const hash = await commandHash(input);
  const result = {
    ok: true,
    characterId: access.target.id,
    count: entries.length,
  };
  async function replay() {
    const row = await db
      .prepare(
        "SELECT action,payload_hash FROM command_receipts WHERE actor_id=? AND mutation_id=?",
      )
      .bind(player.id, command)
      .first<Row>();
    if (!row) return false;
    if (row.action !== access.action || row.payload_hash !== hash)
      throw new ApiError(409, "That save ID was used for another session.");
    return true;
  }
  if (await replay()) return result;
  const { calendar, asOf } = await readWorldCalendar(db);
  const batch: D1PreparedStatement[] = [
    db
      .prepare(
        "INSERT INTO command_receipts(actor_id,mutation_id,action,character_id,payload_hash,response,created_at) VALUES(?,?,?,?,?,?,?)",
      )
      .bind(
        player.id,
        command,
        access.action,
        access.target.id,
        hash,
        JSON.stringify(result),
        new Date(asOf).toISOString(),
      ),
  ];
  const midnights = new Map<number, number>();
  // Resolve all positions in a single read. Recheck every version and owner at
  // commit so a concurrent journey cannot be silently replaced.
  const { results } = await db
    .prepare(
      `SELECT c.id,m.operation,m.hex_id,m.cell_key,m.site_id,
    coalesce(m.version,0) version,coalesce(t.revision,0) revision
    FROM json_each(?) j JOIN characters c ON c.id=json_extract(j.value,'$.characterId')
    JOIN players o ON o.id=c.player_id AND o.role='player' AND o.active=1
    JOIN geo_hexes h ON h.id=json_extract(j.value,'$.target.hexId') AND h.region_id='damocles'
    LEFT JOIN geo_latest m ON m.character_id=c.id
    LEFT JOIN geo_current_tabletop t ON t.character_id=c.id
    WHERE c.active=1 AND c.player_id=json_extract(j.value,'$.ownerId')
    AND (json_extract(j.value,'$.target.siteId') IS NULL OR EXISTS(SELECT 1 FROM geo_printed_labels l
      WHERE l.hex_id=h.id AND l.site_id=json_extract(j.value,'$.target.siteId')))`,
    )
    .bind(JSON.stringify(entries))
    .all<Row>();
  if (results.length !== entries.length)
    throw new ApiError(
      400,
      "Choose active PCs and destinations on the shared map.",
    );
  const guard = crypto.randomUUID();
  batch.push(
    db
      .prepare(
        `INSERT INTO transaction_guards(id,valid) SELECT ?,NOT EXISTS(
    SELECT 1 FROM json_each(?) j LEFT JOIN characters c ON c.id=json_extract(j.value,'$.characterId')
    WHERE c.id IS NULL OR c.active<>1 OR c.player_id<>json_extract(j.value,'$.ownerId')
       OR coalesce((SELECT max(version) FROM geo_movements WHERE character_id=c.id),0)<>json_extract(j.value,'$.expectedVersion')
       OR coalesce((SELECT revision FROM geo_current_tabletop WHERE character_id=c.id),0)<>json_extract(j.value,'$.expectedRevision'))`,
      )
      .bind(guard, JSON.stringify(entries)),
    db.prepare("DELETE FROM transaction_guards WHERE id=?").bind(guard),
  );
  for (const e of entries) {
    const { characterId: id, target, arrived, available } = e;
    const from = results.find((r) => r.id === id)!;
    if (
      e.expectedVersion !== from.version ||
      e.expectedRevision !== from.revision
    ) {
      if (await replay()) return result;
      throw stale();
    }
    const arrival = calendarDay(calendar, arrived),
      release = calendarDay(calendar, available);
    if (!arrival || !release || release.index < arrival.index)
      throw new ApiError(
        400,
        "Use a valid arrival date and an availability date on or after arrival.",
      );
    if (!midnights.has(release.index))
      midnights.set(release.index, startOfWorldDay(calendar, release.index));
    const stays =
      from.operation !== "depart" &&
      samePlace(
        {
          hexId: from.hex_id,
          cellKey: from.cell_key ?? undefined,
          siteId: from.site_id ?? undefined,
        },
        target,
      );
    const visit = from.version + (stays ? 0 : 1);
    if (!stays) {
      if (target.cellKey)
        batch.push(
          db
            .prepare(
              "INSERT INTO geo_local_maps(hex_id) VALUES(?) ON CONFLICT(hex_id) DO NOTHING",
            )
            .bind(target.hexId),
        );
      batch.push(
        db
          .prepare(
            `INSERT INTO geo_movements(character_id,version,actor_id,command_id,request_hash,operation,hex_id,cell_key,site_id,saved_ms)
        VALUES(?,?,?,?,?,'place',?,?,?,?)`,
          )
          .bind(
            id,
            visit,
            player.id,
            crypto.randomUUID(),
            hash,
            target.hexId,
            target.cellKey ?? null,
            target.siteId ?? null,
            asOf,
          ),
      );
    }
    batch.push(
      db
        .prepare(
          `INSERT INTO geo_tabletop(character_id,visit,revision,actor_id,command_id,arrived,available,release_ms,release_label,note,saved_ms)
      VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
        )
        .bind(
          id,
          visit,
          stays ? from.revision + 1 : 1,
          player.id,
          command,
          arrived,
          available,
          midnights.get(release.index)!,
          release.label,
          e.note.trim(),
          asOf,
        ),
    );
  }
  try {
    await access.batch(batch);
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (!/constraint|stale tabletop/i.test(String(error))) throw error;
    if (!(await replay())) throw stale();
  }
  return result;
}
