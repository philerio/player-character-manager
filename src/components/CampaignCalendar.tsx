import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import {
  civilDayMs,
  dateAt,
  dayOfWeek,
  holidaysFor,
  moonIndex,
  ordinalDay,
  type WorldCalendar,
  type WorldMoment,
} from "../../shared/worldClock";
import "./CampaignCalendar.css";

type Props = {
  calendar?: WorldCalendar;
  availability?: string;
  now?: WorldMoment;
  estimated: boolean;
  retry: () => void;
  close: () => void;
};

export function CampaignCalendar({
  availability,
  calendar,
  now,
  estimated,
  retry,
  close,
}: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return createPortal(
    <dialog
      className="world-calendar"
      aria-label="Campaign calendar"
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="cal-window">
        <header className="cal-head">
          <div>
            <span>Campaign calendar</span>
            {availability && (
              <small className="cal-availability">{availability}</small>
            )}
            {calendar && now && (
              <strong>
                {
                  calendar.weekdays[
                    dayOfWeek(
                      ordinalDay(calendar, now.year, now.month, now.day),
                    ) - 1
                  ]
                }
                , {calendar.months[now.month - 1]} {now.day}, {calendar.era}{" "}
                {now.year}
              </strong>
            )}
          </div>
          {now && (
            <time>
              {estimated ? "Estimated · " : ""}
              {String(now.hour).padStart(2, "0")}:
              {String(now.minute).padStart(2, "0")} ET
            </time>
          )}
          <button aria-label="Close calendar" onClick={close}>
            <X size={21} />
          </button>
        </header>
        {calendar && now ? (
          <Month calendar={calendar} now={now} />
        ) : (
          <div className="cal-loading" role="status">
            {estimated ? (
              <>
                <p>
                  Calendar unavailable. Check your connection and try again.
                </p>
                <button onClick={retry}>Retry</button>
              </>
            ) : (
              "Loading calendar…"
            )}
          </div>
        )}
      </div>
    </dialog>,
    document.body,
  );
}

const phases = [
  "New moon",
  "Waxing crescent",
  "First quarter",
  "Waxing gibbous",
  "Full moon",
  "Waning gibbous",
  "Last quarter",
  "Waning crescent",
];
const realDate = new Intl.DateTimeFormat("en-US", {
  month: "long",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});
const realMonth = new Intl.DateTimeFormat("en-US", {
  month: "long",
  timeZone: "UTC",
});
function Moon({ phase }: { phase: number }) {
  // The sunlit side grows from the right, then fades on the left.
  const waxing = phase < 4;
  const x = phase === 2 || phase === 6 ? 0 : 5;
  return (
    <svg className="cal-moon" viewBox="0 0 20 20" aria-hidden="true">
      <circle
        cx="10"
        cy="10"
        r="9"
        fill={phase === 4 ? "#ffe2a1" : "#44384a"}
      />
      {phase !== 0 && phase !== 4 && (
        <path
          fill="#ffe2a1"
          d={`M10 1 A9 9 0 0 ${waxing ? 1 : 0} 10 19 A${x} 9 0 0 ${phase === 3 || phase === 7 ? 1 : 0} 10 1Z`}
        />
      )}
      <circle cx="10" cy="10" r="9" fill="none" stroke="#836749" />
    </svg>
  );
}

function Month({
  calendar: c,
  now,
}: {
  calendar: WorldCalendar;
  now: WorldMoment;
}) {
  const today = ordinalDay(c, now.year, now.month, now.day);
  const [picked, pick] = useState<number>();
  const [typedDate, setTypedDate] = useState<string>();
  const [annual, list] = useState(false);
  const index = picked ?? today;
  const { year, month, day } = dateAt(c, index);
  const first = ordinalDay(c, year, month, 1),
    end = ordinalDay(c, year, month + 1, 1);
  const phase = moonIndex(c, index);
  const holidays = holidaysFor(c, year);
  const on = (i: number) => holidays.filter((e) => i >= e.first && i <= e.last);
  const current = on(index);
  const label = (i: number) => {
    const d = dateAt(c, i);
    return c.months[d.month - 1] + " " + d.day;
  };
  const y = year - c.startYear + c.epochYear;
  const upcoming = [...holidays, ...(y < 9999 ? holidaysFor(c, year + 1) : [])]
    .filter((e) => e.first > index)
    .slice(0, 3);
  const jump = (i?: number) => {
    pick(i);
    list(false);
  };
  const change = (n: number) => {
    const m = month + (annual ? 12 : 1) * n;
    pick(
      Math.min(ordinalDay(c, year, m, day), ordinalDay(c, year, m + 1, 1) - 1),
    );
  };
  const blocked = (n: number) =>
    n < 0
      ? year <= 1 && (annual || month === 1)
      : y >= 9999 && (annual || month === 12);
  return (
    <>
      <div className="cal-nav">
        <div className="cal-step">
          <button
            onClick={() => change(-1)}
            disabled={blocked(-1)}
            aria-label={annual ? "Previous year" : "Previous month"}
          >
            <ChevronLeft />
          </button>
          <h2 aria-live="polite">
            {annual ? "Holidays" : c.months[month - 1]}{" "}
            <span>
              {c.era} {year}
            </span>
          </h2>
          <button
            onClick={() => change(1)}
            disabled={blocked(1)}
            aria-label={annual ? "Next year" : "Next month"}
          >
            <ChevronRight />
          </button>
        </div>
        <div className="cal-tools">
          <button onClick={() => jump()}>Today</button>
          <button onClick={() => list(!annual)}>
            {annual ? "Month" : "All holidays"}
          </button>
          <label>
            Real date
            <input
              type="date"
              min={String(c.epochYear - c.startYear + 1) + "-01-01"}
              max="9999-12-31"
              value={
                typedDate ??
                new Date(index * civilDayMs).toISOString().slice(0, 10)
              }
              onBlur={() => setTypedDate(undefined)}
              onChange={(e) => {
                const input = e.currentTarget;
                // Keep intermediate year digits editable until the date is valid.
                if (
                  input.validity.valid &&
                  Number.isFinite(input.valueAsNumber)
                ) {
                  setTypedDate(undefined);
                  jump(input.valueAsNumber / civilDayMs);
                } else setTypedDate(input.value);
              }}
            />
          </label>
        </div>
      </div>
      {annual ? (
        <div className="cal-list" key={year}>
          {holidays.map(({ holiday: h, first: a, last: b }) => (
            <button key={h.title} onClick={() => jump(a)}>
              <span>
                {label(a)}
                {b > a ? "–" + dateAt(c, b).day : ""}
              </span>
              <strong>
                {h.title}
                {h.place && " · " + h.place}
              </strong>
              <small>{h.description}</small>
            </button>
          ))}
        </div>
      ) : (
        <div className="cal-body">
          <section
            className="cal-month"
            aria-label={
              c.months[month - 1] +
              " (" +
              realMonth.format(first * civilDayMs) +
              ")"
            }
          >
            <div className="cal-week">
              {c.weekdays.map((w) => (
                <span key={w}>
                  <span>{w.slice(0, 3)}</span>
                  <span>{w.slice(3)}</span>
                </span>
              ))}
            </div>
            <div className="cal-days">
              {Array.from({ length: end - first }, (_, d) => {
                const i = first + d,
                  events = on(i),
                  moon = moonIndex(c, i);
                return (
                  <button
                    key={i}
                    style={
                      d === 0 ? { gridColumnStart: dayOfWeek(i) } : undefined
                    }
                    aria-label={[
                      label(i),
                      phases[moon],
                      ...events.map((e) => e.holiday.title),
                    ].join(", ")}
                    aria-pressed={i === index}
                    aria-current={i === today ? "date" : undefined}
                    onClick={() => pick(i)}
                  >
                    <span>
                      {d + 1}
                      <Moon phase={moon} />
                    </span>
                    {events.map(({ holiday: h }) => (
                      <small key={h.title}>{h.title}</small>
                    ))}
                  </button>
                );
              })}
            </div>
            <footer>
              <span>Today</span>
              <span>Holiday</span>
            </footer>
          </section>
          <aside className="cal-details" key={index} aria-live="polite">
            <div className="cal-day">
              <small>
                {c.weekdays[dayOfWeek(index) - 1]} · {c.era} {year}
              </small>
              <h3>{label(index)}</h3>
              <p>{realDate.format(index * civilDayMs)}</p>
              <div className="cal-lunar">
                <Moon phase={phase} />
                {phases[phase]}
              </div>
            </div>
            {current.map(({ holiday: h, first: a, last: b }) => (
              <article key={h.title}>
                <small>
                  {h.harvest ? "Harvest holiday" : "Holiday"}
                  {h.place && " · " + h.place}
                  {a !== b &&
                    " · Day " + (index - a + 1) + " of " + (b - a + 1)}
                </small>
                <h4>{h.title}</h4>
                <p>{h.description}</p>
              </article>
            ))}
            {upcoming.length > 0 && <h4>Next holidays</h4>}
            {upcoming.map(({ holiday: h, first: a }) => (
              <button
                className="cal-upcoming"
                key={a + h.title}
                onClick={() => jump(a)}
              >
                <span>
                  <small>
                    {label(a)}
                    {dateAt(c, a).year !== year &&
                      ", " + c.era + " " + (year + 1)}
                  </small>
                  <strong>
                    {h.title}
                    {h.place && " · " + h.place}
                  </strong>
                </span>
                <ChevronRight size={18} />
              </button>
            ))}
          </aside>
        </div>
      )}
    </>
  );
}
