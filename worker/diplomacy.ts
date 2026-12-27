import { freeUnits } from "./localScouting";
import {
  endings,
  mandates,
  type Faction,
  type Mission,
  type Terms,
  type Entry,
  type Registry,
  type Named,
  type Source,
} from "../shared/diplomacy";
import { campaignZone, worldMoment } from "../shared/worldClock";
import {
  travelProgress,
  travelTime,
  marchingStart,
} from "../shared/travelTime";
import { regionTerrain } from "../shared/travelMap";
import { die, nextWatch, risk } from "./travelWatch";
import { validDay } from "../shared/obligations";
import { nearSettlement, traceWalk, regionalWalk } from "../shared/walkPlanner";
import { ApiError } from "./errors";
import { formatDate, type Row } from "./ruleContext";
import type { CampaignReader, SessionAccess } from "./permissions";
import { readWorldCalendar } from "./worldCalendar";
import { publicAtlas } from "./geography";
import { requirePresence } from "./presence";
import { visitorDoors } from "./settlement";
import { characterCommand } from "./characterCommand";
import { contacts } from "./npcDirectory";

const invalid = (msg = "Check the names, dates and selections.") =>
  new ApiError(400, msg);
const denied = () =>
  new ApiError(403, "This diplomatic matter is unavailable.");
const changed = () =>
  new ApiError(409, "These details changed. Refresh diplomacy and try again.");
function clean(value: unknown, limit = 120, required = false) {
  if (
    typeof value !== "string" ||
    value.length > limit ||
    value.includes("\0") ||
    (required && !value.trim())
  )
    throw invalid();
  return value.trim();
}
function date(value: string, required = false) {
  if (!value && !required) return "";
  if (!validDay(value) || value < "1000-01-01")
    throw invalid("Enter a valid date.");
  return value;
}
const find = (items: Named[], id: string) => items.find((x) => x.id === id);
function refs(values: unknown, allowed: Named[]): string[] {
  if (
    !Array.isArray(values) ||
    values.length > 500 ||
    new Set(values).size !== values.length ||
    values.some((id) => !find(allowed, id))
  )
    throw invalid("Choose current, distinct entries from the list.");
  return values;
}
const expanded = <T>(row: Row): Entry<T> => ({
  ...JSON.parse(row.data),
  id: row.subject,
  version: row.version,
  updated: row.saved_ms,
});
const forPlayer = (q: string, dm: boolean) => (dm ? "" : q);

async function snapshot(access: CampaignReader, pc?: string) {
  const { db, player } = access,
    dm = player.role === "dm";
  if (!dm && !pc) throw denied();
  const who = dm ? [] : [pc!, player.id];
  const result = await db.batch<Row>([
    db.prepare(
      "SELECT coalesce(max(id),0) stamp FROM diplomacy_log WHERE kind<>'mission'",
    ),
    db
      .prepare(
        "SELECT * FROM diplomacy_current " +
          forPlayer(
            "WHERE kind<>'mission' OR (character_id=? AND player_id=?)",
            dm,
          ) +
          " ORDER BY id DESC",
      )
      .bind(...who),
    db
      .prepare(
        "SELECT o.character_id id,o.name FROM notice_owners o JOIN players p ON p.id=o.player_id WHERE p.role='player' " +
          forPlayer("AND o.character_id=? AND o.player_id=?", dm) +
          " ORDER BY o.name",
      )
      .bind(...who),
    db
      .prepare(
        `SELECT t.id,coalesce(json_extract(t.data,'$.name'),t.id) AS name FROM territories t JOIN notice_owners o USING(character_id)
 WHERE t.active=1 ${forPlayer("AND o.character_id=? AND o.player_id=?", dm)} ORDER BY name`,
      )
      .bind(...who),
    db.prepare(
      "SELECT h.code id,h.code||coalesce(' · '||l.caption,'') name FROM geo_hexes h LEFT JOIN geo_printed_labels l ON l.hex_id=h.id ORDER BY grid_col,half_row",
    ),
  ]);
  const [stamp, rows, characters, lands, places] = result.map((x) => x.results);
  if (!dm && !characters.length) throw denied();
  // A dispatch appends a mission. Recheck the membership and sharing rules at
  // commit and response time without mistaking that append for an access change.
  if (!dm)
    access.requireCurrent(
      "coalesce((SELECT max(id) FROM diplomacy_log WHERE kind<>'mission'),0)=?",
      stamp[0].stamp,
    );
  const all = rows
    .filter((r) => r.kind === "faction")
    .map((r) => expanded<Faction>(r));
  const memberIds = all
    .filter((f) => f.members.some((m) => m.pc === pc))
    .map((f) => f.id);
  const factions = all.filter(
    (f) => dm || !f.secret || memberIds.includes(f.id),
  );
  const terms = rows
    .filter((r) => r.kind === "terms")
    .map((r) => expanded<Terms>(r))
    .filter(
      (t) =>
        dm ||
        t.readers.includes(pc!) ||
        t.groups.some((id) => memberIds.includes(id)),
    );
  const missions = rows
    .filter((r) => r.kind === "mission")
    .map((r) => expanded<Mission>(r));
  const now = Date.now();
  const registry: Registry = {
    today: formatDate(new Date(now), campaignZone, "yyyy-MM-dd"),
    now,
    characters: characters as Named[],
    lands: lands as Named[],
    places: places as Named[],
    npcs: [],
    factions,
    terms,
    missions,
    envoys: [],
    present: [],
    capacities: [],
    changes: [],
  };
  return registry;
}

export async function diplomaticDesk(access: CampaignReader) {
  if (access.player.role !== "dm") throw denied();
  const book = await snapshot(access);
  const [npcs, history] = await access.db.batch<Row>([
    access.db
      .prepare(
        "SELECT id,name||CASE WHEN title='' THEN '' ELSE ' · '||title END AS name FROM mail_npcs WHERE dm_id=? AND active=1 AND id NOT GLOB 'mask-*' ORDER BY name",
      )
      .bind(access.player.id),
    access.db.prepare(
      `SELECT subject,version,saved_ms at,coalesce(json_extract(data,'$.title'),json_extract(data,'$.name'),json_extract(data,'$.recipient'))||' · '||coalesce(json_extract(data,'$.status'),json_extract(data,'$.result'),kind) label FROM diplomacy_log ORDER BY id DESC LIMIT 200`,
    ),
  ]);
  book.npcs = npcs.results as Named[];
  book.changes = history.results as Registry["changes"];
  return book;
}

async function personal(access: SessionAccess) {
  if (access.player.role !== "player") throw denied();
  const pc = access.target.id,
    { db } = access;
  const book = await snapshot(access, pc);
  const known = await contacts(access, pc);
  book.npcs = known.contacts
    .filter((c) => c.mode === "contact")
    .map((c) => ({
      id: c.npcId,
      name: c.name + (c.title ? " · " + c.title : ""),
    }));
  const pos = await db
    .prepare(
      "SELECT p.*,h.code,l.site_id printed FROM geo_presence p JOIN geo_hexes h ON h.id=p.hex_id LEFT JOIN geo_printed_labels l ON l.hex_id=p.hex_id WHERE character_id=?",
    )
    .bind(pc)
    .first<Row>();
  if (pos) {
    const doors = await visitorDoors(access, pos.hex_id, pos.version);
    if ((pos.site_id && pos.site_id === pos.printed) || doors.length)
      book.present = [pos.code];
  }
  const people = await db
    .prepare(
      `SELECT r.id,json_extract(r.data,'$.name') name,json_extract(r.data,'$.role') role,json_extract(r.data,'$.type') kind,
 (SELECT json_array(h.code,coalesce(json_extract(t.data,'$.name'),h.code)) FROM territories t JOIN geo_territories l ON l.territory_id=t.id JOIN geo_hexes h ON h.id=l.hex_id
 JOIN geo_land_settings s ON s.id=(SELECT max(id) FROM geo_land_settings WHERE character_id=?1 AND force_id=json_array('upkeep',t.id,l.hex_id))
 JOIN json_each(s.data,'$.expenses') item WHERE t.character_id=?1 AND t.active=1 AND json_extract(item.value,'$.retainerId')=r.id
 AND EXISTS(SELECT 1 FROM geo_holding_control WHERE territory_id=t.id) LIMIT 1) station,
 EXISTS(SELECT 1 FROM diplomacy_away m WHERE m.retainer=r.id AND m.character_id=?1) sent,
 EXISTS(SELECT 1 FROM records a WHERE a.kind='custom' AND a.character_id=?1 AND json_extract(a.data,'$.officerRetainerId')=r.id AND json_extract(a.data,'$.status') IN ('active','scheduled')) duty
 FROM records r WHERE r.kind='retainer' AND r.character_id=?1 AND json_extract(r.data,'$.type') IN ('individual','force') AND coalesce(json_extract(r.data,'$.active'),1)=1 ORDER BY name`,
    )
    .bind(pc)
    .all<Row>();
  const staff: Row[] = people.results.map((p) => {
    const [station, home] = p.station ? JSON.parse(p.station) : [];
    return { ...p, station, home };
  });
  if (
    access.action === "diplomacy.mine" &&
    staff.some((p) => p.kind === "force")
  ) {
    const free = await freeUnits(db, pc, false, Date.now(), 1);
    book.forces = staff
      .filter((p) => p.kind === "force")
      .map((p) => ({
        id: p.id,
        home: p.home,
        free: free
          .filter((g) => g.retainerId === p.id)
          .reduce((n, g) => n + g.men, 0),
      }));
  }
  book.envoys = staff
    .filter((p) => p.kind === "individual")
    .map((p) => ({
      role: p.role || "",
      home: p.home,
      id: p.id,
      name: p.name,
      origin: p.station || pos?.code || "",
      busy: p.sent
        ? "On a diplomatic mission"
        : p.duty
          ? "On duty"
          : !p.station && !pos
            ? "No departure point"
            : "",
    }));
  book.capacities = [
    { id: "self", name: book.characters[0].name },
    ...book.lands.map((t) => ({
      id: "land:" + t.id,
      name: "Lord of " + t.name,
    })),
  ];
  for (const f of book.factions) {
    f.members = f.members.filter((m) => m.pc === pc);
    if (f.members.some((m) => m.represent))
      book.capacities.push({
        id: "faction:" + f.id,
        name: "Representative of " + f.name,
      });
    f.notes = "";
    f.lands = f.lands.filter((l) => find(book.lands, l));
    if (!find(book.npcs, f.office)) f.office = "";
  }
  for (const t of book.terms) {
    t.notes = "";
    t.readers = [];
    t.groups = [];
    t.pcs = t.pcs.filter((p) => p === pc);
    t.factions = t.factions.filter((f) => find(book.factions, f));
    t.lands = t.lands.filter((l) => find(book.lands, l));
    t.npcs = t.npcs.filter((n) => find(book.npcs, n));
    delete t.source;
  }
  for (const m of book.missions) {
    delete m.checks;
    if (m.back !== undefined && m.back > book.now) {
      delete m.result;
      delete m.report;
    }
  }
  return { book, pos };
}

async function route(
  db: D1Database,
  origin: string,
  destination: string,
  roll = false,
) {
  const { hexes } = await publicAtlas(db);
  const { calendar, asOf } = await readWorldCalendar(db);
  const checks: string[] = [];
  if (origin === destination)
    return { origin, destination, miles: 0, arrival: asOf, checks };
  const near = (key: string) =>
    nearSettlement(
      hexes.find((h) => h.code === key)!,
      hexes,
    );
  const trace = traceWalk(
    regionalWalk(hexes, 12),
    [origin, destination],
    calendar,
    asOf,
    near,
  );
  if (!trace) throw invalid("No regional walking route is available.");
  const { walk, legs } = trace;
  if (roll) {
    const { departure } = marchingStart(calendar, asOf);
    const inns = walk.stays.flatMap((s) =>
      Array.from(
        { length: s.count },
        () => s.lodging === "inn" || (s.lodging === "possible" && die(10) <= 8),
      ),
    );
    const plan = {
      ...walk,
      legs,
      inns,
      near: walk.path.map(near),
      destination: { hexId: "damocles/" + destination },
      label: destination,
      surroundings: walk.path.map((code) => {
        const h = hexes.find((h) => h.code === code)!;
        return { terrain: regionTerrain(h) ?? "Plain", settled: !!h.siteId };
      }),
    };
    let night = -1;
    for (
      let at = nextWatch(calendar, departure, walk.arrival);
      at !== null;
      at = nextWatch(calendar, at, walk.arrival)
    ) {
      const hour = worldMoment(calendar, at).hour;
      if (hour === 18) night++;
      const { covered } = travelProgress(
        legs,
        travelTime(calendar, departure, at),
      );
      const watch = risk(plan, covered, hour, 1, !!inns[night]);
      if (watch && die(watch.odds) === 1)
        checks.push(
          watch.place +
            " · " +
            formatDate(new Date(at), campaignZone, "yyyy-MM-dd") +
            " · " +
            hour +
            "h",
        );
    }
  }
  return {
    origin,
    destination,
    miles: walk.miles,
    arrival: walk.arrival,
    checks,
  };
}
async function prepare(access: SessionAccess, input: Row, send: boolean) {
  const { book, pos } = await personal(access);
  const req = input.request;
  if (!req || typeof req !== "object") throw invalid();
  const f = book.factions.find((x) => x.id === req.faction);
  const capacity = find(book.capacities, req.capacity);
  if (!f || !capacity || !f.hex) throw denied();
  const body = clean(req.body, 1800, true);
  const common = {
    body,
    capacity: capacity.id,
    faction: f.id,
    name: book.characters[0].name,
    character: access.target.id,
    recipient: f.name,
    place: [f.headquarters, f.hex].filter(Boolean).join(" · "),
    as: capacity.name,
  };
  if (capacity.id.startsWith("land:"))
    access.requireCurrent(
      "EXISTS(SELECT 1 FROM territories WHERE id=? AND character_id=? AND active=1)",
      capacity.id.slice(5),
      access.target.id,
    );
  let mission: Mission;
  if (req.retainer) {
    const person = book.envoys.find((p) => p.id === req.retainer);
    if (!person || person.busy || !mandates.includes(req.authority))
      throw invalid("Choose an available retainer and authority.");
    if (pos) await requirePresence(access, pos.hex_id);
    mission = {
      ...common,
      ...(await route(access.db, person.origin, f.hex, send)),
      departed: book.now,
      retainer: person.id,
      authority: req.authority,
      instructions: clean(req.instructions ?? "", 2000),
      name: person.name,
    };
  } else {
    if (!pos || pos.code !== f.hex || !book.present.includes(f.hex))
      throw invalid(
        "Visit the settlement before requesting a personal audience.",
      );
    await requirePresence(access, pos.hex_id);
    mission = {
      ...common,
      origin: f.hex,
      destination: f.hex,
      miles: 0,
      arrival: book.now,
    };
  }
  if (
    send &&
    (mission.origin !== input.origin ||
      mission.destination !== input.destination)
  )
    throw changed();
  return mission;
}

async function sourceFor(access: SessionAccess, ref: Row): Promise<Source> {
  const thread = clean(ref?.thread, 128, true);
  if (ref.kind === "letter") {
    if (!Number.isSafeInteger(ref.messageId)) throw invalid();
    const sql =
      "EXISTS(SELECT 1 FROM mail_active_members a JOIN mail_messages m USING(thread_id) JOIN mail_threads t ON t.id=m.thread_id WHERE a.player_id=? AND a.thread_id=? AND m.id=? AND t.kind='letter' AND (m.author_id=a.player_id OR EXISTS(SELECT 1 FROM mail_deliveries d WHERE d.message_id=m.id AND d.player_id=a.player_id AND d.delivered_ms IS NOT NULL)))";
    const args = [access.player.id, thread, ref.messageId];
    if (
      !(await access.db
        .prepare("SELECT 1 WHERE " + sql)
        .bind(...args)
        .first())
    )
      throw denied();
    access.requireCurrent(sql, ...args);
    return { kind: "letter", thread, messageId: ref.messageId };
  }
  const pc = clean(ref.characterId, 120, true);
  const query =
    ref.kind === "encounter"
      ? "SELECT 1 FROM travel_party WHERE encounter=?1 AND character_id=?2"
      : ref.kind === "chat"
        ? `SELECT 1 FROM geo_dialogue_latest WHERE thread=?1 AND character_id=?2
 UNION ALL SELECT 1 FROM order_chat_latest WHERE thread=?1 AND character_id=?2
 UNION ALL SELECT 1 FROM diplomacy_latest WHERE thread=?1 AND character_id=?2`
        : "";
  if (!query || !(await access.db.prepare(query).bind(thread, pc).first()))
    throw denied();
  return { kind: ref.kind, thread, characterId: pc };
}
async function normalize(
  access: SessionAccess,
  book: Registry,
  kind: string,
  v: Row,
) {
  if (!v || typeof v !== "object") throw invalid();
  const lands = refs(v.lands, book.lands),
    notes = clean(v.notes, 3000);
  if (kind === "faction") {
    if (!Array.isArray(v.members) || v.members.some((m: Row) => !m))
      throw invalid();
    refs(
      v.members.map((m: Row) => m.pc),
      book.characters,
    );
    if (
      (v.hex && !find(book.places, v.hex)) ||
      (v.office && !find(book.npcs, v.office))
    )
      throw invalid();
    return {
      name: clean(v.name, 120, true),
      description: clean(v.description, 2000),
      headquarters: clean(v.headquarters),
      leader: clean(v.leader),
      hex: v.hex || "",
      office: v.office || "",
      secret: v.secret !== false,
      members: v.members.map((m: Row) => ({
        pc: m.pc,
        rank: clean(m.rank),
        represent: m.represent === true,
      })),
      lands,
      notes,
    } satisfies Faction;
  }
  if (kind !== "terms" || !endings.includes(v.status)) throw invalid();
  const start = date(v.start, true),
    expires = date(v.expires);
  if (expires && expires < start)
    throw invalid("The agreement cannot expire before it starts.");
  return {
    title: clean(v.title, 160, true),
    parties: clean(v.parties, 500, true),
    body: clean(v.body, 8000, true),
    start,
    expires,
    status: v.status,
    remind: v.remind === true,
    pcs: refs(v.pcs, book.characters),
    factions: refs(v.factions, book.factions),
    npcs: refs(v.npcs, book.npcs),
    lands,
    notes,
    readers: refs(v.readers, book.characters),
    groups: refs(v.groups, book.factions),
    ...(v.source ? { source: await sourceFor(access, v.source) } : {}),
  } satisfies Terms;
}
function write(
  db: D1Database,
  id: string,
  version: number,
  kind: string,
  actor: string,
  value: unknown,
  pc?: string,
  owner?: string,
) {
  return db
    .prepare(
      "INSERT INTO diplomacy_log(subject,version,kind,actor,character_id,player_id,data) VALUES(?,?,?,?,?,?,?)",
    )
    .bind(
      id,
      version,
      kind,
      actor,
      pc ?? null,
      owner ?? null,
      JSON.stringify(value),
    );
}
async function editMission(access: SessionAccess, row: Row, edit: Row) {
  const { db, player } = access;
  const m: Mission = JSON.parse(row.data);
  const { op } = edit;
  if (
    !["grant", "finish", "decline", "release"].includes(op) ||
    m.back !== undefined ||
    (op !== "release" && m.arrival > Date.now()) ||
    ((op === "grant" || op === "decline") && m.opened)
  )
    throw changed();
  access.requireCurrent(
    "EXISTS(SELECT 1 FROM notice_owners WHERE character_id=? AND player_id=?)",
    row.character_id,
    row.player_id,
  );
  const message = clean(edit.message, 2000, true);
  const extra: D1PreparedStatement[] = [];
  if (op === "grant") {
    m.opened = true;
    const thread = "audience:" + row.subject;
    const line = (
      revision: number,
      actor: string,
      kind: string,
      body: string,
    ) =>
      db
        .prepare(
          `INSERT INTO diplomacy_lines(thread,revision,opening,player_id,actor_id,kind,body,zone) VALUES(?,?,?,?,?,?,?,?)`,
        )
        .bind(
          thread,
          revision,
          row.id,
          row.player_id,
          actor,
          kind,
          body,
          campaignZone,
        );
    extra.push(
      line(1, row.player_id, "request", m.body),
      line(2, player.id, "reply", message),
    );
  } else {
    m.result = op;
    m.report = message;
    if (m.retainer && op !== "release") {
      const leg = await route(db, m.destination, m.origin, true);
      m.back = leg.arrival;
      m.checks = [
        ...(m.checks || []),
        ...leg.checks.map((s) => "Return · " + s),
      ];
    } else m.back = Date.now();
  }
  return [
    write(
      db,
      row.subject,
      row.version + 1,
      "mission",
      player.id,
      m,
      row.character_id,
      row.player_id,
    ),
    ...extra,
  ];
}

export async function diplomacyAction(access: SessionAccess, input: Row) {
  const { db, player, action } = access;
  if (action === "diplomacy.desk")
    return { ok: true, ...(await diplomaticDesk(access)) };
  if (action === "diplomacy.mine")
    return { ok: true, ...(await personal(access)).book };
  if (action === "diplomacy.quote") {
    const { origin, destination, miles, arrival } = await prepare(
      access,
      input,
      false,
    );
    return { ok: true, origin, destination, miles, arrival };
  }
  if (action === "diplomacy.send") {
    if (player.role !== "player") throw denied();
    return characterCommand(
      access,
      input,
      async () => {
        const value = await prepare(access, input, true);
        const id = crypto.randomUUID();
        return {
          result: { id },
          statements: [
            write(
              db,
              id,
              1,
              "mission",
              player.id,
              value,
              access.target.id,
              player.id,
            ),
          ],
        };
      },
      "That envoy is already assigned. Refresh the roster.",
    );
  }
  if (action !== "diplomacy.save" || player.role !== "dm") throw denied();
  const { expectedVersion: version, id, edit } = input;
  if (
    typeof id !== "string" ||
    !/^[a-zA-Z0-9_-]{1,80}$/.test(id) ||
    !Number.isSafeInteger(version) ||
    version < 0 ||
    !edit
  )
    throw invalid();
  const prev = await db
    .prepare("SELECT * FROM diplomacy_current WHERE subject=?")
    .bind(id)
    .first<Row>();
  if ((prev?.version ?? 0) !== version || (prev && prev.kind !== edit.kind))
    throw changed();
  const statements: D1PreparedStatement[] = [];
  if (edit.kind === "mission") {
    if (!prev) throw invalid();
    statements.push(...(await editMission(access, prev, edit)));
  } else {
    const book = await diplomaticDesk(access);
    const value = await normalize(access, book, edit.kind, edit.value);
    statements.push(write(db, id, version + 1, edit.kind, player.id, value));
  }
  try {
    await access.batch(statements);
  } catch (err) {
    if (/constraint|diplomacy changed/i.test(String(err))) throw changed();
    throw err;
  }
  return { ok: true, id };
}
