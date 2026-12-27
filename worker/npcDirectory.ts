import type {
  NpcDirectory,
  ContactInput,
  NpcContacts,
  NpcInput,
} from "../shared/mail";
import { ApiError } from "./errors";
import {
  requireDm,
  digest,
  type SessionAccess,
  type CampaignReader,
} from "./permissions";
import type { Row } from "./ruleContext";
import {
  readNpcs,
  localDirectory,
  sheetIssue,
  type DirectorySource,
} from "./npcSheets";

function assignmentLabel(raw: string) {
  const { hexId, service, place } = JSON.parse(raw);
  return [hexId.split("/").at(-1), place, service].filter(Boolean).join(" · ");
}
function checkOwner(reader: DirectorySource, dm: string) {
  if (reader.owner && reader.owner !== dm)
    throw new ApiError(403, "The directory belongs to another DM.");
}
export async function syncNpcs(
  db: D1Database,
  dm: string,
  reader: DirectorySource,
  access?: SessionAccess,
) {
  checkOwner(reader, dm);
  const prev = await db
    .prepare("SELECT source,revision FROM npc_sync WHERE dm_id=?")
    .bind(dm)
    .first<Row>();
  if (prev && prev.source !== reader.key)
    throw new ApiError(409, "Directory source changed. Review the connection.");
  let issue: string | null = null,
    rows: Awaited<ReturnType<typeof readNpcs>> = [];
  try {
    const waiting: string[] = [];
    rows = await readNpcs(reader, waiting);
    if (waiting.length)
      issue =
        "Waiting for an NPC ID in " +
        waiting.slice(0, 3).join(", ") +
        (waiting.length > 3 ? " and " + (waiting.length - 3) + " more" : "") +
        ". Other rows synced.";
  } catch (e) {
    issue = sheetIssue(e) + " The previous directory is intact.";
  }
  const now = Date.now(),
    guard = crypto.randomUUID(),
    revision = prev?.revision ?? 0;
  // Guard the snapshot in the same transaction. A slow older fetch may not
  // replace a newer one. A failed read only changes the DM's sync status.
  const statements = [
    db
      .prepare(
        `INSERT INTO transaction_guards(id,valid) VALUES(?,EXISTS(SELECT 1 FROM players WHERE id=? AND role='dm' AND active=1)
 AND coalesce((SELECT revision FROM npc_sync WHERE dm_id=?),0)=?)`,
      )
      .bind(guard, dm, dm, revision),
    db
      .prepare(
        `INSERT INTO npc_sync(dm_id,source,revision,attempted_ms,synced_ms,issue) VALUES(?,?,1,?,?,?)
 ON CONFLICT(dm_id) DO UPDATE SET revision=revision+1,attempted_ms=excluded.attempted_ms,
 synced_ms=coalesce(excluded.synced_ms,npc_sync.synced_ms),issue=excluded.issue`,
      )
      .bind(dm, reader.key, now, rows.length ? now : null, issue),
  ];
  if (rows.length) {
    const json = JSON.stringify(
      rows.map((r) => ({ ...r, id: crypto.randomUUID() })),
    );
    statements.push(
      db
        .prepare(
          `INSERT INTO mail_npcs(id,dm_id,name,title)
 SELECT coalesce(s.npc_id,j.value->>'id'),?,j.value->>'name',j.value->>'title'
 FROM json_each(?) j LEFT JOIN npc_sources s ON s.dm_id=? AND s.source_key=j.value->>'key'
 WHERE true ON CONFLICT(id) DO UPDATE SET name=excluded.name,title=excluded.title
 WHERE mail_npcs.name<>excluded.name OR mail_npcs.title<>excluded.title`,
        )
        .bind(dm, json, dm),
      db
        .prepare(
          `UPDATE npc_sources SET missing=1 WHERE dm_id=? AND missing=0
 AND source_key NOT IN(SELECT value->>'key' FROM json_each(?))`,
        )
        .bind(dm, json),
      db
        .prepare(
          `INSERT INTO npc_sources(npc_id,dm_id,source_key,category,location,assignment)
 SELECT coalesce(s.npc_id,j.value->>'id'),?,j.value->>'key',j.value->>'category',j.value->>'location',j.value->>'assignment'
 FROM json_each(?) j LEFT JOIN npc_sources s ON s.dm_id=? AND s.source_key=j.value->>'key'
 WHERE true ON CONFLICT(dm_id,source_key) DO UPDATE SET category=excluded.category,location=excluded.location,assignment=excluded.assignment,missing=0
 WHERE missing=1 OR category<>excluded.category OR location<>excluded.location OR assignment IS NOT excluded.assignment`,
        )
        .bind(dm, json, dm),
    );
  }
  statements.push(
    db.prepare("DELETE FROM transaction_guards WHERE id=?").bind(guard),
  );
  try {
    if (access) await access.batch(statements);
    else await db.batch(statements);
  } catch (e) {
    if (
      ((
        await db
          .prepare("SELECT revision FROM npc_sync WHERE dm_id=?")
          .bind(dm)
          .first<Row>()
      )?.revision ?? 0) !== revision
    )
      throw new ApiError(
        409,
        "A newer directory check has finished. Refresh the directory.",
      );
    throw e;
  }
}
export async function syncDueNpcs(db: D1Database, reader = localDirectory) {
  const due = await db
    .prepare(
      `SELECT s.dm_id FROM npc_sync s JOIN players p ON p.id=s.dm_id
 WHERE s.source=? AND (? IS NULL OR s.dm_id=?) AND s.attempted_ms<=? AND p.role='dm' AND p.active=1 ORDER BY attempted_ms LIMIT 1`,
    )
    .bind(
      reader.key,
      reader.owner ?? null,
      reader.owner ?? null,
      Date.now() - 3600000,
    )
    .first<Row>();
  if (due) await syncNpcs(db, due.dm_id, reader);
}
function card(r: Row) {
  return {
    npcId: r.id,
    name: r.name,
    title: r.title || undefined,
    portraitRef: r.portrait_ref ?? undefined,
  };
}
// Fetch only a handful of DM-visible matches. A literal substring query
// keeps apostrophes, underscores and percent signs ordinary name characters.
export async function suggestNpcs(access: CampaignReader, query: string) {
  requireDm(access.player);
  const { results } = await access.db
    .prepare(
      `SELECT n.id,n.name,n.title,n.portrait_ref,s.category,s.location
 FROM mail_npcs n LEFT JOIN npc_sources s ON s.npc_id=n.id
 WHERE n.dm_id=? AND n.active=1 AND n.id NOT GLOB 'mask-*' AND coalesce(s.missing,0)=0
 AND instr(lower(n.name||' '||n.title||' '||coalesce(s.location,'')||' '||coalesce(s.category,'')),lower(?))>0
 ORDER BY (n.name=? COLLATE NOCASE) DESC,(instr(lower(n.name),lower(?))=1) DESC,
 n.name COLLATE NOCASE,n.title,s.location,n.id LIMIT 5`,
    )
    .bind(access.player.id, query, query, query)
    .all<Row>();
  return results.map((r) => ({
    ...card(r),
    category: r.category ?? undefined,
    location: r.location || undefined,
  }));
}
export async function directory(
  access: SessionAccess,
  refresh: boolean,
  source = localDirectory,
): Promise<NpcDirectory> {
  const { db, player } = access;
  requireDm(player);
  checkOwner(source, player.id);
  if (refresh) await syncNpcs(db, player.id, source, access);
  const [list, permissions, status, rates] = await db.batch<Row>([
    db
      .prepare(
        `SELECT n.*,s.category,s.location,s.missing,s.assignment,a.version AS address_version,h.code FROM mail_npcs n LEFT JOIN npc_sources s ON n.id=s.npc_id LEFT JOIN mail_addresses a ON a.npc_id=n.id LEFT JOIN geo_hexes h ON h.id=a.hex_id WHERE n.dm_id=? AND n.active=1 AND n.id NOT GLOB 'mask-*' ORDER BY n.name COLLATE NOCASE,n.id`,
      )
      .bind(player.id),
    db
      .prepare(
        `SELECT c.* FROM npc_contacts c JOIN mail_npcs n ON n.id=c.npc_id JOIN characters ch ON ch.id=c.character_id AND ch.player_id=c.player_id WHERE n.dm_id=? AND n.active=1 AND ch.active=1`,
      )
      .bind(player.id),
    db
      .prepare("SELECT synced_ms,issue FROM npc_sync WHERE dm_id=?")
      .bind(player.id),
    db.prepare("SELECT version,foot,mounted,magic FROM mail_rates WHERE id=1"),
  ]);
  const grants = new Map<string, Omit<ContactInput, "npcId">[]>();
  for (const r of permissions.results) {
    const all = grants.get(r.npc_id) ?? [];
    all.push({
      characterId: r.character_id,
      playerId: r.player_id,
      expectedVersion: r.version,
      mode: r.mode,
    });
    grants.set(r.npc_id, all);
  }
  return {
    rates: {
      version: rates.results[0].version,
      foot: rates.results[0].foot,
      mounted: rates.results[0].mounted,
      magic: rates.results[0].magic,
    },
    npcs: list.results.map((r) => ({
      service:
        r.assignment && !r.missing ? assignmentLabel(r.assignment) : undefined,
      address: r.address_version
        ? { version: r.address_version, code: r.code ?? "" }
        : undefined,
      ...card(r),
      category: r.category ?? undefined,
      location: r.location || undefined,
      missing: !!r.missing,
      grants: grants.get(r.id) ?? [],
    })),
    sync: {
      source: source.key === "fictional" ? "fictional" : "google",
      syncedMs: status.results[0]?.synced_ms ?? undefined,
      issue: status.results[0]?.issue ?? undefined,
    },
  };
}
export async function contacts(
  access: SessionAccess,
  characterId: string,
): Promise<NpcContacts> {
  access.requireCurrent(
    "EXISTS(SELECT 1 FROM characters WHERE id=? AND player_id=p.id AND active=1)",
    characterId,
  );
  const { results } = await access.db
    .prepare(
      `SELECT n.id,n.name,n.title,n.portrait_ref, CASE WHEN s.missing=1 THEN 'known' ELSE c.mode END mode
 FROM npc_contacts c JOIN mail_npcs n ON n.id=c.npc_id JOIN players d ON d.id=n.dm_id
 LEFT JOIN npc_sources s ON s.npc_id=n.id JOIN characters ch ON ch.id=c.character_id AND ch.player_id=c.player_id
 WHERE n.active=1 AND n.id NOT GLOB 'mask-*' AND d.role='dm' AND d.active=1 AND ch.active=1 AND c.character_id=? AND c.player_id=? AND c.mode<>'hidden' ORDER BY n.name COLLATE NOCASE`,
    )
    .bind(characterId, access.player.id)
    .all<Row>();
  return {
    characterId,
    contacts: results.map((r) => ({ ...card(r), mode: r.mode })),
  };
}
export async function setContact(access: SessionAccess, input: ContactInput) {
  const { characterId, playerId, npcId, mode, expectedVersion } = input;
  requireDm(access.player);
  if (!["hidden", "known", "contact"].includes(mode))
    throw new ApiError(400, "Choose a contact setting.");
  access.requireCurrent(
    `EXISTS(SELECT 1 FROM mail_npcs n JOIN characters c JOIN players u ON c.player_id=u.id
 WHERE n.id=? AND n.id NOT GLOB 'mask-*' AND n.dm_id=p.id AND n.active=1 AND c.id=? AND c.active=1 AND u.id=? AND u.active=1 AND u.role='player')`,
    npcId,
    characterId,
    playerId,
  );
  const updated = await access.first(
    access.db
      .prepare(
        `INSERT INTO npc_contacts(npc_id,character_id,player_id,mode,version)
 SELECT ?,?,?,?,?+1 WHERE coalesce((SELECT version FROM npc_contacts WHERE npc_id=? AND character_id=? AND player_id=?),0)=?
 ON CONFLICT(npc_id,character_id,player_id) DO UPDATE SET mode=excluded.mode,version=excluded.version RETURNING version`,
      )
      .bind(
        npcId,
        characterId,
        playerId,
        mode,
        expectedVersion,
        npcId,
        characterId,
        playerId,
        expectedVersion,
      ),
  );
  if (!updated)
    throw new ApiError(409, "Contact changed. Refresh before editing.");
  return { version: updated.version };
}
export async function createNpc(access: SessionAccess, input: NpcInput) {
  requireDm(access.player);
  const { name, title, portraitRef, commandId } = input;
  if (
    portraitRef !== undefined &&
    !["sage", "guard", "noble", "traveler"].includes(portraitRef)
  )
    throw new ApiError(400, "Select a portrait.");
  const npcId =
    "local-" + (await digest(JSON.stringify([access.player.id, commandId])));
  const saved = await access.first(
    access.db
      .prepare(
        `INSERT INTO mail_npcs(id,dm_id,name,title,portrait_ref) VALUES(?,?,?,?,?)
 ON CONFLICT(id) DO UPDATE SET name=excluded.name WHERE dm_id=excluded.dm_id AND name=excluded.name AND title=excluded.title AND portrait_ref IS excluded.portrait_ref RETURNING id`,
      )
      .bind(npcId, access.player.id, name, title, portraitRef ?? null),
  );
  if (!saved) throw new ApiError(409, "NPC command already used.");
  return { npcId, commandId };
}
