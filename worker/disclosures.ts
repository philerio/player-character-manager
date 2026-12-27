import {
  areaDiscovery,
  composeDiscovery,
  discoveryNotice,
  travelKnown,
  type KnownSite,
  type RevealRequest,
} from "../shared/disclosures";
import { localPosition } from "../shared/geography";
import type { WorldFact } from "../shared/knowledge";
import { ApiError } from "./errors";
import { commandHash } from "./game";
import { finishScout } from "./localScouting";
import { searchFactId } from "./scoutReview";
import { noticeStatements } from "./mail";
import { readFact } from "./mapFacts";
import type { SessionAccess } from "./permissions";
import type { Row } from "./ruleContext";

// Search only this character's frozen, explicitly shared labels. The site's
// present name, existence, activity and the other side of an exit stay private.
export async function searchDiscoveries(
  access: SessionAccess,
  query: string,
): Promise<KnownSite[]> {
  if (!query.trim() || query.length > 120)
    throw new ApiError(400, "Search for a place or a regional hex.");
  const { results } = await access.db
    .prepare(
      `
    WITH found AS (
      SELECT m.hex_id hexId,m.cell_key,j.value label,m.campaign_date date,json_extract(m.disclosure,'$.level') level,m.id
      FROM geo_sight_memory m JOIN geo_hexes h ON h.id=m.hex_id,json_each(m.disclosure,'$.sites') j
      WHERE m.character_id=? AND m.disclosure IS NOT NULL AND (instr(lower(j.value),lower(?)) OR h.code=upper(?))
    ), ranked AS (
      SELECT *,row_number() OVER(PARTITION BY hexId,label,cell_key ORDER BY
        CASE level WHEN 'Surveyed' THEN 3 WHEN 'Visited' THEN 2 WHEN 'Located' THEN 1 ELSE 0 END DESC,id DESC) rn FROM found
    )
    SELECT hexId,label,date,level,cell_key FROM ranked r WHERE rn=1
      AND (level<>'Rumored' OR NOT EXISTS(SELECT 1 FROM found f WHERE f.hexId=r.hexId AND f.label=r.label AND f.cell_key IS NOT NULL))
    ORDER BY id DESC LIMIT 12
  `,
    )
    .bind(access.target.id, query.trim(), query.trim())
    .all<Row>();
  return results.map((r) => ({
    hexId: r.hexId,
    label: r.label,
    date: r.date,
    level: r.level,
    ...(travelKnown(r.level) ? { cellKey: r.cell_key } : {}),
  }));
}

function changed() {
  return new ApiError(
    409,
    "The map or recipients changed. Reopen the discovery and check the preview.",
  );
}
export async function deliverDiscovery(
  access: SessionAccess,
  input: Row,
  batch: D1PreparedStatement[],
) {
  const { db, target, player } = access;
  const { commandId, source, date, description, orderId, place } = input;
  const { hexId, cellKey = "" } = place;
  const {
    recipients,
    selection: s,
    area,
  } = (input.reveal ?? {}) as RevealRequest;
  if (
    !Array.isArray(recipients) ||
    !recipients.length ||
    (area !== undefined
      ? !area ||
        s !== undefined ||
        place.cellKey !== undefined ||
        orderId !== undefined ||
        source !== "At the table"
      : !s || (!cellKey ? s.level !== "Rumored" : !localPosition(cellKey))) ||
    recipients[0]?.characterId !== target.id ||
    recipients.some(
      (r) =>
        !r ||
        ![r.characterId, r.name, r.playerId].every(
          (v) => typeof v === "string" && v.trim(),
        ),
    ) ||
    new Set(recipients.map((r) => r.characterId)).size !== recipients.length ||
    place.siteId ||
    input.art !== undefined ||
    input.routeVersion !== undefined ||
    !["At the table", "Scouting"].includes(source) ||
    !date.trim() ||
    date.includes("\0") ||
    (source === "Scouting" && s?.level === "Rumored") ||
    (orderId !== undefined &&
      (recipients.length !== 1 || source !== "Scouting"))
  )
    throw new ApiError(
      400,
      "Check the discovery, date and selected characters.",
    );
  const actor = player.id,
    characterId = target.id;
  const hash = await commandHash(input);
  async function replay() {
    const saved = await db
      .prepare(
        "SELECT character_id,request_hash FROM geo_sight_memory WHERE actor_id=? AND command_id=?",
      )
      .bind(actor, commandId)
      .first<Row>();
    if (
      saved &&
      (saved.character_id !== characterId || saved.request_hash !== hash)
    )
      throw changed();
    return !!saved;
  }
  if (await replay()) return { characterId };
  // A returned expedition is reviewed against its search, even after a
  // later publication. An early DM resolution still uses the current map.
  const order =
    orderId === undefined
      ? undefined
      : await db
          .prepare(
            `SELECT r.data, ${searchFactId} AS factId FROM records r
     WHERE r.kind='map-scout' AND r.id=? AND r.character_id=? AND r.hex_key=?
       AND json_extract(r.data,'$.cellKey')=? AND json_extract(r.data,'$.status') IN ('active','review')`,
          )
          .bind(orderId, characterId, hexId, cellKey)
          .first<Row>();
  if (orderId !== undefined && !order) throw changed();
  const returned = order && JSON.parse(order.data).status === "review";
  const rows = returned
    ? (
        await db
          .prepare("SELECT * FROM geo_sight_facts WHERE id=?")
          .bind(order.factId)
          .all<Row>()
      ).results
    : area
      ? (
          await db
            .prepare(
              "SELECT * FROM geo_sight_latest WHERE hex_id=? AND cell_key IS NOT NULL",
            )
            .bind(hexId)
            .all<Row>()
        ).results
      : cellKey
        ? (
            await db
              .prepare(
                "SELECT * FROM geo_sight_latest WHERE hex_id=? AND cell_key=?",
              )
              .bind(hexId, cellKey)
              .all<Row>()
          ).results
        : [];
  const facts: WorldFact[] = rows.map(readFact).map((f) => ({
    place: { hexId, cellKey: f.cell_key },
    version: f.id,
    observable: f.observable,
    description: f.description,
    activity: f.activity,
    discovery: f.discovery,
    drawing: f.drawing,
    terrain: f.terrain,
    landmark: f.discovery?.landmark ?? f.landmark,
  }));
  const fact = area ? undefined : facts[0];
  const ids = [
    hexId,
    ...(fact?.discovery?.ways ?? []).flatMap((w) =>
      w.destination ? [w.destination] : [],
    ),
  ];
  const codes = await db
    .prepare(
      "SELECT id,code FROM geo_hexes WHERE id IN (SELECT value FROM json_each(?))",
    )
    .bind(JSON.stringify(ids))
    .all<{ id: string; code: string }>();
  const byId = new Map(codes.results.map((h) => [h.id, h.code]));
  const code = byId.get(hexId);
  if (!code) throw changed();
  const group = area && areaDiscovery(area, facts, code, date);
  const report =
    s &&
    composeDiscovery(
      s,
      cellKey,
      fact,
      (id) => byId.get(id),
      source === "Scouting",
    );
  if (
    description !== (group?.description ?? report?.description) ||
    !description
  )
    throw changed();
  const records =
    group?.rows ??
    (report && s
      ? [{ key: s.level === "Rumored" ? null : cellKey, ...report }]
      : []);
  const notice =
    group?.notice ??
    (s &&
      discoveryNotice(
        s.level,
        code,
        cellKey,
        description,
        source,
        date.trim(),
      ));
  if (!records.length || !notice) throw changed();
  const revisions = area?.cells.map(({ key, version }) => [key, version]) ?? [
    [cellKey, s!.version],
  ];
  // Guard both the exact published snapshot and every ownership/name pair in
  // the transaction. A reassignment during review invalidates the entire send.
  const audience = JSON.stringify(
    recipients.map((r) => [r.characterId, r.playerId, r.name]),
  );
  const guard =
    `(SELECT count(*) FROM json_each(?) j JOIN characters c ON c.id=json_extract(j.value,'$[0]') AND c.active=1
    JOIN players o ON o.id=c.player_id AND o.active=1 AND o.role='player'
    WHERE c.player_id=json_extract(j.value,'$[1]') AND json_extract(c.data,'$.name')=json_extract(j.value,'$[2]'))=?` +
    (returned
      ? ""
      : ` AND NOT EXISTS (SELECT 1 FROM json_each(?) rev WHERE
      (SELECT coalesce(max(id),0) FROM geo_sight_facts WHERE hex_id=? AND cell_key=json_extract(rev.value,'$[0]'))<>json_extract(rev.value,'$[1]'))`);
  const args = [
    audience,
    recipients.length,
    ...(returned ? [] : [JSON.stringify(revisions), hexId]),
  ];
  if (
    !(await db
      .prepare("SELECT 1 WHERE " + guard)
      .bind(...args)
      .first())
  )
    throw changed();
  access.requireCurrent(guard, ...args);
  if (orderId !== undefined)
    batch.push(
      ...(await finishScout(access, orderId, place, "reported", order?.data)),
    );
  // The first recipient carries the existing world.report recovery receipt.
  // Every other row is in that same guarded batch, even for two PCs belonging
  // to one player. A notice has one character member and no recipient list.
  const messages = await Promise.all(
    recipients.map(async (pc, i) => {
      const threadId = crypto.randomUUID();
      const memory = db
        .prepare(
          `INSERT INTO geo_sight_memory(character_id,hex_id,cell_key,actor_id,command_id,request_hash,report,source,campaign_date,art,disclosure,zone)
      SELECT ?,?,json_extract(j.value,'$.key'),?,json_extract(j.value,'$.command'),?,json_extract(j.value,'$.description'),?,?,
        json_extract(j.value,'$.art'),json_extract(j.value,'$.disclosure'),coalesce((SELECT value FROM settings WHERE key='campaignTimeZone'),'UTC')
      FROM json_each(?) j`,
        )
        .bind(
          pc.characterId,
          hexId,
          actor,
          hash,
          source,
          date.trim(),
          JSON.stringify(
            records.map((record, n) => ({
              ...record,
              command: n ? crypto.randomUUID() : i ? threadId : commandId,
            })),
          ),
        );
      const mail = await noticeStatements(db, {
        ...notice,
        threadId,
        commandId: "discovery:" + threadId,
        source: { kind: "map.discovery", id: threadId, revision: 1 },
        recipient: {
          voice: "character",
          characterId: pc.characterId,
          playerId: pc.playerId,
        },
      });
      return [memory, ...mail];
    }),
  );
  try {
    await access.batch([...batch, ...messages.flat()]);
  } catch (e) {
    if (!(await replay())) throw e;
  }
  return { characterId };
}
