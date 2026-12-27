import assert from "node:assert/strict";
import { campaign } from "./campaign.mjs";
import { client } from "./client.mjs";
import { openCampaignMemory } from "../campaign-bot/memory.ts";
import { CampaignPaused, syncCampaignWork } from "../campaign-bot/sync.ts";

// Only a temporary service, receiver and campaign. The host decides when to
// run a scheduled check. No timer or live bot is installed by this test.
let signals = 0,
  dm;
const app = await campaign("dist", {
  testBot: true,
  onBotWake() {
    signals++;
    return new Response("Private quota details", {
      status: 429,
      headers: signals === 1 ? {} : { "Retry-After": "14400" },
    });
  },
});
const memory = openCampaignMemory(":memory:", "recovery");
const read = (request) => app.bot(request);
const check = () => syncCampaignWork(memory, read, 100, "scheduled");
try {
  const token = await app.login("dm");
  const player = {
    sessionToken: await app.login("player"),
    characterId: "player-character",
  };
  const edit = async (changes) =>
    app.call("sheet.update", {
      ...player,
      section: "basics",
      commandId: crypto.randomUUID(),
      expectedRevision: (await app.call("sheet.read", player, true)).sheet
        .revision,
      changes,
    });
  await edit({
    strength: 18,
    intelligence: 14,
    wisdom: 12,
    dexterity: 16,
    constitution: 15,
    charisma: 11,
    currentHp: 8,
    maximumHp: 8,
    armorClass: 0,
    race: "Human",
    alignment: "Neutral",
  });
  await app.call("chronicle.delegate", {
    sessionToken: token,
    commandId: crypto.randomUUID(),
    expectedRevision: 0,
    enabled: true,
  });
  await app.call("chronicle.save", {
    sessionToken: token,
    kind: "entry",
    id: "entry-tower",
    expectedRevision: 0,
    commandId: "tower",
    state: "approved",
    day: "1982-05-01",
    title: "Tower",
    worldDay: "",
    body: "The crossing",
    people: [],
  });
  const [first] = (
    await read({
      id: 1,
      method: "tools/call",
      params: { name: "readChanges", arguments: { grantRevision: 1 } },
    })
  ).result.structuredContent.changes;
  const { id, through, sheetRevision, grantRevision } = first;
  const delayed = () =>
    read({
      id: 2,
      method: "tools/call",
      params: {
        name: "reviewChange",
        arguments: {
          id,
          through,
          sheetRevision,
          grantRevision,
          result: first.suggested,
        },
      },
    });
  await app.tick();
  assert.equal(signals, 1);
  await app.restart();
  await app.tick();
  assert.equal(signals, 1);
  await assert.rejects(syncCampaignWork(memory, read), CampaignPaused);
  assert.equal((await delayed()).result.isError, true);
  assert.equal(memory.status().events, 0);
  dm = await client(app.origin, "dm");
  await dm.navigate(app.origin + "/");
  await dm.signIn();
  await dm.find(".decision-queue", "usage limit");
  await dm.click(".decision-row", "Sheet review");
  await dm.click(".decision-detail button", "Mark reviewed");
  await dm.find(".decision-queue", "No decisions pending");
  await dm.nav("Administration");
  await dm.click('[aria-label="Campaign records"] button', "Campaign Bot");
  await dm.find(".bot-progress", "next scheduled check");
  const fit = async () =>
    assert(
      await dm.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    );
  await fit();
  assert.doesNotMatch(
    await dm.evaluate(() => document.querySelector(".bot-access").innerText),
    /Next attempt due|Private quota/,
  );
  await edit({ currentHp: 7 });
  await app.tick();
  assert.equal(signals, 1);
  const result = await check();
  assert.deepEqual(result.reviews, { cleared: 1, flagged: 0, conflicts: 0 });
  assert.equal(result.inserted, 1);
  assert.equal((await delayed()).result.isError, true);
  assert.equal(
    await app.db
      .prepare("SELECT count(*) n FROM sheet_bot_checks WHERE activity_id=?")
      .bind(id)
      .first("n"),
    0,
  );
  assert.equal((await check()).inserted, 0);
  await app.tick();
  assert.equal(signals, 1);
  await dm.click(".bot-access button", "Refresh");
  await dm.find(".bot-progress", "No work waiting");
  await dm.click(".bot-health summary", "Recent activity");
  await dm.find(".bot-health li", "resumed on a scheduled check");
  await dm.click(".bot-access button", "Administration");
  await dm.nav("DM Home");
  await dm.find(".decision-queue", "No decisions pending");
  assert.doesNotMatch(
    await dm.evaluate(
      () => document.querySelector(".decision-queue").innerText,
    ),
    /usage limit/,
  );
  console.log(
    "PASS 07.9 undated pause across restart, manual phone review, fresh player edit and scheduled recovery without duplicate work",
  );
  await edit({ currentHp: 6 });
  await app.tick();
  await app.tick();
  await assert.rejects(
    check(),
    (e) => e instanceof CampaignPaused && e.retryAt > Date.now() + 3 * 3600000,
  );
  assert.equal(signals, 2);
  await dm.nav("Administration");
  await dm.click('[aria-label="Campaign records"] button', "Campaign Bot");
  await dm.find(".bot-progress", "Usage limit reached");
  await dm.find(".bot-progress", "Next attempt due");
  await fit();
  await dm.click('.bot-access button[role="switch"][aria-checked="true"]');
  await dm.find(".bot-access", "API access is off");
  await app.tick();
  assert.equal(signals, 2);
  console.log(
    "PASS 07.9 known reset time, early check blocked, phone layout and revocation while limited",
  );
} finally {
  await dm?.close();
  memory.close();
  await app.close();
}
