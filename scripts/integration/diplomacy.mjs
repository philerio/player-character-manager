// Test browser workflows and a restore using a disposable synthetic campaign.
import assert from "node:assert/strict";
import { campaign } from "./campaign.mjs";
import { checkWorld } from "./world-client.mjs";
import { personalBot } from "./personal-bot.mjs";
const { issue, verifyBotCaller } = personalBot();
const app = await campaign("dist", { testBot: true, verifyBotCaller });
const characterId = "player-character",
  note = "Do not reveal the reserve price.";
const open = async (ui) => {
  await ui.click(".inbox-trigger");
  await ui.click(".mail-writing button", "Diplomacy");
  await ui.find(".dip-body");
};
try {
  const dm = await app.login("dm");
  await app.call("world.move", {
    sessionToken: dm,
    characterId,
    expectedVersion: 0,
    operation: "place",
    commandId: crypto.randomUUID(),
    target: { hexId: "damocles/I5", siteId: "printed/I5" },
  });
  await checkWorld(
    app,
    "dm",
    async (ui) => {
      await open(ui);
      await ui.click(".diplo button", "New faction");
      await ui.input(
        ".dip-grid label:first-child input",
        "Council of Ferrymen",
      );
      await ui.input(".dip-grid label:nth-child(4) select", "I5");
      await ui.input(".dip-content form > label select", characterId);
      await ui.input(
        ".dip-content form > label:nth-last-child(2) textarea",
        note,
      );
      await ui.click(".diplo button", "Save faction");
      await ui.find(".diplo h3", "Council of Ferrymen");
    },
    "diplomacy",
  );
  await checkWorld(
    app,
    "player",
    async (ui) => {
      await open(ui);
      await ui.click(".dip-row", "Council of Ferrymen");
      await ui.click(".diplo button", "Request audience");
      await ui.input(
        ".diplo textarea",
        "Can we agree to winter passage at last year’s rate?",
      );
      await ui.click(".diplo button", "Review request");
      await ui.click(".diplo button", "Send request");
      await ui.find(".diplo p", "Awaiting audience");
      assert(
        !(await ui.evaluate(() => document.body.innerText)).includes(note),
      );
    },
    "diplomacy",
  );
  await checkWorld(
    app,
    "dm",
    async (ui) => {
      await ui.click('.desktop-nav [aria-label="DM Home"]');
      await ui.click(".decision-row", "Audience request");
      await ui.input(
        ".diplo textarea",
        "Agreed. Your wagons may cross until spring.",
      );
      await ui.click(".diplo button", "Grant audience");
      await ui.click(".diplo button", "Open audience");
      await ui.find(".chat-body", "Your wagons may cross");
      await ui.click(".chat-body button", "New agreement");
      await ui.input(".dip-grid label:first-child input", "Winter passage");
      await ui.input(
        ".dip-grid label:nth-child(2) input",
        "Council and Test player",
      );
      await ui.input(
        ".diplo textarea",
        "The ferries honor last year’s rate until spring.",
      );
      await ui.click(".diplo summary", "Share with characters");
      await ui.click(".diplo details[open] label", "Test player");
      await ui.click(".diplo button", "Save agreement");
      await ui.find(".diplo h3", "Winter passage");
      await ui.capture("desktop", ".diplo");
    },
    "diplomacy",
  );
  await checkWorld(
    app,
    "player",
    async (ui) => {
      await open(ui);
      await ui.resize(390);
      await ui.input(".dip-filters select", "Agreements");
      await ui.click(".dip-row", "Winter passage");
      await ui.find(".diplo p", "The ferries honor");
      assert.doesNotMatch(
        await ui.evaluate(() => document.querySelector(".diplo").innerText),
        /Edit agreement|reserve price|Open chat/,
      );
      assert(
        await ui.evaluate(() =>
          [...document.querySelectorAll(".dip-body,.diplo,dialog[open]")].every(
            (e) => e.scrollWidth <= e.clientWidth + 1,
          ),
        ),
      );
      await ui.capture("mobile", ".diplo");
    },
    "diplomacy",
  );
  await app.call("chronicle.delegate", {
    sessionToken: dm,
    commandId: crypto.randomUUID(),
    enabled: true,
    expectedRevision: 0,
  });
  const tool = async (name, args) => {
    const input = { grantRevision: 1, ...args };
    const rpc = await app.bot(
      { id: 1, method: "tools/call", params: { name, arguments: input } },
      200,
      { proof: issue(input, {}, name) },
    );
    assert(
      rpc.result && !rpc.result.isError,
      JSON.stringify(rpc).slice(0, 450),
    );
    return rpc.result.structuredContent;
  };
  const found = await tool("lookupCampaign", {
    topic: "diplomacy",
    search: "Winter passage",
  });
  const thread = found.data.items.find((x) => x.title === "Winter passage")
    .source.thread;
  const base = { characterId, thread, sessionToken: await app.login("player") };
  await app.call("chat.send", {
    ...base,
    expectedRevision: 2,
    kind: "say",
    body: "At all crossings?",
    commandId: "follow-up",
  });
  const audience = await tool("lookupCampaign", {
    topic: "chat",
    recordId: thread,
  });
  assert.equal(audience.data.service, "Diplomatic audience");
  const reply = {
    channel: "chat",
    thread,
    turn: 3,
    commandId: "answer",
    body: "Yes, at all crossings.",
  };
  const result = await tool("replyToPlayer", reply);
  assert.deepEqual(await tool("replyToPlayer", reply), result);
  assert.equal(
    (await app.call("chat.read", base)).lines.at(-1).body,
    reply.body,
  );
  await app.checkRestore(3, {
    reopen: true,
    outbox: await app.db
      .prepare("SELECT count(*) AS n FROM notification_outbox")
      .first("n"),
  });
  const book = await app.call("diplomacy.desk", {
    sessionToken: await app.login("dm"),
  });
  assert.equal(book.factions[0].notes, note);
  assert.deepEqual(book.terms[0].factions, [book.factions[0].id]);
  assert.equal(book.terms[0].source.thread, "audience:" + book.missions[0].id);
  console.log(
    "PASS diplomacy, audience, limited readers, assistant reply, mobile width and restore",
  );
} finally {
  await app.close();
}
