import type { SessionAccess } from "./permissions";
import { ApiError } from "./errors";

type Actor = { id: string; site_admin: number; is_referee: number };
type Input = Record<string, unknown>;
type Game = {
  id: string;
  session_date: string;
  starting_time: string;
  rule_system: string;
  referee: string;
  venue: string;
  max_players: number;
  signup_count: number;
};
type Signup = {
  game_id: string;
  player_id: string;
  display_name: string;
  last_name: string;
  attended: number | null;
};

const text = (value: unknown, max: number, optional = false): string => {
  if (
    typeof value !== "string" ||
    value.trim().length > max ||
    (!optional && !value.trim())
  )
    throw new ApiError(400, "Check the game details and try again.");
  return value.trim();
};
export const clubToday = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
const gameId = (input: Input) => text(input.gameId, 100);

export const listClubGames = async (db: D1Database, actor?: Actor) => {
  const games = await db
    .prepare(
      "SELECT g.*, ((SELECT COUNT(*) FROM club_game_signups s WHERE s.game_id=g.id) + (SELECT COUNT(*) FROM club_game_guests cg WHERE cg.game_id=g.id)) AS signup_count FROM club_games g ORDER BY session_date, starting_time, id",
    )
    .all<Game>();
  const signups = actor
    ? await db
        .prepare(
          "SELECT s.game_id, s.player_id, COALESCE(json_extract(p.data,'$.displayName'),'') AS display_name, COALESCE(json_extract(p.data,'$.lastName'),'') AS last_name, s.attended FROM club_game_signups s JOIN players p ON p.id=s.player_id ORDER BY s.signed_up_at, s.player_id",
        )
        .all<Signup>()
    : { results: [] as Signup[] };
  const guests = actor
    ? await db
        .prepare(
          "SELECT cg.id, cg.game_id, cg.first_name, cg.last_name, cg.attended, k.id AS key_id, k.key_hint, k.expires_at AS key_expires_at FROM club_game_guests cg LEFT JOIN guest_access_keys k ON k.id=cg.guest_key_id ORDER BY cg.added_at, cg.id",
        )
        .all<{
          id: string;
          game_id: string;
          first_name: string;
          last_name: string;
          attended: number;
          key_id: string | null;
          key_hint: string | null;
          key_expires_at: string | null;
        }>()
    : { results: [] };
  const members =
    actor && (actor.site_admin === 1 || actor.is_referee === 1)
      ? await db
          .prepare(
            "SELECT id, COALESCE(json_extract(data,'$.displayName'),'') AS name FROM players WHERE active=1 ORDER BY name COLLATE NOCASE, id",
          )
          .all<{ id: string; name: string }>()
      : null;
  return {
    ok: true,
    ...(members ? { members: members.results } : {}),
    games: games.results.map((game) => ({
      id: game.id,
      sessionDate: game.session_date,
      startingTime: game.starting_time,
      ruleSystem: game.rule_system,
      referee: game.referee,
      venue: game.venue,
      maxPlayers: game.max_players,
      signupCount: game.signup_count,
      signedUp:
        !!actor &&
        signups.results.some(
          (s) => s.game_id === game.id && s.player_id === actor.id,
        ),
      players: [
        ...signups.results
          .filter((s) => s.game_id === game.id)
          .map((s) => ({
            id: s.player_id,
            name: s.display_name,
            ...(actor && (actor.is_referee === 1 || actor.site_admin === 1)
              ? { attended: s.attended !== 0, lastName: s.last_name }
              : {}),
          })),
        ...guests.results
          .filter((guest) => guest.game_id === game.id)
          .map((guest) => ({
            id: guest.id,
            name: `${guest.first_name} ${guest.last_name}`,
            isGuest: true,
            ...(actor && (actor.is_referee === 1 || actor.site_admin === 1)
              ? {
                  attended: guest.attended === 1,
                  guestKey: guest.key_id
                    ? {
                        id: guest.key_id,
                        hint: guest.key_hint,
                        permanent: guest.key_expires_at === null,
                      }
                    : null,
                }
              : {}),
          })),
      ],
    })),
  };
};

export const clubScheduleAction = async (
  db: D1Database,
  access: SessionAccess,
  action: string,
  input: Input,
) => {
  const actor = access.player;
  if (action === "club.schedule.list") return listClubGames(db, actor);
  if (action === "club.schedule.signup") {
    const row = await access.first(
      db
        .prepare(
          "INSERT INTO club_game_signups(game_id,player_id,attended) SELECT id, ?, 1 FROM club_games WHERE id=? AND ((SELECT COUNT(*) FROM club_game_signups WHERE game_id=club_games.id)+(SELECT COUNT(*) FROM club_game_guests WHERE game_id=club_games.id))<max_players AND session_date>=? ON CONFLICT(game_id,player_id) DO NOTHING RETURNING game_id",
        )
        .bind(actor.id, gameId(input), clubToday()),
    );
    if (!row)
      throw new ApiError(
        409,
        "The game is full, unavailable, or you are already signed up.",
      );
    return { ok: true };
  }
  if (action === "club.schedule.withdraw") {
    const result = await access.run(
      db
        .prepare(
          "DELETE FROM club_game_signups WHERE game_id=? AND player_id=? AND EXISTS (SELECT 1 FROM club_games WHERE id=? AND session_date>=?)",
        )
        .bind(gameId(input), actor.id, gameId(input), clubToday()),
    );
    if (!result.meta.changes)
      throw new ApiError(409, "Unable to withdraw from this game.");
    return { ok: true };
  }

  if (action === "club.schedule.removePlayer") {
    if (
      (typeof input.guestId === "string") ===
      (typeof input.playerId === "string")
    )
      throw new ApiError(400, "Choose a player or guest.");
    const guest = typeof input.guestId === "string";
    const result = await access.run(
      db
        .prepare(
          guest
            ? "DELETE FROM club_game_guests WHERE game_id=? AND id=?"
            : "DELETE FROM club_game_signups WHERE game_id=? AND player_id=?",
        )
        .bind(gameId(input), text(guest ? input.guestId : input.playerId, 100)),
    );
    if (!result.meta.changes) throw new ApiError(404, "Sign-up not found.");
    return { ok: true };
  }
  if (action === "club.schedule.addPlayer") {
    const row = await access.first(
      db
        .prepare(
          "INSERT INTO club_game_signups(game_id,player_id,attended) SELECT g.id, p.id, 1 FROM club_games g JOIN players p ON p.id=? AND p.active=1 WHERE g.id=? ON CONFLICT(game_id,player_id) DO NOTHING RETURNING game_id",
        )
        .bind(text(input.playerId, 100), gameId(input)),
    );
    if (!row)
      throw new ApiError(
        409,
        "The player is unavailable or already signed up.",
      );
    return { ok: true };
  }
  if (action === "club.schedule.addGuest") {
    const firstName = text(input.firstName, 80);
    const lastName = text(input.lastName, 80);
    const row = await access.first(
      db
        .prepare(
          "INSERT INTO club_game_guests(id,game_id,first_name,last_name) SELECT ?,id,?,? FROM club_games WHERE id=? RETURNING id",
        )
        .bind(crypto.randomUUID(), firstName, lastName, gameId(input)),
    );
    if (!row) throw new ApiError(404, "Game not found.");
    return { ok: true };
  }
  if (action === "club.schedule.attendance") {
    if (typeof input.attended !== "boolean")
      throw new ApiError(400, "Invalid attendance status.");
    if (
      (typeof input.guestId === "string") ===
      (typeof input.playerId === "string")
    )
      throw new ApiError(400, "Choose a player or guest.");
    const guest = typeof input.guestId === "string";
    const result = await access.run(
      db
        .prepare(
          guest
            ? "UPDATE club_game_guests SET attended=? WHERE game_id=? AND id=?"
            : "UPDATE club_game_signups SET attended=? WHERE game_id=? AND player_id=?",
        )
        .bind(
          Number(input.attended),
          gameId(input),
          text(guest ? input.guestId : input.playerId, 100),
        ),
    );
    if (!result.meta.changes) throw new ApiError(404, "Sign-up not found.");
    return { ok: true };
  }
  if (action === "club.schedule.delete") {
    const result = await access.run(
      db.prepare("DELETE FROM club_games WHERE id=?").bind(gameId(input)),
    );
    if (!result.meta.changes) throw new ApiError(404, "Game not found.");
    return { ok: true };
  }
  if (action !== "club.schedule.create" && action !== "club.schedule.update")
    throw new ApiError(400, "Unknown schedule action.");
  const date = text(input.sessionDate, 10),
    time = text(input.startingTime, 5);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    Number.isNaN(Date.parse(date + "T00:00:00Z")) ||
    new Date(date + "T00:00:00Z").toISOString().slice(0, 10) !== date ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)
  )
    throw new ApiError(400, "Enter a valid date and time.");
  if (
    !Number.isInteger(input.maxPlayers) ||
    Number(input.maxPlayers) < 1 ||
    Number(input.maxPlayers) > 100
  )
    throw new ApiError(400, "Maximum players must be between 1 and 100.");
  const values = [
    date,
    time,
    text(input.ruleSystem, 80),
    text(input.referee, 80),
    text(input.venue, 120, true),
    Number(input.maxPlayers),
  ];
  if (action === "club.schedule.create") {
    const id = crypto.randomUUID();
    await access.run(
      db
        .prepare(
          "INSERT INTO club_games(id,session_date,starting_time,rule_system,referee,venue,max_players,created_by) VALUES(?,?,?,?,?,?,?,?)",
        )
        .bind(id, ...values, actor.id),
    );
    return { ok: true, id };
  }
  const result = await access.run(
    db
      .prepare(
        "UPDATE club_games SET session_date=?,starting_time=?,rule_system=?,referee=?,venue=?,max_players=? WHERE id=? AND (max_players=? OR ((SELECT COUNT(*) FROM club_game_signups WHERE game_id=club_games.id)+(SELECT COUNT(*) FROM club_game_guests WHERE game_id=club_games.id))<=?)",
      )
      .bind(
        ...values,
        gameId(input),
        Number(input.maxPlayers),
        Number(input.maxPlayers),
      ),
  );
  if (!result.meta.changes)
    throw new ApiError(
      409,
      "Game not found or maximum players is below the current sign-up count.",
    );
  return { ok: true };
};
