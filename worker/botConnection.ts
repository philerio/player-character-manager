import { ApiError } from "./errors";
import type { Delegation } from "../shared/campaignBot";

export interface BotBinding {
  CAMPAIGN_BOT_DM_ID?: string;
  CAMPAIGN_BOT_KEY?: string;
  CAMPAIGN_BOT_WEBHOOK_KEY?: string;
  // Only a host-supplied service can receive a signal. The local app has none.
  CAMPAIGN_BOT_WAKE?: Pick<Fetcher, "fetch">;
  // Independent trusted issuer for one personal, request-bound instruction.
  // Only the disposable test harness supplies this service in development.
  CAMPAIGN_BOT_CALLER?: Pick<Fetcher, "fetch">;
}

// Only the server mapping identifies the delegate. Ignore identity claims in
// connector metadata, tool arguments and request headers. A personal
// lookup proof must match this same server-selected DM.
export function pairedDm(env: BotBinding) {
  const id = env.CAMPAIGN_BOT_DM_ID;
  return id && id.length <= 256 && !/\s/.test(id) ? id : undefined;
}
function validKey(key?: string): key is string {
  return !!key && key.length >= 32 && key.length <= 256 && !/\s/.test(key);
}
export function configured(env: BotBinding) {
  const key = env.CAMPAIGN_BOT_KEY;
  return (
    !!pairedDm(env) && validKey(key) && key !== env.CAMPAIGN_BOT_WEBHOOK_KEY
  );
}

export const revoked = () =>
  new ApiError(403, "Campaign Bot access is off or has changed.");

export type BotGrant = { dmId: string; revision: number };

export async function connection(db: D1Database, env: BotBinding) {
  // Look up the newest row *before* testing authority. Filtering earlier could
  // resurrect an older grant after a different DM switched the connection off.
  const row = await db
    .prepare(
      `SELECT g.revision,g.enabled,g.actor_id,p.active,p.role
     FROM bot_delegations g LEFT JOIN players p ON p.id=g.actor_id
     ORDER BY g.revision DESC LIMIT 1`,
    )
    .first<{
      revision: number;
      enabled: number;
      actor_id: string;
      active: number | null;
      role: string | null;
    }>();
  const setting: Delegation = {
    revision: row?.revision ?? 0,
    enabled: row?.enabled === 1,
  };
  const granted =
    setting.enabled &&
    configured(env) &&
    row?.actor_id === pairedDm(env) &&
    row?.role === "dm" &&
    row.active === 1;
  return { ...setting, granted };
}

export async function requireGrant(
  db: D1Database,
  env: BotBinding,
  expected?: BotGrant,
): Promise<BotGrant> {
  const dmId = pairedDm(env);
  const { granted, revision } = await connection(db, env);
  if (
    !dmId ||
    !granted ||
    (expected && (expected.revision !== revision || expected.dmId !== dmId))
  )
    throw revoked();
  return { dmId, revision };
}

// Used by both sync progress writes and exact sheet decisions.
export const activeGrantSql = `EXISTS(SELECT 1 FROM bot_delegations g JOIN players dm ON dm.id=g.actor_id
 WHERE g.revision=? AND g.revision=(SELECT max(revision) FROM bot_delegations)
 AND g.enabled=1 AND dm.id=? AND dm.active=1 AND dm.role='dm')`;

// Test the same limit at a review's commit and when showing the DM queue.
// A fresh permission period never inherits an earlier one's pause.
export const botPausedSql = `EXISTS(SELECT 1 FROM settings s
 JOIN bot_delegations g ON g.revision=(SELECT max(revision) FROM bot_delegations)
 WHERE s.key='backend.botSync' AND g.enabled=1 AND CASE WHEN json_valid(s.value) THEN
 json_extract(s.value,'$.grantRevision')=g.revision AND
 (json_extract(s.value,'$.pauseId') IS NOT NULL OR
 json_extract(s.value,'$.retryAt')>unixepoch('subsec')*1000) ELSE 0 END)`;

export function canWake(env: BotBinding) {
  return (
    configured(env) &&
    validKey(env.CAMPAIGN_BOT_WEBHOOK_KEY) &&
    !!env.CAMPAIGN_BOT_WAKE
  );
}

// No campaign data or API credential travels in this signal.
export async function prepareBotWakeup(
  db: D1Database,
  env: BotBinding,
  grant: BotGrant,
) {
  const key = env.CAMPAIGN_BOT_WEBHOOK_KEY;
  if (!validKey(key) || key === env.CAMPAIGN_BOT_KEY)
    throw new ApiError(503, "Campaign Bot alerts are disabled.");
  await requireGrant(db, env, grant);
  return {
    method: "POST",
    headers: {
      Authorization: "Bearer " + key,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ type: "campaign.work.available" }),
  };
}
