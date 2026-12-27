import type { SharedHex } from "../shared/geography";
import { regionTerrain, groundType } from "../shared/travelMap";
import { walkingRates } from "../shared/travelRates";
import { scoutTrip } from "../shared/scouting";
import { ApiError } from "./errors";
import { readWorldCalendar } from "./worldCalendar";

export async function timeScouts(
  db: D1Database,
  at: { hexId: string } | { territoryId: string },
  origin: string,
  destination: string,
  group: { men: number; inches: number }[],
) {
  const inches = Math.min(...group.map((g) => g.inches));
  if (!walkingRates(inches))
    throw new ApiError(
      400,
      "Check each scout’s armor and walking speed before departure.",
    );
  const [{ calendar }, hex] = await Promise.all([
    readWorldCalendar(db),
    db
      .prepare(
        `SELECT id AS hexId,grid_col AS "column",half_row AS halfRow FROM geo_hexes WHERE id=${
          "hexId" in at
            ? "?"
            : "(SELECT hex_id FROM geo_territories WHERE territory_id=?)"
        }`,
      )
      .bind("hexId" in at ? at.hexId : at.territoryId)
      .first<SharedHex>(),
  ]);
  const terrain = hex && regionTerrain(hex);
  const grade = terrain ? groundType(terrain) : "Normal";
  if (!grade)
    throw new ApiError(400, "Foot scouts need land on the regional map.");
  const searchDays = 1 + Math.floor(Math.random() * 3);
  const started = Date.now();
  const trip = scoutTrip(
    calendar,
    started,
    origin,
    destination,
    grade,
    inches,
    group.reduce((n, g) => n + g.men, 0),
    searchDays,
  );
  return { started, searchDays, trip };
}
