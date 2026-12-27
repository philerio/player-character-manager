import { coinsPerPound } from "../shared/coins";
import { grainDays, type GearBook } from "../shared/gear";
import { movement } from "../shared/movement";
import { mounts, type TravelChoice, type Animal } from "../shared/transport";
import { groundRate, type LandTraveler } from "../shared/travelRates";
import { ApiError } from "./errors";
import { cargoLoad, changed } from "./cargo";
import { loadAccount } from "./financialAccounts";
import { guard } from "./parties";
import type { walkingProfile } from "./travel";

export function animals(book: GearBook): Animal[] {
  return movement(book, 0).mounts.flatMap(({ item, stats, known, missing }) =>
    stats
      ? [
          {
            id: item.id,
            name: item.name,
            breed: mounts[item.catalogId!],
            quantity: item.quantity,
            pack: known,
            missing: !!missing.length,
            normal: stats[1],
            maximum: stats[2],
          },
        ]
      : [],
  );
}
function invalid(message: string): never {
  throw new ApiError(409, message);
}
export function travelLoad(
  book: GearBook,
  weightLb: number | undefined,
  choice: TravelChoice,
  used: number | undefined,
): LandTraveler[] {
  if (choice?.mode === "Foot") return [];
  const drive = choice?.mode === "Drive";
  if (!drive && choice?.mode !== "Ride" && choice?.mode !== "Lead")
    return invalid("Choose how to travel.");
  if (
    drive &&
    (!Array.isArray(choice.team) ||
      choice.team.length !== 1 ||
      used === undefined)
  )
    return invalid("Hitch a draft horse to your wagon here.");
  const load = movement(book, 0);
  const animal = load.mounts.find(
    (m) => m.item.id === (drive ? choice.team[0] : choice.mount),
  );
  const code = animal?.item.catalogId;
  if (!animal || !code || !animal.stats || (drive && code !== "e090"))
    return invalid("Choose an available horse or pony from Gear.");
  if (animal.item.quantity !== 1)
    return invalid("Record each riding or pack animal separately in Gear.");
  if (animal.missing.length)
    return invalid("Missing pack weight · " + animal.missing.join(", "));
  let total = animal.known;
  if (choice.mode === "Ride") {
    if (!weightLb)
      return invalid("Enter body weight on the character sheet before riding.");
    if (load.personal.missing.length)
      return invalid(
        "Check your carried gear weights and open Wallet before riding.",
      );
    total += weightLb * coinsPerPound + load.personal.known;
  }
  if (total > animal.stats[2])
    return invalid(
      animal.item.name +
        " exceeds its limit of " +
        animal.stats[2] +
        " cn. Unload before traveling.",
    );
  const horse: LandTraveler = { mode: mounts[code], load: total };
  return drive ? [horse, { mode: "Wagon", load: used! }] : [horse];
}
export async function readChoice(db: D1Database, id: string) {
  const row = await db
    .prepare(
      "SELECT token,choice,wagon FROM geo_transport_choices WHERE character_id=?",
    )
    .bind(id)
    .first<{ token: string; choice: string; wagon: string | null }>();
  const choice: TravelChoice = row ? JSON.parse(row.choice) : { mode: "Foot" };
  return { token: row?.token ?? null, choice };
}
export type Order = {
  pc: string;
  name: string;
  wagon: string;
  revision: number;
};
export async function conveyance(
  db: D1Database,
  id: string,
  name: string,
  profile: Awaited<ReturnType<typeof walkingProfile>>,
  checks: D1PreparedStatement[],
) {
  const { choice, token } = await readChoice(db, id);
  checks.push(
    ...guard(
      db,
      "(SELECT token FROM geo_transport_choices WHERE character_id=?) IS ?",
      id,
      token,
    ),
  );
  const { gear, speed, report, weightLb } = profile;
  if (choice.mode !== "Foot") {
    const mount = choice.mode === "Drive" ? choice.team[0] : choice.mount;
    const free =
      "NOT EXISTS(SELECT 1 FROM stable_boardings WHERE character_id=? AND mount=? AND picked_day IS NULL)";
    if (
      !(
        await db
          .prepare("SELECT " + free + " available")
          .bind(id, mount)
          .first<{ available: number }>()
      )?.available
    )
      throw new ApiError(409, "Collect your mount before travelling.");
    checks.push(...guard(db, free, id, mount));
  }
  if (
    choice.mode !== "Ride" &&
    choice.mode !== "Drive" &&
    (report.issue || !speed)
  )
    throw new ApiError(409, report.issue ?? "Check walking speed.");
  if (
    (choice.mode === "Ride" || choice.mode === "Drive") &&
    speed === 0 &&
    !profile.load.overloaded
  )
    throw new ApiError(409, "No movement available.");
  let used: number | undefined, driver: Order | undefined;
  let grain = 0;
  if (choice.mode === "Drive") {
    const wagon = await db
      .prepare(
        "SELECT w.revision,w.items FROM geo_transport_wagons w JOIN geo_transport_here h ON h.wagon=w.id AND h.character_id=w.owner WHERE w.owner=? AND w.id=?",
      )
      .bind(id, choice.wagon)
      .first<{ revision: number; items: string }>();
    if (!wagon)
      throw new ApiError(
        409,
        "Return to your wagon or select another travel mode.",
      );
    const account = await loadAccount(db, choice.wagon);
    const items = JSON.parse(wagon.items);
    used = cargoLoad(items, account.balance);
    grain = grainDays(items);
    driver = { pc: id, name, wagon: choice.wagon, revision: wagon.revision };
    checks.push(
      ...guard(
        db,
        "EXISTS(SELECT 1 FROM geo_transport_wagons WHERE id=? AND owner=? AND revision=?)",
        choice.wagon,
        id,
        wagon.revision,
      ),
    );
  }
  const party = travelLoad(gear, weightLb, choice, used);
  if (choice.mode === "Foot" || choice.mode === "Lead")
    party.push({ mode: "Foot", inches: speed });
  const label =
    choice.mode === "Drive"
      ? "Wagon"
      : choice.mode === "Foot"
        ? "On foot"
        : (choice.mode === "Lead" ? "Leading " : "Riding ") + party[0].mode;
  return {
    party,
    label,
    driver,
    feed:
      choice.mode === "Foot"
        ? undefined
        : grain +
          grainDays(
            gear.items,
            choice.mode === "Drive" ? choice.team[0] : choice.mount,
          ),
    stamp: [token, driver?.revision ?? null, party],
  };
}
export function normalSpeed(party: LandTraveler[]) {
  return Math.min(
    ...party.map((t) => {
      const r = groundRate(t, "Normal");
      if ("reason" in r) throw changed();
      return r.milesPerDay;
    }),
  );
}
