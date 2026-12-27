import assert from "node:assert/strict";
import { prepareTrip, travelWorker } from "./travel-fixture.mjs";
import { campaign } from "./campaign.mjs";
import { checkWorld } from "./world-client.mjs";
import { personalBot } from "./personal-bot.mjs";
// The march continues on its own schedule, including overnight rests.
async function checkJourney(ui) {
  await ui.find(".walk-progress .walk-heading");
  assert.match(
    await ui.evaluate(
      () =>
        document.querySelector(".walk-progress .journey-status")?.textContent,
    ),
    /^(Walk in progress|Waiting for marching hours)$/,
  );
}
const { issue, verifyBotCaller } = personalBot();
const app = await campaign("dist", { testBot: true, verifyBotCaller });
const tool = async (args, error = false) => {
  const input = { grantRevision: 1, ...args };
  const rpc = await app.bot(
    {
      id: 1,
      method: "tools/call",
      params: { name: "travelEncounter", arguments: input },
    },
    200,
    { proof: issue(input, {}, "travelEncounter") },
  );
  assert.equal(!!rpc.result?.isError, error, JSON.stringify(rpc).slice(0, 450));
  return rpc.result.structuredContent;
};
try {
  const { dm, sessionToken, characterId, query } = await prepareTrip(app);
  const walk = (await app.call("world.route", query)).fastest;
  await app.call("world.walk", {
    ...query,
    operation: "start",
    prefer: false,
    signature: walk.signature,
    commandId: "start",
  });
  const advanceWalks = await travelWorker();
  // Move the synthetic departure back one day so the encounter is already due.
  const morning = new Date();
  morning.setUTCDate(morning.getUTCDate() - 1);
  morning.setUTCHours(13, 0, 0, 0);
  await app.db
    .prepare("UPDATE geo_walks SET anchor_ms=?,revision=revision+1")
    .bind(morning.getTime())
    .run();
  await app.db
    .prepare("UPDATE travel_watch SET next_ms=?")
    .bind(morning.getTime() + 7200000)
    .run();
  let hit = false;
  assert.equal(
    await advanceWalks(app.db, Date.now(), (sides) => {
      if (hit) return sides;
      hit = true;
      return 1;
    }),
    0,
  );
  assert.equal(
    (await app.call("chat.list", { sessionToken, view: "active" })).items
      .length,
    0,
  );
  await app.call("chronicle.delegate", {
    sessionToken: dm,
    expectedRevision: 0,
    commandId: "test-bot",
    enabled: true,
  });
  const event = (await tool({ operation: "list" })).items[0];
  assert.equal(event.state, "waiting");
  const ref = { characterId, encounter: event.encounter };
  await checkWorld(
    app,
    "dm",
    async (ui) => {
      await ui.click('.desktop-nav [aria-label="DM Home"]');
      await ui.click(".dm-feed .dm-link", "Encounter");
      await ui.find(".encounter-chat", "Passes unseen");
      await ui.input(".encounter-chat .chat-form > label input", "Hidden band");
      await ui.input(".encounter-chat textarea", "A traveler approaches.");
      await ui.click(".encounter-chat button", "Make contact");
      await ui.find(".chat-stream", "A traveler approaches.");
      await ui.find(".encounter-deadline", "Test player must reply");
      await ui.click(".encounter-chat .reference-toggle");
      await ui.find(".reference-content");
      await ui.click(".reference-close");
      await ui.click(".scene-dice-presets button", "d20");
      await ui.find(".encounter-private", "1d20");
      await ui.capture("private-dice", ".chat-window");
    },
    "encounters",
  );
  await tool(
    { ...ref, operation: "pass", revision: 0, commandId: "stale" },
    true,
  );
  await app.checkRestore(3, {
    outbox: await app.db
      .prepare("SELECT count(*) n FROM notification_outbox")
      .first("n"),
    reopen: true,
  });
  await checkWorld(
    app,
    "player",
    async (ui) => {
      await ui.click("button", "Journey");
      await checkJourney(ui);
      await ui.click(".chat-trigger");
      await ui.find(".chat-row", "Test player must reply by");
      await ui.click(".chat-row", "Encounter");
      await ui.find(".chat-stream", "A traveler approaches.");
      await ui.absent(".encounter-private,.chat-bio,.chat-end");
      await ui.input('[aria-label="Encounter message"]', "Hail!");
      await ui.click(".encounter-chat .chat-send", "Send");
      await ui.find(".chat-stream", "Hail!");
      await ui.input(".scene-roll-input input", "2d6+1");
      await ui.click(".scene-roll-input button");
      await ui.find(".encounter-dice", "2d6+1");
      await ui.resize(320);
      await ui.resize(390);
      assert.equal(
        await ui.evaluate(() => {
          const el = document.querySelector(".chat-window");
          return (
            el.scrollWidth <= el.clientWidth + 1 &&
            !el.innerText.includes("Secret morale") &&
            !el.innerText.includes("Hidden band")
          );
        }),
        true,
      );
      await ui.capture("encounter-phone", ".chat-window");
      const latest = await tool({ ...ref, operation: "read" });
      assert.equal(latest.revision, 3);
      assert.equal(latest.due, undefined);
      const reply = {
        ...ref,
        operation: "message",
        revision: 3,
        body: "Safe travels.",
        needsReply: true,
        commandId: "answer",
      };
      await tool(reply);
      await tool(reply);
      await ui.find(".chat-stream", "Safe travels.");
      await ui.find(".encounter-deadline", "Test player must reply");
      const deadline = (await tool({ ...ref, operation: "read" })).due;
      assert.equal(await advanceWalks(app.db, deadline, (s) => s), 0);
      await ui.find(".encounter-deadline", "Assumed flight");
      await ui.absent('[aria-label="Encounter message"]');
      await tool(
        { ...ref, operation: "end", revision: 5, commandId: "close" },
        true,
      );
      await checkWorld(
        app,
        "dm",
        async (referee) => {
          await referee.click('.desktop-nav [aria-label="DM Home"]');
          await referee.click(".dm-feed .dm-link", "Encounter");
          await referee.find(".encounter-deadline", "You decide the outcome");
          await referee.input(
            '[aria-label="Encounter message"]',
            "You reach the ford without pursuit.",
          );
          await referee.click(".chat-end", "End encounter");
          await referee.click(".chat-send", "Close encounter");
          await referee.find(".chat-intro", "Chat ended");
        },
        "encounters",
      );
      await ui.find(".chat-stream", "without pursuit");
      await ui.find(".chat-intro", "Chat ended");
      await ui.click('[aria-label="Close chats"]');
      await checkJourney(ui);
      await ui.click(".chat-trigger");
      await ui.click(".chat-switch", "History");
      await ui.find(".chat-row", "Chat ended");
    },
    "encounters",
  );
  console.log(
    "PASS 09.13 private check, contact, private and shared dice, live chat, assistant conflict and retry, uninterrupted travel, phone and restore",
  );
} finally {
  await app.close();
}
