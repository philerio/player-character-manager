import {
  historyAreas,
  logLimit,
  logSections,
  logStates,
  subjectKinds,
  type LogPerson,
  type SubjectKind,
  type Subject,
} from "../shared/chronicle";
import { validDay } from "../shared/obligations";
import { canonicalJSON } from "../shared/records.mjs";
import { ApiError } from "./errors";
import { digest, type SessionAccess, type CampaignReader } from "./permissions";
import type { Row } from "./ruleContext";
import { campaignTimeline } from "./campaignTimeline";
import { administrativeHistory } from "./history";

const invalid = () => new ApiError(400, "Check the record, date, or search.");
const changed = () =>
  new ApiError(
    409,
    "This record has changed. Reopen it before saving another revision.",
  );
const value = (s: unknown, max = 240): s is string =>
  typeof s === "string" && s.length <= max && !s.includes("\0");
const key = (s: unknown, max = 240): s is string =>
  value(s, max) && !!s.trim() && s === s.trim();

const subjects: Record<SubjectKind, string> = {
  character: `SELECT o.character_id id,o.name FROM notice_owners o JOIN players p ON p.id=o.player_id AND p.role='player'`,
  territory: `SELECT t.id,coalesce(nullif(json_extract(t.data,'$.name'),''),'Territory')||' · '||o.name name
 FROM territories t JOIN notice_owners o ON t.character_id=o.character_id WHERE t.active=1`,
  npc: "SELECT id,name||CASE WHEN title='' THEN '' ELSE ' · '||title END name FROM mail_npcs WHERE active=1 AND dm_id=?",
  event: `SELECT id,title||' · '||day name FROM current_campaign_entries
 UNION ALL SELECT 'ruling-'||id,title||' · Unpublished' FROM ruling_current
 WHERE dm_id=? AND published=0 AND id NOT GLOB 'participant-*'`,
};
function targetQuery(kind: SubjectKind, dm: string) {
  if (!subjectKinds.includes(kind)) throw invalid();
  return {
    sql: subjects[kind],
    args: kind === "npc" || kind === "event" ? [dm] : [],
  };
}
async function targets({ db, player }: SessionAccess, input: Row) {
  const { kind, search, after } = input;
  if (!key(search, 100) || (after !== undefined && !key(after)))
    throw invalid();
  const { sql, args } = targetQuery(kind, player.id);
  const { results } = await db
    .prepare(
      `SELECT id,name FROM (${sql}) WHERE id>? AND (instr(lower(name),lower(?)) OR id=?) ORDER BY id LIMIT 9`,
    )
    .bind(...args, after ?? "", search, search)
    .all<Row>();
  return {
    ok: true,
    items: results.slice(0, 8).map(({ id, name }) => ({ kind, id, name })),
    more: results.length > 8,
  };
}

async function save(access: SessionAccess, input: Row) {
  const { player, db } = access;
  const { id, commandId, kind, title, body, expectedRevision } = input;
  const note = kind === "note";
  if (
    (!note && kind !== "entry") ||
    !key(id) ||
    !key(commandId, 120) ||
    !value(title) ||
    !title.trim() ||
    !value(body, 12000) ||
    !Number.isSafeInteger(expectedRevision) ||
    expectedRevision < 0 ||
    expectedRevision >= Number.MAX_SAFE_INTEGER ||
    !(
      note
        ? /^note-[a-zA-Z0-9-]{1,120}$/
        : /^(entry|ruling)-[a-zA-Z0-9-]{1,180}$/
    ).test(id)
  )
    throw invalid();
  const revision = expectedRevision + 1;
  const hash = await digest(
    canonicalJSON(
      Object.fromEntries(
        Object.entries(input).filter(
          ([k]) => !["sessionToken", "action"].includes(k),
        ),
      ),
    ),
  );
  const receipt = { ok: true, id, revision };
  const table = note ? "dm_notes" : "campaign_entries";
  async function replay() {
    const r = await db
      .prepare(
        "SELECT request_hash FROM " +
          table +
          " WHERE actor_id=? AND command_id=?",
      )
      .bind(player.id, commandId)
      .first<Row>();
    if (!r) return;
    if (r.request_hash !== hash) throw changed();
    return receipt;
  }
  const done = await replay();
  if (done) return done;
  const previous = await db
    .prepare(
      "SELECT * FROM " +
        table +
        " WHERE id=?" +
        (note ? " AND actor_id=?" : "") +
        " ORDER BY revision DESC LIMIT 1",
    )
    .bind(id, ...(note ? [player.id] : []))
    .first<Row>();
  if ((previous?.revision ?? 0) !== expectedRevision) throw changed();
  const now = Date.now();
  let statement: D1PreparedStatement;
  if (note) {
    const { subject, archived } = input;
    if (
      typeof archived !== "boolean" ||
      (!previous && archived) ||
      !body.trim() ||
      input.people !== undefined ||
      input.state !== undefined
    )
      throw invalid();
    let link: Subject | undefined;
    if (subject !== undefined) {
      if (!subject || !key(subject.id) || !key(subject.name, 600))
        throw invalid();
      const { sql, args } = targetQuery(subject.kind, player.id);
      if (
        previous &&
        previous.target_kind === subject.kind &&
        previous.target_id === subject.id &&
        previous.target_name === subject.name
      ) {
        // An archived or renamed subject remains readable under the original identity.
        link = { kind: subject.kind, id: subject.id, name: subject.name };
      } else {
        const check = `EXISTS(SELECT 1 FROM (${sql}) WHERE id=? AND name=?)`;
        const params = [...args, subject.id, subject.name];
        if (
          !(await db
            .prepare("SELECT 1 WHERE " + check)
            .bind(...params)
            .first())
        )
          throw changed();
        access.requireCurrent(check, ...params);
        link = { kind: subject.kind, id: subject.id, name: subject.name };
      }
    }
    statement = db
      .prepare(
        "INSERT INTO dm_notes(actor_id,id,revision,command_id,request_hash,saved_ms,title,body,target_kind,target_id,target_name,archived) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
      )
      .bind(
        player.id,
        id,
        revision,
        commandId,
        hash,
        now,
        title.trim(),
        body.trim(),
        link?.kind ?? null,
        link?.id ?? null,
        link?.name ?? null,
        Number(archived),
      );
  } else {
    const { day, worldDay, state, people } = input;
    if (
      !validDay(day) ||
      !value(worldDay, 120) ||
      !logStates.includes(state) ||
      !Array.isArray(people) ||
      input.subject !== undefined ||
      input.archived !== undefined ||
      (!previous && (id.startsWith("ruling-") || state === "dismissed"))
    )
      throw invalid();
    const original: LogPerson[] = previous ? JSON.parse(previous.people) : [];
    if (original.length !== people.length) throw invalid();
    const individuals = original.map((pc, i) => {
      const p = people[i];
      if (!p || p.id !== pc.id || p.name !== pc.name || !value(p.outcome, 4000))
        throw invalid();
      return { ...pc, outcome: p.outcome.trim() };
    });
    if (
      state === "approved" &&
      !body.trim() &&
      !individuals.some((p) => p.outcome)
    )
      throw new ApiError(
        400,
        "Write a summary or character outcome before approving.",
      );
    statement = db
      .prepare(
        "INSERT INTO campaign_entries(id,revision,source_id,actor_id,saved_ms,command_id,request_hash,state,day,world_day,title,body,people) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
      )
      .bind(
        id,
        revision,
        previous?.source_id ?? null,
        player.id,
        now,
        commandId,
        hash,
        state,
        day,
        worldDay.trim(),
        title.trim(),
        body.trim(),
        JSON.stringify(individuals),
      );
  }
  try {
    await access.run(statement);
  } catch (e) {
    const saved = await replay();
    if (saved) return saved;
    if (/constraint/i.test(String(e))) throw changed();
    throw e;
  }
  return receipt;
}

export async function readChronicle(
  access: CampaignReader,
  input: Row,
  interactive = false,
) {
  const { db, player } = access;
  if (player.role !== "dm") throw new ApiError(403, "DM only.");
  const {
    section,
    area,
    versions,
    archived,
    subject,
    search = "",
    after,
  } = input;
  const note = section === "notes",
    history = section === "history";
  if (
    !logSections.includes(section) ||
    (input.includeResolved !== undefined &&
      (section !== "log" || typeof input.includeResolved !== "boolean")) ||
    !value(search, 120) ||
    (versions !== undefined && (history || !key(versions))) ||
    (area !== undefined && (!history || !historyAreas.includes(area))) ||
    (archived !== undefined && (!note || typeof archived !== "boolean")) ||
    (subject !== undefined &&
      (!note ||
        !subject ||
        !subjectKinds.includes(subject.kind) ||
        !key(subject.id))) ||
    (after !== undefined &&
      (!Number.isSafeInteger(after?.at) || !key(after?.key, 600)))
  )
    throw invalid();
  const { n } = (await db
    .prepare(
      "SELECT count(*) n FROM current_campaign_entries WHERE state='draft'",
    )
    .first<{ n: number }>()) ?? { n: 0 };
  if (interactive && section === "log" && input.includeResolved && !versions)
    return {
      ok: true,
      ...(await campaignTimeline(db, player.id, search.trim(), after, n)),
    };
  if (history)
    return {
      ok: true,
      drafts: n,
      ...(await administrativeHistory(db, area, search.trim(), after)),
    };
  const table =
    (versions ? "" : "current_") + (note ? "dm_notes" : "campaign_entries");
  const at = versions
    ? "e.revision"
    : note
      ? "e.saved_ms"
      : "CAST(replace(e.day,'-','') AS INTEGER)";
  const filters: string[] = [],
    args: (string | number)[] = [];
  if (note) {
    filters.push("e.actor_id=?");
    args.push(player.id);
  }
  if (versions) {
    filters.push("e.id=?");
    args.push(versions);
  } else if (note) {
    filters.push("e.archived=?");
    args.push(Number(!!archived));
    if (subject) {
      filters.push("e.target_kind=? AND e.target_id=?");
      args.push(subject.kind, subject.id);
    }
  } else {
    // Include the DM’s original resolution without marking it approved for syndication.
    filters.push(
      input.includeResolved
        ? "(e.state=? OR (e.state='draft' AND e.source_id IS NOT NULL AND e.revision=1))"
        : "e.state=?",
    );
    args.push(
      section === "log"
        ? "approved"
        : section === "drafts"
          ? "draft"
          : "dismissed",
    );
  }
  if (search.trim()) {
    filters.push(
      "instr(lower(e.title||char(10)||e.body||char(10)||" +
        (note
          ? "coalesce(e.target_name,'')"
          : "e.world_day||char(10)||e.day||char(10)||e.people") +
        "||char(10)||actor),lower(?))",
    );
    args.push(search.trim());
  }
  if (after) {
    filters.push("(" + at + ",printf('%020d',e.seq))<(?,?)");
    args.push(after.at, after.key);
  }
  const { results } = await db
    .prepare(
      `SELECT e.*, ${at} at,printf('%020d',e.seq) item_key,
 coalesce(nullif(json_extract(p.data,'$.displayName'),''),p.id) actor FROM ${table} e JOIN players p ON p.id=e.actor_id
 WHERE ${filters.join(" AND ")} ORDER BY at DESC,e.seq DESC LIMIT ?`,
    )
    .bind(...args, logLimit + 1)
    .all<Row>();
  return {
    ok: true,
    drafts: n,
    more: results.length > logLimit,
    items: results.slice(0, logLimit).map((r) => {
      const common = {
        at: r.at,
        key: r.item_key,
        id: r.id,
        revision: r.revision,
        savedMs: r.saved_ms,
        title: r.title,
        body: r.body,
        actor: r.actor,
        actorId: r.actor_id,
      };
      return note
        ? {
            ...common,
            kind: "note",
            archived: !!r.archived,
            ...(r.target_kind
              ? {
                  subject: {
                    kind: r.target_kind,
                    id: r.target_id,
                    name: r.target_name,
                  },
                }
              : {}),
          }
        : {
            ...common,
            kind: "entry",
            state: r.state,
            day: r.day,
            worldDay: r.world_day,
            people: JSON.parse(r.people),
            ...(r.source_id ? { sourceId: r.source_id } : {}),
          };
    }),
  };
}
export async function chronicle(access: SessionAccess, input: Row) {
  if (access.player.role !== "dm") throw new ApiError(403, "DM only.");
  if (access.action === "chronicle.targets") return targets(access, input);
  if (access.action === "chronicle.save") return save(access, input);
  return readChronicle(access, input, true);
}
