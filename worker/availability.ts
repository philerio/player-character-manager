import { requiredSheetFields, type Review } from "../shared/characterSheet";
import {
  characterAccessFor,
  validAvailability,
  type Availability,
  type Commitment,
} from "../shared/availability";
import { ApiError } from "./errors";
import { deadlineLabel } from "../shared/worldClock";
import type { SessionAccess } from "./permissions";

import { assessCharacter } from "../shared/characterRules";
// Evaluate only the rule inputs in the Worker. No raw scores, exception
// details or equipment are part of the public roster.
const absent = [
  "trim(s.name)=''",
  "NOT EXISTS(SELECT 1 FROM character_classes p WHERE p.character_id=c.id AND p.revision=s.revision) OR EXISTS(SELECT 1 FROM character_classes p WHERE p.character_id=c.id AND p.revision=s.revision AND trim(p.label)='')",
  "NOT EXISTS(SELECT 1 FROM character_classes p WHERE p.character_id=c.id AND p.revision=s.revision) OR EXISTS(SELECT 1 FROM character_classes p WHERE p.character_id=c.id AND p.revision=s.revision AND p.level IS NULL)",
  ...requiredSheetFields.map(
    (k) => "json_extract(s.fields,'$." + k + "') IS NULL",
  ),
];
const mask = absent
  .map((test, i) => "(CASE WHEN " + test + " THEN " + 2 ** i + " ELSE 0 END)")
  .join("+");
const source = `FROM characters c
 LEFT JOIN character_sheets s ON s.character_id=c.id AND s.revision=(SELECT max(revision) FROM character_sheets WHERE character_id=c.id)
 LEFT JOIN character_commitments k ON k.character_id=c.id AND k.released_at IS NULL`;
// Only public labels of currently blocking conditions belong on a roster.
const restriction = (
  time: string,
) => `FROM open_conditions z WHERE z.character_id=c.id
 AND json_extract(z.state,'$.blocks')=1 AND json_extract(z.state,'$.start')<=${time}
 AND coalesce(json_extract(z.state,'$.until'),9007199254740991)>${time}`;
const research = `FROM records r WHERE r.kind='library-research' AND r.character_id=c.id AND json_extract(r.data,'$.due')`;
const flags = `s.revision AS sheet_revision,s.decision,(${mask}) AS missing_mask,k.kind,k.due_at,
 (SELECT max(json_extract(r.data,'$.due')) ${research}>?1) research_until,
 EXISTS(SELECT 1 FROM geo_travel_reservations j WHERE j.character_id=c.id) travelling,
 (SELECT json_object('day',available,'until',release_ms,'label',release_label)
    FROM adventure_availability t WHERE t.character_id=c.id AND t.release_ms>?1) time_lock,
 CASE WHEN EXISTS(SELECT 1 FROM hospitality_rests b WHERE b.character_id=c.id AND b.ended_ms IS NULL) THEN 'Complete bedrest at an inn'
 WHEN EXISTS(SELECT 1 FROM hospitality_fatigue f WHERE f.character_id=c.id AND f.until_ms>?1) THEN 'Resting after a missed meal'
 ELSE (SELECT group_concat(json_extract(z.state,'$.name'),', ') ${restriction("?1")}) END condition_block,
 json_remove(s.fields,'$.weapons','$.armorAndShields','$.carriedGear','$.otherEquipment','$.weaponProficiencies','$.secondarySkills') rule_fields,
 s.rule_exceptions,
 (SELECT message FROM progress_events WHERE character_id=c.id AND notice=1 ORDER BY revision DESC LIMIT 1) training_notice,
 (SELECT json_array_length(state,'$.requests') FROM progress_events WHERE character_id=c.id ORDER BY revision DESC LIMIT 1) request_count,
 (SELECT json_group_array(json_object('slot',p.slot,'label',p.label,'level',p.level,'kind',p.kind))
 FROM (SELECT slot,label,level,kind FROM character_classes WHERE character_id=c.id AND revision=s.revision ORDER BY slot) p) rule_classes`;
type StatusRow = {
  research_until: number | null;
  travelling: number;
  time_lock: string | null;
  condition_block: string | null;
  training_notice: string | null;
  request_count: number | null;
  rule_fields: string;
  rule_exceptions: string;
  rule_classes: string;
  sheet_revision: number | null;
  decision: Review | null;
  missing_mask: number;
  kind: Commitment["kind"] | null;
  due_at: string | null;
};
function status(row: StatusRow) {
  if (!row.sheet_revision) return;
  const rules = assessCharacter(
    JSON.parse(row.rule_fields),
    JSON.parse(row.rule_classes),
    JSON.parse(row.rule_exceptions),
  );
  const state: Availability = {
    ...(row.research_until
      ? { researchUntil: deadlineLabel(undefined, row.research_until) }
      : {}),
    ...(row.travelling ? { travelling: true } : {}),
    ...(row.time_lock ? { timeLock: JSON.parse(row.time_lock) } : {}),
    ...(row.condition_block ? { conditionBlock: row.condition_block } : {}),
    ...(row.training_notice ? { trainingNotice: row.training_notice } : {}),
    ...((row.request_count ?? 0) > Number(row.kind === "training")
      ? {
          trainingRequests:
            row.request_count! - Number(row.kind === "training"),
        }
      : {}),
    ...(rules.pending.length ? { rulesPending: true } : {}),
    missingMask: row.missing_mask,
    review: row.decision,
    ...(row.kind ? { commitment: { kind: row.kind, dueAt: row.due_at } } : {}),
  };
  return row.sheet_revision && validAvailability(state) ? state : undefined;
}
export async function rosterRows(
  db: D1Database,
  playerId: string,
  dm: boolean,
) {
  const query = db.prepare(`SELECT c.id,c.player_id,c.data,c.version,
 EXISTS(SELECT 1 FROM discord_webhooks w WHERE w.player_id=c.player_id) AS webhook_configured,
 ${flags} ${source} WHERE c.active=1 ${dm ? "" : "AND c.player_id=?"} ORDER BY c.id`);
  const { results } = await (
    dm ? query.bind(Date.now()) : query.bind(Date.now(), playerId)
  ).all<
    StatusRow & {
      id: string;
      player_id: string;
      data: string;
      version: number;
      webhook_configured: number;
    }
  >();
  return results.map((row) => ({
    id: row.id,
    player_id: row.player_id,
    data: row.data,
    version: row.version,
    webhook_configured: row.webhook_configured,
    sheet_revision: row.sheet_revision ?? undefined,
    availability: status(row),
  }));
}
export async function checkAvailability(
  access: Pick<SessionAccess, "db" | "target">,
  forMovement = false,
) {
  const { id, player_id } = access.target;
  const row = await access.db
    .prepare(
      `SELECT s.name,${flags} ${source} WHERE c.id=? AND c.active=1 AND c.player_id=?`,
    )
    .bind(Date.now(), id, player_id)
    .first<StatusRow & { name: string }>();
  if (!row) throw new ApiError(403, "Character access changed.");
  const availability = status(row);
  if (!availability)
    throw new ApiError(
      503,
      "Cannot verify this character's sheet. Retry or ask the DM to check the database.",
    );
  return {
    ok: true,
    characterId: id,
    name: row.name,
    sheetRevision: row.sheet_revision!,
    availability,
    access: characterAccessFor(
      row.name,
      forMovement ? { ...availability, travelling: false } : availability,
    ),
  };
}

// Future participation writes include this assertion inside access.batch.
// A preview or earlier eligibility result never authorizes a later write.
export async function mapAdventureGuard(
  access: Pick<SessionAccess, "db" | "target" | "action">,
  guardId: string,
) {
  const movement =
    access.action === "world.move" ||
    access.action === "world.walk" ||
    access.action === "dates.travel" ||
    access.action === "dates.travel.preview" ||
    access.action === "world.transport.change";
  const checked = await checkAvailability(access, movement);
  if (!checked.access.mapAdventure)
    throw new ApiError(409, checked.access.blockers.join(" "));
  // The exact evaluated revision must still be current in the entry batch.
  return access.db
    .prepare(
      `INSERT INTO transaction_guards(id,valid) VALUES (?,EXISTS(
 SELECT 1 ${source} WHERE c.id=? AND c.active=1 AND c.player_id=? AND s.revision=? AND k.kind IS NULL AND (${mask})=0
 AND NOT EXISTS(SELECT 1 FROM adventure_availability t WHERE t.character_id=c.id AND t.release_ms>?)
 AND NOT EXISTS(SELECT 1 FROM hospitality_rests b WHERE b.character_id=c.id AND b.ended_ms IS NULL)
 AND NOT EXISTS(SELECT 1 FROM hospitality_fatigue f WHERE f.character_id=c.id AND f.until_ms>?)
 AND NOT EXISTS(SELECT 1 ${research}>?)
 ${movement ? "" : "AND NOT EXISTS(SELECT 1 FROM geo_travel_reservations r WHERE r.character_id=c.id)"}
 AND NOT EXISTS(SELECT 1 ${restriction("(unixepoch('now')*1000+CAST(substr(strftime('%f','now'),4,3) AS INTEGER))")})))`,
    )
    .bind(
      guardId,
      access.target.id,
      access.target.player_id,
      checked.sheetRevision,
      Date.now(),
      Date.now(),
      Date.now(),
    );
}
