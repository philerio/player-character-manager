import { canonicalJSON } from "../shared/records.mjs";
import type {
  ManagedOwner,
  RosterChange,
  RosterReport,
} from "../shared/rosterAdmin";
import { ApiError } from "./errors";
import { digest, type SessionAccess } from "./permissions";
import type { Row } from "./ruleContext";

const generation = "coalesce((SELECT max(seq) FROM roster_changes),0)";
// Both the DM roster and the original character-delete action must protect
// scheduled recipients and payees until delivery or cancellation.
export const linkedSchedule = (id: "c.id" | "characters.id") =>
  `EXISTS(SELECT 1 FROM event_calendar e WHERE e.state IN ('scheduled','blocked') AND
 (e.character_id=${id} OR json_extract(e.fee,'$.destination') IN(SELECT id FROM finance_accounts WHERE kind='character' AND entity_id=${id})
 OR EXISTS(SELECT 1 FROM additional_outcomes a WHERE a.parent_id=e.id AND a.parent_revision=e.revision
 AND (a.character_id=${id} OR json_extract(a.fee,'$.destination') IN(SELECT id FROM finance_accounts WHERE kind='character' AND entity_id=${id})))))`;
const owners = `SELECT p.id,coalesce(nullif(json_extract(p.data,'$.displayName'),''),p.id) name,
 CASE WHEN p.active THEN 'active' WHEN a.target_id IS NOT NULL THEN 'archived' ELSE 'deleted' END state,
 p.site_admin
 FROM players p LEFT JOIN roster_archives a ON a.kind='player' AND a.target_id=p.id
 WHERE p.role='player'`;
export const loadedWagon = (id: "c.id" | "characters.id") =>
  `EXISTS(SELECT 1 FROM geo_transport_wagons w LEFT JOIN account_totals t ON t.account_id=w.id WHERE w.owner=${id} AND (json_array_length(w.items)>0 OR t.pp+t.gp+t.sp+t.cp>0))`;
const pcs = `SELECT c.id,c.player_id,coalesce(nullif(json_extract(c.data,'$.name'),''),c.id) name,c.version,c.active,
 coalesce((SELECT kind FROM character_commitments WHERE character_id=c.id AND released_at IS NULL),'') commitment,
 CASE WHEN ${loadedWagon("c.id")} THEN 'Unload wagon cargo before deletion.'
 WHEN EXISTS(SELECT 1 FROM finance_accounts f JOIN account_totals t ON t.account_id=f.id
 WHERE (t.pp<>0 OR t.gp<>0 OR t.sp<>0 OR t.cp<>0) AND ((f.kind='character' AND f.entity_id=c.id)
 OR (f.kind='territory' AND f.entity_id IN (SELECT id FROM territories WHERE character_id=c.id AND active=1))))
 THEN 'Settle the purse and treasury balances before deletion.'
 WHEN NOT EXISTS(SELECT 1 FROM finance_accounts f JOIN account_events e ON e.account_id=f.id WHERE f.kind='character' AND f.entity_id=c.id)
 AND (EXISTS(SELECT 1 FROM wallet_backups WHERE character_id=c.id) OR EXISTS(SELECT 1 FROM records WHERE character_id=c.id AND kind IN ('transaction','recurring')))
 THEN 'Open and check the original wallet before deletion.' ELSE '' END funds,
 EXISTS(SELECT 1 FROM current_obligations o JOIN finance_accounts f ON f.id IN(o.creditor,o.debtor)
 WHERE f.kind='character' AND f.entity_id=c.id AND o.status IN ('pending','open')) obligations,
 ${linkedSchedule("c.id")} scheduled
 FROM characters c LEFT JOIN roster_archives a ON a.kind='character' AND a.target_id=c.id
 WHERE (c.active=1 OR a.target_id IS NOT NULL)`;
async function report(
  db: D1Database,
  playerId?: string,
): Promise<RosterReport> {
  const [clock, people, records] = await db.batch<Row>([
    db.prepare("SELECT " + generation + " n"),
    playerId
      ? db.prepare(owners + " AND p.id=?").bind(playerId)
      : db.prepare(
          owners +
            " AND (a.target_id IS NOT NULL OR EXISTS(SELECT 1 FROM characters c JOIN roster_archives x ON x.kind='character' AND x.target_id=c.id WHERE c.player_id=p.id)) ORDER BY name,p.id",
        ),
    playerId
      ? db.prepare(pcs + " AND c.player_id=? ORDER BY name,c.id").bind(playerId)
      : db.prepare(pcs + " AND a.target_id IS NOT NULL ORDER BY name,c.id"),
  ]);
  const groups = new Map<string, ManagedOwner>();
  for (const row of people.results)
    groups.set(row.id, {
      id: row.id,
      name: row.name,
      state: row.state,
      characters: [],
    });
  for (const r of records.results) {
    const linked = r.obligations
      ? "Resolve open payment requests and obligations first."
      : r.scheduled
        ? "Cancel or complete scheduled events first."
        : "";
    groups.get(r.player_id)?.characters.push({
      id: r.id,
      name: r.name,
      version: r.version,
      archived: !r.active,
      commitment: r.commitment,
      deleteBlock: linked || r.funds,
      transferBlock: linked,
    });
  }
  return {
    generation: clock.results[0].n,
    owners: [...groups.values()].filter(
      (o) => o.state !== "deleted" || o.characters.length,
    ),
  };
}
const conflict = () =>
  new ApiError(
    409,
    "The roster or a linked record changed. Refresh and review your choices.",
  );
const bad = (message: string) => new ApiError(400, message);
const validId = (v: unknown): v is string =>
  typeof v === "string" && !!v.trim() && v.length <= 256;
export async function administerRoster(access: SessionAccess, input: Row) {
  const { db, player } = access;
  if (player.role !== "dm") throw new ApiError(403, "DM only.");
  if (access.action === "roster.list") {
    if (input.playerId !== undefined && !validId(input.playerId))
      throw bad("Choose a player.");
    return { ok: true, ...(await report(db, input.playerId)) };
  }
  const {
    operation,
    changes,
    playerId,
    reason,
    commandId,
    confirmation,
    generation: expected,
  } = input as RosterChange;
  if (
    !validId(playerId) ||
    !validId(commandId) ||
    !Number.isSafeInteger(expected) ||
    !Array.isArray(changes) ||
    !["archive", "delete", "restore", "characters"].includes(operation) ||
    typeof reason !== "string" ||
    !reason.trim() ||
    reason.length > 300
  )
    throw bad("Choose the records and give a reason of up to 300 characters.");
  const hash = await digest(
    canonicalJSON({
      playerId,
      operation,
      changes,
      reason,
      confirmation,
      generation: expected,
    }),
  );
  const replay = async () => {
    const saved = await db
      .prepare(
        "SELECT seq,request_hash FROM roster_changes WHERE actor_id=? AND command_id=?",
      )
      .bind(player.id, commandId)
      .first<Row>();
    if (saved && saved.request_hash !== hash) throw conflict();
    return saved ? { ok: true, playerId, generation: saved.seq } : null;
  };
  const prior = await replay();
  if (prior) return prior;
  const snapshot = await report(db, playerId);
  const owner = snapshot.owners[0];
  if (!owner || snapshot.generation !== expected) throw conflict();
  const account = operation !== "characters";
  if (
    account &&
    (await db
      .prepare("SELECT 1 FROM players WHERE id=? AND site_admin=1")
      .bind(playerId)
      .first())
  )
    throw new ApiError(
      403,
      "A site administrator must transfer this player's administrative access first.",
    );
  if (
    account &&
    (owner.state === "deleted" ||
      (operation === "archive" && owner.state !== "active") ||
      (operation === "restore" && owner.state !== "archived"))
  )
    throw conflict();
  if (!account && changes.length !== 1) throw bad("Choose one character.");
  if (
    account &&
    operation !== "restore" &&
    owner.characters.length !== changes.length
  )
    throw bad("Choose an action for every character.");
  const unique = new Set<string>();
  const byId = new Map(owner.characters.map((c) => [c.id, c]));
  for (const choice of changes) {
    if (
      !choice ||
      !validId(choice.id) ||
      unique.has(choice.id) ||
      !["archive", "delete", "reassign", "restore"].includes(choice.action) ||
      Object.keys(choice).some(
        (k) => !["id", "version", "action", "to"].includes(k),
      )
    )
      throw bad("Check each character choice.");
    unique.add(choice.id);
    const pc = byId.get(choice.id);
    if (!pc || pc.version !== choice.version) throw conflict();
    if (operation === "restore" && choice.action !== "restore")
      throw bad("Only choose the archived PCs to restore.");
    if (
      choice.action === "restore" &&
      (!pc.archived ||
        !(operation === "restore" || (!account && owner.state === "active")))
    )
      throw bad("Restore the player first or reassign the character.");
    if (choice.action === "archive" && pc.archived && !account)
      throw conflict();
    if (choice.action === "reassign") {
      if (!validId(choice.to) || choice.to === playerId)
        throw bad("Choose another active player.");
    } else if (choice.to !== undefined)
      throw bad("Only reassignments have a new owner.");
    if (pc.commitment)
      throw new ApiError(
        409,
        pc.name + " has active " + pc.commitment + ". Resolve it first.",
      );
    if (choice.action === "delete" && pc.deleteBlock)
      throw new ApiError(409, pc.name + " · " + pc.deleteBlock);
    // A retired account cannot be restored to settle a linked obligation.
    if (
      (choice.action === "reassign" || operation === "delete") &&
      pc.transferBlock
    )
      throw new ApiError(409, pc.name + " · " + pc.transferBlock);
  }
  if (confirmation !== (account ? owner.name : byId.get(changes[0].id)!.name))
    throw bad("Type the exact name to confirm.");
  const plan = JSON.stringify(changes);
  const before = JSON.stringify({
    state: owner.state,
    name: owner.name,
    characters: owner.characters.filter((c) => unique.has(c.id)),
  });
  const sql = (s: string, ...args: (string | number)[]) =>
    db.prepare(s).bind(...args);
  const batch: D1PreparedStatement[] = [];
  // All checks and changes run within one guarded D1 batch. A second DM, a
  // newly registered PC or a payment during confirmation invalidates the plan.
  const guard = (condition: string, ...args: (string | number)[]) => {
    const key = crypto.randomUUID();
    batch.push(
      sql(
        "INSERT INTO transaction_guards(id,valid) VALUES(?,coalesce((" +
          condition +
          "),0))",
        key,
        ...args,
      ),
      sql("DELETE FROM transaction_guards WHERE id=?", key),
    );
  };
  guard(
    "SELECT " +
      generation +
      "=? AND EXISTS(SELECT 1 FROM (" +
      owners +
      ") WHERE id=? AND name=? AND state=?" +
      (account ? " AND site_admin=0" : "") +
      ")",
    expected,
    playerId,
    owner.name,
    owner.state,
  );
  if (account && operation !== "restore")
    guard(
      "SELECT count(*)=? FROM (" + pcs + ") WHERE player_id=?",
      changes.length,
      playerId,
    );
  guard(
    `SELECT count(*)=? FROM json_each(?) j JOIN (${pcs}) c ON c.id=json_extract(j.value,'$.id')
 WHERE c.player_id=? AND c.version=json_extract(j.value,'$.version') AND c.commitment=''
 AND (json_extract(j.value,'$.action')<>'delete' OR c.funds='')
 AND ((?<>'delete' AND json_extract(j.value,'$.action') NOT IN ('delete','reassign')) OR (NOT c.obligations AND NOT c.scheduled))
 AND (json_extract(j.value,'$.action')<>'reassign' OR EXISTS(
 SELECT 1 FROM players d WHERE d.id=json_extract(j.value,'$.to') AND d.role='player' AND d.active=1))`,
    changes.length,
    plan,
    playerId,
    operation,
  );
  batch.push(
    sql(
      "INSERT INTO roster_changes(actor_id,command_id,request_hash,player_id,operation,reason,before_state,changes) VALUES(?,?,?,?,?,?,?,?)",
      player.id,
      commandId,
      hash,
      playerId,
      operation,
      reason.trim(),
      before,
      plan,
    ),
  );
  if (changes.length) {
    batch.push(
      sql(
        `UPDATE characters AS c SET
   player_id=coalesce(json_extract(j.value,'$.to'),c.player_id),
   active=json_extract(j.value,'$.action') IN ('restore','reassign'),version=c.version+1,
   data=json_set(CASE WHEN json_extract(j.value,'$.action')='reassign' THEN json_remove(c.data,'$.discordThreadId') ELSE c.data END,
   '$.playerId',coalesce(json_extract(j.value,'$.to'),c.player_id),'$.active',
   json(CASE WHEN json_extract(j.value,'$.action') IN ('restore','reassign') THEN 'true' ELSE 'false' END))
   FROM json_each(?) j WHERE c.id=json_extract(j.value,'$.id') AND c.player_id=?`,
        plan,
        playerId,
      ),
      sql(
        "DELETE FROM roster_archives WHERE kind='character' AND target_id IN (SELECT json_extract(value,'$.id') FROM json_each(?))",
        plan,
      ),
      sql(
        "INSERT INTO roster_archives SELECT 'character',json_extract(value,'$.id')," +
          generation +
          " FROM json_each(?) WHERE json_extract(value,'$.action')='archive'",
        plan,
      ),
    );
  }
  if (account) {
    const active = Number(operation === "restore");
    batch.push(
      sql("DELETE FROM sessions WHERE player_id=?", playerId),
      sql("DELETE FROM auth_challenges WHERE player_id=?", playerId),
      sql(
        "UPDATE players SET active=?,data=json_set(data,'$.active',json(?)) WHERE id=?",
        active,
        active ? "true" : "false",
        playerId,
      ),
      sql(
        "DELETE FROM roster_archives WHERE kind='player' AND target_id=?",
        playerId,
      ),
    );
    if (operation === "archive")
      batch.push(
        sql(
          "INSERT INTO roster_archives VALUES('player',?," + generation + ")",
          playerId,
        ),
      );
  }
  try {
    await access.batch(batch);
  } catch (e) {
    if (e instanceof ApiError) throw e;
    const saved = await replay();
    if (saved) return saved;
    if (/constraint|commitment/i.test(String(e))) throw conflict();
    throw e;
  }
  return { ok: true, playerId, generation: expected + 1 };
}
