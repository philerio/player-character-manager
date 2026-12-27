import { CalendarDays } from "lucide-react";
import { useContext, useEffect, useState } from "react";
import { CalendarContext } from "../app/deadlines";
import { worldMoment, type WorldCalendar } from "../../shared/worldClock";
import { campaignNow } from "../app/campaignClock";
import { loadWorldCalendar } from "../google-sheets-api";
import { deferredViews } from "./deferredViews";

const Calendar = deferredViews(
  "campaign calendar",
  () => import("./CampaignCalendar"),
).view(
  (m) => m.CampaignCalendar,
  (p) => p.close(),
);

export function CalendarButton({
  online,
  onCalendar,
  availability,
}: {
  online: boolean;
  availability?: string;
  onCalendar: (calendar?: WorldCalendar) => void;
}) {
  const calendar = useContext(CalendarContext);
  const [instant, tick] = useState(0);
  const [open, show] = useState(false);
  const [failed, fail] = useState(false);
  const [attempt, retry] = useState(0);

  useEffect(() => {
    let live = true,
      timer = 0,
      request = 0;
    function update() {
      window.clearTimeout(timer);
      if (document.hidden || !live) return;
      const now = campaignNow();
      tick(now);
      timer = window.setTimeout(update, 60000 - (now % 60000) + 10);
    }
    function sync() {
      update();
      if (!online || document.hidden) return;
      const current = ++request;
      fail(false);
      void loadWorldCalendar().then(
        ({ calendar }) => {
          if (!live || current !== request) return;
          if (
            calendar?.version !== 1 ||
            !Array.isArray(calendar.months) ||
            calendar.months.length !== 12 ||
            !Array.isArray(calendar.weekdays) ||
            calendar.weekdays.length !== 7 ||
            !Array.isArray(calendar.holidays)
          ) {
            fail(true);
            return;
          }
          try {
            worldMoment(calendar, campaignNow());
          } catch {
            fail(true);
            return;
          }
          onCalendar(calendar);
          update();
        },
        () => {
          if (live && current === request) fail(true);
        },
      );
    }
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => {
      live = false;
      onCalendar(undefined);
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [online, attempt, onCalendar]);

  const now = calendar && worldMoment(calendar, instant);
  const label =
    calendar && now
      ? calendar.months[now.month - 1] +
        " " +
        now.day +
        ", " +
        calendar.era +
        " " +
        now.year
      : "Calendar";
  const estimated = failed || !online;
  return (
    <>
      <button
        className="campaign-date"
        aria-label={"Campaign calendar, " + label}
        type="button"
        aria-haspopup="dialog"
        onClick={() => show(true)}
      >
        <span>
          <CalendarDays size={16} aria-hidden />
          <span>
            {calendar && now ? (
              <>
                {calendar.months[now.month - 1]} {now.day}
                <span className="campaign-era">
                  , {calendar.era} {now.year}
                </span>
              </>
            ) : (
              label
            )}
          </span>
        </span>
        {now && (
          <time>
            {estimated ? "≈ " : ""}
            {String(now.hour).padStart(2, "0")}:
            {String(now.minute).padStart(2, "0")} ET
          </time>
        )}
      </button>
      {open && (
        <Calendar
          availability={availability}
          calendar={calendar}
          now={now}
          estimated={estimated}
          retry={() => retry((n) => n + 1)}
          close={() => show(false)}
        />
      )}
    </>
  );
}
