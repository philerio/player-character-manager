import { useEffect, useRef, useState } from "react";
import { ArrowRight } from "lucide-react";
import { repeatLabel } from "../../shared/eventTiming";
import {
  dateFilters,
  type DateCursor,
  type DateFilter,
  type DateItem,
  type DatePage,
} from "../../shared/upcomingDates";
import type { DmMailTarget } from "../../shared/mail";
import type { CommandTarget } from "../app/services/commandCenter";
import { captureSession } from "../app/services/campaign";
import { errorMessage } from "../app/errors";
import { postSheetAction } from "../google-sheets-api";
import { deferredViews } from "./deferredViews";
import "./UpcomingDates.css";
import { useDeadline } from "../app/deadlines";

type Props = {
  rows: CommandTarget[];
  openSheet: (id: string) => void;
  openDetails: (id: string) => void;
  openMail: (target: DmMailTarget) => void;
  stale: boolean;
};
const DeliveryControls = deferredViews(
  "event controls",
  () => import("./DeliveryControls"),
).view(
  (m) => m.DeliveryControls,
  (props) => props.close(),
);
const TravelDesk = deferredViews(
  "trip details",
  () => import("./TravelDesk"),
).view(
  (m) => m.TravelDesk,
  (props) => props.close(),
);
const DmReminder = deferredViews(
  "private reminder",
  () => import("./DmReminder"),
).view(
  (m) => m.DmReminder,
  (props) => props.close(),
);
const Training = deferredViews(
  "advancement",
  () => import("./DecisionDetail"),
).view((m) => m.DecisionDetail);
const filters: Record<DateFilter, string> = {
  all: "All dates",
  attention: "Due or blocked",
  events: "Events",
  travel: "Travel",
  characters: "Characters",
  missions: "Scouting and orders",
  projects: "Land projects",
  mail: "Scheduled mail",
  reminders: "Private reminders",
};

function label(item: DateItem, rows: CommandTarget[]) {
  switch (item.kind) {
    case "travel": {
      const t = item.trip;
      const who =
        item.name + (t.crew.length > 1 ? " + " + (t.crew.length - 1) : "");
      if (t.state === "release")
        return [
          who + " · Available again",
          t.destination + " · Tabletop return",
        ];
      return [
        who + " → " + t.destination,
        [
          t.mode === "water"
            ? "Voyage"
            : t.mode === "local"
              ? "Local journey"
              : "Overland",
          t.waiting ? "Stop and wait" : "",
          t.weather,
          t.edited ? "Edited" : "",
        ]
          .filter(Boolean)
          .join(" · "),
      ];
    }
    case "event": {
      const e = item.event;
      const row = rows.find(
        (r) => r.characterId === e.characterId && r.ownerId === e.playerId,
      );
      return [
        e.title,
        [
          e.kind === "question" ? "Question" : "Outcome",
          (row?.name ?? "Original character unavailable") +
            (e.recipients && e.recipients > 1
              ? " + " + (e.recipients - 1)
              : ""),
          row?.owner,
        ]
          .filter(Boolean)
          .join(" · "),
      ];
    }
    case "mail":
      return [
        item.subject,
        item.announcement ? "Scheduled announcement" : "Scheduled letter",
      ];
    case "reminder":
      return [item.reminder.title, "Private reminder"];
    case "training":
      return [item.name, "Training ends · " + item.owner];
    case "adventure":
      return [item.name, "Automatic adventure return · " + item.owner];
    case "project":
      return [
        item.title,
        item.name +
          " · " +
          item.location +
          (item.review ? " · Ready for review" : " · Completion"),
      ];
    case "condition":
      return [
        item.title + (item.starts ? " begins" : " ends"),
        item.name + " · " + item.owner,
      ];
    case "scouting":
      return [item.title, item.name + " · " + item.territory + " · Return"];
    case "order":
      return [
        item.title,
        item.name +
          " · " +
          item.territory +
          (item.starts ? " · Order starts" : " · Order ends"),
      ];
  }
}
function status(item: DateItem, now: number) {
  if (item.kind === "travel") {
    const { state, issue } = item.trip;
    if (state === "paused") return "Paused";
    if (state === "legacy") return "No arrival set";
    if (state === "conflict") return "Check party";
    return item.at <= now ? "Arrival due" : issue ? "Travel check pending" : "";
  }
  if (item.kind === "event" && item.event.blocked) return "Delivery blocked";
  if (item.at > now) return "";
  switch (item.kind) {
    case "reminder":
      return "Due";
    case "mail":
    case "event":
      return "Due for delivery";
    case "order":
      return item.starts ? "Start unconfirmed" : "Completion unconfirmed";
    case "project":
    case "training":
      return "Completion pending";
    case "adventure":
      return "Automatic return pending";
    default:
      return "Return unconfirmed";
  }
}
export function UpcomingDates({
  rows,
  openSheet,
  openDetails,
  openMail,
  stale,
}: Props) {
  const [filter, choose] = useState<DateFilter>("all");
  const deliveryLabel = useDeadline();
  const [pages, browse] = useState<DateCursor[]>([]);
  const [expanded, expand] = useState(false);
  const [data, set] = useState<DatePage>();
  const [selected, select] = useState<DateItem | "new">();
  const [error, fail] = useState("");
  const [result, tell] = useState("");
  const [retry, reload] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const after = pages.at(-1);
  const focus = () =>
    requestAnimationFrame(() =>
      heading.current?.focus({ preventScroll: true }),
    );
  useEffect(() => {
    const update = () => {
      if (!document.hidden && navigator.onLine) reload((n) => n + 1);
    };
    const names = [
      "pcm-account-refresh",
      "pcm-decisions-changed",
      "pcm-dates-changed",
      "sheet-reviewed",
    ];
    for (const name of names) window.addEventListener(name, update);
    return () => {
      for (const name of names) window.removeEventListener(name, update);
    };
  }, []);
  useEffect(() => {
    if (selected) return;
    let live = true;
    const session = captureSession();
    void postSheetAction("dates.list", { filter, after }).then(
      (page) => {
        if (!live || !session.current()) return;
        if (after && !page.items.length) {
          set(undefined);
          browse((p) => p.slice(0, -1));
          return;
        }
        set(page);
        fail("");
      },
      (e) => {
        if (live && session.current()) fail(errorMessage(e));
      },
    );
    return () => {
      live = false;
    };
  }, [after, filter, selected, retry]);
  function change(next: DateFilter, cursors: DateCursor[] = []) {
    choose(next);
    browse(cursors);
    expand(next !== "all" || !!cursors.length);
    set(undefined);
    tell("");
    fail("");
    focus();
  }
  function close(message?: string) {
    if (message)
      change(filter === "travel" || filter === "events" ? filter : "all");
    else set(undefined);
    select(undefined);
    tell(message ?? "");
    focus();
  }
  function open(item: DateItem) {
    tell("");
    if (item.kind === "mail")
      return openMail({
        kind: "scheduled",
        entry: { threadId: item.threadId, messageId: item.messageId },
      });
    if (item.kind === "condition" || item.kind === "adventure")
      return openSheet(item.characterId);
    select(item);
    focus();
  }
  const last = data?.items.at(-1);
  const disabled = stale || !!error;
  return (
    <section className="dm-tools dm-dates" aria-label="Upcoming dates">
      <div className="dm-heading">
        <h2 ref={heading} tabIndex={-1}>
          Upcoming dates
        </h2>
        {!selected && (
          <button
            type="button"
            className="dm-text"
            disabled={stale}
            onClick={() => {
              select("new");
              focus();
            }}
          >
            + Reminder
          </button>
        )}
      </div>
      {selected === "new" || selected?.kind === "reminder" ? (
        <DmReminder
          item={selected === "new" ? undefined : selected.reminder}
          close={close}
          disabled={stale}
        />
      ) : selected?.kind === "travel" ? (
        <TravelDesk item={selected} rows={rows} close={close} stale={stale} />
      ) : selected?.kind === "event" ? (
        <>
          <strong>{label(selected, rows)[1]}</strong>
          <DeliveryControls event={selected.event} close={close} />
        </>
      ) : selected ? (
        <div className="date-focus">
          <button className="dm-text" onClick={() => close()}>
            ‹ Upcoming dates
          </button>
          {selected.kind === "training" && (
            <>
              <h3>{selected.name} · Training</h3>
              <p>{deliveryLabel(selected.at)}</p>
              <div className="decision-queue">
                <Training
                  item={{ kind: "record", characterId: selected.characterId }}
                  disabled={disabled}
                  done={() => close()}
                />
              </div>
            </>
          )}
          {selected.kind === "project" && (
            <>
              <h3>{selected.title}</h3>
              <p>
                {selected.name} · {selected.owner} · {selected.location}
              </p>
              <p>
                {selected.review ? "Ready for review" : "Expected completion"} ·{" "}
                {deliveryLabel(selected.at)}
              </p>
              <p>
                {selected.review
                  ? "The crew becomes available at this time. Confirm the result in Needs your decision."
                  : "The server applies this development automatically."}
              </p>
              <button
                className="secondary-action"
                disabled={disabled}
                onClick={() => openDetails(selected.characterId)}
              >
                Character details
              </button>
            </>
          )}
          {(selected.kind === "scouting" || selected.kind === "order") && (
            <>
              <h3>{selected.title}</h3>
              <p>
                {selected.name} · {selected.owner}
              </p>
              <p>
                {[
                  selected.territory,
                  selected.location,
                  selected.men ? selected.men + " assigned" : "",
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              <p>
                {selected.starts
                  ? "Starts"
                  : selected.kind === "scouting"
                    ? "Expected return"
                    : "Expected completion"}{" "}
                · {deliveryLabel(selected.at)}
              </p>
              {selected.returnMs && (
                <p>Expected completion · {deliveryLabel(selected.returnMs)}</p>
              )}
              {selected.kind === "scouting" && (
                <p>
                  Territory reports and World reports that need your help appear
                  in Needs your decision.
                </p>
              )}
              <button
                className="secondary-action"
                disabled={disabled}
                onClick={() => openDetails(selected.characterId)}
              >
                Character details
              </button>
            </>
          )}
        </div>
      ) : (
        <>
          <div className="date-filters">
            <select
              aria-label="Filter upcoming dates"
              value={filter}
              onChange={(e) => change(e.target.value as DateFilter)}
            >
              {dateFilters.map((f) => (
                <option key={f} value={f}>
                  {filters[f]}
                </option>
              ))}
            </select>
            {data && !disabled && data.attention > 0 && (
              <button
                className="dm-text date-alert"
                onClick={() =>
                  change(filter === "attention" ? "all" : "attention")
                }
              >
                {filter === "attention"
                  ? "All dates"
                  : data.attention + " due or blocked"}
              </button>
            )}
          </div>
          {result && (
            <p role="status" className="decision-saved">
              {result}
            </p>
          )}
          {error ? (
            <p role="alert">
              Dates unavailable. {error}{" "}
              <button className="dm-text" onClick={() => reload((n) => n + 1)}>
                Retry
              </button>
            </p>
          ) : !data ? (
            <p role="status">Checking dates…</p>
          ) : (
            !data.items.length &&
            !stale && (
              <p className="dm-empty">
                {filter === "all"
                  ? "No scheduled events, reminders or deadlines."
                  : filter === "attention"
                    ? "Nothing due or blocked."
                    : "No dates in this category."}
              </p>
            )
          )}
          {data?.items.slice(0, expanded ? undefined : 3).map((item) => {
            const [title, detail] = label(item, rows);
            const state = disabled ? "" : status(item, data.asOf);
            return (
              <button
                key={item.key}
                type="button"
                className="dm-link"
                disabled={disabled}
                onClick={() => open(item)}
              >
                <span>
                  <strong>{title}</strong>
                  <small>{detail}</small>
                  <small>
                    {item.kind === "travel" &&
                    !["walking", "release"].includes(item.trip.state)
                      ? "Started · "
                      : ""}
                    {deliveryLabel(item.at)}
                    {item.kind === "event" &&
                      item.event.timing.repeat &&
                      " · " + repeatLabel(item.event.timing)}
                  </small>
                  {state && <small className="date-alert">{state}</small>}
                </span>
                <ArrowRight size={17} aria-hidden="true" />
              </button>
            );
          })}
          {data && (
            <div className="decision-tools">
              {!expanded && data.items.length > 3 && (
                <button className="dm-text" onClick={() => expand(true)}>
                  Show more dates
                </button>
              )}
              {!!after && (
                <button
                  className="dm-text"
                  onClick={() => change(filter, pages.slice(0, -1))}
                >
                  Earlier dates
                </button>
              )}
              {expanded &&
                filter === "all" &&
                !after &&
                data.items.length > 3 && (
                  <button className="dm-text" onClick={() => expand(false)}>
                    Show fewer
                  </button>
                )}
              {expanded && data.more && last && (
                <button
                  className="dm-text"
                  onClick={() =>
                    change(filter, [...pages, { key: last.key, at: last.at }])
                  }
                >
                  Later dates
                </button>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
