// DM Home launches a real conversation. The atlas grants the entire regional hex.
import assert from "node:assert/strict";
import { campaign } from "./campaign.mjs";
import { checkWorld } from "./world-client.mjs";
const app = await campaign();
try {
  const sessionToken = await app.login("dm");
  const characterId = "player-character";
  const pc = { characterId, sessionToken: await app.login("player") };
  const hexId = "damocles/J2";
  await app.call("world.move", {
    sessionToken,
    characterId,
    operation: "place",
    expectedVersion: 0,
    target: { hexId, siteId: "printed/J2" },
    commandId: "visit",
  });
  const at = { hexId, key: "@circle", serviceId: "@circle", visit: 1 };
  const { thread, revision } = await app.call("chat.read", { ...pc, at });
  await app.call("chat.send", {
    ...pc,
    at,
    thread,
    kind: "say",
    body: "Is the circle open?",
    expectedRevision: revision,
    commandId: "ask",
  });
  await checkWorld(app, "dm", async (ui) => {
    await ui.find(".atlas-frame");
    await ui.nav("DM Home");
    await ui.find(".dm-feed .dm-link", "Circle keeper");
    const close = async () => {
      await ui.click('.chat-window [aria-label="Close chats"]');
      await ui.find(".dm-feed h2");
      await ui.absent(".chat-window[open]");
    };
    await ui.click(".dm-open-events");
    await ui.find("dialog.chat-window:modal .chat-row", "Circle keeper");
    await close();
    await ui.click(".dm-feed .dm-link", "Circle keeper");
    await ui.find(
      "dialog.chat-window:modal .chat-stream",
      "Is the circle open?",
    );
    await ui.input(".chat-form textarea", "Yes, at dawn.");
    await ui.click('.chat-form button[type="submit"]');
    await ui.find(".chat-stream", "Yes, at dawn.");
    await close();
    await ui.click(".dm-home-actions button", "New event");
    await ui.find("dialog.chat-window:modal .ruling-editor");
    await close();
    await ui.click(".dm-feed .dm-text", "View all");
    await ui.find("dialog.chat-window:modal .chat-row", "Circle keeper");
    await close();
    await ui.nav("Events");
    await ui.find(".events-page[open] .chat-row", "Circle keeper");
    await ui.nav("World");
    await ui.locate("S13");
    await ui.find(".atlas-selection .grant-hex", "Grant S13");
    await ui.click(".atlas-selection .atlas-open", "Open local map");
    await ui.click(".local-layout .grant-hex", "Grant S13");
    await ui.input(".hex-grant select", characterId);
    await ui.input(".hex-grant input", "River March");
    await ui.click(".hex-grant button", "Review grant");
    await ui.find(".hex-grant", "All 61 subhexes");
    await ui.click(".hex-grant button", "Confirm grant");
    await ui.find(".holding-status", "River March");
    await ui.find(".holding-status", "On hold");
    await ui.absent(".local-layout .grant-hex");
  });
  assert(
    JSON.stringify(await app.call("chat.read", { ...pc, thread })).includes(
      "Yes, at dawn.",
    ),
  );
  const maps = await app.call("world.maps", { sessionToken });
  assert.equal(
    maps.holdings.filter(
      (h) => h.hexId === "damocles/S13" && h.name === "River March",
    ).length,
    1,
  );
  console.log(
    "DM Home chat and reply, Events navigation, local map grant passed.",
  );
} finally {
  await app.close();
}
