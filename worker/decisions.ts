import { adventureThread } from "../shared/adventure";
import {
  decisionKinds,
  decisionLimit,
  type DmDecision,
} from "../shared/decisions";
import { ApiError } from "./errors";
import { diplomacyThread } from "../shared/diplomacy";
import { chatContexts, routeLabel } from "./chatContext";
import { botPausedSql } from "./botConnection";
import { dueForReview } from "./landTime";
import { searchFactId, dungeonHere } from "./scoutReview";
import type { CampaignReader } from "./permissions";
import type { Row } from "./ruleContext";

// One snapshot for totals and the visible page. A delivery can be late, read
// or archived. It never determines whether a decision is still outstanding.
const queue = `
WITH matters AS (
 SELECT q.id,q.character_id,q.title,q.state,coalesce(a.sent_ms,q.sent_ms) started
 FROM dm_ruling_queue q JOIN notice_owners o USING(character_id,player_id)
 LEFT JOIN mail_messages a ON a.id=q.answer_id
 WHERE q.dm_id=?1 AND q.state IN ('needs','waiting')
 AND NOT EXISTS (SELECT 1 FROM event_schedules s WHERE s.id=q.id)
), edits AS (
 SELECT n.character_id,count(*) changes,min(a.recorded_at) oldest
 FROM notice_reviews n JOIN sheet_activity a ON a.id=n.id GROUP BY n.character_id
), corrections AS (
 SELECT r.character_id,r.revision,s.saved_at FROM sheet_review_details r
 JOIN character_sheets s USING(character_id,revision)
 WHERE s.decision='correction' AND r.revision=(SELECT max(revision) FROM sheet_review_details x WHERE x.character_id=r.character_id)
), character_decisions(kind,source,character_id,started,label,level,changes,through_id) AS (
 SELECT 'review',e.character_id,e.character_id,unixepoch(e.oldest)*1000,NULL,c.revision,e.changes,
   (SELECT max(id) FROM sheet_activity WHERE character_id=e.character_id)
 FROM edits e LEFT JOIN corrections c USING(character_id)
 UNION ALL
 SELECT 'correction',c.character_id,c.character_id,unixepoch(c.saved_at)*1000,NULL,c.revision,NULL,NULL
 FROM corrections c WHERE NOT EXISTS(SELECT 1 FROM edits e WHERE e.character_id=c.character_id)
 UNION ALL
 SELECT 'training',r.course_id,r.character_id,
   CAST(round((julianday(r.created_at)-2440587.5)*86400000) AS INTEGER),
   coalesce(c.label,'Class'),json_extract(x.value,'$.level'),NULL,NULL
 FROM progress_events p JOIN json_each(p.state,'$.requests') x
 JOIN progress_events r ON r.event_id=json_extract(x.value,'$.id')
   AND r.kind='request' AND r.character_id=p.character_id
 LEFT JOIN character_classes c ON c.character_id=r.character_id
   AND c.revision=r.sheet_revision AND c.slot=json_extract(x.value,'$.slot')
 WHERE p.revision=(SELECT max(revision) FROM progress_events WHERE character_id=p.character_id)
   AND json_extract(x.value,'$.day') IS NULL
-- Keep each compound query below D1's five-term limit.
), pending AS (
 SELECT * FROM character_decisions
 UNION ALL
 SELECT 'ruling',id,character_id,started,title,NULL,NULL,NULL FROM matters WHERE state='needs'
 UNION ALL
 SELECT 'chat',d.thread,d.character_id,
 CASE WHEN json_extract(r.data,'$.due')<=?6 THEN json_extract(r.data,'$.due') ELSE d.saved_ms END,
 (CASE WHEN json_extract(r.data,'$.due')<=?6 THEN 'Research result due'
 WHEN d.kind='request' AND instr(d.body,'Custom order'||char(10))=1 THEN 'Custom order'
 WHEN d.kind='request' AND instr(d.body,'Request audience'||char(10))=1 THEN 'Audience request'
 WHEN d.kind='request' AND instr(d.body,'Research'||char(10))=1 THEN 'Research request'
 WHEN d.kind='request' AND instr(d.body,'Seek information'||char(10))=1 THEN 'Information request'
 WHEN d.kind='request' THEN 'Service request' ELSE 'Chat' END)||' · '||d.speaker||' · '||d.place,NULL,NULL,NULL
 FROM geo_dialogue_latest d JOIN notice_owners o USING(character_id,player_id)
 LEFT JOIN records r ON r.kind='library-research' AND r.id=d.thread
 WHERE json_extract(r.data,'$.due')<=?6 OR (d.kind IN ('say','request') AND d.revision IS NOT json_extract(r.data,'$.started'))
 UNION ALL
 SELECT 'land',l.project,l.character_id,
 coalesce(json_extract(l.data,'$.readyAt'),CASE WHEN ${dueForReview} THEN json_extract(l.data,'$.timer.due') END,l.saved_ms),
 (CASE WHEN json_extract(l.data,'$.discussion') IS NOT NULL THEN 'Custom order' WHEN json_extract(l.data,'$.status')='requested' THEN 'Request' ELSE 'Confirm' END)
 ||' · '||coalesce(json_extract(l.data,'$.orderPlace'),l.cell_key)||' · '||json_extract(l.data,'$.title'),l.hex_id,l.territory_id,json_extract(l.data,'$.discussion')
 FROM geo_land_current l JOIN geo_holding_control h USING(character_id,hex_id,territory_id,cell_key)
 WHERE (json_extract(l.data,'$.status') IN ('requested','review') OR ${dueForReview})
 AND (json_extract(l.data,'$.discussion') IS NULL OR EXISTS(SELECT 1 FROM order_chat_latest d WHERE d.thread=json_extract(l.data,'$.discussion')))
 AND NOT EXISTS(SELECT 1 FROM geo_paused_holdings q WHERE q.territory_id=l.territory_id)
 UNION ALL
 SELECT 'scout',r.id,r.character_id,coalesce(json_extract(r.data,'$.trip.due'),json_extract(r.data,'$.surveyedAt')),h.code,h.id,json_extract(r.data,'$.cellKey'),${dungeonHere}
 FROM records r JOIN geo_hexes h ON h.id=r.hex_key
 LEFT JOIN geo_sight_facts f ON f.id=${searchFactId}
 WHERE r.kind='map-scout' AND json_extract(r.data,'$.status')='review'
), combined AS (
 SELECT * FROM pending
 UNION ALL
 SELECT 'chat',d.thread,d.character_id,d.saved_ms,
 CASE WHEN r.thread IS NOT NULL THEN 'Roll to review · ' WHEN s.last_post_ms IS NOT NULL THEN 'Leader posted · ' WHEN s.due_ms<=?6 THEN 'Leader overdue · ' ELSE 'Adventure · ' END||d.speaker,NULL,NULL,NULL
 FROM adventure_latest d LEFT JOIN adventure_leader_clock s ON s.thread=d.thread
 LEFT JOIN adventure_dice_review r ON r.thread=d.thread
 WHERE d.thread_rank=1 AND (r.thread IS NOT NULL OR d.kind='say' OR s.due_ms<=?6 OR s.last_post_ms IS NOT NULL)
 UNION ALL
 SELECT 'audience',d.subject,d.character_id,json_extract(d.data,'$.arrival'),
 'Audience request · '||json_extract(d.data,'$.recipient')||' · '||json_extract(d.data,'$.name'),NULL,NULL,NULL
 FROM diplomacy_current d JOIN notice_owners n USING(character_id,player_id)
 WHERE d.kind='mission' AND d.version=1 AND json_extract(d.data,'$.arrival')<=?6
 UNION ALL
 SELECT 'chat',d.thread,d.character_id,d.saved_ms,'Audience · '||d.speaker||' · '||d.place,NULL,NULL,NULL
 FROM diplomacy_latest d WHERE d.actor_id=d.player_id AND d.kind IN ('say','reopen')
 UNION ALL
 SELECT 'encounter',e.id,min(t.character_id),coalesce(l.sent_ms,e.queued_ms),
 (CASE WHEN r.fled_ms IS NOT NULL THEN 'Assumed flight · DM outcome' WHEN e.state='waiting' THEN 'Encounter' ELSE 'Encounter chat' END)||' · '||e.place,NULL,NULL,NULL
 FROM travel_encounters e JOIN travel_party t ON t.encounter=e.id JOIN notice_owners n ON n.character_id=t.character_id JOIN travel_response r ON r.encounter=e.id
 LEFT JOIN travel_lines l ON l.encounter=e.id AND l.revision=e.revision
 WHERE (e.state='waiting' AND e.deadline_ms>?6) OR (e.state='contact' AND (l.character_id IS NOT NULL OR r.fled_ms IS NOT NULL))
 GROUP BY e.id
), requests AS (
 SELECT * FROM combined
 UNION ALL SELECT 'exploration',json_array(r.hex_id,r.character_id),r.character_id,m.saved_ms,h.code,h.id,NULL,NULL
 FROM geo_exploration_requests r JOIN geo_hexes h ON h.id=r.hex_id
 JOIN geo_movements m ON m.character_id=r.character_id AND m.version=r.visit
), visible AS (
 SELECT p.*,p.kind||':'||p.source item_key,o.player_id,o.name,
   coalesce(nullif(json_extract(u.data,'$.displayName'),''),o.player_id) owner
 FROM requests p JOIN notice_owners o USING(character_id) JOIN players u ON u.id=o.player_id AND u.role='player'
 WHERE ?7=0 OR (p.kind NOT IN ('chat','encounter','ruling') AND (p.kind<>'land' OR p.through_id IS NULL OR EXISTS(SELECT 1 FROM order_chat_latest d WHERE d.thread=p.through_id AND d.kind='end')))
), totals AS (
 SELECT count(*) FILTER(WHERE kind='review') reviews,
   count(*) FILTER(WHERE kind='correction') corrections,
   count(*) FILTER(WHERE kind='training') courses,
   count(*) FILTER(WHERE kind='ruling') rulings,
   count(*) FILTER(WHERE kind='land') land,
   count(*) FILTER(WHERE kind='scout') scouts,
 count(*) FILTER(WHERE kind='exploration') explorations,
   count(*) FILTER(WHERE kind='chat') chats,
   count(*) FILTER(WHERE kind='audience') audiences,
   count(*) FILTER(WHERE kind='encounter') encounters,
   (SELECT count(*) FROM mail_reply_queue WHERE player_id=?1) replies,
   (SELECT count(*) FROM open_bot_drafts WHERE dm_id=?1) drafts,
   ${botPausedSql} bot_paused,
   (SELECT count(*) FROM matters WHERE state='waiting') waiting FROM visible
), page AS (
 SELECT * FROM visible WHERE ((?2='all' AND kind<>'correction') OR kind=?2) AND (started,item_key)>(?3,?4)
 ORDER BY started,item_key LIMIT ?5
)
SELECT * FROM totals LEFT JOIN page ON 1 ORDER BY started,item_key`;

function project(r: Row): DmDecision {
  const identity = {
    characterId: r.character_id,
    playerId: r.player_id,
    name: r.name,
    owner: r.owner,
    at: r.started,
    key: r.item_key,
  };
  if (r.kind === "audience")
    return { ...identity, kind: "audience", mission: r.source, title: r.label };
  if (r.kind === "chat" || r.kind === "encounter")
    return { ...identity, kind: r.kind, thread: r.source, title: r.label };
  if (r.kind === "exploration")
    return { ...identity, kind: "exploration", hexId: r.level, code: r.label };
  if (r.kind === "scout")
    return {
      ...identity,
      kind: "scout",
      orderId: r.source,
      hexId: r.level,
      code: r.label,
      cellKey: r.changes,
      title:
        "Scouting report · " +
        r.label +
        " · " +
        r.changes +
        (r.through_id ? " · Dungeon" : ""),
    };
  if (r.kind === "land")
    return {
      ...identity,
      kind: "land",
      project: r.source,
      ...(r.through_id ? { discussion: r.through_id } : {}),
      title: r.label,
      hexId: r.level,
      territoryId: r.changes,
    };
  if (r.kind === "review")
    return {
      ...identity,
      kind: "review",
      through: r.through_id,
      changes: r.changes,
      followUp: r.level != null,
    };
  if (r.kind === "correction")
    return { ...identity, kind: "correction", revision: r.level };
  if (r.kind === "training")
    return {
      ...identity,
      kind: "training",
      courseId: r.source,
      label: r.label,
      level: r.level,
    };
  return { ...identity, kind: "ruling", matterId: r.source, title: r.label };
}

export async function decisions(access: CampaignReader, input: Row) {
  const { db, player } = access;
  if (player.role !== "dm") throw new ApiError(403, "DM only.");
  const { filter, after } = input;
  if (
    (input.home !== undefined && typeof input.home !== "boolean") ||
    (filter !== "all" && !decisionKinds.includes(filter)) ||
    (after !== undefined &&
      (!Number.isSafeInteger(after?.at) ||
        after.at < 0 ||
        typeof after.key !== "string" ||
        !/^(review|correction|training|ruling|land|chat|scout|exploration|encounter|audience):.{1,256}$/.test(
          after.key,
        )))
  )
    throw new ApiError(400, "Check the decision filter and page.");
  const asOf = Date.now();
  const { results } = await db
    .prepare(queue)
    .bind(
      player.id,
      filter,
      after?.at ?? -1,
      after?.key ?? "",
      decisionLimit + 1,
      asOf,
      input.home ? 1 : 0,
    )
    .all<Row>();
  const { reviews, courses, rulings, waiting, corrections, replies } =
    results[0];
  const items = results
    .filter((r) => r.kind)
    .slice(0, decisionLimit)
    .map(project);
  const chats = await chatContexts(
    access,
    items.flatMap((r) =>
      r.kind === "chat" &&
      !adventureThread(r.thread) &&
      !diplomacyThread(r.thread)
        ? [r.thread]
        : [],
    ),
  );
  for (const item of items) {
    if (item.kind !== "chat") continue;
    const route = chats.find((c) => c.thread === item.thread);
    if (route) item.title += " · " + routeLabel(route);
  }
  return {
    ok: true,
    asOf,
    ...(results[0].bot_paused ? { botPaused: true } : {}),
    counts: {
      review: reviews,
      correction: corrections,
      training: courses,
      ruling: rulings,
      ...(results[0].land ? { land: results[0].land } : {}),
      ...(results[0].explorations
        ? { exploration: results[0].explorations }
        : {}),
      ...(results[0].scouts ? { scout: results[0].scouts } : {}),
      ...(results[0].chats ? { chat: results[0].chats } : {}),
      ...(results[0].audiences ? { audience: results[0].audiences } : {}),
      ...(results[0].encounters ? { encounter: results[0].encounters } : {}),
      replies,
      waiting,
      ...(results[0].drafts ? { drafts: results[0].drafts } : {}),
    },
    items,
    more: results.length > decisionLimit,
  };
}
