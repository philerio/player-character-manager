import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { campaign } from "./campaign.mjs";
import { openCampaignMemory } from "../campaign-bot/memory.ts";

// The real receiver talks to an in-process Worker with a generated test key.
// There are no hosted endpoints, scheduled jobs or persistent app credentials.
const dir = mkdtempSync(join(tmpdir(), "campaign-memory-"));
const file = join(dir, "approved.sqlite");
const open = () => openCampaignMemory(file, "synthetic-valley");
const app = await campaign("dist", { testBot: true });
let memory;
try {
  let token = await app.login("dm");
  const dm = (action, data) =>
    app.call(action, { sessionToken: token, ...data });
  const delegate = (enabled, expectedRevision) =>
    dm("chronicle.delegate", {
      enabled,
      expectedRevision,
      commandId: crypto.randomUUID(),
    });
  const read = (request) => app.bot(request);
  await dm("rulings.save", {
    commandId: "bridge",
    publish: true,
    record: {
      id: "event-bridge",
      revision: 0,
      characterId: "player-character",
      playerId: "player",
      answerId: null,
      title: "West bridge",
      situation: "Secret situation",
      notes: "Private ruling notes",
      location: "Hidden hex",
      outcome: "Original result",
      fee: null,
      others: [
        {
          characterId: "other-character",
          playerId: "other",
          outcome: "Other result",
          fee: null,
        },
      ],
    },
  });
  await dm("chronicle.save", {
    kind: "note",
    id: "note-west",
    expectedRevision: 0,
    commandId: "note",
    title: "Personal",
    body: "Private DM note",
    archived: false,
  });
  const [draft] = (await dm("chronicle.list", { section: "drafts" })).items;
  assert.equal(draft.people.length, 2);
  const save = (expectedRevision, state, body, second) =>
    dm("chronicle.save", {
      kind: "entry",
      id: draft.id,
      expectedRevision,
      commandId: crypto.randomUUID(),
      state,
      day: "1980-02-29",
      worldDay: "14 Highsummer",
      title: draft.title,
      body,
      people: [draft.people[0], { ...draft.people[1], outcome: second }],
    });
  memory = open();
  await delegate(true, 0);
  assert.deepEqual(await memory.sync(read), {
    inserted: 0,
    updated: 0,
    pages: 1,
    more: false,
    cursor: 0,
  });
  await save(1, "approved", "Crossed the river", "Edited outcome");
  const first = await memory.sync(read);
  assert.equal(first.inserted, 1);
  const [entry] = memory.history().events;
  assert.deepEqual(entry, {
    id: "log-1",
    revision: 2,
    title: "West bridge",
    summary: "Crossed the river",
    day: "1980-02-29",
    worldDay: "14 Highsummer",
    outcomes: [
      { name: draft.people[0].name, outcome: "Original result" },
      { name: draft.people[1].name, outcome: "Edited outcome" },
    ],
  });
  assert.deepEqual(memory.history({ character: draft.people[1].name }).events, [
    entry,
  ]);
  await save(2, "draft", "Private new draft", "Unapproved correction");
  await save(3, "dismissed", "Set aside", "Unapproved correction");
  assert.equal((await memory.sync(read)).cursor, first.cursor);
  memory.close();
  memory = undefined;
  assert.doesNotMatch(
    readFileSync(file, "utf8"),
    /Secret situation|Private ruling notes|Hidden hex|Private DM note|Private new draft|Unapproved correction|Other result/,
  );
  await app.checkRestore(3, { outbox: 0, reopen: true });
  token = await app.login("dm");
  memory = open();
  assert.equal((await memory.sync(read)).cursor, first.cursor);
  assert.deepEqual(memory.get(entry.id), entry);
  console.log(
    "PASS 07.3 individual approved outcomes, private exclusions and last approval after a restored campaign",
  );
  await delegate(false, 1);
  await save(4, "approved", "Revised crossing", "Approved correction");
  await assert.rejects(memory.sync((q) => app.bot(q, 403)));
  assert.deepEqual(memory.get(entry.id), entry);
  await delegate(true, 2);
  const updated = await memory.sync(read);
  assert.equal(updated.updated, 1);
  assert.equal(updated.inserted, 0);
  const replacement = memory.get(entry.id);
  assert.equal(replacement.revision, 5);
  assert.equal(replacement.outcomes[1].outcome, "Approved correction");
  assert.equal(replacement.summary, "Revised crossing");
  // The old approval was superseded. Its checkpoint must still have matched.
  assert.equal(memory.status().events, 1);
  console.log(
    "PASS 07.3 revoked access preserves memory, reapproval replaces the same event",
  );

  await app.db
    .prepare(
      `WITH RECURSIVE rows(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM rows WHERE i<2500)
    INSERT INTO campaign_entries(id,revision,actor_id,saved_ms,command_id,request_hash,state,day,world_day,title,body,people)
    SELECT 'entry-log-'||i,1,'dm',?1+i,'log-'||i,hex(randomblob(32)),'approved','1970-01-01','','West bridge',
    'Earlier event '||i,'[]' FROM rows`,
    )
    .bind(Date.now())
    .run();
  let responses = 0;
  await assert.rejects(
    memory.sync(async (request) => {
      const result = await read(request);
      if (++responses === 2) throw Error("Interrupted response");
      return result;
    }),
    /Interrupted response/,
  );
  assert.equal(memory.status().events, 11);
  memory.close();
  memory = open();
  let count = 10,
    pages = 1;
  const started = performance.now();
  for (;;) {
    const result = await memory.sync(read);
    pages += result.pages;
    count += result.inserted;
    assert(pages <= 250);
    if (!result.more) break;
  }
  assert.equal(count, 2500);
  assert.equal(pages, 250);
  const final = memory.status();
  assert.equal(final.events, 2501);
  assert.deepEqual(memory.history().events[0], replacement);
  assert.deepEqual(await memory.sync(read), {
    inserted: 0,
    updated: 0,
    pages: 1,
    more: false,
    cursor: final.cursor,
  });
  assert.deepEqual(memory.status(), final);
  console.log(
    "PASS 07.3 interrupted batch, 2,500 backdated approvals in 250 pages, idle replay",
    { events: final.events, resumeMs: Math.round(performance.now() - started) },
  );

  // Simulate pointing this receiver at an older deployment. Do not clear a
  // working memory file or silently advance into an unrelated event log.
  const other = await campaign("dist", { testBot: true });
  try {
    const sessionToken = await other.login("dm");
    await other.call("chronicle.delegate", {
      sessionToken,
      commandId: "other",
      enabled: true,
      expectedRevision: 0,
    });
    await assert.rejects(
      memory.sync((q) => other.bot(q)),
      /declined/,
    );
    // Even a valid approval at the exact same sequence is a different source.
    await other.db
      .prepare(
        `INSERT INTO campaign_entries(seq,id,revision,actor_id,saved_ms,command_id,request_hash,state,day,world_day,title,body,people)
      VALUES(?1,'entry-other',1,'dm',1,'other-log',hex(randomblob(32)),'approved','1970-01-01','','West bridge','Other history','[]')`,
      )
      .bind(final.cursor)
      .run();
    await assert.rejects(
      memory.sync((q) => other.bot(q)),
      /declined/,
    );
    assert.deepEqual(memory.status(), final);
    assert.deepEqual(memory.get(entry.id), replacement);
    console.log(
      "PASS 07.3 missing and reused sequence numbers stop before writing",
    );
  } finally {
    await other.close();
  }
} finally {
  memory?.close();
  await app.close();
  rmSync(dir, { recursive: true, force: true });
}
