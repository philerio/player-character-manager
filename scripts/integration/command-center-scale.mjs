import assert from "node:assert/strict";
import { campaign } from "./campaign.mjs";
import { client } from "./client.mjs";
import { populate } from "./world.mjs";

// A separate run keeps the timings for a loaded DM Home independent of the
// existing large wallet and character workflows. All requests use Miniflare.
const app = await campaign();
let dm;
try {
  await populate(app.db);
  // Seed historical load without measuring the time taken to write it.
  // Every generated PC already has one pending sheet notification.
  const start = Date.now();
  const generate = (n, sql) =>
    app.db.prepare(
      "WITH RECURSIVE rows(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM rows WHERE i<" +
        n +
        ") " +
        sql,
    );
  await app.db.batch([
    generate(
      500,
      `INSERT INTO dm_reminders(dm_id,id,version,command_id,due_ms,title,note,done,saved_ms)
    SELECT 'dm','due-'||i,1,'due-'||i,?1+3600000,'Follow up '||i,'Private reminder',0,?1 FROM rows`,
    ).bind(start),
    generate(
      2500,
      `INSERT INTO campaign_entries(id,revision,actor_id,saved_ms,command_id,request_hash,state,day,world_day,title,body,people)
    SELECT 'entry-log-'||i,1,'dm',?1-i,'log-'||i,hex(randomblob(32)),'approved','2026-07-01','','Campaign record '||i,
    'A meeting at the ford.','[]' FROM rows`,
    ).bind(start),
    generate(
      500,
      `INSERT INTO dm_notes(actor_id,id,revision,command_id,request_hash,saved_ms,title,body,archived)
    SELECT 'dm','note-'||i,1,'note-'||i,hex(randomblob(32)),?1,'Secret '||i,'Private context',0 FROM rows`,
    ).bind(start),
  ]);
  const sessionToken = await app.login("dm");
  const page = (action, input) => app.call(action, { sessionToken, ...input });
  const samples = [];
  const summaries = [
    "account-roster",
    "mail.counts",
    // The header loads one Active chats badge and one shared calendar.
    "chat.list",
    "world.calendar",
    "decisions.list",
    "dates.list",
  ];
  function assertReads(calls, expected) {
    assert(
      calls.every((r) => r.status === 200),
      JSON.stringify(calls),
    );
    assert.deepEqual(calls.map((r) => r.action).sort(), [...expected].sort());
  }
  dm = await client(app.origin, "dm");
  await dm.signIn();
  // Let the initial sign-in finish before counting the first cold reload.
  await dm.find(".dm-dates .dm-link");
  await dm.find(".decision-row");
  for (let run = 0; run < 3; run++) {
    await dm.leave();
    await dm.send("Network.clearBrowserCache");
    const index = app.responses.length;
    await dm.navigate(app.origin + "/");
    const times = await dm.evaluate(async () => {
      const q = (s) => document.querySelector(s);
      const now = () => Math.round(performance.now());
      const wait = async (check, label) => {
        const end = now() + 12000;
        while (!check()) {
          if (now() > end)
            throw Error(
              "Missing " + label + " " + document.body.innerText.slice(0, 380),
            );
          await new Promise(requestAnimationFrame);
        }
        return now();
      };
      const home = await wait(
        () => q(".dm-home .dm-directory input"),
        "DM Home",
      );
      const ready = await wait(
        () => q(".decision-row") && q(".dm-dates .dm-link"),
        "populated queue and dates",
      );
      const pending = q(".decision-queue .dm-meta").textContent;
      const input = q(".dm-directory input");
      const type = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      ).set;
      const t = now();
      type.call(input, "Warrior 497");
      input.dispatchEvent(new Event("input", { bubbles: true }));
      const search =
        (await wait(
          () =>
            q(".dm-directory .dm-link")?.textContent.includes("Warrior 497"),
          "last character",
        )) - t;
      q(".dm-directory .dm-link").click();
      await wait(() => q(".dm-highlight"), "character highlight");
      const rows = document.querySelectorAll(".decision-row").length;
      const click = now();
      q(".decision-row").click();
      const feedback =
        (await wait(() => q(".decision-queue h3"), "selected decision")) -
        click;
      const details =
        (await wait(
          () =>
            [
              ...document.querySelectorAll(".decision-detail button:enabled"),
            ].some((el) => el.textContent.includes("Mark reviewed")),
          "review controls",
        )) - click;
      return { home, ready, search, feedback, details, rows, pending };
    });
    assert.equal(times.rows, 6);
    assert.equal(times.pending, "497 pending");
    assert(
      await dm.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
      "review exceeds phone width",
    );
    const calls = app.responses.slice(index);
    assertReads(calls, [...summaries, "sheet.read", "sheet.inbox"]);
    const { rows, pending, ...ms } = times;
    samples.push(ms);
    console.log("DM Home cold visit", run + 1, ms);
    if (!run)
      console.log(
        "DM reads and API bytes",
        calls.map((r) => [r.action, r.bytes]),
      );
  }
  const median = Object.fromEntries(
    Object.keys(samples[0]).map((k) => [
      k,
      samples.map((s) => s[k]).sort((a, b) => a - b)[1],
    ]),
  );
  console.log("DM Home medians (ms)", median);
  assert(
    median.home < 3000 && median.ready < 3000,
    "DM landing took at least three seconds",
  );
  assert(
    median.feedback <= 100 && median.search <= 100,
    "DM interaction feedback exceeded 100 ms",
  );
  await dm.click(".decision-detail button", "Mark reviewed");
  await dm.find(".decision-queue", "496 pending");
  await dm.click(".decision-row");
  await dm.find(".decision-detail button", "Mark reviewed");
  await dm.send("Network.emulateNetworkConditions", {
    offline: true,
    latency: 0,
    downloadThroughput: 0,
    uploadThroughput: 0,
  });
  await dm.find(".dm-home", "Offline");
  const {
    items: [{ characterId }],
  } = await page("decisions.list", { filter: "all" });
  const { sheetRevision, through } = await page("sheet.inbox", { characterId });
  await page("sheet.review", {
    characterId,
    commandId: "review-on-other-device",
    expectedRevision: sheetRevision,
    decision: "approved",
    details: { through, privateNote: "", feedback: "" },
  });
  // Move an existing reminder to the front while the first browser is away.
  await page("dates.reminder", {
    operation: "save",
    id: "due-500",
    commandId: "moved",
    expectedVersion: 1,
    title: "Moved deadline",
    note: "Private reminder",
    dueMs: start + 600000,
  });
  const resume = app.responses.length;
  await dm.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: 80,
    downloadThroughput: 625000,
    uploadThroughput: 125000,
  });
  await dm.find(".decision-queue", "495 pending");
  await dm.find(".dm-dates .dm-link", "Moved deadline");
  await dm.find(".dm-home > header button", "Refresh");
  assert(await dm.evaluate(() => !document.querySelector(".decision-detail")));
  assertReads(app.responses.slice(resume), summaries);
  console.log(
    "PASS reconnect dropped the resolved review and updated the deadline in one refresh",
  );
  await dm.leave();
  // Force many tied timestamps through every cursor, not just the first page.
  async function walk(action, input, expected, limit) {
    let after;
    const keys = new Set(),
      times = [];
    let bytes = 0;
    do {
      const t = performance.now();
      const result = await page(action, { ...input, after });
      times.push(performance.now() - t);
      bytes = Math.max(bytes, Buffer.byteLength(JSON.stringify(result)));
      assert(result.items.length <= limit);
      for (const item of result.items) {
        assert(!keys.has(item.key), "Duplicate " + action + " cursor");
        keys.add(item.key);
      }
      assert(!result.more || result.items.length === limit);
      assert(keys.size <= expected);
      const last = result.items.at(-1);
      after = result.more ? { key: last.key, at: last.at } : undefined;
    } while (after);
    assert.equal(keys.size, expected, JSON.stringify(input));
    const first = Math.round(times[0]);
    const sorted = times.sort((a, b) => a - b);
    console.log("PASS pages", action, input, {
      items: keys.size,
      pages: times.length,
      maxBytes: bytes,
      firstMs: first,
      medianMs: Math.round(sorted[Math.floor(times.length / 2)]),
    });
  }
  await walk("decisions.list", { filter: "all" }, 495, 6);
  await walk("dates.list", { filter: "reminders" }, 500, 12);
  await walk("chronicle.list", { section: "log" }, 2500, 12);
  await walk("chronicle.list", { section: "notes" }, 500, 12);
  await walk("chronicle.list", { section: "history", area: "log" }, 2500, 12);
  const started = performance.now();
  const status = await page("chronicle.bot", { health: true });
  const elapsed = Math.round(performance.now() - started);
  const size = Buffer.byteLength(JSON.stringify(status));
  assert.equal(status.health.sync.events, 2500);
  assert(status.health.reviews > 0);
  assert.equal(status.preview, undefined);
  assert(size < 2048);
  console.log("PASS 07.8 on-demand Campaign Bot health", {
    elapsed,
    size,
    events: status.health.sync.events,
    reviews: status.health.reviews,
  });
  let after = 0;
  const ids = new Set();
  for (;;) {
    const { preview } = await page("chronicle.bot", { after });
    assert(
      preview.events.length > 0 &&
        preview.events.length <= 10 &&
        preview.next > after,
    );
    for (const event of preview.events) {
      assert(!ids.has(event.id));
      ids.add(event.id);
    }
    assert(ids.size <= 2500);
    if (!preview.more) break;
    after = preview.next;
  }
  assert.equal(ids.size, 2500);
  console.log("PASS approved feed catch-up", ids.size);
} finally {
  await dm?.close();
  await app.close();
}
