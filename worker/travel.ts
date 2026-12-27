import type { SharedHex } from "../shared/geography";
import { sheetLoad } from "../shared/sheetLoad";
import { walkingRates, type PaceReport } from "../shared/travelRates";
import {
  regionSteps,
  regionMiles,
  regionTerrain,
  regionalLink,
  landLegs,
} from "../shared/travelMap";
import { journeyAt } from "../shared/travelTime";
import { readGear } from "./gear";
import { loadCharacterSheet } from "./characterSheets";
import { readConditions } from "./conditions";
import { readWorldCalendar } from "./worldCalendar";
import { ApiError } from "./errors";
import type { SessionAccess } from "./permissions";

// This reference reads public geography and the authorized sheet. It never
// opens a purse, refreshes a discovery, loads a DM draft or starts a trip.
export async function walkingProfile(
  access: Pick<
    SessionAccess,
    "db" | "target" | "player" | "action" | "requireCurrent"
  >,
) {
  const characterId = access.target.id;
  const [sheet, conditions, gear, { calendar, asOf }] = await Promise.all([
    loadCharacterSheet(access),
    readConditions(access, false),
    readGear(access),
    readWorldCalendar(access.db),
  ]);
  if (sheet.revision !== conditions.sheetRevision)
    throw new ApiError(409, "The sheet changed. Refresh the walking pace.");
  if (
    access.action === "world.walk" ||
    access.action === "world.scout" ||
    access.action === "dates.travel" ||
    access.action === "dates.travel.preview"
  ) {
    // Pin every input used to compute a departure's speed through the write.
    access.requireCurrent(
      `(SELECT max(revision) FROM character_sheets WHERE character_id=?)=?
       AND coalesce((SELECT max(revision) FROM condition_events WHERE character_id=?),0)=?
       AND coalesce((SELECT max(revision) FROM gear_events WHERE character_id=?),0)=?
       AND (SELECT t.pp+t.gp+t.sp+t.cp FROM finance_accounts a JOIN account_totals t ON t.account_id=a.id
         WHERE a.kind='character' AND a.slot='primary' AND a.entity_id=?) IS ?`,
      characterId,
      sheet.revision,
      characterId,
      conditions.revision,
      characterId,
      gear.revision,
      characterId,
      gear.purse,
    );
  }
  const { speed, speedText, load } = sheetLoad(sheet, conditions, gear);
  const daily = walkingRates(speed);
  const report: PaceReport & { ok: true } = {
    ok: true,
    characterId,
    asOf,
    movement: speedText,
  };
  if (load?.overloaded)
    report.issue = "Overloaded. Reduce the carried load before walking.";
  else if (load?.personal.missing.length)
    report.issue =
      "Check the sheet and carried load. Missing details include " +
      load.personal.missing.slice(0, 3).join(", ") +
      ".";
  else if (speed === 0) report.issue = "No walking movement available.";
  else if (!daily) report.issue = "This movement needs a DM ruling.";
  else report.daily = daily;

  return {
    speed,
    report,
    calendar,
    gear,
    load: load!,
    weightLb: sheet.fields.weightLb,
  };
}
export async function walkingPace(
  access: SessionAccess,
  origin: string | undefined,
  selected?: string,
) {
  if (
    selected !== undefined &&
    (typeof selected !== "string" || !selected || selected.length > 120)
  )
    throw new ApiError(400, "Choose a regional hex.");
  const [{ speed, report, calendar }, { results }] = await Promise.all([
    walkingProfile(access),
    access.db
      .prepare(
        `SELECT id AS hexId,code,grid_col AS "column",half_row AS halfRow FROM geo_hexes WHERE region_id='damocles' AND id IN (?,?)`,
      )
      .bind(origin ?? null, selected ?? null)
      .all<SharedHex>(),
  ]);
  const a = results.find((h) => h.hexId === origin),
    b = results.find((h) => h.hexId === selected);
  if ((origin && !a) || (selected && !b))
    throw new ApiError(400, "Choose a regional hex.");
  report.origin = a?.code;
  report.selected = b?.code;
  report.terrain = b && regionTerrain(b);
  const { asOf } = report;
  if (!a || !b) return report;
  const steps = regionSteps(a, b);
  if (steps === undefined) return report;
  report.directMiles = steps * regionMiles;
  if (steps !== 1) return report;
  const link = regionalLink(a, b);
  if ("reason" in link) {
    report.step = { via: "Direct crossing", reason: link.reason };
    return report;
  }
  const via =
    link.road === "Kingsroad"
      ? "Kingsroad" + (link.bridgeSite ? " · Bridge at " + link.bridgeSite : "")
      : link.from === link.to
        ? link.from
        : link.from + " to " + link.to;
  report.step = { via };
  if (!report.daily) return report;
  const trip = landLegs(link, [{ mode: "Foot", inches: speed }]);
  if ("reason" in trip) report.step.reason = trip.reason;
  else {
    const { days, arrival } = journeyAt(calendar, trip.legs, asOf, asOf);
    report.step = { via, days, arrival };
  }
  return report;
}
