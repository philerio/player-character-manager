import {
  activeGrantSql,
  requireGrant,
  type BotBinding,
  type BotGrant,
} from "./botConnection";
import { topics, type Topic } from "./botLookupSchema";
import { readCampaign, readCharacter } from "./botLookupReads";
import { digest, type CampaignReader } from "./permissions";
import { ApiError } from "./errors";
import type { Row } from "./ruleContext";
import { withBotDeadline } from "../shared/botDeadline";

const denied = () =>
  new ApiError(403, "A verified personal DM request is required.");
const invalid = () =>
  new ApiError(400, "Check the lookup topic, filters and page.");
const unavailable = () =>
  new ApiError(403, "This record is unavailable to the current DM.");

function validate(input: Row, grant: BotGrant) {
  const { topic, grantRevision, page, after } = input;
  if (grantRevision !== grant.revision) throw denied();
  if (typeof topic !== "string" || !Object.hasOwn(topics, topic))
    throw invalid();
  const allowed = topics[topic as Topic];
  for (const k of Object.keys(input)) {
    if (k === "topic" || k === "grantRevision") continue;
    if (!allowed.includes(k)) throw invalid();
    if (
      k !== "page" &&
      k !== "after" &&
      (typeof input[k] !== "string" ||
        !input[k].trim() ||
        input[k].trim() !== input[k] ||
        input[k].length > 120 ||
        /[\x00-\x1f]/.test(input[k]))
    )
      throw invalid();
  }
  if (
    (allowed.includes("characterId") && !input.characterId) ||
    (["thread", "proprietor", "chat", "map", "loyalty"].includes(topic) &&
      !input.recordId) ||
    (topic === "npcs" && !input.search) ||
    (page !== undefined &&
      (!Number.isSafeInteger(page) || page < 0 || page > 100000000))
  )
    throw invalid();
  if (after !== undefined) {
    if (["thread", "reviews", "chats", "chat"].includes(topic)) {
      if (!Number.isSafeInteger(after) || after < 1) throw invalid();
    } else {
      const fields =
        topic === "mail"
          ? ["time", "messageId"]
          : topic === "events"
            ? ["at", "id"]
            : ["at", "key"];
      if (
        !after ||
        typeof after !== "object" ||
        Array.isArray(after) ||
        Object.keys(after).length !== 2 ||
        !fields.every((k) => Object.hasOwn(after, k)) ||
        JSON.stringify(after).length > 1000
      )
        throw invalid();
    }
  }
  return topic as Topic;
}

// The bearer credential can be shared between bots. A trusted service must
// independently identify the personal caller and consume a one-use proof
// bound to this DM, grant, operation and exact arguments. Fail closed.
export async function verifyPersonal(
  env: BotBinding,
  grant: BotGrant,
  proof: string | null,
  input: Row,
  operation:
    | "lookupCampaign"
    | "prepareDraft"
    | "provisionerStock"
    | "travelEncounter"
    | "replyToPlayer"
    | "saveMapDraft",
) {
  if (
    input.grantRevision !== grant.revision ||
    !env.CAMPAIGN_BOT_CALLER ||
    !proof ||
    !/^[a-zA-Z0-9_-]{32,256}$/.test(proof) ||
    proof === env.CAMPAIGN_BOT_KEY ||
    proof === env.CAMPAIGN_BOT_WEBHOOK_KEY
  )
    throw denied();
  const requestHash = await digest(JSON.stringify([operation, input]));
  try {
    const verifier = env.CAMPAIGN_BOT_CALLER;
    const receipt = await withBotDeadline(3000, (signal) =>
      verifier.fetch("https://campaign-caller.invalid/consume", {
        method: "POST",
        redirect: "manual",
        signal,
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + proof,
        },
        body: JSON.stringify({
          dmId: grant.dmId,
          grantRevision: grant.revision,
          requestHash,
        }),
      }),
    );
    if (receipt.status !== 204) throw denied();
  } catch {
    throw denied();
  }
}

export async function lookupCampaign(
  db: D1Database,
  env: BotBinding,
  grant: BotGrant,
  proof: string | null,
  input: Row,
) {
  if (!env.CAMPAIGN_BOT_CALLER || !proof) throw denied();
  const topic = validate(input, grant);
  await verifyPersonal(env, grant, proof, input, "lookupCampaign");
  await requireGrant(db, env, grant);
  // Reuse service-owned visibility checks without a user login or any
  // session write helpers. Alias p is shared with the mail membership guard.
  const conditions = ["p.id=?", "p.role='dm'", "p.active=1", activeGrantSql];
  const args: unknown[] = [grant.dmId, grant.revision, grant.dmId];
  const reader: CampaignReader = {
    db,
    player: { role: "dm", id: grant.dmId },
    requireCurrent(sql, ...params) {
      conditions.push("(" + sql + ")");
      args.push(...params);
    },
  };
  const asOf = Date.now();
  let data: unknown;
  try {
    if (input.characterId) {
      const target = await db
        .prepare(
          `SELECT c.id,c.player_id FROM characters c JOIN players u ON u.id=c.player_id
        WHERE c.id=? AND c.active=1 AND u.active=1 AND u.role='player'`,
        )
        .bind(input.characterId)
        .first<{ id: string; player_id: string }>();
      if (!target) throw unavailable();
      reader.requireCurrent(
        `EXISTS(SELECT 1 FROM notice_owners c JOIN players u ON c.player_id=u.id
        WHERE c.character_id=? AND c.player_id=? AND u.role='player')`,
        target.id,
        target.player_id,
      );
      data = await readCharacter({ ...reader, target }, topic, input);
    } else data = await readCampaign(reader, topic, input);
  } catch (error) {
    if (error instanceof ApiError)
      throw error.status === 400 ? invalid() : unavailable();
    throw error;
  }
  if (
    !(await db
      .prepare("SELECT 1 FROM players p WHERE " + conditions.join(" AND "))
      .bind(...args)
      .first())
  )
    throw unavailable();
  const result = { ok: true, private: true, topic, asOf, data };
  if (new TextEncoder().encode(JSON.stringify(result)).byteLength > 256 * 1024)
    throw new ApiError(413, "Result too large. Narrow the search.");
  return result;
}
