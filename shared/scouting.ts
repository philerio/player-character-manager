import { marchRate } from "./party";
import { cellMiles, localSteps } from "./travelMap";
import { grades, walkingRates, type Ground } from "./travelRates";
import { afterSearch, arrivalTime, marchingStart } from "./travelTime";
import type { WorldCalendar } from "./worldClock";

export type ScoutTrip = {
  origin: string;
  miles: number;
  milesPerDay: number;
  departure: number;
  arrival: number;
  searched: number;
  due: number;
};

export function scoutPhase(t: ScoutTrip, now: number) {
  if (now >= t.due) return "Returned";
  if (now < t.departure) return "Awaiting departure";
  if (now < t.arrival) return "Traveling out";
  if (now < t.searched) return "Searching";
  return "Returning";
}

// Scouts can enter fog. Their timetable must be independent of anything
// in hidden cells, including inhabitants, secret paths and water crossings.
export function scoutTrip(
  calendar: WorldCalendar,
  now: number,
  origin: string,
  destination: string,
  grade: Ground,
  inches: number,
  people: number,
  searchDays: number,
): ScoutTrip {
  const steps = localSteps(origin, destination);
  const rates = walkingRates(inches);
  if (steps === undefined || !rates)
    throw new RangeError("Check the scouting location and walking pace.");
  const miles = steps * cellMiles;
  const milesPerDay = marchRate(rates[grades.indexOf(grade)], people);
  const departure = marchingStart(calendar, now).departure;
  const arrival = arrivalTime(calendar, departure, miles / milesPerDay);
  const searched = afterSearch(calendar, arrival, searchDays);
  const due = arrivalTime(calendar, searched, miles / milesPerDay);
  return { origin, miles, milesPerDay, departure, arrival, searched, due };
}
