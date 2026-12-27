import { validDay } from "../../shared/obligations";
import { datePageSize } from "../../shared/upcomingDates";
import {
  boolean,
  count,
  invalid,
  match,
  object,
  oneOf,
  string,
  text,
} from "./validation";

function timestamp(value: number) {
  count(value);
  if (!value || value > 253402300799999) invalid("date");
}

export function validateDates(
  action: string,
  data: Record<string, any>,
  request: Record<string, unknown>,
) {
  if (action === "dates.list") {
    count(data.attention);
    timestamp(data.asOf);
    boolean(data.more);
    if (
      !Array.isArray(data.items) ||
      data.items.length > datePageSize ||
      (data.more && data.items.length !== datePageSize)
    )
      invalid("dates");
    const seen = new Set<string>();
    let last = object(request.after ?? { at: 0, key: "" });
    for (const item of data.items) {
      const r = object(item);
      text(r.key);
      timestamp(r.at);
      if (
        seen.has(r.key) ||
        r.at < last.at ||
        (r.at === last.at && r.key <= last.key)
      )
        invalid("date order");
      last = r;
      seen.add(r.key);
      const kind = r.kind;
      oneOf(
        kind,
        [
          "event",
          "travel",
          "reminder",
          "mail",
          "training",
          "adventure",
          "condition",
          "project",
          "scouting",
          "order",
        ],
        "date",
      );
      const section =
        kind === "travel"
          ? "travel"
          : kind === "event"
            ? "events"
            : kind === "reminder"
              ? "reminders"
              : kind === "mail"
                ? "mail"
                : kind === "project"
                  ? "projects"
                  : kind === "scouting" || kind === "order"
                    ? "missions"
                    : "characters";
      if (request.filter === "attention") {
        if (
          r.at > data.asOf &&
          !(kind === "event" && r.event?.blocked) &&
          !(kind === "travel" && r.trip?.issue)
        )
          invalid("attention");
      } else if (request.filter !== "all") match(section, request.filter);
      if (kind === "event") {
        validateDates("events.list", { events: [r.event], more: false }, {});
        match(r.event.dueMs, r.at);
        match(r.key, "event:" + r.event.id);
      } else if (kind === "reminder") {
        const m = object(r.reminder);
        text(m.id);
        text(m.title);
        string(m.note);
        count(m.version);
        if (!m.version) invalid("version");
        match(m.dueMs, r.at);
        match(r.key, "reminder:" + m.id);
      } else if (kind === "mail") {
        text(r.subject);
        text(r.threadId);
        count(r.messageId);
        boolean(r.announcement);
        match(r.key, "mail:" + r.messageId);
      } else {
        for (const k of ["name", "owner", "playerId", "characterId"])
          text(r[k]);
        if (kind === "travel") {
          const t = object(r.trip);
          oneOf(
            t.state,
            ["walking", "paused", "legacy", "conflict", "release"],
            "trip",
          );
          oneOf(t.mode, ["local", "region", "water"], "mode");
          for (const k of ["origin", "destination"]) text(t[k]);
          for (const k of ["issue", "waiting", "edited"]) boolean(t[k]);
          timestamp(t.started);
          if (t.departureMs !== undefined) timestamp(t.departureMs);
          if (t.weather !== undefined) text(t.weather);
          if (!Array.isArray(t.path) || !Array.isArray(t.crew)) invalid("trip");
          for (const point of t.path) text(point);
          for (const member of t.crew) {
            text(object(member).characterId);
            text(member.name);
            count(member.departure);
            count(member.revision);
          }
          if (
            t.state !== "release" &&
            !t.crew.some(
              (m: Record<string, unknown>) => m.characterId === r.characterId,
            )
          )
            invalid("traveller");
        }
        if (kind === "project") {
          text(r.title);
          text(r.location);
          boolean(r.review);
        }
        if (kind === "condition" || kind === "order" || kind === "scouting") {
          text(r.title);
          boolean(r.starts);
          if (kind !== "condition") {
            string(r.location);
            string(r.territory);
            count(r.men);
            if (r.returnMs !== undefined) timestamp(r.returnMs);
          }
        }
      }
    }
  } else if (action === "dates.travel" || action === "dates.travel.preview") {
    text(data.signature);
    text(data.destination);
    boolean(data.waiting);
    match(data.arrival, request.arrival);
    timestamp(data.arrival);
    if (action === "dates.travel") match(data.signature, request.signature);
    if (!Array.isArray(data.path) || data.path.length < 2) invalid("route");
    for (const point of data.path) text(point);
  } else if (action === "dates.reminder") {
    match(data.id, request.id);
    match(data.version, Number(request.expectedVersion) + 1);
  } else if (action === "events.list") {
    boolean(data.more);
    if (
      !Array.isArray(data.events) ||
      data.events.length > 12 ||
      (data.more && data.events.length !== 12)
    )
      invalid("events");
    for (const item of data.events) {
      const e = object(item);
      for (const field of ["id", "characterId", "playerId", "title"])
        text(e[field]);
      match(e.id, request.id);
      count(e.version);
      count(e.dueMs);
      boolean(e.blocked);
      if (e.recipients !== undefined) count(e.recipients);
      if (!e.version || !e.dueMs || e.dueMs > 253402300799999) invalid("event");
      oneOf(e.kind, ["question", "outcome"], "kind");
      const timing = object(e.timing);
      text(timing.zone);
      count(timing.firstMs);
      if (timing.repeat !== undefined) {
        const r = object(timing.repeat);
        count(r.every);
        oneOf(r.unit, ["day", "week", "month", "year"], "unit");
        if (!r.every || (r.end !== undefined && !validDay(r.end)))
          invalid("repeat");
      }
      if (request.id) {
        const p = object(e.preview);
        text(p.body);
        if (p.content !== undefined) {
          const c = object(p.content);
          match(c.title, e.title);
          if (
            !Array.isArray(c.outcomes) ||
            c.outcomes.length !== (e.recipients ?? 1)
          )
            invalid("outcomes");
          match(c.outcomes[0]?.characterId, e.characterId);
          if (JSON.stringify(c.choices) !== JSON.stringify(p.choices))
            invalid("choices");
          for (const outcome of c.outcomes) {
            text(object(outcome).characterId);
            text(outcome.outcome);
            if (outcome.fee !== null) {
              const fee = object(outcome.fee);
              text(fee.payee);
              if (fee.destination !== null) text(fee.destination);
              for (const n of Object.values(object(fee.coins))) count(n);
            }
          }
        }
        if (p.others !== undefined) {
          if (!Array.isArray(p.others) || p.others.length + 1 !== e.recipients)
            invalid("recipients");
          for (const row of p.others) {
            text(object(row).name);
            text(row.body);
          }
        }
        if (e.kind === "question") {
          if (
            !Array.isArray(p.choices) ||
            p.choices.length < 2 ||
            p.choices.length > 6
          )
            invalid("choices");
          for (const choice of p.choices) text(choice);
        }
      }
    }
  } else if (action === "events.change") {
    match(data.id, request.id);
    match(data.version, Number(request.expectedVersion) + 1);
  }
}
