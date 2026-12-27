import {
  circleFare,
  circleLimit,
  type CircleBoard,
  type CircleSite,
  type CirclePlan,
} from "../shared/circles";
import { coinValueInCopper, purseValueInCopper } from "../shared/coins";
import { guard, notice, roster, type Member } from "./parties";
import { characterCommand } from "./characterCommand";
import { characterAccounts, accountPosting } from "./financialAccounts";
import { circleEntry } from "./finance";
import { mapAdventureGuard } from "./availability";
import { ApiError } from "./errors";
import { commandHash } from "./game";
import { parkAtDeparture } from "./parking";
import type { SessionAccess } from "./permissions";
import type { Row } from "./ruleContext";

type Proposal = CirclePlan & {
  context: string;
  approved: string[];
  id: string;
};
const changed = () =>
  new ApiError(
    409,
    "The party, visit or fare changed. Refresh the circle before continuing.",
  );
const groupSql =
  "SELECT g.id,g.revision,g.leader FROM geo_party_members m JOIN geo_party_groups g ON g.id=m.party_id WHERE m.character_id=?";
const siteSql =
  "SELECT l.site_id siteId,l.hex_id hexId,h.code,l.caption name FROM geo_printed_labels l JOIN geo_hexes h ON h.id=l.hex_id";
const boarding =
  "EXISTS(SELECT 1 FROM geo_presence WHERE character_id=? AND version=? AND site_id=?)";
const overLimit =
  "Circle travel is limited to twelve PCs. Split the party first.";
async function readCircle(access: SessionAccess, input: Row) {
  const {
    db,
    target: { id, player_id },
  } = access;
  // A printed destination is public even when the DM hasn't built its panorama.
  const [places, visit, group, accounts] = await Promise.all([
    db
      .prepare(siteSql + " ORDER BY l.caption COLLATE NOCASE")
      .all<CircleSite>(),
    db
      .prepare(
        "SELECT p.site_id,o.name FROM geo_presence p JOIN notice_owners o USING(character_id) WHERE p.character_id=? AND p.version=?",
      )
      .bind(id, input.visit)
      .first<{ site_id: string; name: string }>(),
    db
      .prepare(groupSql)
      .bind(id)
      .first<{ id: string; revision: number; leader: string }>(),
    characterAccounts(db, id, false),
  ]);
  const origin = places.results.find((s) => s.siteId === visit?.site_id);
  if (!origin || !visit)
    throw new ApiError(
      403,
      "Visit a settlement marked on the regional map to use its circle.",
    );
  const members: Member[] = group
    ? await roster(db, group.id)
    : [
        {
          id,
          player_id,
          name: visit.name,
          token: "self",
          hex_id: origin.hexId,
          version: input.visit,
          site_id: origin.siteId,
          cell_key: null,
          data: null,
          escort: null,
        },
      ];
  const me = members.find((m) => m.id === id && m.version === input.visit);
  const leader = members.find((m) => m.id === (group?.leader ?? id));
  if (!me || !leader) throw changed();
  if (members.length > circleLimit) throw new ApiError(409, overLimit);
  // A fresh visit, transfer, join, departure or change of leadership voids prior consent.
  const context = await commandHash({
    origin,
    group,
    members: members.map((m) => [
      m.token,
      m.id,
      m.player_id,
      m.version,
      m.site_id,
      m.name,
    ]),
  });
  const key = "jobs.circle." + group?.id;
  const stored = group
    ? await db
        .prepare("SELECT value FROM settings WHERE key=?")
        .bind(key)
        .first<{ value: string }>()
    : null;
  const raw = stored?.value ?? null;
  const saved: Proposal | undefined = raw ? JSON.parse(raw) : undefined;
  const proposal = saved?.context === context ? saved : undefined;
  const partyCheck = group
    ? "EXISTS(SELECT 1 FROM geo_party_groups WHERE id=? AND revision=? AND leader=?)"
    : "NOT EXISTS(SELECT 1 FROM geo_party_members WHERE character_id=?)";
  const args = group ? [group.id, group.revision, group.leader] : [id];
  if (access.action === "world.circles") {
    access.requireCurrent(partyCheck, ...args);
    access.requireCurrent(boarding, id, input.visit, origin.siteId);
  }
  const board: CircleBoard = {
    characterId: id,
    origin,
    destinations: places.results.filter((s) => s.siteId !== origin.siteId),
    self: me.token,
    leader: leader.token,
    availableGp: accounts[0]?.revision
      ? Math.floor(
          purseValueInCopper(accounts[0].balance) / coinValueInCopper.gp,
        )
      : 0,
    stamp: await commandHash({ context, raw }),
    riders: members.map((m) => ({
      token: m.token,
      name: m.name,
      here: m.site_id === origin.siteId,
    })),
    ...(proposal
      ? {
          proposal: {
            destination: proposal.destination,
            shares: proposal.shares,
            approved: proposal.approved,
          },
        }
      : {}),
  };
  return {
    board,
    context,
    proposal,
    members,
    leader,
    group,
    key,
    raw,
    partyCheck,
    args,
  };
}
function planFor(board: CircleBoard, plan?: CirclePlan) {
  const destination = board.destinations.find(
    (s) => s.siteId === plan?.destination,
  );
  if (
    !plan ||
    !destination ||
    !Array.isArray(plan.shares) ||
    !plan.shares.length ||
    plan.shares.length > circleLimit
  )
    throw new ApiError(
      400,
      "Select a different circle and one to twelve travelers.",
    );
  const fare = circleFare(plan.shares.length);
  const seen = new Set<string>();
  let total = 0;
  const shares = plan.shares.map((s) => {
    if (
      !s ||
      !board.riders.some((m) => m.token === s.token && m.here) ||
      seen.has(s.token) ||
      !Number.isSafeInteger(s.gp) ||
      s.gp < 0 ||
      s.gp > fare
    )
      throw new ApiError(
        400,
        "Choose each traveler once at this settlement and enter whole gold pieces.",
      );
    seen.add(s.token);
    total += s.gp;
    return { token: s.token, gp: s.gp };
  });
  if (!seen.has(board.leader) || total !== fare)
    throw new ApiError(
      400,
      "Include the leader and split exactly " +
        fare.toLocaleString("en-US") +
        " gp.",
    );
  return { destination, shares };
}

export async function circleAction(access: SessionAccess, input: Row) {
  if (access.player.role !== "player")
    throw new ApiError(403, "Use the circle as a player character.");
  if (access.action === "world.circles")
    return { ok: true, ...(await readCircle(access, input)).board };
  const {
    db,
    target: { id },
  } = access;
  return characterCommand(
    access,
    input,
    async (hash) => {
      const {
        board,
        context,
        proposal,
        members,
        leader,
        group,
        key,
        raw,
        partyCheck,
        args,
      } = await readCircle(access, input);
      if (input.stamp !== board.stamp) throw changed();
      const op = input.operation;
      const leading = leader.id === id;
      const statements = [
        ...guard(db, partyCheck, ...args),
        ...guard(db, boarding, id, input.visit, board.origin.siteId),
      ];
      if (group)
        statements.push(
          ...guard(
            db,
            "(SELECT value FROM settings WHERE key=?) IS ?",
            key,
            raw,
          ),
        );
      const clear = () =>
        db.prepare("DELETE FROM settings WHERE key=?").bind(key);
      const save = (p: Proposal) =>
        db
          .prepare(
            "INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
          )
          .bind(key, JSON.stringify(p));
      const result = { characterId: id };
      if (op === "cancel") {
        if (!leading || !proposal) throw changed();
        statements.push(clear());
        return { statements, result };
      }
      if (op === "approve" || op === "decline") {
        const share = proposal?.shares.find((s) => s.token === board.self);
        if (leading || !proposal || !share?.gp) throw changed();
        if (op === "approve") {
          if (proposal.approved.includes(board.self)) throw changed();
          if (share.gp > board.availableGp)
            throw new ApiError(
              409,
              "Your available purse can't cover this share.",
            );
          statements.push(
            save({ ...proposal, approved: [...proposal.approved, board.self] }),
          );
        } else statements.push(clear());
        statements.push(
          notice(
            db,
            leader.id,
            op === "approve" ? "Circle fare approved" : "Circle fare declined",
            board.riders.find((m) => m.token === board.self)!.name +
              (op === "approve"
                ? " approved their share."
                : " declined. The fare was canceled.") +
              " Check the teleportation circle in " +
              board.origin.name +
              ".",
          ),
        );
        return { statements, result };
      }
      if (!leading)
        throw new ApiError(403, "Only the party leader can arrange the trip.");
      if (op !== "propose" && op !== "depart") throw changed();
      if (proposal && (op === "propose" || input.plan !== undefined))
        throw changed();
      const { destination, shares } = planFor(board, proposal ?? input.plan);
      const route = board.origin.name + " → " + destination.name;
      const others = shares.filter((s) => s.token !== board.self && s.gp > 0);
      if (shares.find((s) => s.token === board.self)!.gp > board.availableGp)
        throw new ApiError(409, "Your available purse can't cover this share.");
      for (const s of shares) {
        const m = members.find((m) => m.token === s.token)!;
        if (m.id !== id)
          statements.push(
            ...guard(db, boarding, m.id, m.version, board.origin.siteId),
          );
      }
      if (op === "propose") {
        if (!group || !others.length) throw changed();
        const offer: Proposal = {
          id: crypto.randomUUID(),
          context,
          destination: destination.siteId,
          shares,
          approved: [],
        };
        for (const s of others)
          statements.push(
            notice(
              db,
              members.find((m) => m.token === s.token)!.id,
              "Circle fare requested",
              leader.name +
                " proposes " +
                route +
                ". Review your " +
                s.gp.toLocaleString("en-US") +
                " gp share at the teleportation circle in World. You pay only at departure.",
            ),
          );
        statements.push(save(offer));
        return { statements, result };
      }
      if (others.some((s) => !proposal?.approved.includes(s.token)))
        throw new ApiError(
          409,
          "Every paying companion must approve their share first.",
        );
      // Keep all availability checks ahead of the first departure. A failed guard,
      // stale purse, or movement rolls back every rider and payment in the batch.
      const trip = crypto.randomUUID(),
        now = Date.now();
      const passage: D1PreparedStatement[] = [];
      for (const [index, { token, gp }] of shares.entries()) {
        const m = members.find((person) => person.token === token)!;
        const lock = crypto.randomUUID();
        try {
          statements.push(
            await mapAdventureGuard(
              {
                db,
                action: access.action,
                target: { id: m.id, player_id: m.player_id },
              },
              lock,
            ),
            db.prepare("DELETE FROM transaction_guards WHERE id=?").bind(lock),
          );
        } catch (e) {
          if (m.id === id || !(e instanceof ApiError)) throw e;
          throw new ApiError(
            409,
            m.name + " is unavailable. Ask their player to check World.",
          );
        }
        if (gp) {
          const [purse] = await characterAccounts(db, m.id, false);
          if (
            !purse?.revision ||
            purseValueInCopper(purse.balance) < gp * coinValueInCopper.gp
          )
            throw new ApiError(
              409,
              m.name + " can't cover their share. No fares were charged.",
            );
          const tx = circleEntry(purse, gp, route);
          statements.push(
            accountPosting(
              db,
              purse,
              m.player_id,
              "circle:" + trip + ":" + index,
              hash,
              { origin: "manual", transactions: [tx] },
            ),
          );
        }
        const movement = (operation: "depart" | "arrive", step: number) =>
          db
            .prepare(
              "INSERT INTO geo_movements(character_id,version,actor_id,command_id,request_hash,operation,hex_id,site_id,saved_ms) VALUES (?,?,?,?,?,?,?,?,?)",
            )
            .bind(
              m.id,
              m.version! + step,
              m.player_id,
              "circle:" + trip + ":" + step + ":" + index,
              hash,
              operation,
              destination.hexId,
              destination.siteId,
              now,
            );
        passage.push(
          db
            .prepare("DELETE FROM geo_transport_choices WHERE character_id=?")
            .bind(m.id),
          parkAtDeparture(db, m.id),
          db
            .prepare("DELETE FROM geo_party_squads WHERE character_id=?")
            .bind(m.id),
          movement("depart", 1),
          movement("arrive", 2),
        );
        if (m.id !== id)
          passage.push(
            notice(
              db,
              m.id,
              "Arrived by teleportation circle",
              route +
                " · Your share was " +
                gp.toLocaleString("en-US") +
                " gp.",
            ),
          );
      }
      if (group) statements.push(clear());
      return {
        statements: [...statements, ...passage],
        result: { ...result, arrival: destination, count: shares.length },
      };
    },
    "The party, visit or purse changed. Refresh the circle and try again.",
  );
}
