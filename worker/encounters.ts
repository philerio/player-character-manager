import { diceExpression, type EncounterPage } from "../shared/encounters";
import { ApiError } from "./errors";
import { characterCommand } from "./characterCommand";
import { die } from "./travelWatch";
import { guard } from "./parties";

import type { Row } from "./ruleContext";
import type { SessionAccess, CharacterReader } from "./permissions";

const unavailable = () => new ApiError(403, "This encounter is unavailable.");
const invalid = () =>
  new ApiError(400, "Check the encounter details and message.");
const changed = "The encounter changed. Check the latest entry before acting.";
const stale = () => new ApiError(409, changed);
const positive = (x: unknown) => Number.isSafeInteger(x) && Number(x) > 0;
const text = (x: unknown, n: number) =>
  typeof x === "string" && !!x.trim() && x.length <= n;
type Access = CharacterReader & Pick<SessionAccess, "action" | "batch">;
async function subject(access: Access, id: string) {
  const { db, player, target } = access;
  if (!text(id, 80)) throw invalid();
  const dm = player.role === "dm";
  const condition = `p.encounter=? AND p.character_id=? AND ${dm ? "1" : "p.player_id=? AND e.revision>0 AND o.player_id=p.player_id"}`;
  const args = dm ? [id, target.id] : [id, target.id, player.id];
  const from = ` FROM travel_party p JOIN travel_encounters e ON e.id=p.encounter JOIN travel_response r ON r.encounter=e.id JOIN notice_owners o USING(character_id) WHERE ${condition}`;
  const row = await db
    .prepare("SELECT e.*,o.name,r.leader,r.due_ms,r.fled_ms" + from)
    .bind(...args)
    .first<Row>();
  if (!row) throw unavailable();
  access.requireCurrent("EXISTS(SELECT 1" + from + ")", ...args);
  return row;
}
async function read(access: Access, input: Row) {
  const { db, player, target } = access;
  const dm = player.role === "dm";
  const e = await subject(access, input.encounter);
  const { before } = input;
  if (before !== undefined && !positive(before)) throw invalid();
  // Public pages use only the public revision. A hidden roll creates no gap,
  // extra page, unread change or player-visible time stamp.
  const cursor = dm ? "id" : "revision";
  const [members, history] = await Promise.all([
    db
      .prepare(
        `SELECT o.name,o.player_id,o.character_id FROM travel_party p JOIN notice_owners o USING(character_id,player_id) WHERE p.encounter=? ORDER BY o.name`,
      )
      .bind(e.id)
      .all<Row>(),
    db
      .prepare(
        `SELECT ${cursor} cursor,revision,speaker,body,sent_ms at,kind,assistant,actor FROM travel_lines WHERE encounter=? AND ${cursor}<? AND (revision IS NULL OR revision<=?) ORDER BY ${cursor} DESC LIMIT 41`,
      )
      .bind(e.id, before ?? Number.MAX_SAFE_INTEGER, e.revision)
      .all<Row>(),
  ]);
  const rows = history.results.slice(0, 40);
  const page: EncounterPage = {
    leader:
      members.results.find((r) => r.character_id === e.leader)?.name ??
      "Party leader",
    due: e.due_ms ?? undefined,
    fled: e.fled_ms ?? undefined,
    characterId: target.id,
    encounter: e.id,
    state: e.state,
    at: e.occurred_ms,
    place: e.place,
    revision: e.revision,
    travelers: members.results.map((r) => r.name),
    more: history.results.length > 40,
    before: rows.at(-1)?.cursor,
    voices: members.results
      .filter((r) => r.player_id === player.id)
      .map((r) => ({ characterId: r.character_id, name: r.name })),
    lines: rows.reverse().map((r) => ({
      speaker: r.speaker,
      ...(r.actor === player.id && !r.assistant ? { mine: true } : {}),
      body: r.body,
      at: r.at,
      kind: r.kind,
      revision: r.revision,
      ...(dm && r.assistant ? { assistant: true as const } : {}),
    })),
    ...(dm
      ? {
          referee: {
            odds: e.odds,
            terrain: e.terrain,
            strength: e.travelers,
            deadline: e.deadline_ms,
            description: e.description ?? undefined,
            quantity: e.quantity ?? undefined,
            disposition: e.disposition ?? undefined,
          },
        }
      : {}),
  };
  return { ok: true, ...page };
}
export async function encounterAction(
  access: Access,
  input: Row,
  assistant = false,
) {
  const { db, player, target } = access;
  const {
    encounter: id,
    operation: op,
    revision,
    body,
    description,
    quantity,
    disposition,
  } = input;
  if (access.action === "encounter.read") return read(access, input);
  const dm = player.role === "dm";
  if (access.action === "encounter.seen") {
    const e = await subject(access, id);
    if (!positive(revision) || revision > e.revision) throw invalid();
    await access.batch([
      db
        .prepare(
          `INSERT INTO travel_seen(encounter,viewer,revision) VALUES(?,?,?) ON CONFLICT(encounter,viewer) DO UPDATE SET revision=max(revision,excluded.revision)`,
        )
        .bind(id, player.id, revision),
    ]);
    return { ok: true, characterId: target.id };
  }
  return characterCommand(
    access,
    input,
    async () => {
      const e = await subject(access, id);
      const opening = op === "pass" || op === "contact",
        closing = op === "end",
        privateRoll = op === "roll" && input.private === true;
      if (
        !dm &&
        (opening ||
          closing ||
          input.private ||
          (op !== "message" && op !== "roll"))
      )
        throw unavailable();
      if (
        !["pass", "contact", "message", "roll", "end"].includes(op) ||
        !Number.isSafeInteger(revision)
      )
        throw invalid();
      const now = Date.now();
      if (
        e.revision !== revision ||
        e.state !== (opening ? "waiting" : "contact") ||
        (opening && now >= e.deadline_ms)
      )
        throw stale();
      if (
        input.needsReply !== undefined &&
        (!dm ||
          typeof input.needsReply !== "boolean" ||
          (op !== "contact" && op !== "message"))
      )
        throw invalid();
      if (e.due_ms != null && e.due_ms <= now)
        throw new ApiError(
          409,
          "The reply window has closed. Refresh to check the outcome.",
        );
      if (e.fled_ms != null && (!dm || assistant || input.needsReply))
        throw new ApiError(
          409,
          "The DM will decide the outcome of the party’s flight.",
        );
      const statements = guard(
        db,
        `EXISTS(SELECT 1 FROM travel_encounters e JOIN travel_response r ON r.encounter=e.id WHERE e.id=? AND state=? AND revision=? AND (state<>'waiting' OR deadline_ms>?) AND (r.due_ms IS NULL OR r.due_ms>?))`,
        id,
        e.state,
        revision,
        now,
        now,
      );
      const next = revision + Number(op !== "pass" && !privateRoll);
      if (opening) {
        if (op === "contact" || description || quantity || disposition) {
          if (
            !text(description, 240) ||
            !positive(quantity) ||
            quantity > 1000000 ||
            !["friendly", "neutral", "hostile"].includes(disposition)
          )
            throw invalid();
        }
        statements.push(
          db
            .prepare(
              "UPDATE travel_encounters SET state=?,description=?,quantity=?,disposition=?,decided_by=?,assistant=?,decided_ms=?,revision=? WHERE id=?",
            )
            .bind(
              op === "pass" ? "passed" : "contact",
              description ?? null,
              quantity ?? null,
              disposition ?? null,
              player.id,
              Number(assistant),
              now,
              next,
              id,
            ),
        );
      } else if (!privateRoll)
        statements.push(
          db
            .prepare(
              "UPDATE travel_encounters SET state=?,revision=? WHERE id=?",
            )
            .bind(closing ? "closed" : "contact", next, id),
        );
      if (op !== "pass") {
        let line: string;
        if (op === "roll") {
          const expr = diceExpression(input.dice);
          if (!expr || (body !== undefined && !text(body, 120)))
            throw new ApiError(
              400,
              "Try 1d20, 2d6+3 or 1d100, with an optional short reason.",
            );
          const faces = Array.from({ length: expr.count }, () =>
            die(expr.sides),
          );
          line =
            (body ? body.trim() + " · " : "") +
            expr.label +
            " → " +
            (faces.reduce((a, b) => a + b, 0) + expr.modifier) +
            " [" +
            faces.join(", ") +
            "]";
        } else if (closing && !body) line = "The encounter has ended.";
        else if (text(body, 2000)) line = body.trim();
        else throw invalid();
        statements.push(
          db
            .prepare(
              `INSERT INTO travel_lines(encounter,revision,actor,character_id,speaker,assistant,kind,body,sent_ms) VALUES(?,?,?,?,?,?,?,?,?)`,
            )
            .bind(
              id,
              privateRoll ? null : next,
              player.id,
              dm ? null : target.id,
              dm ? "DM" : e.name,
              Number(assistant),
              op,
              line,
              now,
            ),
        );
      }
      if (
        dm &&
        (op === "contact" || op === "message") &&
        (input.needsReply ?? op === "contact")
      ) {
        statements.push(
          db
            .prepare("UPDATE travel_response SET due_ms=? WHERE encounter=?")
            .bind(now + 48 * 3600000, id),
        );
      } else if (closing || (!dm && target.id === e.leader)) {
        statements.push(
          db
            .prepare("UPDATE travel_response SET due_ms=NULL WHERE encounter=?")
            .bind(id),
        );
      }
      return { result: { revision: next }, statements };
    },
    changed,
  );
}
