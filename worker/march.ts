import { marchRate, type MarchSummary } from "../shared/party";
import type { LandTraveler } from "../shared/travelRates";
import { conveyance, normalSpeed, type Order } from "./conveyance";
import { checkAvailability, mapAdventureGuard } from "./availability";
import { ApiError } from "./errors";
import {
  guard,
  partyState,
  pinParty,
  roster,
  squads,
  type Member,
} from "./parties";
import type { SessionAccess } from "./permissions";
import { walkingProfile } from "./travel";

type Checks = D1PreparedStatement[];
export type March = {
  partyId: string | null;
  people: Member[];
  checks: Checks;
  summary?: MarchSummary;
  feed?: number;
  speed: number;
  travelers: LandTraveler[];
  drivers: Order[];
  count: number;
  stamp: unknown;
};
export const unavailable = (name: string) =>
  new ApiError(
    409,
    name +
      " is unable to travel. Ask their player to check availability, walking pace and carried load.",
  );
// This narrow reader is only constructed from an accepted roster. It cannot
// authorize writes or return a companion's private records to the leader.
export async function companion(
  access: SessionAccess,
  member: Pick<Member, "id" | "name" | "player_id">,
  checks: Checks,
) {
  const { db, action, player } = access;
  const scoped = {
    db,
    action,
    player,
    target: { id: member.id, player_id: member.player_id },
    requireCurrent: (sql: string, ...args: unknown[]) =>
      checks.push(...guard(db, sql, ...args)),
  };
  try {
    if (
      action === "world.walk" ||
      action === "dates.travel" ||
      action === "dates.travel.preview"
    ) {
      const key = crypto.randomUUID();
      checks.push(
        await mapAdventureGuard(scoped, key),
        db.prepare("DELETE FROM transaction_guards WHERE id=?").bind(key),
      );
    } else if (!(await checkAvailability(scoped)).access.mapAdventure)
      throw unavailable(member.name);
    return await conveyance(
      db,
      member.id,
      member.name,
      await walkingProfile(scoped),
      checks,
    );
  } catch {
    throw unavailable(member.name);
  }
}
export async function march(
  access: SessionAccess,
  hexId: string,
  version: number,
  profile: Awaited<ReturnType<typeof walkingProfile>>,
): Promise<March> {
  const {
    db,
    target: { id, player_id },
  } = access;
  const state = await partyState(db, id);
  pinParty(access, state);
  if (state.leader && state.leader !== id)
    throw new ApiError(
      409,
      "Your party leader starts the walk. Leave the party to travel independently.",
    );
  const checks: Checks = [];
  const people = state.id
    ? await roster(db, state.id)
    : [
        {
          id,
          player_id,
          name: state.name,
          token: "",
          data: state.data,
          escort: null,
          version,
          hex_id: hexId,
          site_id: null,
          cell_key: null,
        },
      ];
  if (!people.some((m) => m.id === id && m.version === version))
    throw new ApiError(409, "Refresh your party before departure.");
  let feed: number | undefined;
  let speed = Infinity,
    soldiers = 0;
  const travelers: LandTraveler[] = [],
    drivers: Order[] = [],
    modes: string[] = [];
  const stamps = [];
  for (const member of people) {
    if (member.hex_id !== hexId || !member.version)
      throw new ApiError(
        409,
        "All members must be in the same regional hex before departure.",
      );
    const travel =
      member.id === id
        ? await conveyance(db, id, member.name, profile, checks)
        : await companion(access, member, checks);
    travelers.push(...travel.party);
    if (member.id === id) feed = travel.feed;
    if (travel.driver) drivers.push(travel.driver);
    modes.push(member.name + " · " + travel.label);
    for (const t of travel.party)
      if (t.mode === "Foot") speed = Math.min(speed, t.inches!);
    if (member.id !== id) {
      if (access.action === "world.walk")
        checks.push(
          ...guard(
            db,
            "(SELECT token FROM geo_party_squads WHERE character_id=?) IS ?",
            member.id,
            member.escort,
          ),
        );
    }
    for (const a of squads(member.data)) {
      soldiers += a.men;
      speed = Math.min(speed, a.inches);
    }
    stamps.push([
      member.id,
      member.player_id,
      member.version,
      member.escort,
      member.name,
      travel.stamp,
    ]);
  }
  const count = people.length + soldiers;
  if (soldiers) travelers.push({ mode: "Foot", inches: speed });
  const base = normalSpeed(travelers);
  if (!base) throw new ApiError(409, "Check the party's walking pace.");
  const normal = marchRate(base, count);
  const summary =
    people.length > 1 || soldiers || travelers.some((t) => t.mode !== "Foot")
      ? {
          names: people.map((m) => m.name),
          soldiers,
          inches: Number.isFinite(speed) ? speed : 0,
          ...(travelers.some((t) => t.mode !== "Foot") ? { modes } : {}),
          normal,
          reduction: Number((base - normal).toFixed(3)),
        }
      : undefined;
  return {
    partyId: state.id,
    people,
    checks,
    summary,
    feed,
    speed: Number.isFinite(speed) ? speed : 0,
    travelers,
    drivers,
    count,
    stamp: [state.stamp, stamps],
  };
}
