import { createContext, useContext } from "react";
import { deadlineLabel, type WorldCalendar } from "../../shared/worldClock";

// All screens share the header's public calendar. No extra requests per PC.
export const CalendarContext = createContext<WorldCalendar | undefined>(
  undefined,
);
export function useDeadline() {
  const calendar = useContext(CalendarContext);
  return (ms: number) => deadlineLabel(calendar, ms);
}
