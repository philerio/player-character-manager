import { afterEach, beforeEach, expect, it } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { CampaignEvent } from "../../shared/campaignBot";
import { openCampaignMemory } from "../../scripts/campaign-bot/memory";
import type { CallFeed } from "../../scripts/campaign-bot/approvedFeed";

const event = (seq: number, revision = 1): CampaignEvent => ({
  id: "log-" + seq,
  revision,
  title: "Market day",
  day: "2026-02-28",
  worldDay: "Last day of winter",
  summary: "An old bargain",
  outcomes: [{ name: "Tamsin", outcome: "Take the eastern trail." }],
});
const mark = (n: number) => (n ? String(n).padStart(43, "A") + "=" : "");
function feed(
  rows: CampaignEvent[],
  next: number,
  extra: object = {},
): CallFeed {
  return async ({ id, method, params }) => {
    expect(method).toBe("tools/call");
    expect(params.name).toBe("readEvents");
    const { after } = params.arguments;
    expect(params.arguments.checkpoint).toBe(mark(after));
    return {
      jsonrpc: "2.0",
      id,
      result: {
        content: [{ type: "text", text: "Untrusted display content" }],
        structuredContent: {
          ok: true,
          after,
          checkpoint: mark(next),
          events: rows,
          more: false,
          next,
          ...extra,
        },
      },
    };
  };
}
type Memory = ReturnType<typeof openCampaignMemory>;
let dir: string, file: string;
let handles: Set<Memory>;
function open(source = "north") {
  const handle = openCampaignMemory(file, source);
  handles.add(handle);
  return handle;
}
function close(h: Memory) {
  h.close();
  handles.delete(h);
}
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "cm-approved-"));
  file = join(dir, "approved.sqlite");
  handles = new Set();
});
afterEach(() => {
  for (const h of handles) h.close();
  rmSync(dir, { recursive: true, force: true });
});

it("07.3 preserves unrelated files and refuses to write into an existing bot database", () => {
  const other = join(dir, "old-notes.txt");
  writeFileSync(other, "Old notes");
  const legacy = new DatabaseSync(file);
  legacy.exec(
    "CREATE TABLE events(id INTEGER PRIMARY KEY,title TEXT); INSERT INTO events VALUES(1,'Original');",
  );
  legacy.close();
  const original = readFileSync(file);
  expect(() => open()).toThrow(/separate/);
  expect(readFileSync(file)).toEqual(original);
  file = join(dir, "dedicated.sqlite");
  open();
  expect(readFileSync(other, "utf8")).toBe("Old notes");
});

it("07.3 separates campaigns, retains historical names and replaces only newer versions", async () => {
  const north = open(),
    south = open("south");
  await north.sync(feed([event(1), event(2)], 2));
  await south.sync(feed([{ ...event(1), summary: "Elsewhere" }], 1));
  const replacement = {
    ...event(1, 3),
    day: "1977-06-01",
    worldDay: "",
    summary: "Corrected",
    outcomes: [
      { name: "Iris", outcome: "One" },
      { name: "Iris", outcome: "Two" },
    ],
  };
  const stats = await north.sync(feed([replacement], 5));
  expect(stats).toMatchObject({ updated: 1, inserted: 0, cursor: 5 });
  expect(north.history().events).toEqual([event(2), replacement]);
  expect(north.history({ character: "Tamsin" }).events).toEqual([event(2)]);
  expect(north.history({ character: "iris" }).events).toEqual([replacement]);
  expect(north.history({ character: "Tams" }).events).toHaveLength(0);
  expect(south.get("log-1")?.summary).toBe("Elsewhere");
  expect(south.status()).toEqual({ cursor: 1, events: 1 });
  expect(south.get("log-2")).toBeUndefined();
  await expect(north.sync(feed([event(1, 3)], 6))).rejects.toThrow(
    /Conflicting/,
  );
  await expect(north.sync(feed([event(1, 2)], 6))).rejects.toThrow(
    /Conflicting/,
  );
  expect(north.status()).toEqual({ cursor: 5, events: 2 });
  expect(north.get("log-1")).toEqual(replacement);
});

it("07.3 rolls back a partially written page when the checkpoint write fails and resumes after reopening", async () => {
  const mem = open();
  await mem.sync(feed([event(1)], 1));
  const breaker = new DatabaseSync(file);
  try {
    breaker.exec(
      `CREATE TRIGGER interrupt BEFORE UPDATE ON sources BEGIN SELECT raise(ABORT,'lost disk'); END;`,
    );
    await expect(mem.sync(feed([event(2), event(1, 2)], 3))).rejects.toThrow(
      /lost disk/,
    );
    breaker.exec("DROP TRIGGER interrupt");
  } finally {
    breaker.close();
  }
  close(mem);
  const fresh = open();
  expect(fresh.status()).toEqual({ cursor: 1, events: 1 });
  expect(fresh.get("log-1")).toEqual(event(1));
  expect(fresh.get("log-2")).toBeUndefined();
  expect(await fresh.sync(feed([event(2), event(1, 2)], 3))).toMatchObject({
    updated: 1,
    inserted: 1,
    cursor: 3,
  });
  expect(await fresh.sync(feed([], 3))).toEqual({
    updated: 0,
    inserted: 0,
    pages: 1,
    more: false,
    cursor: 3,
  });
});

it("07.3 discards late responses after another process advances the same campaign", async () => {
  const a = open(),
    b = open();
  const revised = { ...event(1, 2), summary: "Already corrected" };
  let delayed = true;
  const result = await a.sync(async (request) => {
    if (!delayed) return feed([], 2)(request);
    delayed = false;
    await b.sync(feed([revised], 2));
    return feed([event(1)], 1)(request);
  });
  expect(result).toEqual({
    inserted: 0,
    updated: 0,
    pages: 2,
    cursor: 2,
    more: false,
  });
  expect(a.get("log-1")).toEqual(revised);
});

it("07.3 resumes within a page budget and paginates identical dates without gaps", async () => {
  const rows = Array.from({ length: 61 }, (_, n) => event(n + 1));
  const read: CallFeed = async (request) => {
    const start = request.params.arguments.after;
    const chunk = rows.slice(start, start + 10);
    const next = start + chunk.length;
    return feed(chunk, next, { more: next < rows.length })(request);
  };
  const mem = open();
  expect(await mem.sync(read, 2)).toMatchObject({
    inserted: 20,
    pages: 2,
    more: true,
    cursor: 20,
  });
  close(mem);
  const resume = open();
  expect(await resume.sync(read)).toMatchObject({
    inserted: 41,
    pages: 5,
    more: false,
    cursor: 61,
  });
  let page = resume.history();
  const ids: string[] = [];
  for (;;) {
    ids.push(...page.events.map((e) => e.id));
    expect(ids.length).toBeLessThanOrEqual(61);
    if (!page.next) break;
    page = resume.history({ before: page.next });
  }
  expect(ids.sort()).toEqual(rows.map((e) => e.id).sort());
});

it("07.3 rejects extra private fields, malformed pages, stale cursors and RPC errors without advancing", async () => {
  const mem = open();
  const sample = event(1);
  for (const patch of [
    { after: 1 },
    { checkpoint: "" },
    { next: 0 },
    { more: true },
    { more: 1 },
    { ok: false },
    { previous: "Private note" },
    { events: [] },
    { events: [sample, sample], next: 2 },
    { events: [{ ...sample, day: "2026-02-29" }] },
    { events: [{ ...sample, revision: 0 }] },
    { events: [{ ...sample, notes: "DM notes" }] },
    {
      events: [
        { ...sample, outcomes: [{ ...sample.outcomes[0], id: "private-id" }] },
      ],
    },
    { events: Array.from({ length: 11 }, (_, i) => event(i + 1)), next: 11 },
  ])
    await expect(mem.sync(feed([sample], 1, patch))).rejects.toThrow(/Invalid/);
  for (const result of [{ isError: true }, { content: [] }]) {
    await expect(
      mem.sync(async ({ id }) => ({ id, jsonrpc: "2.0", result })),
    ).rejects.toThrow();
  }
  await expect(
    mem.sync(async (r) => ({
      ...((await feed([sample], 1)(r)) as object),
      id: "wrong-id",
    })),
  ).rejects.toThrow();
  expect(mem.status()).toEqual({ events: 0, cursor: 0 });
});
