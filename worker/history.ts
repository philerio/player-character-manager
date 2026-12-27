import { fieldNames } from "../shared/characterSheet";
import {
  logLimit,
  type HistoryArea,
  type LogCursor,
  type HistoryItem,
} from "../shared/chronicle";
import type { Row } from "./ruleContext";

// Only project fields appropriate for a shared DM audit. Never return arbitrary
// receipts, notes, contact details, settings, correspondence or sheet JSON.
const ms = (column: string) =>
  "CAST(round(unixepoch(" + column + ",'subsec')*1000) AS INTEGER)";
const pc = "coalesce(nullif(json_extract(c.data,'$.name'),''),c.id)";
const accountName = `CASE f.kind
 WHEN 'territory' THEN coalesce(nullif(trim((SELECT json_extract(t.data,'$.name') FROM territories t WHERE t.id=f.entity_id)),''),f.entity_id)||' treasury'
 WHEN 'character' THEN coalesce(nullif(trim((SELECT json_extract(x.data,'$.name') FROM characters x WHERE x.id=f.entity_id)),''),f.entity_id)||' purse'
 ELSE coalesce(nullif(f.label,''),f.id) END`;
// The ledger columns are running balances. The posting itself carries the delta.
const coinChanges = ["pp", "gp", "sp", "cp"]
  .map((coin) => {
    const delta = "json_extract(l.entry,'$.coins." + coin + "')";
    return `CASE WHEN ${delta}<>0 THEN ${delta}||' ${coin} ('||(l.${coin}-${delta})||' → '||l.${coin}||')  ' ELSE '' END`;
  })
  .join("||");
const sources = [
  `SELECT CASE WHEN b.id IS NULL THEN 'dialogue' ELSE 'bot-chat' END source,'events' area,d.actor_id,d.saved_ms at,d.thread ref,d.revision,
 ${pc} target,CASE d.kind WHEN 'resolve' THEN 'Service resolved' WHEN 'end' THEN 'Chat ended'
 WHEN 'defer' THEN 'Deferred to the table' WHEN 'clarify' THEN 'Asked for details' ELSE 'NPC reply' END title,
 d.speaker||' · '||d.place detail,NULL reason
 FROM geo_dialogue_lines d JOIN characters c ON c.id=d.character_id
 LEFT JOIN bot_actions b ON b.kind='chat' AND b.subject=d.thread AND b.result=d.revision WHERE d.actor_id<>d.player_id`,
  `SELECT CASE WHEN b.id IS NULL THEN 'order-chat' ELSE 'bot-order' END,'events',d.actor_id,d.saved_ms,d.thread,d.revision,
 ${pc},CASE d.kind WHEN 'resolve' THEN 'Custom order ruled' WHEN 'end' THEN 'Order discussion closed' WHEN 'reopen' THEN 'Order discussion reopened' ELSE 'Custom order reply' END,
 json_extract(a.data,'$.orderPlace'),NULL
 FROM order_chat_lines d JOIN geo_land_log a ON a.id=d.opening JOIN characters c ON c.id=a.character_id
 LEFT JOIN bot_actions b ON b.kind='chat' AND b.subject=d.thread AND b.result=d.revision WHERE d.actor_id<>d.player_id`,
  `SELECT 'bot-'||kind,'campaign',dm_id,saved_ms,subject,result,
    CASE kind WHEN 'map' THEN subject ELSE 'Correspondence' END,
    CASE kind WHEN 'map' THEN 'Private map draft saved' ELSE 'Letter answered' END,
    CASE kind WHEN 'map' THEN 'Draft version '||result ELSE 'Message '||turn END,NULL
    FROM bot_actions WHERE kind IN ('letter','map')`,
  `SELECT 'sheet' source,'characters' area,e.actor_id,${ms("e.saved_at")} at,e.character_id ref,e.revision,
 e.name target,CASE e.decision WHEN 'approved' THEN 'Sheet reviewed' WHEN 'correction' THEN 'Correction requested'
 ELSE 'Character sheet changed' END title,coalesce(r.feedback,'') detail,NULL reason
 FROM character_sheets e LEFT JOIN sheet_review_details r USING(character_id,revision)
 WHERE e.actor_role='dm' AND NOT EXISTS(SELECT 1 FROM progress_events x WHERE x.character_id=e.character_id AND x.saved_revision=e.revision AND x.command_id=e.command_id)`,
  `SELECT 'progress','advancement',e.actor_id,${ms("e.created_at")},e.character_id,e.revision,${pc},
 CASE e.kind WHEN 'approve' THEN 'Training approved' WHEN 'decline' THEN 'Training declined' WHEN 'cancel' THEN 'Training canceled'
 WHEN 'waive' THEN 'Training bill waived' WHEN 'permit' THEN 'Level exception' WHEN 'adjust' THEN 'Level adjusted'
 WHEN 'start' THEN 'Starting XP' WHEN 'award' THEN 'XP awarded' ELSE 'XP removed' END,
 e.message,json_extract(e.operation,'$.dmReason') FROM progress_events e JOIN characters c ON c.id=e.character_id WHERE e.actor_role='dm'`,
  `SELECT 'condition','characters',e.actor_id,e.recorded_at,e.character_id,e.revision,${pc},
 CASE e.kind WHEN 'add' THEN 'Condition added' ELSE 'Condition ended' END,
 coalesce(json_extract(e.state,'$.name'),'Condition'),NULL FROM condition_events e JOIN characters c ON c.id=e.character_id WHERE e.actor_role='dm'`,
  `SELECT 'magic','characters',e.actor_id,${ms("e.created_at")},e.character_id,e.revision,${pc},
 'Magic · '||json_extract(e.operation,'$.kind'),coalesce(json_extract(e.state,'$.name'),''),NULL
 FROM magic_events e JOIN characters c ON c.id=e.character_id WHERE e.actor_role='dm'`,
  `SELECT 'gear','characters',e.actor_id,${ms("e.created_at")},e.character_id,e.revision,${pc},
 'Gear · '||e.kind,coalesce(json_extract(e.state,'$.name'),e.item_id),NULL
 FROM gear_events e JOIN characters c ON c.id=e.character_id JOIN sheet_activity a
 ON a.character_id=e.character_id AND a.area='gear' AND a.revision=e.revision WHERE a.actor_role='dm'`,
  `SELECT 'ledger','finance',e.actor_id,${ms("e.created_at")},e.account_id,l.seq,
 ${accountName},coalesce(nullif(json_extract(l.entry,'$.label'),''),'Posting'),
 trim(${coinChanges}),
 CASE WHEN json_extract(l.entry,'$.category')='adjustment' THEN json_extract(l.entry,'$.note') END
 FROM ledger_links k JOIN ledger_entries l USING(account_id,seq)
 JOIN account_events e ON e.account_id=k.account_id AND e.version=k.version JOIN finance_accounts f ON f.id=k.account_id
 WHERE k.actor_role='dm' AND e.command_id<>'opening' AND e.command_id NOT GLOB 'due:*'`,
  `SELECT 'grant','finance',e.actor_id,${ms("e.created_at")},e.account_id,e.seq,${accountName},
 'Treasury access',${pc}||' · '||e.permission,e.reason FROM account_access_events e
 JOIN finance_accounts f ON f.id=e.account_id JOIN characters c ON c.id=e.character_id JOIN players a ON a.id=e.actor_id WHERE a.role='dm'`,
  `SELECT 'roster','roster',e.actor_id,${ms("e.saved_at")},e.player_id,e.seq,json_extract(e.before_state,'$.name'),
 CASE e.operation WHEN 'characters' THEN 'Character management' WHEN 'archive' THEN 'Player archived'
 WHEN 'restore' THEN 'Player restored' ELSE 'Player deleted' END,
 (SELECT group_concat(coalesce(json_extract(c.value,'$.name'),json_extract(v.value,'$.id'))||' · '||json_extract(v.value,'$.action')||
 coalesce(' → '||coalesce(nullif(json_extract(b.data,'$.displayName'),''),b.id),''),char(10))
 FROM json_each(e.changes) v LEFT JOIN json_each(e.before_state,'$.characters') c ON json_extract(c.value,'$.id')=json_extract(v.value,'$.id')
 LEFT JOIN players b ON b.id=json_extract(v.value,'$.to')),e.reason FROM roster_changes e`,
  `SELECT 'ruling','events',e.dm_id,e.saved_ms,e.id,e.revision,e.title,
 CASE WHEN e.outcome='' THEN 'Scouting follow-up closed privately'
 WHEN x.manual=0 THEN 'Scheduled outcome delivered' WHEN x.manual=1 THEN 'Scheduled outcome sent manually' ELSE 'Ruling confirmed' END,
 ${pc}||coalesce((SELECT ' · '||group_concat(coalesce(json_extract(o.data,'$.name'),o.id),' · ') FROM additional_outcomes a
 JOIN characters o ON o.id=a.character_id WHERE a.parent_id=e.id AND a.parent_revision=e.revision),''),
 NULL FROM ruling_events e JOIN characters c ON c.id=e.character_id LEFT JOIN event_releases x ON x.reference=e.id
 WHERE e.published=1 AND e.id NOT GLOB 'participant-*'`,
  `SELECT 'question','events',e.dm_id,x.sent_ms,x.id,x.version,e.title,
 CASE WHEN x.manual=1 THEN 'Scheduled question sent manually' ELSE 'Scheduled question delivered' END,
 ${pc},NULL FROM event_releases x JOIN event_schedules s ON s.id=x.id
 JOIN ruling_events e ON e.id=s.id AND e.revision=s.revision
 JOIN characters c ON c.id=e.character_id WHERE s.choices IS NOT NULL`,
  `SELECT 'bill','finance',e.dm_id,e.saved_ms,e.bill_id,e.revision,${pc},'Ruling bill issued',e.title,NULL
 FROM ruling_events e JOIN characters c ON c.id=e.character_id WHERE e.bill_id IS NOT NULL`,
  `SELECT 'admin',area,actor_id,saved_ms,reference,seq,target,action,detail,NULL FROM dm_actions`,
  `SELECT 'delegation','campaign',actor_id,saved_ms,'bot',revision,'Campaign Bot',
 CASE enabled WHEN 1 THEN 'Campaign Bot access allowed' ELSE 'Campaign Bot access revoked' END,
 'Event feed and routine sheet reviews',NULL FROM bot_delegations`,
  `SELECT 'bot','characters','campaign-bot',${ms("b.checked_at")},a.character_id,b.activity_id,${pc},
 CASE b.result WHEN 'clear' THEN 'Routine change cleared' ELSE 'Change flagged for DM review' END,
 a.area||' · revision '||a.revision,
 CASE b.reason WHEN 'correction' THEN 'Open correction' WHEN 'rule' THEN 'Book-rule exception'
 WHEN 'training' THEN 'Training request' WHEN 'bot' THEN 'Referred by Campaign Bot' ELSE 'Passed app rules' END
 FROM sheet_bot_checks b JOIN sheet_activity a ON a.id=b.activity_id JOIN characters c ON c.id=a.character_id`,
  `SELECT 'log','log',e.actor_id,e.saved_ms,e.id,e.revision,e.title,
 CASE WHEN e.command_id IS NULL THEN 'Log draft created automatically' WHEN e.state='approved' THEN 'Log entry approved'
 WHEN e.state='dismissed' THEN 'Log entry set aside' ELSE 'Log draft saved' END,
 e.day||CASE WHEN e.world_day='' THEN '' ELSE ' · '||e.world_day END,NULL FROM campaign_entries e`,
  `SELECT 'game','campaign',r.actor_id,${ms("r.created_at")},r.mutation_id,1,${pc},r.action,'',NULL
 FROM command_receipts r JOIN characters c ON c.id=r.character_id JOIN players p ON p.id=r.actor_id AND p.role='dm'
 WHERE r.action GLOB 'territory.*' OR r.action GLOB 'scouting.*' OR r.action GLOB 'retainer.*' OR r.action GLOB 'custom.*'`,
  `SELECT 'announcement','campaign',m.author_id,m.sent_ms,m.thread_id,m.id,'Campaign','Announcement recorded',
 CASE WHEN m.release_ms IS NULL THEN 'Immediate' ELSE 'Scheduled' END,NULL
 FROM mail_messages m JOIN mail_threads t ON t.id=m.thread_id AND t.kind='announcement'
 JOIN players p ON p.id=m.author_id AND p.role='dm' WHERE m.reply_to IS NULL AND m.notice_for IS NULL`,
  `SELECT * FROM (
 SELECT 'movement','travel',m.actor_id,m.saved_ms,m.character_id,m.version,${pc},
 CASE m.operation WHEN 'depart' THEN 'Journey started' WHEN 'arrive' THEN 'Journey arrived' ELSE 'Location corrected' END,
 h.code||coalesce(' · '||s.name,' · '||m.cell_key,''),NULL
 FROM geo_movements m JOIN characters c ON c.id=m.character_id JOIN geo_hexes h ON h.id=m.hex_id
 LEFT JOIN geo_sites s ON s.hex_id=h.id AND s.id=m.site_id
 WHERE m.operation<>'place' OR NOT EXISTS(SELECT 1 FROM geo_tabletop a WHERE a.character_id=m.character_id AND a.visit=m.version AND a.saved_ms=m.saved_ms AND a.actor_id=m.actor_id)
 UNION ALL
 SELECT 'tabletop','travel',t.actor_id,t.saved_ms,t.character_id||'/'||t.visit,t.revision,${pc},'Tabletop placement',
 h.code||coalesce(' · '||s.name,' · '||m.cell_key,'')||' · available '||t.release_label,NULL
 FROM geo_tabletop t JOIN characters c ON c.id=t.character_id JOIN geo_movements m ON m.character_id=t.character_id AND m.version=t.visit
 JOIN geo_hexes h ON h.id=m.hex_id LEFT JOIN geo_sites s ON s.hex_id=h.id AND s.id=m.site_id
 UNION ALL
 SELECT 'redirect','travel',e.actor_id,e.saved_ms,e.character_id||'/'||e.departure,e.revision,${pc},CASE e.previous_ms WHEN 0 THEN 'Journey resumed by DM' ELSE 'Journey edited' END,
 json_extract(e.previous_plan,'$.label')||' · '||CASE e.previous_ms WHEN 0 THEN 'Paused' ELSE datetime(e.previous_ms/1000,'unixepoch')||' UTC' END||' → '||
 json_extract(e.plan,'$.label')||' · '||datetime(e.arrival_ms/1000,'unixepoch')||' UTC'||char(10)||
 (SELECT group_concat(value,' → ') FROM json_each(e.plan,'$.path')),NULL
 FROM geo_travel_edits e JOIN characters c ON c.id=e.character_id)`,
];
// D1 bounds the number of SELECTs in a compound query. Each group uses
// the same narrow columns and keeps the filter and keyset cursor on the server.
function combineHistory(queries: string[]): string {
  if (queries.length <= 4) return queries.join(" UNION ALL ");
  const groups = [];
  for (let i = 0; i < queries.length; i += 4)
    groups.push(
      "SELECT * FROM (" + combineHistory(queries.slice(i, i + 4)) + ")",
    );
  return combineHistory(groups);
}
const timeline = `WITH raw AS (${combineHistory(sources)}), items AS (
 SELECT r.*,CASE WHEN r.source='bot-map' THEN 'AI Assistant' WHEN r.source='bot' OR r.source GLOB 'bot-*' THEN 'Campaign Bot' ELSE coalesce(nullif(json_extract(p.data,'$.displayName'),''),r.actor_id) END actor,
 json_array(r.source,r.actor_id,r.ref,r.revision) item_key FROM raw r LEFT JOIN players p ON p.id=r.actor_id
)
SELECT * FROM items WHERE (?1='' OR area=?1) AND (at,item_key)<(?2,?3)
 AND (?4='' OR instr(lower(title||char(10)||target||char(10)||actor||char(10)||coalesce(detail,'')||char(10)||coalesce(reason,'')||char(10)||ref),lower(?4)))
 ORDER BY at DESC,item_key DESC LIMIT ?5`;

async function sheetChanges(db: D1Database, rows: Row[]) {
  const targets = rows.filter(
    (r) => r.source === "sheet" && r.title === "Character sheet changed",
  );
  if (!targets.length) return;
  const { results } = await db
    .prepare(
      `SELECT e.character_id,e.revision,e.name,e.fields,e.rule_exceptions,
 (SELECT group_concat(label||' '||coalesce(level,'?'),' / ') FROM
 (SELECT * FROM character_classes c WHERE c.character_id=e.character_id AND c.revision=e.revision ORDER BY slot)) careers
 FROM json_each(?) q JOIN character_sheets e ON e.character_id=json_extract(q.value,'$[0]')
 AND e.revision IN(json_extract(q.value,'$[1]'),json_extract(q.value,'$[1]')-1)`,
    )
    .bind(JSON.stringify(targets.map((r) => [r.ref, r.revision])))
    .all<Row>();
  for (const r of targets) {
    const find = (revision: number) =>
      results.find((s) => s.character_id === r.ref && s.revision === revision);
    const old = find(r.revision - 1),
      next = find(r.revision);
    if (!old || !next) continue;
    const lines: string[] = [];
    const diff = (label: string, a: unknown, b: unknown) => {
      if (a !== b)
        lines.push(label + " · " + (a ?? "Unset") + " → " + (b ?? "Unset"));
    };
    diff("Name", old.name, next.name);
    diff("Classes", old.careers, next.careers);
    const before = JSON.parse(old.fields),
      after = JSON.parse(next.fields);
    for (const [key, name] of Object.entries(fieldNames)) {
      const a = before[key],
        b = after[key];
      if (a === b) continue;
      if (String(a).length > 120 || String(b).length > 120)
        lines.push(name + " updated");
      else diff(name, a, b);
    }
    if (old.rule_exceptions !== next.rule_exceptions)
      lines.push("Rule exceptions updated");
    r.detail = lines.join("\n");
  }
}
export async function administrativeHistory(
  db: D1Database,
  area: HistoryArea | undefined,
  search: string,
  after?: LogCursor,
) {
  const { results } = await db
    .prepare(timeline)
    .bind(
      area ?? "",
      after?.at ?? Number.MAX_SAFE_INTEGER,
      after?.key ?? "",
      search,
      logLimit + 1,
    )
    .all<Row>();
  const rows = results.slice(0, logLimit);
  await sheetChanges(db, rows);
  return {
    more: results.length > logLimit,
    items: rows.map((r): HistoryItem => ({
      kind: "history",
      key: r.item_key,
      at: r.at,
      actor: r.actor,
      actorId: r.actor_id,
      title: r.title,
      target: r.target || r.ref,
      area: r.area,
      detail: r.detail ?? "",
      ...(r.reason ? { reason: r.reason } : {}),
      reference: r.ref + " · " + r.revision,
    })),
  };
}
