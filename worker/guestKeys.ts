import { ApiError } from "./errors";
import { authRateLimit, tokenHash } from "./accounts";
import { clubToday } from "./clubSchedule";

type Actor = { id: string; site_admin: number };
type Input = Record<string, unknown>;
const validKeyId = (value: unknown) => {
  if (typeof value !== "string" || !value || value.length > 100)
    throw new ApiError(400, "Invalid guest key.");
  return value;
};
export const guestKeysAction = async (
  db: D1Database,
  actor: Actor,
  action: string,
  input: Input,
) => {
  if (actor.site_admin !== 1)
    throw new ApiError(403, "Site administrator access required.");
  const now = new Date().toISOString();
  if (action === "site.guestKeys.list") {
    const rows = await db
      .prepare(
        "SELECT id,key_hint AS hint,created_at AS createdAt,expires_at AS expiresAt,first_name AS firstName,last_name AS lastName,CASE WHEN revoked_at IS NOT NULL THEN 'revoked' WHEN expires_at IS NOT NULL AND expires_at<=? THEN 'expired' ELSE 'active' END AS status FROM guest_access_keys ORDER BY created_at DESC,id",
      )
      .bind(now)
      .all();
    return { ok: true, keys: rows.results };
  }
  if (action === "site.guestKeys.create") {
    const expiry = input.expiresAt;
    if (
      expiry !== null &&
      (typeof expiry !== "string" ||
        !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(expiry) ||
        !Number.isFinite(Date.parse(expiry)) ||
        new Date(expiry).toISOString() !== expiry ||
        Date.parse(expiry) <= Date.now())
    )
      throw new ApiError(
        400,
        "Choose a future expiration date or a permanent key.",
      );
    const secret = btoa(
      String.fromCharCode(...crypto.getRandomValues(new Uint8Array(24))),
    )
      .replaceAll("+", "-")
      .replaceAll("/", "_")
      .replaceAll("=", "");
    const id = crypto.randomUUID(),
      hint = secret.slice(-4);
    const row = await db
      .prepare(
        "INSERT INTO guest_access_keys(id,key_hash,key_hint,created_at,expires_at,created_by) SELECT ?,?,?,?,?,id FROM players WHERE id=? AND active=1 AND site_admin=1 RETURNING id",
      )
      .bind(id, await tokenHash(secret), hint, now, expiry, actor.id)
      .first();
    if (!row) throw new ApiError(403, "Site administrator access required.");
    return {
      ok: true,
      secret,
      key: {
        id,
        hint,
        createdAt: now,
        expiresAt: expiry,
        firstName: null,
        lastName: null,
        status: "active",
      },
    };
  }
  if (action === "site.guestKeys.updateName") {
    const keyId = validKeyId(input.keyId);
    if (
      typeof input.firstName !== "string" ||
      typeof input.lastName !== "string" ||
      !input.firstName.trim() ||
      !input.lastName.trim() ||
      input.firstName.trim().length > 80 ||
      input.lastName.trim().length > 80
    )
      throw new ApiError(400, "Enter the guest's first and last name.");
    const first = input.firstName.trim(),
      last = input.lastName.trim();
    const result = await db.batch([
      db
        .prepare(
          "UPDATE guest_access_keys SET first_name=?, last_name=? WHERE id=? AND first_name IS NOT NULL AND EXISTS(SELECT 1 FROM players WHERE id=? AND active=1 AND site_admin=1)",
        )
        .bind(first, last, keyId, actor.id),
      db
        .prepare(
          "UPDATE club_game_guests SET first_name=?, last_name=? WHERE guest_key_id=? AND EXISTS(SELECT 1 FROM players WHERE id=? AND active=1 AND site_admin=1)",
        )
        .bind(first, last, keyId, actor.id),
    ]);
    if (!result[0].meta.changes)
      throw new ApiError(404, "Guest key not found or not yet used.");
    return { ok: true };
  }
  if (action === "site.guestKeys.revoke") {
    const row = await db
      .prepare(
        "UPDATE guest_access_keys SET revoked_at=? WHERE id=? AND revoked_at IS NULL AND EXISTS(SELECT 1 FROM players WHERE id=? AND active=1 AND site_admin=1) RETURNING id",
      )
      .bind(now, validKeyId(input.keyId), actor.id)
      .first();
    if (!row)
      throw new ApiError(404, "Guest key not found or already revoked.");
    return { ok: true };
  }
  throw new ApiError(400, "Unknown guest key action.");
};

export const guestScheduleAction = async (
  db: D1Database,
  action: string,
  input: Input,
  ip: string,
) => {
  await authRateLimit(db, ip, "guest.schedule", 100);
  if (
    typeof input.guestKey !== "string" ||
    !/^[A-Za-z0-9_-]{32}$/.test(input.guestKey) ||
    typeof input.gameId !== "string" ||
    !input.gameId ||
    input.gameId.length > 100
  )
    throw new ApiError(400, "Check the guest key and game.");
  const hash = await tokenHash(input.guestKey),
    now = new Date().toISOString();
  if (action === "guest.schedule.withdraw") {
    const row = await db
      .prepare(
        "DELETE FROM club_game_guests WHERE game_id=? AND guest_key_id IN (SELECT id FROM guest_access_keys WHERE key_hash=? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>?)) AND EXISTS(SELECT 1 FROM club_games WHERE id=? AND session_date>=?) RETURNING id",
      )
      .bind(input.gameId, hash, now, input.gameId, clubToday())
      .first();
    if (!row)
      throw new ApiError(409, "Unable to withdraw. Check the key and game.");
    return { ok: true };
  }
  if (action !== "guest.schedule.signup")
    throw new ApiError(400, "Unknown guest action.");
  if (
    typeof input.firstName !== "string" ||
    typeof input.lastName !== "string" ||
    !input.firstName.trim() ||
    !input.lastName.trim() ||
    input.firstName.trim().length > 80 ||
    input.lastName.trim().length > 80
  )
    throw new ApiError(400, "Enter your first and last name.");
  const first = input.firstName.trim(),
    last = input.lastName.trim();
  const row = await db
    .prepare(
      "INSERT INTO club_game_guests(id,game_id,first_name,last_name,guest_key_id) SELECT ?,g.id,COALESCE(k.first_name,?),COALESCE(k.last_name,?),k.id FROM club_games g JOIN guest_access_keys k ON k.key_hash=? AND k.revoked_at IS NULL AND (k.expires_at IS NULL OR k.expires_at>?) AND (k.first_name IS NULL OR (k.first_name=? COLLATE NOCASE AND k.last_name=? COLLATE NOCASE)) WHERE g.id=? AND g.session_date>=? AND (SELECT COUNT(*) FROM club_game_signups s WHERE s.game_id=g.id)+(SELECT COUNT(*) FROM club_game_guests cg WHERE cg.game_id=g.id)<g.max_players ON CONFLICT DO NOTHING RETURNING id",
    )
    .bind(
      crypto.randomUUID(),
      first,
      last,
      hash,
      now,
      first,
      last,
      input.gameId,
      clubToday(),
    )
    .first();
  if (!row)
    throw new ApiError(
      409,
      "Unable to sign up. Check the key, name, and game availability.",
    );
  return { ok: true };
};
