import assert from "node:assert/strict";
import { campaign } from "./campaign.mjs";
import { client } from "./client.mjs";
import { personalBot } from "./personal-bot.mjs";
import { populate } from "./world.mjs";
import { openCampaignMemory } from "../campaign-bot/memory.ts";
import { syncCampaignWork } from "../campaign-bot/sync.ts";

const { issue, verifyBotCaller } = personalBot();
let dm,
  wakes = 0;
const app = await campaign("dist", {
  testBot: true,
  verifyBotCaller,
  onBotWake() {
    wakes++;
    return new Response(null, { status: 202 });
  },
});
const memory = openCampaignMemory(":memory:", "busy");
const median = (values) =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const checkWidth = async () =>
  assert(
    await dm.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
    "Phone view scrolls sideways",
  );
try {
  await populate(app.db);
  // Bring the 497 generated reviews to exactly five full passes. Keep a
  // real rule conflict between two valid edits on the same character.
  const pc = {
    sessionToken: await app.login("player"),
    characterId: "player-character",
  };
  for (const strength of [16, 6, 18]) {
    const { sheet } = await app.call("sheet.read", pc, true);
    await app.call("sheet.update", {
      ...pc,
      commandId: crypto.randomUUID(),
      section: "basics",
      expectedRevision: sheet.revision,
      changes: { strength },
    });
  }
  // Background processing can deliver sheet notices. Drafts must never
  // generate correspondence or leak their contents into a notice.
  const checkMail = async () =>
    assert.equal(
      await app.db
        .prepare(
          "SELECT count(*) n FROM mail_messages WHERE author_id IS NOT NULL OR instr(body,'PRIVATE_BODY')>0",
        )
        .first("n"),
      0,
    );
  const sessionToken = await app.login("dm");
  const call = (action, data = {}) =>
    app.call(action, { sessionToken, ...data });
  await call("chronicle.delegate", {
    commandId: crypto.randomUUID(),
    enabled: true,
    expectedRevision: 0,
  });
  await app.db
    .prepare(
      `WITH RECURSIVE rows(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM rows WHERE i<2500)
    INSERT INTO campaign_entries(id,revision,actor_id,saved_ms,command_id,request_hash,state,day,world_day,title,body,people)
    SELECT 'entry-post-'||i,1,'dm',?1-i,'log-'||i,hex(randomblob(32)),'approved','1988-02-10','','Report '||i,
    'The party returns to the river.','[]' FROM rows`,
    )
    .bind(Date.now())
    .run();
  // Use the real personal proof and draft API. Keep the private bodies large
  // enough that fetching all of them for a badge or list would be noticeable.
  const content = "PRIVATE_BODY " + "News from the eastern watch. ".repeat(420);
  for (let i = 1; i <= 120; i++) {
    const input = {
      grantRevision: 1,
      commandId: "post-" + i,
      draft: {
        kind: "letter",
        characterId: "player-character",
        playerId: "player",
        from: { voice: "dm" },
        subject: "Private proposal " + i,
        body: content + i,
      },
    };
    await app.bot(input, 200, {
      direct: "drafts",
      proof: issue(input, {}, "prepareDraft"),
    });
  }
  const status = async () =>
    (await call("chronicle.bot", { health: true })).health;
  const initial = await status();
  assert.equal(initial.drafts, 120);
  assert.equal(initial.reviews, 500);
  assert.equal(initial.sync.events, 2500);
  assert.equal(initial.activity.length, 12);
  const ids = new Set(),
    listTimes = [];
  let before,
    maxBytes = 0;
  do {
    const start = performance.now();
    const page = await call("drafts.list", { before });
    listTimes.push(Math.round(performance.now() - start));
    const json = JSON.stringify(page);
    assert(!json.includes("PRIVATE_BODY"));
    maxBytes = Math.max(maxBytes, Buffer.byteLength(json));
    assert.equal(page.items.length, 12);
    for (const item of page.items) {
      assert(!ids.has(item.id));
      ids.add(item.id);
    }
    before = page.next;
  } while (before);
  assert.equal(ids.size, 120);
  assert(maxBytes < 4096);
  console.log("PASS 07.10 private draft paging", {
    drafts: ids.size,
    pages: listTimes.length,
    maxBytes,
    medianMs: median(listTimes),
  });
  await app.tick();
  assert.equal(wakes, 1);

  dm = await client(app.origin, "dm");
  await dm.signIn();
  await dm.find(".decision-queue button", "Campaign Bot drafts (120)");
  assert(!app.responses.some((r) => /^(chronicle|drafts)\./.test(r.action)));
  const times = [];
  for (let run = 0; run < 3; run++) {
    await dm.leave();
    await dm.send("Network.clearBrowserCache");
    const index = app.responses.length;
    await dm.navigate(app.origin + "/");
    const sample = await dm.evaluate(async () => {
      const q = (s) => document.querySelector(s);
      const now = () => Math.round(performance.now());
      const wait = async (test, label) => {
        const until = now() + 12000;
        while (!test()) {
          if (now() > until)
            throw Error(
              "Missing " + label + " " + document.body.innerText.slice(0, 350),
            );
          await new Promise(requestAnimationFrame);
        }
        return now();
      };
      const home = await wait(
        () =>
          q(".decision-queue button")?.textContent.includes(
            "Campaign Bot drafts (120)",
          ) && q(".dm-dates"),
        "DM Home",
      );
      if (
        performance
          .getEntriesByType("resource")
          .some((r) => /\/(BotDrafts|Chronicle)-/.test(r.name))
      )
        throw Error("Bot screens loaded before opening them");
      q('.desktop-nav [aria-label="Administration"]').click();
      await wait(() => q(".dm-tools"), "Administration");
      const open = [
        ...document.querySelectorAll('[aria-label="Campaign records"] button'),
      ].find((b) => b.textContent.includes("Campaign Bot"));
      const start = now();
      open.click();
      const feedback =
        (await wait(
          () => q(".data-refresh-note, .bot-access"),
          "opening status",
        )) - start;
      const status =
        (await wait(
          () => q(".bot-health button")?.textContent.includes("(120)"),
          "health counts",
        )) - start;
      const counts = [...document.querySelectorAll(".bot-health dd")].map(
        (d) => d.textContent,
      );
      if (counts.join(",") !== "2500,500,0,120")
        throw Error("Health totals " + counts);
      const listStart = now();
      q(".bot-health button").click();
      const list =
        (await wait(
          () => document.querySelectorAll(".bot-drafts .dm-link").length === 12,
          "draft list",
        )) - listStart;
      const detailStart = now();
      q(".bot-drafts .dm-link").click();
      const detailFeedback =
        (await wait(
          () => q('.bot-drafts [role="status"],.bot-drafts textarea'),
          "progress",
        )) - detailStart;
      const detail =
        (await wait(
          () => q(".bot-drafts textarea")?.value.endsWith("120"),
          "draft body",
        )) - detailStart;
      const review = [...document.querySelectorAll(".bot-drafts button")].find(
        (b) => b.textContent.includes("Review delivery"),
      );
      const checked = now();
      review.click();
      const preview =
        (await wait(
          () => q(".draft-body")?.textContent.endsWith("120"),
          "preview",
        )) - checked;
      if (document.documentElement.scrollWidth > innerWidth + 1)
        throw Error("Preview overflow");
      return { home, feedback, status, list, detailFeedback, detail, preview };
    });
    const calls = app.responses.slice(index);
    assert(calls.every((r) => r.status === 200));
    assert.deepEqual(
      calls
        .slice(0, 5)
        .map((r) => r.action)
        .sort(),
      [
        "account-roster",
        "chat.list",
        "dates.list",
        "decisions.list",
        "mail.counts",
      ],
    );
    assert.equal(calls.length, 9);
    // The always-visible Active chats badge needs only counts on first load.
    assert(calls.find((r) => r.action === "chat.list").bytes < 256);
    const tools = calls.filter((r) => /^(chronicle|drafts)\./.test(r.action));
    assert.deepEqual(
      tools.map((r) => r.action),
      ["chronicle.bot", "drafts.list", "drafts.read", "drafts.preview"],
    );
    assert(tools[0].bytes < 2048);
    assert(tools[1].bytes <= maxBytes);
    assert.equal(wakes, 1);
    times.push(sample);
    console.log("Cold mobile visit", run + 1, sample);
    if (!run)
      console.log(
        "Mobile reads (bytes)",
        calls.map((r) => [r.action, r.bytes]),
      );
  }
  const medians = Object.fromEntries(
    Object.keys(times[0]).map((key) => [key, median(times.map((t) => t[key]))]),
  );
  console.log("Mobile medians (ms)", medians);
  assert(medians.home < 3000);
  assert(medians.feedback <= 100 && medians.detailFeedback <= 100);
  for (const step of ["status", "list", "detail", "preview"])
    assert(medians[step] < 1000, step + " took a second or more");
  for (const width of [320, 768, 1280]) {
    await dm.send("Emulation.setDeviceMetricsOverride", {
      width,
      height: 844,
      deviceScaleFactor: 1,
      mobile: width < 768,
    });
    await checkWidth();
  }
  await dm.click(".bot-drafts button", "Back to editing");
  await dm.click(".bot-drafts button", "All drafts");
  await dm.click(".bot-drafts button", "Older drafts");
  await dm.find(".bot-drafts .dm-link", "Private proposal 108");
  await dm.click(".bot-drafts button", "Newer drafts");
  await dm.find(".bot-drafts .dm-link", "Private proposal 120");
  await dm.click(".bot-drafts button", "Campaign Bot");
  await dm.find(".bot-health button", "(120)");
  await dm.click(".bot-health summary", "Recent activity");
  for (const width of [320, 390, 768, 1280]) {
    await dm.send("Emulation.setDeviceMetricsOverride", {
      width,
      height: 844,
      deviceScaleFactor: 1,
      mobile: width < 768,
    });
    await checkWidth();
  }
  await dm.close();
  dm = undefined;
  await checkMail();

  // Use the same campaign. Each pass can fetch 100 event pages and decide
  // five review pages at most. Count real calls, check receipts and measure
  // catch-up separately from the throttled user interface above.
  const calls = {};
  const read = async (request) => {
    const name = request.params.name;
    calls[name] = (calls[name] ?? 0) + 1;
    const response = await app.bot(request);
    assert(!JSON.stringify(response).includes("PRIVATE_BODY"));
    return response;
  };
  const start = performance.now();
  let cleared = 0,
    flagged = 0,
    passes = 0,
    result;
  do {
    result = await syncCampaignWork(memory, read);
    assert(result.pages <= 100);
    assert(result.reviews.cleared + result.reviews.flagged <= 100);
    cleared += result.reviews.cleared;
    flagged += result.reviews.flagged;
    assert.equal(result.reviews.conflicts, 0);
    passes++;
    assert(passes <= 5, "The backlog exceeded five full passes");
  } while (result.more || result.changesPending);
  const elapsed = Math.round(performance.now() - start);
  assert.deepEqual(
    { cleared, flagged, passes },
    { cleared: 499, flagged: 1, passes: 5 },
  );
  assert.equal(calls.reviewChange, 500);
  assert.equal(memory.status().events, 2500);
  assert.equal(memory.status().cursor, result.confirmedThrough);
  assert.equal(memory.get("log-2500").title, "Report 2500");
  const finished = await status();
  assert.deepEqual(
    [finished.drafts, finished.sync.events, finished.reviews, finished.flagged],
    [120, 0, 0, flagged],
  );
  assert.equal(
    (await call("decisions.list", { filter: "all" })).counts.review,
    flagged,
  );
  const inbox = await call("sheet.inbox", { characterId: pc.characterId });
  assert.equal(inbox.pending, 1);
  assert.equal(inbox.events[0].reason, "rule");
  assert.equal(
    (await app.call("sheet.read", pc, true)).sheet.fields.strength,
    18,
  );
  await app.tick();
  assert.equal(wakes, 1);
  const beforeReplay = { ...calls };
  const replay = await syncCampaignWork(memory, read);
  await checkMail();
  assert.equal(
    replay.inserted +
      replay.updated +
      replay.reviews.cleared +
      replay.reviews.flagged,
    0,
  );
  assert.deepEqual(calls, {
    ...beforeReplay,
    readWork: beforeReplay.readWork + 1,
    readEvents: beforeReplay.readEvents + 1,
  });
  console.log("PASS 07.10 catch-up", {
    elapsed,
    passes,
    cleared,
    flagged,
    events: memory.status().events,
    wakes,
    callsIncludingIdleReplay: calls,
  });
} finally {
  await dm?.close();
  memory.close();
  await app.close();
}
