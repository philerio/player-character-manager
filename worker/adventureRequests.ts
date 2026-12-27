import { ApiError } from "./errors";
import { characterCommand } from "./characterCommand";
import { guard, roster } from "./parties";
import { mapAdventureGuard } from "./availability";
import type { Row } from "./ruleContext";
import type { CampaignReader, SessionAccess } from "./permissions";
import type {
  AdventureParty,
  AdventureRequest,
  EventBoard,
} from "../shared/adventure";

type Saved = AdventureRequest & { owner: string; party?: AdventureParty };
const changed =
  "This request or party changed. Refresh Events to review the current participants.";
const conflict = () => new ApiError(409, changed);
const pending =
  "kind='adventure-request' AND character_id=? AND json_extract(data,'$.status')='pending'";
const stamp = (p: AdventureParty) => p.id + ":" + p.revision;
async function group(db: D1Database, leader: string) {
  const g = await db
    .prepare(
      "SELECT id,revision FROM geo_party_groups WHERE leader=? AND EXISTS(SELECT 1 FROM geo_party_members m WHERE m.party_id=geo_party_groups.id AND m.character_id=?)",
    )
    .bind(leader, leader)
    .first<{ id: string; revision: number }>();
  if (!g) return;
  const people = await roster(db, g.id);
  return {
    party: {
      ...g,
      members: people.map((m) => ({ id: m.id, ownerId: m.player_id })),
    },
    names: people.map((m) => m.name),
  };
}
export async function requests(access: CampaignReader) {
  const { db, player } = access;
  const dm = player.role === "dm";
  const rows = await db
    .prepare(
      `SELECT r.data FROM records r JOIN notice_owners o ON o.character_id=r.character_id AND o.player_id=json_extract(r.data,'$.owner') WHERE r.kind='adventure-request' AND ${dm ? "json_extract(r.data,'$.status')='pending'" : "o.player_id=? AND json_extract(r.data,'$.status') IN ('pending','declined')"} ORDER BY r.updated_at DESC`,
    )
    .bind(...(dm ? [] : [player.id]))
    .all<{ data: string }>();
  const requests = rows.results.map(({ data }) => {
    const { owner, party, ...r } = JSON.parse(data) as Saved;
    return dm ? { ...r, ownerId: owner } : r;
  });
  const characters: EventBoard["characters"] = dm
    ? []
    : (
        await db
          .prepare(
            "SELECT o.character_id id,o.name FROM notice_owners o WHERE o.player_id=? ORDER BY o.name",
          )
          .bind(player.id)
          .all<{ id: string; name: string }>()
      ).results;
  // The player sees names, never the other players' account IDs.
  if (characters.length) {
    const members = await db
      .prepare(
        `SELECT g.leader,g.id,g.revision,n.name FROM geo_party_groups g JOIN notice_owners a ON a.character_id=g.leader JOIN geo_party_members m ON m.party_id=g.id JOIN notice_owners n ON n.character_id=m.character_id WHERE a.player_id=? ORDER BY m.joined_ms,m.character_id`,
      )
      .bind(player.id)
      .all<Row>();
    for (const c of characters) {
      const people = members.results.filter((m) => m.leader === c.id);
      if (people.length > 1)
        c.party = {
          stamp: people[0].id + ":" + people[0].revision,
          names: people.map((m) => m.name),
        };
    }
  }
  return { ok: true, characters, requests };
}
function text(value: unknown, limit: number, optional = false) {
  if (
    typeof value !== "string" ||
    (!optional && !value.trim()) ||
    value.length > limit ||
    value.includes("\0")
  )
    throw new ApiError(400, "Check the adventure request.");
  return value.trim();
}
export async function submit(access: SessionAccess, input: Row) {
  const { target, db, player } = access;
  if (player.role !== "player")
    throw new ApiError(403, "Only a player may request an adventure.");
  return characterCommand(
    access,
    input,
    async () => {
      const characterId = target.id;
      const name = await db
        .prepare(
          "SELECT name FROM notice_owners WHERE character_id=? AND player_id=?",
        )
        .bind(characterId, player.id)
        .first<{ name: string }>();
      if (!name?.name) throw conflict();
      const partyStamp = text(input.partyStamp, 250, true);
      const g = partyStamp ? await group(db, characterId) : undefined;
      if (
        partyStamp &&
        (!g || g.names.length < 2 || stamp(g.party) !== partyStamp)
      )
        throw conflict();
      const id = "request_" + crypto.randomUUID();
      const data: Saved = {
        id,
        owner: player.id,
        characterId,
        name: name.name,
        title: text(input.title, 100),
        proposal: text(input.proposal, 1700),
        group: !!g,
        party: g?.party,
        participants: g?.names ?? [name.name],
        status: "pending",
      };
      const key = crypto.randomUUID();
      return {
        result: { id },
        statements: [
          await mapAdventureGuard(access, key),
          db.prepare("DELETE FROM transaction_guards WHERE id=?").bind(key),
          ...guard(
            db,
            "NOT EXISTS(SELECT 1 FROM records WHERE " + pending + ")",
            characterId,
          ),
          ...(g
            ? guard(
                db,
                "EXISTS(SELECT 1 FROM geo_party_groups WHERE id=? AND leader=? AND revision=?)",
                g.party.id,
                characterId,
                g.party.revision,
              )
            : []),
          db
            .prepare(
              "INSERT INTO records(kind,id,character_id,updated_at,data) VALUES('adventure-request',?,?,?,?)",
            )
            .bind(
              id,
              characterId,
              new Date().toISOString(),
              JSON.stringify(data),
            ),
        ],
      };
    },
    "A request is already pending or the party has changed. Refresh Events.",
  );
}
export async function decision(
  access: SessionAccess,
  id: string,
  declined?: string,
) {
  const { target, db } = access;
  const raw = await db
    .prepare("SELECT data FROM records WHERE " + pending + " AND id=?")
    .bind(target.id, id)
    .first<{ data: string }>();
  if (!raw) throw conflict();
  const saved = JSON.parse(raw.data) as Saved;
  if (saved.owner !== target.player_id) throw conflict();
  const status = declined === undefined ? "opened" : "declined";
  if (status === "opened" && saved.party) {
    const current = await group(db, target.id);
    if (
      !current ||
      JSON.stringify(current.party) !== JSON.stringify(saved.party)
    )
      throw conflict();
  }
  const statements = [
    ...guard(
      db,
      "EXISTS(SELECT 1 FROM records WHERE " + pending + " AND id=? AND data=?)",
      target.id,
      id,
      raw.data,
    ),
    db
      .prepare(
        "UPDATE records SET updated_at=?,data=? WHERE kind='adventure-request' AND id=?",
      )
      .bind(
        new Date().toISOString(),
        JSON.stringify({ ...saved, status, reason: declined }),
        id,
      ),
  ];
  return { party: saved.party, statements };
}
export function decline(access: SessionAccess, input: Row) {
  return characterCommand(
    access,
    input,
    async () => ({
      result: { id: input.id },
      statements: (
        await decision(
          access,
          text(input.id, 90),
          text(input.reason, 500, true),
        )
      ).statements,
    }),
    changed,
  );
}
