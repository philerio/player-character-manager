import assert from "node:assert/strict";
import { campaign } from "./campaign.mjs";
import { client } from "./client.mjs";
import { personalBot } from "./personal-bot.mjs";
import { openCampaignMemory } from "../campaign-bot/memory.ts";
import { syncCampaignWork } from "../campaign-bot/sync.ts";

// Exercise actual local Worker receipts and the phone layout. No network bot.
const { issue, verifyBotCaller } = personalBot();
let wakes = 0,
  dm;
const app = await campaign("dist", {
  testBot: true,
  verifyBotCaller,
  onBotWake() {
    wakes++;
    return wakes === 1
      ? new Response("Private outage detail", { status: 503 })
      : new Response(null, { status: 202 });
  },
});
const memory = openCampaignMemory(":memory:", "health");
try {
  const sessionToken = await app.login("dm");
  await app.call("chronicle.delegate", {
    sessionToken,
    commandId: crypto.randomUUID(),
    enabled: true,
    expectedRevision: 0,
  });
  await app.call("chronicle.save", {
    sessionToken,
    kind: "entry",
    id: "entry-watch",
    commandId: crypto.randomUUID(),
    expectedRevision: 0,
    state: "approved",
    day: "1984-09-12",
    worldDay: "",
    title: "Watchtower",
    body: "Patrol report",
    people: [],
  });
  const args = {
    grantRevision: 1,
    commandId: crypto.randomUUID(),
    draft: {
      kind: "letter",
      characterId: "player-character",
      playerId: "player",
      from: { voice: "dm" },
      subject: "Private letter",
      body: "Private instructions",
    },
  };
  await app.bot(args, 200, {
    direct: "drafts",
    proof: issue(args, {}, "prepareDraft"),
  });
  await app.tick();
  assert.equal(wakes, 1);
  dm = await client(app.origin, "dm");
  await dm.navigate(app.origin + "/");
  await dm.signIn();
  const requests = () =>
    app.responses.filter((r) => r.action === "chronicle.bot");
  assert.equal(requests().length, 0);
  await dm.nav("Administration");
  await dm.click('[aria-label="Campaign records"] button', "Campaign Bot");
  await dm.find(".bot-progress", "Last wake-up failed");
  await dm.find(".bot-progress", "Next attempt due");
  await dm.find(".bot-progress", "None since access was enabled");
  await dm.click(".bot-health summary", "Recent activity");
  await dm.find(".bot-health li", "prepared a draft");
  assert.equal(requests().length, 1);
  assert.equal(wakes, 1);
  assert.doesNotMatch(
    await dm.evaluate(() => document.querySelector(".bot-access").innerText),
    /Private letter|Private instructions|Private outage|Watchtower/,
  );
  const fit = async () =>
    assert(
      await dm.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    );
  await fit();
  await app.db
    .prepare(
      "UPDATE settings SET value=json_set(value,'$.nextAttemptAt',0) WHERE key='backend.botSync'",
    )
    .run();
  await app.tick();
  assert.equal(wakes, 2);
  await dm.click(".bot-access button", "Refresh");
  await dm.find(".bot-progress", "Last wake-up accepted");
  await dm.find(".bot-progress", "None since access was enabled");
  await syncCampaignWork(memory, (request) => app.bot(request));
  await dm.click(".bot-access button", "Refresh");
  await dm.find(".bot-progress", "No work waiting");
  await dm.find(".bot-health li", "Event sync confirmed");
  await dm.find(".bot-health li", "Wake-up failed");
  assert.deepEqual(
    await dm.evaluate(() =>
      Array.from(
        document.querySelectorAll(".bot-health dd"),
        (el) => el.innerText,
      ),
    ),
    ["0", "0", "0", "1"],
  );
  await fit();
  await dm.click('.bot-access button[role="switch"][aria-checked="true"]');
  await dm.find(".bot-access", "API access is off");
  await dm.click(".bot-health button", "Review your drafts (1)");
  await dm.find(".bot-drafts .dm-link", "Private letter");
  await dm.click(".bot-drafts button", "Campaign Bot");
  await dm.find(".bot-health", "Automatic work is paused");
  assert.equal(wakes, 2);
  await dm.click(".bot-access button", "Administration");
  await dm.nav("DM Home");
  await dm.find(".dm-home h1", "DM Home");
  const bytes = Math.max(...requests().map((r) => r.bytes));
  assert(bytes < 2048);
  console.log(
    "PASS 07.8 on-demand phone status, failed wake, recovery, confirmation, private drafts after switch-off and back. Largest status response",
    bytes,
    "bytes",
  );
} finally {
  memory.close();
  await dm?.close();
  await app.close();
}
