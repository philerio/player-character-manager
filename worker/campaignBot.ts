import {
  feedLimit,
  type CampaignEvent,
  type EventPage,
} from "../shared/campaignBot";
import { ApiError } from "./errors";
import { digest, type SessionAccess } from "./permissions";
import type { Row } from "./ruleContext";
import { reviewChanges } from "./sheetReviews";
import {
  configured,
  connection,
  pairedDm,
  requireGrant,
  type BotBinding,
} from "./botConnection";
import { handleBotMcp } from "./botMcp";
import { confirmSync, readWork, resumeWork } from "./botSync";
import { readBotHealth } from "./botHealth";
import { lookupCampaign } from "./botLookup";
import { proposeDraft } from "./botDrafts";
import { botStock } from "./botStock";
import { botEncounters } from "./botEncounters";
import { botAction } from "./botActions";
const badInput = () => new ApiError(400, "Check the Campaign Bot request.");
const conflict = () =>
  new ApiError(409, "Campaign Bot access changed. Refresh before saving.");
function fields(input: Row, allowed: string[]) {
  if (Object.keys(input).some((k) => !allowed.includes(k))) throw badInput();
}
// A consumer stores the cursor with its upserts. Reading never advances a
// server-side cursor, so a second request after a lost response remains safe.
async function eventPage(db: D1Database, after: number): Promise<EventPage> {
  if (!Number.isSafeInteger(after) || after < 0) throw badInput();
  const { results } = await db
    .prepare(
      "SELECT seq,event_id,revision,title,day,world_day,body,outcomes FROM bot_approved_events WHERE seq>? ORDER BY seq LIMIT ?",
    )
    .bind(after, feedLimit + 1)
    .all<Row>();
  const rows = results.slice(0, feedLimit);
  return {
    next: rows.at(-1)?.seq ?? after,
    more: results.length > feedLimit,
    events: rows.map((r): CampaignEvent => ({
      id: r.event_id,
      revision: r.revision,
      title: r.title,
      day: r.day,
      worldDay: r.world_day,
      summary: r.body,
      outcomes: JSON.parse(r.outcomes),
    })),
  };
}

// Check the immutable approval, including after a later revision supersedes it.
// A restored database can reuse a sequence number for an unrelated event.
async function approvalMark(db: D1Database, seq: number) {
  if (!seq) return "";
  const row = await db
    .prepare(
      "SELECT id,revision,saved_ms,request_hash FROM campaign_entries WHERE seq=? AND state='approved'",
    )
    .bind(seq)
    .first<Row>();
  if (!row) return null;
  return digest(
    JSON.stringify([
      "approved-v1",
      seq,
      row.id,
      row.revision,
      row.saved_ms,
      row.request_hash,
    ]),
  );
}

const mismatch = () =>
  new ApiError(
    409,
    "Campaign history changed. Check the source before resuming.",
  );

async function verifyPosition(
  db: D1Database,
  after: number,
  checkpoint: unknown,
) {
  if (
    !Number.isSafeInteger(after) ||
    after < 0 ||
    typeof checkpoint !== "string" ||
    (after === 0 ? checkpoint !== "" : !/^[A-Za-z0-9_-]{43}=$/.test(checkpoint))
  )
    throw badInput();
  if ((await approvalMark(db, after)) !== checkpoint) throw mismatch();
}

async function readEvents(db: D1Database, args: Row, grantRevision: number) {
  fields(args, ["after", "checkpoint", "grantRevision"]);
  const { after = 0, checkpoint } = args;
  if (args.grantRevision !== undefined && args.grantRevision !== grantRevision)
    throw conflict();
  // Cursor-only clients and the DM preview retain the original page shape.
  if (checkpoint === undefined)
    return { ok: true, ...(await eventPage(db, after)) };
  await verifyPosition(db, after, checkpoint);
  const page = await eventPage(db, after);
  const nextMark =
    page.next === after ? checkpoint : await approvalMark(db, page.next);
  if (nextMark === null) throw mismatch();
  return { ok: true, after, checkpoint: nextMark, ...page };
}

// A DM can inspect the exact feed locally even when no key exists.
// Never take a secret or a destination URL from a browser.
export async function administerBot(
  access: SessionAccess,
  input: Row,
  env: BotBinding,
) {
  const { db, player } = access;
  if (player.role !== "dm") throw new ApiError(403, "DM only.");
  const common = ["action", "accessKey", "sessionToken"];
  if (access.action === "chronicle.bot") {
    fields(input, [...common, "after", "health"]);
    if (input.health !== undefined && input.health !== true) throw badInput();
    const grant = await connection(db, env);
    access.requireCurrent(
      "coalesce((SELECT max(revision) FROM bot_delegations),0)=?",
      grant.revision,
    );
    return {
      ok: true,
      configured: configured(env),
      pairing: !pairedDm(env)
        ? "unassigned"
        : pairedDm(env) === player.id
          ? "self"
          : "other",
      ...grant,
      // A failure in the optional report must not hide the emergency switch.
      ...(input.health
        ? {
            health: await readBotHealth(db, env, player.id, grant).catch(() => {
              console.error(
                JSON.stringify({ event: "bot_health_unavailable" }),
              );
              return null;
            }),
          }
        : {}),
      ...(input.after === undefined
        ? {}
        : { preview: await eventPage(db, input.after) }),
    };
  }
  fields(input, [...common, "commandId", "enabled", "expectedRevision"]);
  const { commandId, enabled, expectedRevision } = input;
  if (
    typeof enabled !== "boolean" ||
    !Number.isSafeInteger(expectedRevision) ||
    expectedRevision < 0 ||
    expectedRevision >= Number.MAX_SAFE_INTEGER ||
    typeof commandId !== "string" ||
    !/^[\w-]{1,120}$/.test(commandId)
  )
    throw badInput();
  const revision = expectedRevision + 1;
  const receipt = async () => {
    const old = await db
      .prepare(
        "SELECT revision,enabled FROM bot_delegations WHERE actor_id=? AND command_id=?",
      )
      .bind(player.id, commandId)
      .first<Row>();
    if (old && (old.revision !== revision || Boolean(old.enabled) !== enabled))
      throw conflict();
    return !!old;
  };
  const result = { ok: true, revision, enabled };
  if (await receipt()) return result;
  // Only the paired DM can authorize. Any current DM can revoke.
  if (enabled && player.id !== pairedDm(env))
    throw new ApiError(403, "Only the paired DM can enable Campaign Bot.");
  const current = await connection(db, env);
  if (current.revision !== expectedRevision || current.enabled === enabled) {
    if (await receipt()) return result;
    throw conflict();
  }
  try {
    await access.run(
      db
        .prepare(
          "INSERT INTO bot_delegations(revision,actor_id,command_id,enabled) VALUES(?,?,?,?)",
        )
        .bind(revision, player.id, commandId, Number(enabled)),
    );
  } catch (e) {
    if (await receipt()) return result;
    if (/constraint|Bot delegation changed/i.test(String(e))) throw conflict();
    throw e;
  }
  return result;
}

// Key authentication is performed by the Worker, separately from delegated
// permission. No bot route dispatches player or DM session actions.
export async function campaignBot(
  db: D1Database,
  env: BotBinding,
  path: string,
  input: Row,
  headers: Headers,
  protocol: string | null,
  proof: string | null = null,
) {
  if (
    ![
      "/campaign-bot/events",
      "/campaign-bot/changes",
      "/campaign-bot/review",
      "/campaign-bot/work",
      "/campaign-bot/resume",
      "/campaign-bot/confirm",
      "/campaign-bot/mcp",
      "/campaign-bot/lookup",
      "/campaign-bot/drafts",
      "/campaign-bot/reply",
      "/campaign-bot/encounter",
      "/campaign-bot/map-draft",
    ].includes(path)
  )
    throw new ApiError(404, "Unknown bot operation.");
  const grant = await requireGrant(db, env);
  const run = async (operation: string, args: Row) => {
    if (
      operation === "/campaign-bot/reply" ||
      operation === "/campaign-bot/map-draft"
    )
      return botAction(
        db,
        env,
        grant,
        proof,
        args,
        operation === "/campaign-bot/map-draft",
      );
    if (operation === "/campaign-bot/stock")
      return botStock(db, env, grant, proof, args);
    if (operation === "/campaign-bot/encounter")
      return botEncounters(db, env, grant, proof, args);
    if (operation === "/campaign-bot/drafts")
      return proposeDraft(db, env, grant, proof, args);
    if (operation === "/campaign-bot/lookup")
      return lookupCampaign(db, env, grant, proof, args);
    if (operation === "/campaign-bot/events")
      return readEvents(db, args, grant.revision);
    if (operation === "/campaign-bot/work") {
      fields(args, []);
      return readWork(db, grant, !!env.CAMPAIGN_BOT_CALLER);
    }
    if (operation === "/campaign-bot/resume") {
      fields(args, ["grantRevision", "pauseId"]);
      if (!Number.isSafeInteger(args.grantRevision) || args.grantRevision < 1)
        throw badInput();
      if (args.grantRevision !== grant.revision) throw conflict();
      return resumeWork(db, grant, args.pauseId);
    }
    if (operation === "/campaign-bot/confirm") {
      fields(args, ["grantRevision", "after", "checkpoint"]);
      const { grantRevision, after, checkpoint } = args;
      if (
        !Number.isSafeInteger(grantRevision) ||
        grantRevision < 1 ||
        !Number.isSafeInteger(after) ||
        after < 1
      )
        throw badInput();
      if (grantRevision !== grant.revision) throw conflict();
      await verifyPosition(db, after, checkpoint);
      return confirmSync(db, grant, after);
    }
    return reviewChanges(db, operation, args, grant);
  };
  const result =
    path === "/campaign-bot/mcp"
      ? await handleBotMcp(
          input,
          headers,
          protocol,
          run,
          !!env.CAMPAIGN_BOT_CALLER,
        )
      : new Response(JSON.stringify(await run(path, input)), { headers });
  await requireGrant(db, env, grant);
  return result;
}
