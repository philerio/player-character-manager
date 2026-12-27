import { assessCharacter } from "../shared/characterRules";
import {
  fieldNames,
  isSheetList,
  objectKeys,
  type FieldKey,
} from "../shared/characterSheet";
import type { ReviewEvent, ReviewReason } from "../shared/sheetReviews";
import { ApiError } from "./errors";
import { activeGrantSql, botPausedSql } from "./botConnection";
import { reviewLimit as pageSize } from "../shared/campaignBot";
import type { Row } from "./ruleContext";

const joins = `FROM sheet_activity a JOIN characters c ON c.id=a.character_id AND c.active=1
 LEFT JOIN sheet_bot_checks b ON b.activity_id=a.id
 LEFT JOIN sheet_review_details r ON r.character_id=c.id AND r.revision=(SELECT max(revision) FROM sheet_review_details WHERE character_id=c.id)`;
const pending =
  "a.id>coalesce(r.through_id,0) AND coalesce(b.result,'')<>'clear'";
const tip =
  "coalesce((SELECT max(id) FROM sheet_activity WHERE character_id=c.id),0)";
const revision =
  "(SELECT max(revision) FROM character_sheets WHERE character_id=c.id)";
const eligiblePlayer = "p.active=1 AND p.role='player' AND " + pending;
// Share eligibility with readChanges. The scheduler needs no player text or
// class/ability calculations. Flagged items stay with the DM.
export const outstandingReviews = `${joins}
 JOIN players p ON p.id=c.player_id
 WHERE a.actor_role='player' AND ${eligiblePlayer} AND ${revision} IS NOT NULL`;
export const firstBotChange = `(SELECT a.id ${outstandingReviews} AND b.activity_id IS NULL ORDER BY a.id LIMIT 1)`;
const rulesFields = (alias: string) =>
  `json_remove(${alias}.fields,'$.weapons','$.armorAndShields','$.carriedGear','$.otherEquipment','$.weaponProficiencies','$.secondarySkills')`;
const careers = (alias: string) =>
  `(SELECT json_group_array(json_object('slot',slot,'label',label,'level',level,'kind',kind,'xp',xp)) FROM (SELECT * FROM character_classes WHERE character_id=c.id AND revision=${alias}.revision ORDER BY slot))`;
// Only changed list labels are shown. Free text and secrets never go to the bot.
const log = `SELECT a.id,a.area,a.revision,a.recorded_at,c.id character_id,s.name,s.revision sheet_revision,
 ${tip} through_id, ${rulesFields("s")} fields,s.rule_exceptions,${careers("s")} classes,
 json_extract(p.data,'$.displayName') owner,b.result,b.reason,r.through_id reviewed,
 d.decision, x.source, x.name new_name,y.name old_name,
 ${rulesFields("x")} after_fields,${rulesFields("y")} before_fields,
 (SELECT group_concat(key) FROM json_each(x.fields) WHERE key IN ('weapons','armorAndShields','carriedGear','otherEquipment','weaponProficiencies','secondarySkills') AND value IS NOT json_extract(y.fields,'$.'||key)) added,
 (SELECT group_concat(key) FROM json_each(y.fields) WHERE json_type(x.fields,'$.'||key) IS NULL) removed,
 ${careers("x")} after_classes,${careers("y")} before_classes,
 x.rule_exceptions prior_exceptions,
 CASE a.area
 WHEN 'gear' THEN (SELECT kind FROM gear_events WHERE character_id=c.id AND revision=a.revision)
 WHEN 'magic' THEN (SELECT json_extract(operation,'$.kind') FROM magic_events WHERE character_id=c.id AND revision=a.revision)
 WHEN 'conditions' THEN (SELECT kind FROM condition_events WHERE character_id=c.id AND revision=a.revision)
 WHEN 'progress' THEN (SELECT kind FROM progress_events WHERE character_id=c.id AND revision=a.revision)
 END operation
 ${joins}
 JOIN players p ON p.id=c.player_id
 JOIN character_sheets s ON s.character_id=c.id AND s.revision=${revision}
 LEFT JOIN character_sheets d ON d.character_id=c.id AND d.revision=r.revision
 LEFT JOIN character_sheets x ON a.area='sheet' AND x.character_id=c.id AND x.revision=a.revision
 LEFT JOIN character_sheets y ON y.character_id=c.id AND y.revision=x.revision-1
 WHERE a.actor_role='player'`;
const actions: Record<string, string> = {
  request: "Training requested",
  cancel: "Training canceled",
  add: "Added",
  end: "Ended",
  edit: "Edited",
  use: "Consumed",
  purchase: "Purchased",
  prepare: "Prepared",
  cast: "Cast",
  release: "Released",
  recover: "Recovered",
  clear: "Cleared",
  remove: "Removed",
  coins: "Carried coins changed",
};
function summary(row: Row, bot: boolean) {
  if (row.area !== "sheet") return actions[row.operation] ?? "Updated";
  if (row.source === "character.register") return "Character registered";
  const before = JSON.parse(row.before_fields ?? "{}"),
    after = JSON.parse(row.after_fields ?? "{}");
  const updates: string[] = [];
  if (row.old_name !== row.new_name) updates.push("Name");
  if (row.before_classes !== row.after_classes) {
    const format = (s: string) =>
      JSON.parse(s)
        .map(
          (c: Row) =>
            c.label +
            " " +
            (c.level ?? "—") +
            (c.xp == null ? "" : " (" + c.xp + " XP)"),
        )
        .join(" / ");
    updates.push(
      bot
        ? "Classes, levels or XP"
        : format(row.before_classes) + " → " + format(row.after_classes),
    );
  }
  const lists = [row.added, row.removed].join(",").split(",");
  for (const key of Object.keys(fieldNames) as FieldKey[]) {
    if (isSheetList(key)) {
      if (lists.includes(key)) updates.push(fieldNames[key]);
      continue;
    }
    if (before[key] !== after[key])
      updates.push(
        fieldNames[key] +
          (bot ? "" : " " + (before[key] ?? "—") + " → " + (after[key] ?? "—")),
      );
  }
  return updates.join(", ") || "Sheet saved";
}
function classify(row: Row): ReviewReason {
  if (row.decision === "correction") return "correction";
  if (row.area === "progress" && row.operation === "request") return "training";
  const conflict = (fields: string, classes: string, exceptions: string) =>
    assessCharacter(
      JSON.parse(fields),
      JSON.parse(classes),
      JSON.parse(exceptions),
    ).pending.length > 0;
  if (
    conflict(row.fields, row.classes, row.rule_exceptions) ||
    (row.after_fields &&
      conflict(row.after_fields, row.after_classes, row.prior_exceptions))
  )
    return "rule";
  return "routine";
}
function event(row: Row): ReviewEvent {
  const reason = row.reason ?? classify(row);
  return {
    id: row.id,
    characterId: row.character_id,
    name: row.name,
    owner: row.owner || "Player",
    area: row.area,
    summary: summary(row, false),
    at: row.recorded_at.replace(" ", "T") + "Z",
    reason,
    state:
      row.result === "clear"
        ? "automatic"
        : row.reviewed >= row.id
          ? "reviewed"
          : reason !== "routine"
            ? "flagged"
            : "pending",
  };
}
function keys(input: Row, allowed: string[]) {
  try {
    objectKeys(input, allowed);
  } catch {
    throw new ApiError(400, "Invalid review fields.");
  }
}
export async function inbox(db: D1Database, input: Row, connected: boolean) {
  keys(input, [
    "action",
    "sessionToken",
    "accessKey",
    "before",
    "characterId",
    "history",
  ]);
  const {
    before = Number.MAX_SAFE_INTEGER,
    characterId = "",
    history = false,
  } = input;
  if (
    typeof characterId !== "string" ||
    !Number.isSafeInteger(before) ||
    before < 1 ||
    typeof history !== "boolean"
  )
    throw new ApiError(400, "Check the activity filter.");
  const scope = characterId ? " AND c.id=?" : "",
    args = characterId ? [characterId] : [];
  const [rows, count, target, latest] = await db.batch<Row>([
    db
      .prepare(
        log +
          " AND a.id<?" +
          scope +
          (history ? "" : " AND " + pending) +
          " ORDER BY a.id DESC LIMIT " +
          (pageSize + 1),
      )
      .bind(before, ...args),
    db
      .prepare(
        "SELECT count(*) n " +
          joins +
          " WHERE a.actor_role='player' AND " +
          pending +
          scope,
      )
      .bind(...args),
    db
      .prepare(
        `SELECT ${tip} last_id,${revision} rev FROM characters c WHERE c.id=? AND active=1`,
      )
      .bind(characterId),
    ...(!characterId ? [db.prepare(log + " ORDER BY a.id DESC LIMIT 1")] : []),
  ]);
  if (characterId && !target.results.length)
    throw new ApiError(409, "This character is no longer active.");
  return {
    ok: true,
    connected,
    latest: latest?.results[0] ? event(latest.results[0]) : undefined,
    pending: count.results[0].n,
    events: rows.results.slice(0, pageSize).map(event),
    more: rows.results.length > pageSize,
    through: target.results[0]?.last_id ?? 0,
    sheetRevision: target.results[0]?.rev ?? 0,
  };
}
// Reviewing an alert confers no permission to alter or approve a sheet.
export async function reviewChanges(
  db: D1Database,
  path: string,
  input: Row,
  grant: import("./botConnection").BotGrant,
) {
  const eligible = log + " AND " + eligiblePlayer;
  if (path === "/campaign-bot/changes") {
    keys(input, ["grantRevision"]);
    if (input.grantRevision !== undefined) {
      if (!Number.isSafeInteger(input.grantRevision) || input.grantRevision < 1)
        throw new ApiError(400, "Invalid grant revision.");
      if (input.grantRevision !== grant.revision)
        throw new ApiError(409, "Campaign Bot permission changed.");
    }
    if (await db.prepare(`SELECT 1 WHERE ${botPausedSql}`).first())
      throw new ApiError(
        403,
        "Automatic reviews are paused. Check pending work again.",
      );
    const { results } = await db
      .prepare(
        eligible + " AND b.activity_id IS NULL ORDER BY a.id LIMIT " + pageSize,
      )
      .all<Row>();
    return {
      ok: true,
      changes: results.map((row) => {
        const reason = classify(row);
        return {
          grantRevision: grant.revision,
          id: row.id,
          through: row.through_id,
          sheetRevision: row.sheet_revision,
          area: row.area,
          summary: summary(row, true),
          reason,
          suggested: reason === "routine" ? "clear" : "flag",
        };
      }),
    };
  }
  if (path !== "/campaign-bot/review")
    throw new ApiError(404, "Unknown bot operation.");
  keys(input, ["grantRevision", "id", "through", "sheetRevision", "result"]);
  const { grantRevision, id, through, sheetRevision, result } = input;
  if (
    ![grantRevision, id, through, sheetRevision].every(
      (n) => Number.isSafeInteger(n) && n > 0,
    ) ||
    !["clear", "flag"].includes(result)
  )
    throw new ApiError(400, "Invalid bot decision.");
  const conflict = () =>
    new ApiError(409, "Review changed. Read the queue again.");
  if (grantRevision !== grant.revision) throw conflict();
  const receipt = async () => {
    const prior = await db
      .prepare(
        "SELECT through_id,sheet_revision,result FROM sheet_bot_checks WHERE activity_id=?",
      )
      .bind(id)
      .first<Row>();
    if (
      prior &&
      (prior.through_id !== through ||
        prior.sheet_revision !== sheetRevision ||
        prior.result !== result)
    )
      throw conflict();
    return !!prior;
  };
  const reply = { ok: true, id, result };
  if (await receipt()) return reply;
  const row = await db
    .prepare(eligible + " AND a.id=?")
    .bind(id)
    .first<Row>();
  if (
    !row ||
    row.sheet_revision !== sheetRevision ||
    row.through_id !== through
  )
    throw conflict();
  let reason = classify(row);
  if (reason !== "routine" && result === "clear")
    throw new ApiError(403, "This exception requires DM review.");
  if (result === "flag" && reason === "routine") reason = "bot";
  const saved = await db
    .prepare(
      `INSERT INTO sheet_bot_checks(activity_id,through_id,sheet_revision,result,reason)
 SELECT ?,?,?,?,? FROM characters c WHERE c.id=? AND c.active=1 AND ${tip}=? AND ${revision}=?
 AND EXISTS(SELECT 1 FROM players p WHERE p.id=c.player_id AND p.active=1 AND p.role='player')
 AND ${activeGrantSql} AND NOT ${botPausedSql}
 ON CONFLICT(activity_id) DO NOTHING`,
    )
    .bind(
      id,
      through,
      sheetRevision,
      result,
      reason,
      row.character_id,
      through,
      sheetRevision,
      grant.revision,
      grant.dmId,
    )
    .run();
  if (!saved.meta.changes && !(await receipt())) throw conflict();
  return reply;
}
