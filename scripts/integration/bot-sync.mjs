import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { campaign } from "./campaign.mjs";
import { openCampaignMemory } from "../campaign-bot/memory.ts";
import { syncCampaignWork } from "../campaign-bot/sync.ts";

// No browser, Wrangler storage, external requests or personal credentials.
// Only the in-process service can queue the synthetic receiver routine.
let wakes = 0,
  queued = false,
  unavailable = false,
  automatic = false,
  routine;
const app = await campaign("dist", {
  testBot: true,
  onBotWake() {
    wakes++;
    if (unavailable) return new Response("Synthetic outage", { status: 503 });
    if (automatic) {
      routine = syncCampaignWork(memory, (request) => app.bot(request));
      return new Response(null, { status: 202 });
    }
    queued = true;
    return new Response(null, { status: 202 });
  },
});
const dir = mkdtempSync(join(tmpdir(), "campaign-sync-"));
const open = () => openCampaignMemory(join(dir, "events.sqlite"), "valley");
let memory;
try {
  memory = open();
  let sessionToken = await app.login("dm");
  const delegate = (enabled, expectedRevision) =>
    app.call("chronicle.delegate", {
      sessionToken,
      enabled,
      expectedRevision,
      commandId: crypto.randomUUID(),
    });
  const write = (expectedRevision, state) =>
    app.call("chronicle.save", {
      sessionToken,
      kind: "entry",
      id: "entry-road",
      commandId: crypto.randomUUID(),
      expectedRevision,
      state,
      day: "1984-09-12",
      worldDay: "",
      title: "Old road",
      body: state === "draft" ? "Private draft" : "Road " + expectedRevision,
      people: [],
    });
  const progress = async () =>
    JSON.parse(
      (
        await app.db
          .prepare("SELECT value FROM settings WHERE key='backend.botSync'")
          .first()
      )?.value ?? "null",
    );
  const due = () =>
    app.db
      .prepare(
        "UPDATE settings SET value=json_set(value,'$.nextAttemptAt',0) WHERE key='backend.botSync'",
      )
      .run();
  const read = (request) => app.bot(request);
  async function run(call = read, limit = 1) {
    assert(queued, "a wake-up must precede a scheduled sync");
    queued = false;
    return syncCampaignWork(memory, call, limit);
  }
  await write(0, "draft");
  await delegate(true, 0);
  await app.tick();
  assert.equal(wakes, 0);
  await write(1, "approved");
  await app.db
    .prepare(
      `WITH RECURSIVE rows(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM rows WHERE i<24)
    INSERT INTO campaign_entries(id,revision,actor_id,saved_ms,command_id,request_hash,state,day,world_day,title,body,people)
    SELECT 'entry-test-'||i,1,'dm',?1+i,'log-'||i,hex(randomblob(32)),'approved','1970-01-01','','Bridge','Backdated event '||i,'[]' FROM rows`,
    )
    .bind(Date.now())
    .run();
  await app.tick();
  assert.equal(wakes, 1);
  const accepted = await progress();
  assert.equal(accepted.lastResult, "accepted");
  assert.equal(accepted.confirmedThrough, 0);
  await app.tick();
  assert.equal(wakes, 1);
  await assert.rejects(
    run((request) => {
      if (request.params.name === "confirmSync")
        throw Error("Interrupted before receipt");
      return read(request);
    }),
    /Interrupted before receipt/,
  );
  assert.equal(memory.status().events, 10);
  assert.equal((await progress()).confirmedThrough, 0);
  memory.close();
  memory = undefined;
  await app.restart();
  sessionToken = await app.login("dm");
  memory = open();
  await app.tick();
  assert.equal(wakes, 1);
  await due();
  await app.tick();
  assert.equal(wakes, 2);
  const partial = await run();
  assert.equal(partial.more, true);
  assert.equal(partial.inserted, 10);
  assert.equal((await progress()).confirmedThrough, memory.status().cursor);
  await app.tick();
  const last = await run();
  assert.equal(last.more, false);
  assert.equal(last.inserted, 5);
  assert.equal(memory.status().events, 25);
  assert.equal(wakes, 3);
  await write(2, "draft");
  await app.tick();
  assert.equal(wakes, 3);
  console.log(
    "PASS 07.4 idle, batching, unconfirmed wake-up, interrupted receipt, restart and paginated catch-up",
  );
  await write(3, "approved");
  unavailable = true;
  await app.tick();
  assert.equal((await progress()).lastResult, "failed");
  assert.equal(wakes, 4);
  unavailable = false;
  await app.tick();
  assert.equal(wakes, 4);
  await due();
  await app.tick();
  await assert.rejects(
    run(async (request) => {
      const result = await read(request);
      if (request.params.name === "confirmSync")
        throw Error("Lost receipt response");
      return result;
    }),
    /Lost receipt response/,
  );
  const confirmed = await progress();
  assert.equal(confirmed.confirmedThrough, memory.status().cursor);
  assert.equal(memory.get("log-1").summary, "Road 3");
  assert.equal(memory.status().events, 25);
  await app.tick();
  assert.equal(wakes, 5);
  const replay = await syncCampaignWork(memory, read);
  assert.equal(replay.inserted + replay.updated, 0);
  assert.deepEqual(await progress(), confirmed);
  console.log(
    "PASS 07.4 outage retry, lost response and duplicate routine without duplicate records",
  );
  await write(4, "approved");
  await app.tick();
  await delegate(false, 1);
  await assert.rejects(run((q) => app.bot(q, 403)));
  await due();
  await app.tick();
  assert.equal(wakes, 6);
  await delegate(true, 2);
  await app.tick();
  assert.equal(wakes, 7);
  assert.equal((await run()).updated, 1);
  assert.equal(memory.get("log-1").summary, "Road 4");
  assert.equal((await progress()).grantRevision, 3);
  const beforeRestore = await progress();
  await app.checkRestore(3, { outbox: 0, reopen: true });
  assert.deepEqual(await progress(), beforeRestore);
  await app.tick();
  assert.equal(wakes, 7);
  console.log(
    "PASS 07.4 revoked queued routine, fresh grant, catch-up without a new event and restored progress",
  );
  // From here on the service starts the receiver itself. The only action
  // after approval is the same scheduled tick that runs without a browser.
  sessionToken = await app.login("dm");
  automatic = true;
  await write(5, "approved");
  await app.tick();
  assert.equal((await routine).updated, 1);
  assert.equal(memory.get("log-1").summary, "Road 5");
  assert.equal((await progress()).confirmedThrough, memory.status().cursor);
  await app.tick();
  assert.equal(wakes, 8);
  console.log(
    "PASS 07.4 automatic scheduled wake-up, saved replacement and confirmation without a browser",
  );
} finally {
  memory?.close();
  await app.close();
  rmSync(dir, { recursive: true, force: true });
}
