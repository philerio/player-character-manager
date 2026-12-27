import {
  historyAreas,
  logLimit,
  logStates,
  subjectKinds,
} from "../../shared/chronicle";
import { validDay } from "../../shared/obligations";
import {
  activityLimit,
  botActivityKinds,
  feedLimit,
  wakeResults,
} from "../../shared/campaignBot";
import {
  object,
  boolean,
  count,
  invalid,
  text,
  string,
  oneOf,
  match,
} from "./validation";

function timestamp(at: unknown) {
  count(at);
  if (!at || Number(at) > 8.64e15) invalid("time");
}
function checkHealth(data: Record<string, any>) {
  const h = object(data.health);
  timestamp(h.asOf);
  boolean(h.wakeConfigured);
  boolean(h.personalConfigured);
  count(h.drafts);
  count(h.reviews);
  count(h.flagged);
  if (!Array.isArray(h.activity) || h.activity.length > activityLimit)
    invalid("activity");
  let previous = Infinity;
  for (const item of h.activity) {
    timestamp(object(item).at);
    oneOf(item.kind, botActivityKinds, "activity");
    if (item.at > previous) invalid("activity");
    previous = item.at;
  }
  if (h.sync === null) return;
  const sync = object(h.sync);
  count(sync.events);
  if (sync.confirmedAt !== undefined) timestamp(sync.confirmedAt);
  if (sync.wake !== undefined) {
    timestamp(object(sync.wake).at);
    oneOf(sync.wake.result, wakeResults, "wake");
  }
  if (
    sync.paused !== undefined &&
    (sync.paused !== true || sync.wake?.result !== "limited")
  )
    invalid("paused");
  if (sync.retryAt !== undefined) {
    timestamp(sync.retryAt);
    if (
      sync.paused ||
      sync.wake?.result !== "limited" ||
      sync.retryAt <= h.asOf
    )
      invalid("retryAt");
  }
  if (
    data.granted &&
    h.wakeConfigured &&
    (sync.events || h.reviews) &&
    !sync.paused
  ) {
    timestamp(sync.nextAttemptAt);
    if (
      sync.nextAttemptAt < h.asOf ||
      (sync.retryAt && sync.retryAt !== sync.nextAttemptAt)
    )
      invalid("nextAttemptAt");
  } else if (sync.nextAttemptAt !== undefined) invalid("nextAttemptAt");
}
function subject(v: unknown) {
  const s = object(v);
  oneOf(s.kind, subjectKinds, "subject");
  text(s.id);
  text(s.name);
}
export function validateChronicle(
  action: string,
  data: Record<string, any>,
  request: Record<string, unknown>,
) {
  if (action === "chronicle.delegate" || action === "chronicle.bot") {
    boolean(data.enabled);
    count(data.revision);
    if (action === "chronicle.delegate") {
      match(data.enabled, request.enabled);
      match(data.revision, Number(request.expectedRevision) + 1);
      return;
    }
    boolean(data.configured);
    oneOf(data.pairing, ["unassigned", "self", "other"], "pairing");
    boolean(data.granted);
    if (
      data.granted &&
      (!data.enabled || !data.configured || data.pairing === "unassigned")
    )
      invalid("granted");
    if (request.health === true) {
      if (data.health !== null) checkHealth(data);
    } else if (data.health !== undefined) invalid("health");
    if (request.after === undefined) {
      if (data.preview !== undefined) invalid("preview");
      return;
    }
    const { events, more, next } = object(data.preview);
    boolean(more);
    count(next);
    if (
      !Array.isArray(events) ||
      events.length > feedLimit ||
      (more && events.length !== feedLimit) ||
      (events.length ? next <= Number(request.after) : next !== request.after)
    )
      invalid("preview");
    const ids = new Set();
    for (const value of events) {
      const e = object(value);
      text(e.id);
      count(e.revision);
      text(e.title);
      string(e.worldDay);
      string(e.summary);
      if (
        !validDay(e.day) ||
        !e.revision ||
        !Array.isArray(e.outcomes) ||
        ids.has(e.id)
      )
        invalid("event");
      ids.add(e.id);
      for (const item of e.outcomes) {
        text(object(item).name);
        string(item.outcome);
      }
    }
    return;
  }
  if (action === "chronicle.save") {
    match(data.id, request.id);
    match(data.revision, Number(request.expectedRevision) + 1);
    return;
  }
  const targets = action === "chronicle.targets",
    limit = targets ? 8 : logLimit;
  boolean(data.more);
  if (
    !Array.isArray(data.items) ||
    data.items.length > limit ||
    (data.more && data.items.length !== limit)
  )
    invalid("items");
  if (targets) {
    for (const item of data.items) {
      subject(item);
      match(item.kind, request.kind);
    }
    return;
  }
  count(data.drafts);
  const seen = new Set();
  const notes = request.section === "notes",
    history = request.section === "history";
  for (const item of data.items) {
    const r = object(item);
    text(r.key);
    if (
      request.section === "log" &&
      request.includeResolved &&
      r.kind === "entry"
    ) {
      if (!Number.isSafeInteger(r.at)) invalid("entry date");
    } else count(r.at);
    text(r.title);
    if (seen.has(r.key)) invalid("duplicate");
    seen.add(r.key);
    if (r.kind === "thread") {
      if (
        request.section !== "log" ||
        !request.includeResolved ||
        request.versions
      )
        invalid("thread");
      string(r.people);
      const link = object(r.link);
      if (link.kind === "letter") {
        text(link.threadId);
        count(link.messageId);
        count(link.count);
        if (!link.count || !link.messageId) invalid("letter");
      } else {
        match(link.kind, "chat");
        text(link.characterId);
        text(link.thread);
        boolean(link.encounter);
      }
      continue;
    }
    text(r.actor);
    text(r.actorId);
    match(r.kind, notes ? "note" : history ? "history" : "entry");
    if (history) {
      text(r.target);
      string(r.detail);
      text(r.reference);
      oneOf(r.area, historyAreas, "area");
      match(r.area, request.area);
      if (r.reason !== undefined) text(r.reason);
      continue;
    }
    text(r.id);
    match(r.id, request.versions);
    count(r.revision);
    count(r.savedMs);
    string(r.body);
    if (!r.revision) invalid("revision");
    if (notes) {
      boolean(r.archived);
      if (!request.versions) match(r.archived, !!request.archived);
      if (r.subject !== undefined) subject(r.subject);
      if (request.subject) {
        const link = object(request.subject);
        match(r.subject?.id, link.id);
        match(r.subject?.kind, link.kind);
      }
    } else {
      if (!validDay(r.day) || !Array.isArray(r.people)) invalid("entry");
      string(r.worldDay);
      oneOf(r.state, logStates, "state");
      if (
        !request.versions &&
        !(
          request.section === "log" &&
          request.includeResolved &&
          r.state === "draft" &&
          r.sourceId &&
          r.revision === 1
        )
      )
        match(
          r.state,
          request.section === "log"
            ? "approved"
            : request.section === "drafts"
              ? "draft"
              : "dismissed",
        );
      if (r.sourceId !== undefined) text(r.sourceId);
      const ids = new Set();
      for (const p of r.people) {
        text(object(p).id);
        text(p.name);
        string(p.outcome);
        if (ids.has(p.id)) invalid("character");
        ids.add(p.id);
      }
    }
  }
}
