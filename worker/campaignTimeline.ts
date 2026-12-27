import type {
  LogCursor,
  LogEntry,
  LogPage,
  ThreadRecord,
} from "../shared/chronicle";
import { logLimit } from "../shared/chronicle";
import type { Row } from "./ruleContext";

// Use the same latest-line views as the DM's Events list. Only return a link.
// Opening the source goes through the original thread reader and its permissions.
const ended = [
  ["geo_dialogue_latest", "d.kind IN ('end','resolve')"],
  [
    "order_chat_latest",
    "d.kind IN ('end','resolve') OR d.status <> 'requested'",
  ],
  ["diplomacy_latest", "d.kind IN ('end','resolve')"],
  ["adventure_latest", "d.thread_rank=1 AND d.kind='end'"],
]
  .map(
    ([
      view,
      where,
    ]) => `SELECT d.saved_ms at,'chat:'||d.thread k, 'chat' kind,d.thread ref,
 d.speaker||' · '||d.place title,o.name person,d.character_id pc,0 encounter,NULL msg,0 n
 FROM ${view} d JOIN notice_owners o USING(character_id,player_id)
 WHERE ${where}`,
  )
  .join(" UNION ALL ");

// Merge before applying the cursor so a long exchange cannot crowd other
// records out of a page. Never include another account's correspondence.
export async function campaignTimeline(
  db: D1Database,
  viewer: string,
  search: string,
  after: LogCursor | undefined,
  drafts: number,
): Promise<LogPage> {
  const { results } = await db
    .prepare(
      `
WITH conversations AS MATERIALIZED (${ended}), activity AS (
 SELECT CAST(strftime('%s',e.day) AS INTEGER)*1000+e.saved_ms%86400000 at,
 'entry:'||printf('%020d',e.seq) k,'entry' kind,e.id ref,e.title,
 e.people||char(10)||e.body||char(10)||e.world_day||' '||e.day||' '||coalesce(json_extract(p.data,'$.displayName'),'') person,
 NULL pc,0 encounter,NULL msg,0 n
 FROM current_campaign_entries e JOIN players p ON p.id=e.actor_id
 WHERE e.state='approved' OR (e.state='draft' AND e.source_id IS NOT NULL AND e.revision=1)
 UNION ALL SELECT * FROM conversations
 UNION ALL
 SELECT l.sent_ms,'encounter:'||e.id,'chat',e.id,'Encounter · '||e.place,
 group_concat(o.name,', '),min(t.character_id),1,NULL,0
 FROM travel_encounters e JOIN travel_party t ON t.encounter=e.id
 JOIN notice_owners o ON o.character_id=t.character_id AND o.player_id=t.player_id
 JOIN travel_lines l ON l.encounter=e.id AND l.revision=e.revision
 WHERE e.state='closed' GROUP BY e.id
 UNION ALL
 SELECT max(coalesce(d.delivered_ms,m.sent_ms)), 'mail:'||a.thread_id,'letter',a.thread_id,t.subject,
 (SELECT group_concat(b.display_name,' · ') FROM mail_active_members b WHERE b.thread_id=a.thread_id),NULL,0,max(m.id),count(*)
 FROM mail_active_members a JOIN mail_threads t ON t.id=a.thread_id AND t.kind='letter'
 JOIN mail_messages m ON m.thread_id=a.thread_id
 LEFT JOIN mail_deliveries d ON d.message_id=m.id AND d.player_id=a.player_id
 LEFT JOIN mail_dispatch s ON s.message_id=m.id
 WHERE a.player_id=?1 AND ((m.author_id=a.player_id AND coalesce(s.state,'released')='released') OR d.delivered_ms IS NOT NULL)
 GROUP BY a.thread_id
), page AS (
 SELECT * FROM activity WHERE (at,k)<(?2,?3)
 AND (?4='' OR instr(lower(title||' '||coalesce(person,'')),lower(?4))>0)
 ORDER BY at DESC,k DESC LIMIT ?5
)
SELECT v.*,e.revision,e.actor_id,e.saved_ms,e.body,e.source_id,e.state,e.day,e.world_day,e.people,
 coalesce(nullif(json_extract(p.data,'$.displayName'),''),p.id) actor
 FROM page v LEFT JOIN current_campaign_entries e ON v.kind='entry' AND e.id=v.ref
 LEFT JOIN players p ON p.id=e.actor_id ORDER BY v.at DESC,v.k DESC
`,
    )
    .bind(
      viewer,
      after?.at ?? Number.MAX_SAFE_INTEGER,
      after?.key ?? "",
      search,
      logLimit + 1,
    )
    .all<Row>();
  return {
    drafts,
    more: results.length > logLimit,
    items: results.slice(0, logLimit).map((r): LogEntry | ThreadRecord => {
      const row = { key: r.k, at: r.at, title: r.title };
      if (r.kind === "entry")
        return {
          ...row,
          kind: "entry",
          id: r.ref,
          revision: r.revision,
          actor: r.actor,
          actorId: r.actor_id,
          savedMs: r.saved_ms,
          body: r.body,
          state: r.state,
          day: r.day,
          worldDay: r.world_day,
          people: JSON.parse(r.people),
          ...(r.source_id ? { sourceId: r.source_id } : {}),
        };
      return {
        ...row,
        kind: "thread",
        people: r.person,
        link:
          r.kind === "letter"
            ? { kind: "letter", threadId: r.ref, messageId: r.msg, count: r.n }
            : {
                kind: "chat",
                thread: r.ref,
                characterId: r.pc,
                encounter: !!r.encounter,
              },
      };
    }),
  };
}
