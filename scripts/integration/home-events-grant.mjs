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
    await ui.find("dialog.chat-window:modal .new-event-chat");
    await ui.absent(".ruling-editor");
    await ui.input(".new-event-chat select", characterId);
    await ui.input(".new-event-chat input", "The royal charter");
    await ui.input(".new-event-chat textarea", "I have news of your petition.");
    await ui.capture("new-event", ".new-event-chat");
    await ui.click(".new-event-chat button", "Start chat");
    await ui.find(".chat-stream", "I have news of your petition.");
    await ui.find(".chat-intro h2", "The royal charter");
    await ui.click(".deed-box summary", "Grant property");
    await ui.click(".deed-box button", "Grant business");
    for (const [field, value] of Object.entries({
      name: "Wool Farm",
      code: "S13",
      place: "Whitekirk",
      monthly: "45",
    })) {
      await ui.input(".deed-box input[name=" + field + "]", value);
    }
    await ui.click(".deed-box button", "Review grant");
    await ui.find(".deed-box", "45 gp");
    await ui.click(".deed-box button", "Confirm grant");
    await ui.find(".chat-stream", "Business granted · Wool Farm");
    await ui.click(".deed-box summary", "Grant property");
    await ui.click(".deed-box button", "Grant land");
    await ui.input(".deed-box select", "J2");
    await ui.input(".deed-box input", "The Elm March");
    await ui.click(".deed-box button", "Review grant");
    await ui.click(".deed-box button", "Confirm grant");
    await ui.find(".chat-stream", "Land granted · The Elm March");
    await close();
    await ui.click(".dm-feed .dm-link", "The royal charter");
    await ui.find(".chat-stream", "The Elm March");
    await close();
    await ui.click(".dm-feed .dm-text", "View all");
    await ui.find("dialog.chat-window:modal .chat-row", "Circle keeper");
    await close();
    await ui.nav("Events");
    await ui.find(".events-page[open] .chat-row", "Circle keeper");
    await ui.nav("World");
    const grant = ".atlas-head .grant-hex";
    await ui.click(grant, "Grant land");
    await ui.input(".hex-grant [name=hex]", "damocles/S13");
    await ui.find(".hex-grant h2", "Grant land · S13");
    await ui.click(".hex-grant button", "Cancel");
    await ui.locate("S13");
    await ui.find(".atlas-selection .grant-hex", "Grant S13");
    await ui.click(".atlas-selection .atlas-open", "Open local map");
    await ui.find(".local-layout .grant-hex", "Grant S13");
    for (const width of [390, 1366]) {
      await ui.resize(width);
      await ui.capture("grant-land-" + width, ".atlas-head");
    }
    await ui.click(".local-layout .grant-hex", "Grant S13");
    await ui.find(".hex-grant h2", "Grant land · S13");
    await ui.click(".hex-grant button", "Cancel");
    await ui.click(grant, "Grant land");
    await ui.find(".hex-grant h2", "Grant land · S13");
    await ui.input(".hex-grant [name=recipient]", characterId);
    await ui.input(".hex-grant input", "River March");
    await ui.click(".hex-grant button", "Review grant");
    await ui.find(".hex-grant", "All 61 subhexes");
    await ui.click(".hex-grant button", "Confirm grant");
    await ui.find(".holding-register", "River March");
    await ui.find(".record-status button", "Activate holding");
    for (const width of [390, 1366]) {
      await ui.resize(width);
      await ui.capture("dm-holding-" + width, ".holding-register");
      assert.ok(
        await ui.evaluate(() => {
          const dialog = document.querySelector(".holding-register");
          return (
            dialog.scrollWidth <= dialog.clientWidth &&
            !dialog.querySelector(".record-section[open]")
          );
        }),
      );
    }
    await ui.click(".record-section > summary", "Food and trade");
    await ui.find(".harvest-panel", "Food");
    await ui.click(".record-section > summary", "Food and trade");
    await ui.click('[aria-label="Close holding record"]');
    await ui.find(".holding-status", "River March");
    await ui.find(".holding-status", "On hold");
    await ui.absent(".local-layout .grant-hex");
    await ui.click(grant, "Grant land");
    await ui.find(".hex-grant", "already has a holding");
    await ui.absent(".hex-grant .primary-action");
  });
  assert(
    JSON.stringify(await app.call("chat.read", { ...pc, thread })).includes(
      "Yes, at dawn.",
    ),
  );
  const events = await app.call("chat.list", {
    sessionToken: pc.sessionToken,
    view: "active",
  });
  const charter = events.items.find((e) => e.place === "The royal charter");
  assert(charter?.unread && charter.characterId === characterId);
  await checkWorld(app, "player", async (ui) => {
    await ui.nav("Events");
    await ui.click(".chat-row", "The royal charter");
    await ui.find(".chat-stream", "45 gp monthly");
    await ui.find(".chat-stream", "The Elm March");
    await ui.absent(".deed-box");
    await ui.input(".chat-form textarea", "I accept.");
    await ui.click('.chat-form button[type="submit"]');
    await ui.find(".chat-stream", "I accept.");
    await ui.nav("World");
    await ui.absent(".atlas-head .grant-hex");
  });
  const conversation = await app.call("chat.read", {
    sessionToken,
    thread: charter.thread,
    characterId,
  });
  assert.equal(conversation.lines.at(-1).body, "I accept.");
  const maps = await app.call("world.maps", { sessionToken });
  assert(
    maps.holdings.some(
      (h) => h.name === "The Elm March" && h.hexId === "damocles/J2",
    ),
  );
  const accounts = await app.call("business.list", pc);
  assert(
    accounts.businesses.some(
      (b) => b.name === "Wool Farm" && b.monthly === 9000,
    ),
  );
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
