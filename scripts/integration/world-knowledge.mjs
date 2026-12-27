import assert from "node:assert/strict";
import { campaign } from "./campaign.mjs";
import { checkWorld } from "./world-client.mjs";
const app = await campaign();
const hexId = "damocles/M4",
  characterId = "player-character",
  place = { hexId, cellKey: "4.4" };
const check = (role, run) => checkWorld(app, role, run, "knowledge");
try {
  const sessionToken = await app.login("dm");
  const dm = (action, data) =>
    app.call("world." + action, { sessionToken, ...data });
  const placePC = (expectedVersion, target) =>
    dm("move", {
      operation: "place",
      characterId,
      expectedVersion,
      target,
      commandId: crypto.randomUUID(),
    });
  await placePC(0, { hexId });
  await dm("fact", {
    place: { hexId, cellKey: "4.3" },
    observable: false,
    description: "Unseen camp",
    activity: "Private patrol",
    expectedVersion: 0,
  });
  await check("dm", async (ui) => {
    await ui.input("#location-character", "Test player");
    await ui.click(".world-presence .atlas-result", "Test player");
    await ui.find(".where-current", "Hex M4");
    await ui.locate("M4");
    await ui.click(".sight-toggle");
    await ui.find(".sight-fact", "Unseen camp");
    await ui.absent(".sight-fact button:nth-child(2)");
    await ui.click(".sight-add", "Add local detail");
    await ui.input('.sight-form [name="cell"]', "4.4");
    await ui.input(
      '.sight-form [name="description"]',
      "The watchtower is intact.",
    );
    await ui.input('.sight-form [name="activity"]', "Guards raise a signal.");
    await ui.click('.sight-form [name="observable"]');
    await ui.click(".sight-form button", "Save detail");
    await ui.find(".sight-fact", "The watchtower is intact.");
    await ui.click(".sight-fact button", "Show to Test player");
    await ui.find(".sight-fact button", "Stop showing");
    await ui.click(".sight-add", "Record report");
    await ui.input('.sight-form [name="description"]', "A ford lies north.");
    await ui.input('.sight-form [name="source"]', "Caravan master");
    await ui.input('.sight-form [name="date"]', "1 Highsummer");
    await ui.click(".sight-form button", "Record report");
    await ui.find(".sight-memory", "Caravan master");
    await ui.resize(1366);
    await ui.capture("dm", ".world-knowledge");
  });
  const readGrants = async () =>
    (await dm("local", { hexId, characterId, visit: 1 })).facts.find(
      (f) => f.observable,
    );
  await app.checkRestore(3, { outbox: 0, reopen: true });
  await check("player", async (ui) => {
    await ui.find(".where-current", "Hex M4");
    await ui.locate("M4");
    await ui.find(".sight-current", "Guards raise a signal.");
    await ui.find(".sight-memory", "Caravan master");
    const safe = async () => {
      const text = await ui.evaluate(
        () => document.querySelector(".world-atlas").textContent,
      );
      assert.doesNotMatch(text, /Unseen camp|Private patrol|New hidden detail/);
      await ui.absent(".sight-dm,.sight-toggle");
    };
    await safe();
    await ui.resize(320);
    await ui.resize(390);
    await ui.capture("visible", ".world-knowledge");
    await ui.send("Network.enable");
    const connect = (offline) =>
      ui.send("Network.emulateNetworkConditions", {
        offline,
        latency: 0,
        downloadThroughput: -1,
        uploadThroughput: -1,
      });
    await connect(true);
    await ui.find(".world-presence [role=alert]", "Offline");
    await ui.absent(".sight-current,.sight-memory,.where-pin");
    await connect(false);
    await ui.find(".sight-current", "Guards raise a signal.");
    const fact = await readGrants();
    await dm("visibility", {
      characterId,
      hexId,
      visit: 1,
      factId: fact.version,
      expectedVersion: fact.choice.version,
      enabled: false,
    });
    await ui.find(".sight-memory", "Firsthand observation");
    await ui.absent(".sight-current");
    await ui.find(".sight-memory", "The watchtower is intact.");
    await ui.capture("memory", ".world-knowledge");
    await placePC(1, place);
    await ui.click('[aria-label="Refresh location"]');
    await ui.find(".sight-current", "Guards raise a signal.");
    await placePC(2, { hexId: "damocles/F5" });
    await ui.click('[aria-label="Refresh map details"]');
    await ui.find(".where-current", "Hex F5");
    await ui.find(".sight-memory", "The watchtower is intact.");
    await ui.absent(".sight-current");
    const start = app.responses.length;
    await dm("fact", {
      place,
      description: "New hidden detail",
      observable: true,
      activity: "Changed signal",
      expectedVersion: fact.version,
    });
    await ui.click('[aria-label="Refresh map details"]');
    await ui.find(".sight-memory", "The watchtower is intact.");
    await safe();
    await ui.select("Zelda");
    await ui.ready("Zelda");
    await ui.nav("World");
    await ui.locate("M4");
    await ui.find(".world-knowledge", "No reports");
    await ui.absent(".sight-memory,.sight-current");
    assert(
      !app.responses.slice(start).some((r) => r.action === "world.local"),
      "Fetched a local layer while absent",
    );
    await safe();
  });
  console.log(
    "PASS 08.4 DM editor, reports, manual sight, revocation, reconnect, mobile widths, history, privacy and restore",
  );
} finally {
  await app.close();
}
