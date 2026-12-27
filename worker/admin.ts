import type { SessionAccess } from "./permissions";
import { ApiError } from "./errors";
import type { Row } from "./ruleContext";
export const adminActions = new Set([
  "campaign.update",
  "player.access.update",
  "discord.webhook.update",
  "discord.thread.update",
]);
export function validWebhook(value: unknown) {
  if (typeof value !== "string" || value.length > 600)
    throw new ApiError(400, "Enter a valid Discord webhook URL.");
  if (!value.trim()) return "";
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ApiError(400, "Enter a valid Discord webhook URL.");
  }
  if (
    url.protocol !== "https:" ||
    !["discord.com", "discordapp.com"].includes(url.hostname) ||
    url.port ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !/^\/api\/webhooks\/\d{17,20}\/[A-Za-z0-9_-]+$/.test(url.pathname)
  )
    throw new ApiError(400, "Enter a Discord webhook URL from discord.com.");
  return url.toString();
}
export async function adminAction(
  db: D1Database,
  input: Row,
  action: string,
  access: SessionAccess,
) {
  const record = (
    area: "roster" | "campaign",
    action: string,
    reference: string,
    target: string,
    detail: string,
    ...args: string[]
  ) =>
    db
      .prepare(
        `INSERT INTO dm_actions(actor_id,area,action,reference,target,detail) SELECT ?,?,?,?,${target},${detail}`,
      )
      .bind(access.player.id, area, action, reference, ...args);
  const playerName =
    "(SELECT coalesce(nullif(json_extract(data,'$.displayName'),''),id) FROM players WHERE id=?)";
  if (action === "campaign.update") {
    if (
      typeof input.campaignName !== "string" ||
      !input.campaignName.trim() ||
      input.campaignName.length > 120
    )
      throw new ApiError(
        400,
        "Enter a campaign name of 120 characters or fewer.",
      );
    const name = input.campaignName.trim();
    await access.batch([
      record(
        "campaign",
        "Campaign renamed",
        "campaignName",
        "'Campaign'",
        "coalesce((SELECT value FROM settings WHERE key='campaignName'),'Unset')||' → '||?",
        name,
      ),
      db
        .prepare(
          "INSERT INTO settings(key,value) VALUES('campaignName',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        )
        .bind(name),
    ]);
    return { ok: true, campaignName: name };
  }
  if (action === "discord.thread.update") {
    const thread = String(input.threadId || "").trim();
    if (thread && !/^\d{17,20}$/.test(thread))
      throw new ApiError(400, "Enter a valid Discord thread ID.");
    const result = await access.batch([
      db
        .prepare(
          "UPDATE characters SET data=json_set(data,'$.discordThreadId',?),version=version+1 WHERE id=? AND active=1 RETURNING id,player_id,data,version,EXISTS(SELECT 1 FROM discord_webhooks w WHERE w.player_id=characters.player_id) AS webhook_configured",
        )
        .bind(thread, String(input.characterId || "")),
      record(
        "campaign",
        "Discord thread changed",
        input.characterId,
        "(SELECT coalesce(json_extract(data,'$.name'),id) FROM characters WHERE id=?)",
        "?",
        input.characterId,
        thread ? "Configured" : "Removed",
      ),
    ]);
    const row = result[0].results[0];
    if (!row) throw new ApiError(404, "Character not found.");
    return { ok: true, characterRow: row };
  }
  const target = String(input.targetPlayerId || "");
  if (
    !(await db
      .prepare("SELECT id FROM players WHERE id=? AND active=1")
      .bind(target)
      .first())
  )
    throw new ApiError(404, "Player account not found.");
  if (action === "player.access.update") {
    if (typeof input.territoriesEnabled !== "boolean")
      throw new ApiError(400, "Select whether territories are enabled.");
    access.requireCurrent(
      "EXISTS(SELECT 1 FROM players WHERE id=? AND active=1)",
      target,
    );
    const result = await access.batch([
      record(
        "roster",
        "Territory access changed",
        target,
        playerName,
        "(SELECT CASE WHEN json_extract(data,'$.territoriesEnabled') THEN 'Enabled' ELSE 'Disabled' END FROM players WHERE id=?)||' → '||?",
        target,
        target,
        input.territoriesEnabled ? "Enabled" : "Disabled",
      ),
      db
        .prepare(
          "UPDATE players SET data=json_set(data,'$.territoriesEnabled',json(?)) WHERE id=? AND active=1 RETURNING *",
        )
        .bind(String(input.territoriesEnabled), target),
    ]);
    const row = result[1].results[0];
    return { ok: true, playerRow: row };
  }
  const url = validWebhook(input.webhookUrl);
  const audit = record(
    "campaign",
    "Discord webhook changed",
    target,
    playerName,
    "?",
    target,
    url ? "Configured" : "Removed",
  );
  if (url)
    await access.batch([
      audit,
      db
        .prepare(
          "INSERT INTO discord_webhooks(player_id,url) VALUES(?,?) ON CONFLICT(player_id) DO UPDATE SET url=excluded.url",
        )
        .bind(target, url),
      db
        .prepare(
          "UPDATE notification_outbox SET status='pending',next_attempt_at=?,lease_until=NULL WHERE status='blocked' AND character_id IN(SELECT id FROM characters WHERE player_id=?)",
        )
        .bind(new Date().toISOString(), target),
    ]);
  else
    await access.batch([
      audit,
      db.prepare("DELETE FROM discord_webhooks WHERE player_id=?").bind(target),
    ]);
  return { ok: true, configured: !!url };
}
