import {
  feedLimit,
  type CampaignEvent,
  type EventPosition,
  type MemoryPage,
} from "../../shared/campaignBot.ts";
import { validDay } from "../../shared/obligations.ts";
import { invoke, record, type Caller } from "./rpc.ts";

// The trusted host supplies its paired, initialized transport. The receiver
// never opens a network connection, sees a key or accepts a user-supplied URL.
export type CallFeed = Caller<{ name: "readEvents"; arguments: EventPosition }>;

const invalid = () =>
  new Error(
    "Invalid approved event feed. Sync stopped before saving this page.",
  );

function text(value: unknown, max: number, required = false): string {
  if (
    typeof value !== "string" ||
    value.length > max ||
    value.includes("\0") ||
    (required && !value.trim())
  )
    throw invalid();
  return value;
}

function event(value: unknown, next: number): CampaignEvent {
  const row = record(value, [
    "id",
    "revision",
    "title",
    "day",
    "worldDay",
    "summary",
    "outcomes",
  ]);
  const { id, revision, day, outcomes } = row;
  if (
    typeof id !== "string" ||
    !/^log-[1-9]\d*$/.test(id) ||
    Number(id.slice(4)) > next ||
    typeof revision !== "number" ||
    !Number.isSafeInteger(revision) ||
    revision < 1 ||
    revision > next ||
    !validDay(day) ||
    !Array.isArray(outcomes)
  )
    throw invalid();
  const approved = outcomes.map((person) => {
    const p = record(person, ["name", "outcome"]);
    return { name: text(p.name, 240, true), outcome: text(p.outcome, 4000) };
  });
  const summary = text(row.summary, 12000);
  if (!summary.trim() && !approved.some((p) => p.outcome.trim()))
    throw invalid();
  return {
    id,
    revision,
    title: text(row.title, 240, true),
    day,
    worldDay: text(row.worldDay, 120),
    summary,
    outcomes: approved,
  };
}

export async function readApprovedPage(
  call: CallFeed,
  position: EventPosition,
): Promise<MemoryPage> {
  const response = await invoke(call, {
    name: "readEvents",
    arguments: { ...position },
  });
  // Only typed, allowlisted data is persisted. Never import display content,
  // diagnostic fields, prompts, private records, or RPC metadata.
  const page = record(response, [
    "ok",
    "after",
    "next",
    "checkpoint",
    "more",
    "events",
  ]);
  const { next, after, more, checkpoint, events } = page;
  if (
    page.ok !== true ||
    after !== position.after ||
    typeof next !== "number" ||
    !Number.isSafeInteger(next) ||
    next < after ||
    typeof more !== "boolean" ||
    typeof checkpoint !== "string" ||
    !Array.isArray(events) ||
    events.length > feedLimit ||
    (more && events.length !== feedLimit)
  )
    throw invalid();
  if (events.length === 0) {
    if (next !== after || checkpoint !== position.checkpoint) throw invalid();
  } else if (
    next - after < events.length ||
    checkpoint === position.checkpoint ||
    !/^[A-Za-z0-9_-]{43}=$/.test(checkpoint)
  )
    throw invalid();
  const approved = events.map((e) => event(e, next));
  if (new Set(approved.map((e) => e.id)).size !== events.length)
    throw invalid();
  return { ok: true, next, after, more, checkpoint, events: approved };
}
