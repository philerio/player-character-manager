import type { PartyBoard, PartySummary, Squad } from "../shared/party";
import { ApiError } from "./errors";
import { commandHash, readClock } from "./game";
import { freeUnits, selectUnits } from "./localScouting";
import { lookupLimit } from "./mailApi";
import type { SessionAccess } from "./permissions";
import type { Row } from "./ruleContext";

const changed = () =>
  new ApiError(
    409,
    "The party or assignment changed. Refresh World and check again.",
  );
const base = ` FROM notice_owners o
 LEFT JOIN geo_party_members m ON m.character_id=o.character_id
 LEFT JOIN geo_party_groups g ON g.id=m.party_id
 LEFT JOIN geo_party_squads s ON s.character_id=o.character_id`;
const stamp = "coalesce(g.id||':'||g.revision,'-')||':'||coalesce(s.token,'-')";
const check = `(SELECT ${stamp} ${base} WHERE o.character_id=?)=?`;
type State = {
  id: string | null;
  leader: string | null;
  name: string;
  stamp: string;
  data: string | null;
};
export async function partyState(db: D1Database, pc: string) {
  const row = await db
    .prepare(
      `SELECT g.id,g.leader,o.name,${stamp} stamp,s.data ${base} WHERE o.character_id=?`,
    )
    .bind(pc)
    .first<State>();
  if (!row) throw changed();
  return row;
}
export function pinParty(access: SessionAccess, state: State) {
  access.requireCurrent(check, access.target.id, state.stamp);
}
export function guard(db: D1Database, sql: string, ...args: unknown[]) {
  const key = crypto.randomUUID();
  return [
    db
      .prepare(
        "INSERT INTO transaction_guards(id,valid) VALUES(?,coalesce((" +
          sql +
          "),0))",
      )
      .bind(key, ...args),
    db.prepare("DELETE FROM transaction_guards WHERE id=?").bind(key),
  ];
}
export function squads(data: string | null): Squad[] {
  return data ? JSON.parse(data).allocations : [];
}
export function headcount(data: string | null) {
  return squads(data).reduce((sum, u) => sum + u.men, 0);
}
export async function partySummary(
  access: SessionAccess,
): Promise<PartySummary | undefined> {
  const {
    db,
    target: { id },
  } = access;
  const r = await db
    .prepare(
      `SELECT g.leader=l.character_id AND g.leader=o.character_id leading,l.name leader,${stamp} stamp,
 (SELECT count(*) FROM geo_party_members WHERE party_id=g.id) size,
 (SELECT count(*) FROM geo_party_invites WHERE character_id=o.character_id) invitations,
 (SELECT coalesce(sum(json_extract(value,'$.men')),0) FROM json_each(s.data,'$.allocations')) soldiers
 ${base} LEFT JOIN notice_owners l ON l.character_id=g.leader WHERE o.character_id=?`,
    )
    .bind(id)
    .first<PartySummary>();
  if (!r || !(r.invitations || r.size || r.soldiers)) return;
  access.requireCurrent(check, id, r.stamp);
  return { ...r, leading: !!r.leading, leader: r.leader ?? undefined };
}
export type Member = {
  id: string;
  player_id: string;
  name: string;
  token: string;
  data: string | null;
  escort: string | null;
  hex_id: string | null;
  version: number | null;
  cell_key: string | null;
  site_id: string | null;
};
export async function roster(db: D1Database, party: string) {
  return (
    await db
      .prepare(
        `SELECT m.character_id id,o.player_id,o.name,m.token,s.data,s.token escort,p.hex_id,p.cell_key,p.site_id,p.version
 FROM geo_party_members m JOIN notice_owners o USING(character_id) LEFT JOIN geo_party_squads s USING(character_id)
 LEFT JOIN geo_presence p USING(character_id) WHERE m.party_id=? ORDER BY m.joined_ms,m.character_id`,
      )
      .bind(party)
      .all<Member>()
  ).results;
}
const sameGroup = (a: Squad, b: Squad) =>
  a.retainerId === b.retainerId &&
  a.rosterGroupId === b.rosterGroupId &&
  a.soldierType === b.soldierType;
async function localGroups(db: D1Database, id: string, state: State) {
  const assigned = squads(state.data);
  const free = await freeUnits(db, id, true);
  if (!free.length) return [];
  const position = await db
    .prepare(
      `SELECT p.version, p.hex_id, s.force_id,s.unit,s.hex_id stop FROM geo_presence p LEFT JOIN (SELECT * FROM geo_troop_stops WHERE character_id=?1 UNION ALL SELECT character_id,force_id,NULL,hex_id FROM geo_troop_stations WHERE character_id=?1) s ON s.character_id=p.character_id WHERE p.character_id=?1`,
    )
    .bind(id)
    .all<{
      hex_id: string;
      force_id: string | null;
      unit: string | null;
      stop: string | null;
    }>();
  return free.filter((u) => {
    if (assigned.some((a) => sameGroup(a, u))) return true;
    const here = position.results[0]?.hex_id;
    if (!here) return false;
    const stops = position.results.filter((s) => s.force_id === u.retainerId);
    const at =
      stops.find((s) => s.unit === (u.rosterGroupId || u.soldierType)) ??
      stops.find((s) => s.unit === null);
    return !at || at.stop === here;
  });
}
async function board(access: SessionAccess, state: State): Promise<PartyBoard> {
  const {
    db,
    target: { id },
  } = access;
  pinParty(access, state);
  const [members, invites, sent, free, nearby] = await Promise.all([
    state.id ? roster(db, state.id) : [],
    db
      .prepare(
        `SELECT i.id,o.name leader,p.hex_id region,q.hex_id=p.hex_id AS here FROM geo_party_invites i
 JOIN geo_party_groups g ON g.id=i.party_id JOIN notice_owners o ON o.character_id=g.leader
 LEFT JOIN geo_presence p ON p.character_id=g.leader LEFT JOIN geo_presence q ON q.character_id=i.character_id
 WHERE i.character_id=? ORDER BY i.rowid`,
      )
      .bind(id)
      .all<{
        id: string;
        leader: string;
        region: string | null;
        here: number;
      }>(),
    state.leader === id
      ? db
          .prepare(
            "SELECT i.id,o.name FROM geo_party_invites i JOIN notice_owners o USING(character_id) WHERE i.party_id=? ORDER BY i.rowid",
          )
          .bind(state.id)
          .all<{ id: string; name: string }>()
      : { results: [] },
    localGroups(db, id, state),
    access.player.role === "player" && (!state.leader || state.leader === id)
      ? db
          .prepare(
            `SELECT o.name,b.character_id id,json_extract(c.data,'$.class') characterClass,a.hex_id, json_extract(p.data,'$.displayName') owner, count(*) OVER(PARTITION BY lower(o.name)) copies, row_number() OVER(PARTITION BY lower(o.name) ORDER BY b.character_id) ordinal FROM geo_presence a JOIN geo_presence b ON a.hex_id=b.hex_id
 JOIN notice_owners o ON o.character_id=b.character_id JOIN characters c ON c.id=b.character_id JOIN players p ON p.id=c.player_id AND p.role='player'
 WHERE a.character_id=?1 AND b.character_id<>a.character_id
 AND NOT EXISTS(SELECT 1 FROM geo_party_members m WHERE m.party_id=?2 AND m.character_id=b.character_id)
 AND NOT EXISTS(SELECT 1 FROM geo_party_invites i WHERE i.party_id=?2 AND i.character_id=b.character_id)
 ORDER BY o.name COLLATE NOCASE,b.character_id`,
          )
          .bind(id, state.id)
          .all<{
            name: string;
            id: string;
            characterClass: string | null;
            owner: string | null;
            copies: number;
            ordinal: number;
            hex_id: string;
          }>()
      : { results: [] },
  ]);
  if (nearby.results.length)
    access.requireCurrent(
      "EXISTS(SELECT 1 FROM geo_presence WHERE character_id=? AND hex_id=?)",
      id,
      nearby.results[0].hex_id,
    );
  const assigned = squads(state.data);
  const region = members.find((m) => m.id === id)?.hex_id;
  return {
    characterId: id,
    stamp: state.stamp,
    members: members.map((m) => ({
      name: m.name,
      token: m.token,
      self: m.id === id,
      leader: m.id === state.leader,
      soldiers: headcount(m.data),
      here: !!region && region === m.hex_id,
    })),
    invitations: invites.results.map((i) => ({
      ...i,
      region: i.region?.split("/").at(-1),
      here: !!i.here,
    })),
    ...(nearby.results.length
      ? {
          nearby: nearby.results.map((r) => ({
            id: r.id,
            name: r.name,
            characterClass: r.characterClass || undefined,
            ...(r.copies > 1
              ? {
                  hint: [r.owner, "PC " + r.ordinal]
                    .filter(Boolean)
                    .join(" · "),
                }
              : {}),
          })),
        }
      : {}),
    sent: sent.results,
    units: free.map((u) => ({
      ...u,
      assigned: assigned.find((a) => sameGroup(a, u))?.men ?? 0,
    })),
  };
}

export function notice(
  db: D1Database,
  pc: string,
  title: string,
  body: string,
) {
  return db
    .prepare(
      `INSERT INTO notice_events(player_id,character_id,topic,source_id,revision,ready_ms,payload)
 SELECT player_id,character_id,'travel.party',?,1,?,json_object('title',?,'text',?) FROM notice_owners WHERE character_id=?`,
    )
    .bind(crypto.randomUUID(), Date.now(), title, body, pc);
}
const nameQuery = `SELECT c.id,c.player_id FROM characters c JOIN players p ON p.id=c.player_id WHERE p.role='player' AND p.active=1 AND c.active=1 AND json_extract(c.data,'$.name')=?`;
export async function partyAction(access: SessionAccess, input: Row) {
  const {
    db,
    player,
    target: { id },
  } = access;
  if (access.action === "world.party")
    return { ok: true, ...(await board(access, await partyState(db, id))) };
  if (player.role !== "player")
    throw new ApiError(
      403,
      "Only a PC’s player can change their party or troops.",
    );
  const { operation: op, commandId, invite } = input;
  if (commandId.length > 120) throw changed();
  const hash = await commandHash(input);
  const replay = async () => {
    const old = await db
      .prepare(
        "SELECT action,character_id,payload_hash FROM command_receipts WHERE actor_id=? AND mutation_id=?",
      )
      .bind(player.id, commandId)
      .first<Row>();
    if (!old) return false;
    if (
      old.action !== access.action ||
      old.character_id !== id ||
      old.payload_hash !== hash
    )
      throw changed();
    return true;
  };
  const response = { ok: true, characterId: id };
  if (await replay()) return response;
  const state = await partyState(db, id),
    group = state.id,
    leading = state.leader === id;
  if (input.stamp !== state.stamp) throw changed();
  const batch = [...guard(db, check, id, state.stamp)];
  const add = (party: string) =>
    db
      .prepare(
        "INSERT INTO geo_party_members(character_id,party_id,token,joined_ms) VALUES(?,?,?,?)",
      )
      .bind(id, party, crypto.randomUUID(), Date.now());
  function leader() {
    if (!group || !leading)
      throw new ApiError(403, "Only the party leader can do that.");
    return group;
  }
  if (!["leave", "decline", "cancel"].includes(op)) {
    if (
      await db
        .prepare("SELECT 1 FROM geo_travel_reservations WHERE character_id=?")
        .bind(id)
        .first()
    )
      throw new ApiError(
        409,
        "Finish this leg before changing companions or squads. You can leave the party in transit.",
      );
    batch.push(
      ...guard(
        db,
        "NOT EXISTS(SELECT 1 FROM geo_travel_reservations WHERE character_id=?)",
        id,
      ),
    );
  }
  if (op === "invite") {
    if (group) leader();
    if (
      typeof input.name !== "string" ||
      !input.name.trim() ||
      input.name.length > 120
    )
      throw new ApiError(400, "Enter the full character name.");
    const name = input.name.trim();
    const card = input.targetId !== undefined;
    if (card && (typeof input.targetId !== "string" || !input.targetId))
      throw changed();
    if (!card) await lookupLimit(access);
    const lookup = card
      ? nameQuery +
        " AND c.id=? AND EXISTS(SELECT 1 FROM geo_presence a JOIN geo_presence b ON a.hex_id=b.hex_id WHERE a.character_id=? AND b.character_id=c.id)"
      : nameQuery;
    const args = card ? [name, input.targetId, id] : [name];
    const found = (
      await db
        .prepare(lookup + " LIMIT 2")
        .bind(...args)
        .all<{ id: string; player_id: string }>()
    ).results;
    if (found.length !== 1 || found[0].id === id)
      throw card
        ? new ApiError(409, "That PC is no longer available here.")
        : new ApiError(400, "Enter another PC’s unique, exact name.");
    const who = found[0],
      party = group ?? crypto.randomUUID();
    if (
      group &&
      (await db
        .prepare(
          "SELECT 1 FROM geo_party_members WHERE party_id=?1 AND character_id=?2 UNION ALL SELECT 1 FROM geo_party_invites WHERE party_id=?1 AND character_id=?2",
        )
        .bind(group, who.id)
        .first())
    )
      throw new ApiError(409, "That character is already a member or invited.");
    batch.push(
      ...guard(
        db,
        `(SELECT count(*) FROM (${lookup}))=1 AND EXISTS(SELECT 1 FROM (${lookup}) WHERE id=? AND player_id=?)`,
        ...args,
        ...args,
        who.id,
        who.player_id,
      ),
    );
    if (!group)
      batch.push(
        db
          .prepare("INSERT INTO geo_party_groups(id,leader) VALUES(?,?)")
          .bind(party, id),
        add(party),
      );
    batch.push(
      db
        .prepare(
          "INSERT INTO geo_party_invites(id,party_id,character_id) VALUES(?,?,?)",
        )
        .bind(crypto.randomUUID(), party, who.id),
      notice(
        db,
        who.id,
        "Party invitation · " + state.name,
        state.name +
          " invited " +
          name +
          " to travel together. Open World → Travel party to join or decline.",
      ),
    );
  } else if (op === "accept" || op === "decline" || op === "cancel") {
    if (typeof invite !== "string") throw changed();
    const q = await db
      .prepare(
        "SELECT i.party_id,i.character_id,g.leader FROM geo_party_invites i JOIN geo_party_groups g ON g.id=i.party_id WHERE i.id=?",
      )
      .bind(invite)
      .first<{ party_id: string; character_id: string; leader: string }>();
    if (
      !q ||
      (op === "cancel" ? q.party_id !== leader() : q.character_id !== id)
    )
      throw changed();
    batch.push(
      ...guard(
        db,
        "EXISTS(SELECT 1 FROM geo_party_invites i JOIN geo_party_groups g ON g.id=i.party_id WHERE i.id=? AND g.leader=?)",
        invite,
        q.leader,
      ),
    );
    if (op === "accept") {
      if (group) throw new ApiError(409, "Leave your current party first.");
      const together =
        "EXISTS(SELECT 1 FROM geo_presence a JOIN geo_presence b USING(hex_id) WHERE a.character_id=? AND b.character_id=?)";
      if (
        !(await db
          .prepare("SELECT 1 WHERE " + together)
          .bind(id, q.leader)
          .first())
      )
        throw new ApiError(
          409,
          "Meet the leader in the same regional hex first.",
        );
      batch.push(
        ...guard(db, together, id, q.leader),
        add(q.party_id),
        notice(
          db,
          q.leader,
          "Party joined · " + state.name,
          state.name + " joined your travel party.",
        ),
      );
    } else
      batch.push(
        db.prepare("DELETE FROM geo_party_invites WHERE id=?").bind(invite),
      );
  } else if (op === "leave") {
    if (!group) throw changed();
    const free =
      "NOT EXISTS(SELECT 1 FROM travel_watch WHERE character_id=? AND next_ms<=?)";
    const clock = Date.now();
    if (
      !(await db
        .prepare("SELECT 1 WHERE " + free)
        .bind(id, clock)
        .first())
    )
      throw new ApiError(
        409,
        "Travel is being updated. Refresh World before leaving the party.",
      );
    batch.push(...guard(db, free, id, clock));
    batch.push(
      db.prepare("DELETE FROM geo_party_members WHERE character_id=?").bind(id),
    );
  } else if (op === "disband") {
    batch.push(
      db.prepare("DELETE FROM geo_party_groups WHERE id=?").bind(leader()),
    );
  } else if (op === "remove" || op === "promote") {
    const party = leader();
    if (typeof input.token !== "string") throw changed();
    const mate = (await roster(db, party)).find(
      (m) => m.id !== id && m.token === input.token,
    );
    if (!mate) throw changed();
    if (op === "remove")
      batch.push(
        db
          .prepare("DELETE FROM geo_party_members WHERE token=?")
          .bind(mate.token),
      );
    else
      batch.push(
        db
          .prepare("DELETE FROM geo_party_invites WHERE party_id=?")
          .bind(party),
        db
          .prepare(
            "UPDATE geo_party_groups SET leader=?,revision=revision+1 WHERE id=?",
          )
          .bind(mate.id, party),
      );
  } else if (op === "squads") {
    const clock = await readClock(db, id);
    const version = (
      await db
        .prepare("SELECT version FROM geo_presence WHERE character_id=?")
        .bind(id)
        .first<{ version: number }>()
    )?.version;
    const free = await localGroups(db, id, state);
    const allocations = selectUnits(input.allocations, [...free], 1);
    const prior = squads(state.data);
    if (
      input.wholeGroups &&
      allocations.some(
        (a) =>
          !free.some((g) => sameGroup(a, g) && g.men === a.men) &&
          !prior.some((g) => sameGroup(a, g) && g.men === a.men),
      )
    )
      throw changed();
    if (allocations.length) {
      if (!version) throw changed();
      batch.push(
        ...guard(
          db,
          "EXISTS(SELECT 1 FROM geo_presence WHERE character_id=? AND version=?)",
          id,
          version,
        ),
      );
    }
    if (allocations.some((a) => !a.inches))
      throw new ApiError(409, "Check the squad’s armor in Hirelings first.");
    batch.push(
      ...guard(
        db,
        "coalesce((SELECT revision FROM campaign_clocks WHERE character_id=?),0)=?",
        id,
        clock,
      ),
      db.prepare("DELETE FROM geo_party_squads WHERE character_id=?").bind(id),
    );
    if (allocations.length)
      batch.push(
        db
          .prepare(
            "INSERT INTO geo_party_squads(character_id,token,data) VALUES(?,?,?)",
          )
          .bind(id, crypto.randomUUID(), JSON.stringify({ allocations })),
      );
  } else throw new ApiError(400, "Choose a party action.");
  batch.push(
    db
      .prepare(
        "INSERT INTO command_receipts(actor_id,mutation_id,action,character_id,payload_hash,response,created_at) VALUES(?,?,?,?,?,?,?)",
      )
      .bind(
        player.id,
        commandId,
        access.action,
        id,
        hash,
        JSON.stringify(response),
        new Date().toISOString(),
      ),
  );
  try {
    await access.batch(batch);
  } catch (e) {
    if (await replay()) return response;
    if (/constraint|unique/i.test(String(e))) throw changed();
    throw e;
  }
  return response;
}
