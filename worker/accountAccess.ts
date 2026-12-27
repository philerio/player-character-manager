import { grantPermissions } from "../shared/accounts";
import { ApiError } from "./errors";
import type { Row } from "./ruleContext";

// The authorizing session, role, assignment, recipient and access revision
// must all still match when the single INSERT runs.
export async function setTreasuryAccess(
  db: D1Database,
  player: Row,
  char: string,
  input: Row,
  sessionHash: string,
  hash: string,
) {
  if (player.role !== "dm")
    throw new ApiError(403, "Only the DM can change treasury access.");
  const {
    commandId,
    treasuryAccountId,
    granteeId,
    permission,
    accessRevision,
  } = input;
  if (
    [commandId, treasuryAccountId, granteeId].some(
      (v) => typeof v !== "string" || !v.trim() || v.length > 200,
    ) ||
    !Number.isSafeInteger(accessRevision) ||
    accessRevision < 0 ||
    granteeId === char ||
    !grantPermissions.includes(permission)
  )
    throw new ApiError(400, "Invalid treasury permission or character.");
  const result = await db
    .prepare(
      `INSERT INTO account_access_events
    (account_id,owner_id,character_id,permission,reason,actor_id,command_id,request_hash)
    SELECT a.id,t.character_id,?,?,'DM',p.id,?,?
    FROM finance_accounts a JOIN territories t ON t.id=a.entity_id
    JOIN characters c ON c.id=t.character_id AND c.active=1
    JOIN players p ON p.id=? AND p.role='dm' AND p.active=1
    JOIN sessions s ON s.player_id=p.id AND s.token_hash=? AND s.expires_at>?
    WHERE a.id=? AND a.kind='territory' AND a.slot='primary' AND t.active=1 AND t.character_id=?
    AND coalesce((SELECT max(seq) FROM account_access_events WHERE account_id=a.id),0)=?
    AND CASE WHEN ?='none' THEN EXISTS(
      SELECT 1 FROM current_account_grants WHERE account_id=a.id AND character_id=?)
    ELSE EXISTS(
      SELECT 1 FROM characters r JOIN players u ON u.id=r.player_id
      WHERE r.id=? AND r.active=1 AND u.active=1 AND (u.role='dm' OR json_extract(u.data,'$.territoriesEnabled')=1))
    END
    ON CONFLICT(actor_id,command_id) DO NOTHING`,
    )
    .bind(
      granteeId,
      permission,
      commandId,
      hash,
      player.id,
      sessionHash,
      new Date().toISOString(),
      treasuryAccountId,
      char,
      accessRevision,
      permission,
      granteeId,
      granteeId,
    )
    .run();
  if (result.meta.changes) return;
  const prior = await db
    .prepare(
      "SELECT request_hash FROM account_access_events WHERE actor_id=? AND command_id=?",
    )
    .bind(player.id, commandId)
    .first<{ request_hash: string }>();
  if (prior?.request_hash !== hash)
    throw new ApiError(
      409,
      "Access changed or the character is ineligible. Refresh and check territory permissions.",
    );
}
