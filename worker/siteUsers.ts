import type { SessionAccess } from "./permissions";
import { ApiError } from "./errors";

type UserRow = {
  id: string;
  email: string;
  active: number;
  role: string;
  site_admin: number;
  club_role: string;
  is_referee: number;
  data: string;
};
const publicUser = (row: UserRow) => ({
  id: row.id,
  email: row.email,
  displayName: String(JSON.parse(row.data).displayName || ""),
  active: row.active === 1,
  campaignRole: row.role,
  isSiteAdmin: row.site_admin === 1,
  clubRole: row.club_role,
  isReferee: row.is_referee === 1,
});
export async function siteUsersAction(
  db: D1Database,
  access: SessionAccess,
  action: string,
  input: Record<string, unknown>,
) {
  const actor = access.player;
  if (action === "site.users.list") {
    const rows = await db
      .prepare(
        "SELECT id,email,active,role,site_admin,club_role,is_referee,data FROM players p WHERE p.active=1 OR NOT EXISTS(SELECT 1 FROM roster_changes r WHERE r.player_id=p.id AND r.operation='delete') ORDER BY email COLLATE NOCASE",
      )
      .all<UserRow>();
    return { ok: true, users: rows.results.map(publicUser) };
  }
  if (
    typeof input.userId !== "string" ||
    !input.userId ||
    input.userId.length > 120 ||
    typeof input.isSiteAdmin !== "boolean" ||
    typeof input.clubRole !== "string" ||
    !["recruit", "player", "officer"].includes(input.clubRole) ||
    typeof input.isReferee !== "boolean"
  )
    throw new ApiError(400, "Invalid role selection.");
  if (input.userId === actor.id && !input.isSiteAdmin)
    throw new ApiError(400, "You cannot remove your own administrator access.");
  const user = await db
    .prepare(
      "SELECT id,email,active,role,site_admin,club_role,is_referee,data FROM players WHERE id=?",
    )
    .bind(input.userId)
    .first<UserRow>();
  if (!user) throw new ApiError(404, "User not found.");
  if (!user.active)
    throw new ApiError(400, "Inactive accounts cannot be changed.");
  const updated = await access.first<UserRow>(
    db
      .prepare(
        "UPDATE players SET site_admin=?,club_role=?,is_referee=? WHERE id=? AND active=1 AND EXISTS (SELECT 1 FROM players actor WHERE actor.id=? AND actor.active=1 AND actor.site_admin=1) AND (?=1 OR site_admin=0 OR (SELECT COUNT(*) FROM players WHERE active=1 AND site_admin=1)>1) RETURNING id,email,active,role,site_admin,club_role,is_referee,data",
      )
      .bind(
        input.isSiteAdmin ? 1 : 0,
        input.clubRole,
        input.isReferee ? 1 : 0,
        input.userId,
        actor.id,
        input.isSiteAdmin ? 1 : 0,
      ),
  );
  if (!updated)
    throw new ApiError(
      409,
      "Unable to update roles. Refresh the page and try again.",
    );
  return { ok: true, user: publicUser(updated) };
}
