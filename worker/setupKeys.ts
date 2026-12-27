import type { SessionAccess } from "./permissions";
import { ApiError } from "./errors";
import { tokenHash } from "./accounts";

export async function setupKeysAction(
  db: D1Database,
  access: SessionAccess,
  action: string,
  input: Record<string, unknown>,
) {
  const actor = access.player;
  const now = new Date().toISOString();
  if (action === "site.keys.list") {
    const rows = await db
      .prepare(
        "SELECT id,key_hint AS hint,created_at AS createdAt,expires_at AS expiresAt,CASE WHEN used_at IS NOT NULL THEN 'used' WHEN revoked_at IS NOT NULL THEN 'revoked' WHEN expires_at<=? THEN 'expired' ELSE 'active' END AS status FROM member_setup_keys ORDER BY created_at DESC,id",
      )
      .bind(now)
      .all();
    return { ok: true, keys: rows.results };
  }
  if (action === "site.keys.create") {
    if (
      typeof input.expiresAt !== "string" ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(input.expiresAt)
    )
      throw new ApiError(400, "Enter a valid expiration date and time.");
    const expiry = new Date(input.expiresAt);
    if (
      !Number.isFinite(expiry.getTime()) ||
      expiry.toISOString() !== input.expiresAt ||
      expiry.getTime() <= Date.now()
    )
      throw new ApiError(400, "Expiration must be in the future.");
    const bytes = crypto.getRandomValues(new Uint8Array(24));
    const secret = btoa(String.fromCharCode(...bytes))
      .replaceAll("+", "-")
      .replaceAll("/", "_")
      .replaceAll("=", "");
    const id = crypto.randomUUID(),
      hint = secret.slice(-4);
    const row = await access.first(
      db
        .prepare(
          "INSERT INTO member_setup_keys(id,key_hash,key_hint,created_at,expires_at,created_by) SELECT ?,?,?,?,?,id FROM players WHERE id=? AND active=1 AND site_admin=1 RETURNING id",
        )
        .bind(
          id,
          await tokenHash(secret),
          hint,
          now,
          input.expiresAt,
          actor.id,
        ),
    );
    if (!row) throw new ApiError(403, "Site administrator access required.");
    return {
      ok: true,
      key: {
        id,
        hint,
        createdAt: now,
        expiresAt: input.expiresAt,
        status: "active",
      },
      secret,
    };
  }
  if (
    typeof input.keyId !== "string" ||
    !input.keyId ||
    input.keyId.length > 120
  )
    throw new ApiError(400, "Invalid setup key.");
  if (action === "site.keys.delete") {
    const deleted = await access.first(
      db
        .prepare(
          "DELETE FROM member_setup_keys WHERE id=? AND EXISTS(SELECT 1 FROM players WHERE id=? AND active=1 AND site_admin=1) RETURNING id",
        )
        .bind(input.keyId, actor.id),
    );
    if (!deleted) throw new ApiError(404, "Setup key not found.");
    return { ok: true };
  }
  const row = await access.first(
    db
      .prepare(
        "UPDATE member_setup_keys SET revoked_at=? WHERE id=? AND used_at IS NULL AND revoked_at IS NULL AND expires_at>? AND EXISTS(SELECT 1 FROM players WHERE id=? AND active=1 AND site_admin=1) RETURNING id",
      )
      .bind(now, input.keyId, now, actor.id),
  );
  if (!row) throw new ApiError(404, "Active setup key not found.");
  return { ok: true };
}
