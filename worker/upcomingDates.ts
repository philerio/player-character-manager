import {
  dateFilters,
  datePageSize,
  type DateItem,
} from "../shared/upcomingDates";
import type { SessionAccess, CampaignReader } from "./permissions";
import type { Row } from "./ruleContext";
import { ApiError } from "./errors";
import { developments } from "./projectDates";

const invalid = () => new ApiError(400, "Check the reminder, filter or date.");
const conflict = () =>
  new ApiError(
    409,
    "This reminder changed. Return to Upcoming dates and reopen it.",
  );

// Keep the same author restriction as the Scheduled mail folder. Include only
// live PCs for work in progress. Delivery controls also need blocked events,
// even when the original character is no longer available.
const calendar = `
WITH travellers AS (
 SELECT t.*,o.name,w.revision,w.state,w.plan,w.anchor_ms,w.arrival_ms,j.started_ms,
   h.code origin,d.code destination,
   CASE WHEN g.id IS NULL THEN 'pc:'||t.character_id ELSE 'leg:'||l.leg_id END trip_id,
   coalesce(g.leader=t.character_id,0) leads,
   min(w.next_ms,coalesce(v.next_ms,w.next_ms)) next_check
 FROM geo_travel_reservations t JOIN notice_owners o USING(character_id)
 JOIN geo_journeys j USING(character_id,departure)
 JOIN geo_hexes h ON h.id=j.origin_hex JOIN geo_hexes d ON d.id=j.destination_hex
 LEFT JOIN geo_walks w USING(character_id,departure)
 LEFT JOIN travel_watch v USING(character_id,departure)
 LEFT JOIN geo_party_legs l USING(character_id,departure)
 LEFT JOIN geo_party_members m ON m.character_id=t.character_id AND m.party_id=l.party_id
 LEFT JOIN geo_party_groups g ON g.id=m.party_id
), parties AS (
 SELECT trip_id,coalesce(max(CASE WHEN leads THEN character_id END),min(character_id)) sender,
 json_group_array(json_object('characterId',character_id,'name',name,'departure',departure,'revision',coalesce(revision,0))) crew,
 count(distinct coalesce(arrival_ms,-1))>1 OR count(distinct coalesce(next_check,-1))>1
 OR count(distinct coalesce(state,'legacy'))>1 inconsistent
 FROM travellers GROUP BY trip_id
), travel_dates AS (
 SELECT 'travel' section,'travel' kind,t.trip_id ref,coalesce(t.arrival_ms,t.started_ms) at,t.character_id,
 (p.inconsistent OR t.state IS NOT 'walking' OR t.next_check<=?2-60000) blocked,
 json_object('state',CASE WHEN p.inconsistent THEN 'conflict' ELSE coalesce(t.state,'legacy') END,
 'origin',t.origin,'destination',coalesce(json_extract(t.plan,'$.label'),t.destination),'path',json(coalesce(json_extract(t.plan,'$.path'),'[]')),
 'mode',CASE WHEN json_extract(t.plan,'$.voyage') IS NOT NULL THEN 'water'
 WHEN t.origin=t.destination THEN 'local' ELSE 'region' END,
 'crew',json(p.crew),'waiting',coalesce(json_extract(t.plan,'$.waiting'),0),
 'weather',json_extract(t.plan,'$.voyage.weather'),'started',t.started_ms,'departureMs',t.anchor_ms,
 'edited',json_extract(t.plan,'$.adjustedUntil')=t.arrival_ms) info
 FROM parties p JOIN travellers t ON t.trip_id=p.trip_id AND t.character_id=p.sender
 UNION ALL
 SELECT 'travel','travel','return:'||r.character_id,r.release_ms,r.character_id,0,
 json_object('state','release','origin',h.code,'destination',h.code||coalesce(' · '||s.name,' · '||p.cell_key,''),
 'mode','region','started',r.saved_ms,'path',json_array(),'crew',json_array())
 FROM adventure_availability r JOIN geo_presence p USING(character_id) JOIN geo_hexes h ON h.id=p.hex_id
 LEFT JOIN geo_sites s ON s.id=p.site_id AND s.hex_id=p.hex_id WHERE r.release_ms>?2
), orders AS (
 SELECT r.id,r.kind,r.character_id,r.data d,t.data territory,
   r.kind='custom' AND coalesce(json_extract(r.data,'$.status'),'scheduled')='scheduled'
    AND nullif(json_extract(r.data,'$.startsAt'),'') IS NOT NULL starts
 FROM records r JOIN territories t ON t.id=r.territory_id AND t.character_id=r.character_id AND t.active=1
 WHERE (r.kind='scouting' AND coalesce(json_extract(r.data,'$.status'),'active')='active')
 OR (r.kind='custom' AND coalesce(json_extract(r.data,'$.status'),'scheduled') IN ('active','scheduled'))
), development AS (${developments}),
calendar_work(section,kind,ref,at,character_id,blocked,info) AS (
 SELECT 'projects','project',d.kind||':'||d.id,round(unixepoch(d.deadline,'subsec')*1000),d.character_id,0,
 json_object('title',CASE d.kind WHEN 'fields' THEN 'Field expansion' ELSE 'Farmland development' END,
 'location',coalesce(json_extract(t.data,'$.name'),'Territory')||' · Hex '||coalesce(d.cell,'?'),'review',0)
 FROM development d JOIN territories t ON t.id=d.territory_id AND d.character_id=t.character_id AND t.active=1
 UNION ALL
 SELECT 'projects','project','land:'||l.project,json_extract(l.data,'$.timer.due'),l.character_id,0,
 json_object('title',json_extract(l.data,'$.title'),'location',g.code||' · '||l.cell_key,'review',1)
 FROM geo_land_current l JOIN geo_holding_control h USING(character_id,hex_id,territory_id,cell_key)
 JOIN geo_hexes g ON g.id=l.hex_id
 WHERE json_extract(l.data,'$.status')='active' AND json_extract(l.data,'$.timer.due')>?2
 AND NOT EXISTS(SELECT 1 FROM geo_paused_holdings q WHERE q.territory_id=l.territory_id)
), personal(section,kind,ref,at,character_id,blocked,info) AS (
 SELECT * FROM calendar_work
 UNION ALL
 SELECT * FROM travel_dates
 UNION ALL
 SELECT 'events','event',e.id,e.due_ms,NULL,(e.state='blocked' OR NOT e.available),
   json_object('version',e.version,'title',e.title,'characterId',e.character_id,'playerId',e.player_id,
    'kind',CASE WHEN e.choices IS NULL THEN 'outcome' ELSE 'question' END,'timing',json(e.timing),
    'recipients',1+(SELECT count(*) FROM ruling_participants r WHERE r.parent_id=e.id AND r.parent_revision=e.revision))
 FROM group_calendar e WHERE e.dm_id=?1 AND e.state IN ('scheduled','blocked')
 UNION ALL
 SELECT 'mail','mail',m.id,s.due_ms,NULL,0,json_object('subject',t.subject,'threadId',t.id,'type',t.kind)
 FROM mail_dispatch s JOIN mail_messages m ON m.id=s.message_id
 JOIN mail_threads t ON t.id=m.thread_id
 JOIN mail_active_members a ON a.thread_id=m.thread_id AND a.player_id=m.author_id
 WHERE s.state='scheduled' AND m.author_id=?1
 UNION ALL
 SELECT 'reminders','reminder',r.id,r.due_ms,NULL,0,json_object('version',r.version,'title',r.title,'note',r.note)
 FROM open_dm_reminders r WHERE r.dm_id=?1
), sources AS (
 SELECT * FROM personal
 UNION ALL
 SELECT 'characters',k.kind,k.character_id,round(unixepoch(k.due_at,'subsec')*1000),k.character_id,0,NULL
 FROM character_commitments k WHERE k.released_at IS NULL AND k.due_at IS NOT NULL
 AND k.source_id NOT LIKE 'scout:%'
 UNION ALL
 SELECT 'missions','scouting',r.id,json_extract(r.data,'$.trip.due'),r.character_id,0,
 json_object('title','World scouts · '||h.code||' · '||json_extract(r.data,'$.cellKey'),
 'territory',CASE json_extract(r.data,'$.personal') WHEN 1 THEN 'Personal scouting' ELSE 'Troop scouting' END,
 'location','From '||json_extract(r.data,'$.trip.origin'),'men',
 (SELECT coalesce(sum(json_extract(unit.value,'$.men')),0) FROM json_each(r.data,'$.allocations') unit))
 FROM records r JOIN geo_hexes h ON h.id=r.hex_key
 WHERE r.kind='map-scout' AND json_extract(r.data,'$.status')='active' AND json_extract(r.data,'$.trip.due') IS NOT NULL
 UNION ALL
 SELECT 'characters','condition',e.character_id||':'||e.condition_id,
  CASE WHEN json_extract(e.state,'$.start')>?2 THEN json_extract(e.state,'$.start') ELSE json_extract(e.state,'$.until') END,
  e.character_id,0,json_object('title',json_extract(e.state,'$.name'),'starts',json_extract(e.state,'$.start')>?2)
 FROM open_conditions e
 WHERE json_extract(e.state,'$.start')>?2 OR json_extract(e.state,'$.until')>?2
 UNION ALL
 SELECT 'missions',CASE kind WHEN 'custom' THEN 'order' ELSE 'scouting' END,id,
  round(unixepoch(CASE WHEN starts THEN json_extract(d,'$.startsAt')
   ELSE json_extract(d,'$.completesAt') END,'subsec')*1000),character_id,0,
  json_object('title',CASE kind WHEN 'scouting' THEN 'Scouting · Hex '||coalesce(json_extract(d,'$.hexNumber'),'?')
   ELSE coalesce(nullif(json_extract(d,'$.objective'),''),'Custom order') END,
   'territory',coalesce(json_extract(territory,'$.name'),'Territory'),'location',coalesce(json_extract(d,'$.missionLocation'),''),
   'men',max(0,CAST(coalesce(json_extract(d,'$.men'),0) AS INTEGER)),'starts',starts,
   'returnMs',round(unixepoch(json_extract(d,'$.completesAt'),'subsec')*1000))
 FROM orders
), visible AS (
 SELECT s.*,s.kind||':'||s.ref item_key,o.player_id,o.name,
 coalesce(nullif(json_extract(p.data,'$.displayName'),''),o.player_id) owner,(s.blocked OR s.at<=?2) attention
 FROM sources s LEFT JOIN notice_owners o ON o.character_id=s.character_id
 LEFT JOIN players p ON p.id=o.player_id
 WHERE (s.character_id IS NULL OR p.role='player') AND s.at BETWEEN 1 AND 253402300799999
), page AS (
 SELECT * FROM visible WHERE (?3='all' OR ?3=section OR (?3='attention' AND attention))
 AND (at,item_key)>(?4,?5) ORDER BY at,item_key LIMIT ?6
)
SELECT page.*,totals.n FROM (SELECT count(*) n FROM visible WHERE attention) totals
 LEFT JOIN page ON 1 ORDER BY at,item_key`;

function project(row: Row): DateItem {
  const { kind, ref, at } = row;
  const base = { key: row.item_key, at };
  const info = row.info ? JSON.parse(row.info) : {};
  if (kind === "event")
    return {
      ...base,
      kind,
      event: { ...info, id: ref, dueMs: at, blocked: !!row.blocked },
    };
  if (kind === "mail")
    return {
      ...base,
      kind,
      subject: info.subject,
      messageId: Number(ref),
      threadId: info.threadId,
      announcement: info.type === "announcement",
    };
  if (kind === "reminder")
    return { ...base, kind, reminder: { ...info, id: ref, dueMs: at } };
  const target = {
    ...base,
    characterId: row.character_id,
    playerId: row.player_id,
    name: row.name,
    owner: row.owner,
  };
  if (kind === "travel") {
    const { weather, departureMs, ...rest } = info;
    return {
      ...target,
      kind,
      trip: {
        ...rest,
        ...(weather ? { weather } : {}),
        ...(departureMs ? { departureMs } : {}),
        issue: !!row.blocked,
        waiting: !!info.waiting,
        edited: !!info.edited,
      },
    };
  }
  if (kind === "condition")
    return { ...target, kind, title: info.title, starts: !!info.starts };
  if (kind === "project")
    return {
      ...target,
      kind,
      title: info.title,
      location: info.location,
      review: !!info.review,
    };
  if (kind === "scouting" || kind === "order")
    return {
      ...target,
      kind,
      title: info.title,
      territory: info.territory,
      location: info.location,
      men: info.men,
      starts: !!info.starts,
      ...(info.starts && info.returnMs > at ? { returnMs: info.returnMs } : {}),
    };
  return { ...target, kind };
}
export async function upcomingDates(access: SessionAccess, input: Row) {
  if (access.player.role !== "dm") throw new ApiError(403, "DM only.");
  if (access.action === "dates.reminder") return saveReminder(access, input);
  return readDates(access, input);
}
export async function readDates({ db, player }: CampaignReader, input: Row) {
  if (player.role !== "dm") throw new ApiError(403, "DM only.");
  const { filter, after } = input;
  if (
    !dateFilters.includes(filter) ||
    (after !== undefined &&
      (!Number.isSafeInteger(after?.at) ||
        after.at <= 0 ||
        after.at > 253402300799999 ||
        typeof after.key !== "string" ||
        !after.key ||
        after.key.length > 512))
  )
    throw invalid();
  const asOf = Date.now();
  const { results } = await db
    .prepare(calendar)
    .bind(
      player.id,
      asOf,
      filter,
      after?.at ?? 0,
      after?.key ?? "",
      datePageSize + 1,
    )
    .all<Row>();
  return {
    ok: true,
    asOf,
    attention: results[0].n,
    items: results
      .filter((r) => r.kind)
      .slice(0, datePageSize)
      .map(project),
    more: results.length > datePageSize,
  };
}

async function saveReminder(access: SessionAccess, input: Row) {
  const { player, db } = access;
  const { id, expectedVersion, commandId, operation, title, note, dueMs } =
    input;
  const done = operation === "done";
  if (
    ![id, commandId].every(
      (v) => typeof v === "string" && /^[a-zA-Z0-9-]{1,120}$/.test(v),
    ) ||
    !Number.isSafeInteger(expectedVersion) ||
    expectedVersion < 0 ||
    expectedVersion >= Number.MAX_SAFE_INTEGER ||
    (done
      ? !expectedVersion ||
        title !== undefined ||
        note !== undefined ||
        dueMs !== undefined
      : operation !== "save" ||
        typeof title !== "string" ||
        !title.trim() ||
        title.length > 160 ||
        typeof note !== "string" ||
        note.length > 2000 ||
        !Number.isSafeInteger(dueMs) ||
        dueMs < 1 ||
        dueMs > 253402300799999)
  )
    throw invalid();
  const version = expectedVersion + 1;
  const receipt = { ok: true, id, version };
  async function replay() {
    const r = await db
      .prepare("SELECT * FROM dm_reminders WHERE dm_id=? AND command_id=?")
      .bind(player.id, commandId)
      .first<Row>();
    if (!r) return;
    if (
      r.id !== id ||
      r.version !== version ||
      !!r.done !== done ||
      (!done &&
        (r.title !== title.trim() ||
          r.note !== note.trim() ||
          r.due_ms !== dueMs))
    )
      throw conflict();
    return receipt;
  }
  const prior = await replay();
  if (prior) return prior;
  const now = Date.now();
  if (!done && dueMs <= now)
    throw new ApiError(400, "Choose a future reminder time.");
  const insert =
    "INSERT INTO dm_reminders(dm_id,id,version,command_id,due_ms,title,note,done,saved_ms) ";
  const statement = done
    ? db
        .prepare(
          insert +
            "SELECT dm_id,id,version+1,?,due_ms,title,note,1,? FROM open_dm_reminders WHERE dm_id=? AND id=? AND version=? RETURNING version",
        )
        .bind(commandId, now, player.id, id, expectedVersion)
    : db
        .prepare(insert + "VALUES(?,?,?,?,?,?,?,0,?) RETURNING version")
        .bind(
          player.id,
          id,
          version,
          commandId,
          dueMs,
          title.trim(),
          note.trim(),
          now,
        );
  try {
    if (await access.first(statement)) return receipt;
  } catch (e) {
    if (!/constraint/i.test(String(e))) throw e;
  }
  const retry = await replay();
  if (retry) return retry;
  throw conflict();
}
