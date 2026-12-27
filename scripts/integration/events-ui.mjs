// Run against disposable D1 with the live client build.
import assert from "node:assert/strict";
import { campaign } from "./campaign.mjs";
import { checkWorld } from "./world-client.mjs";
import { prepareTrip } from "./travel-fixture.mjs";
const app = await campaign();
const check = (role, run) =>
  checkWorld(
    app,
    role,
    async (ui) => {
      async function shots(name, selector) {
        for (const w of [320, 390, 1440]) {
          await ui.resize(w);
          await ui.evaluate(async () => {
            await document.fonts.ready;
            await new Promise(requestAnimationFrame);
          });
          assert(
            await ui.evaluate(
              (sel) =>
                [
                  document.querySelector(sel),
                  ...document.querySelectorAll(
                    ".chat-list,.event-detail,.chat-form,.mail-catalog,.mail-reader,.mail-writing",
                  ),
                ].every((el) => el && el.scrollWidth <= el.clientWidth + 1),
              selector,
            ),
            name + " overflow " + w,
          );
          if (w !== 320) await ui.capture(name + "-" + w, selector);
        }
      }
      try {
        await run(ui, shots);
      } catch (error) {
        console.error(
          await ui.evaluate(
            () =>
              document.querySelector("dialog[open]")?.innerText?.slice(-650) ??
              document.body.innerText.slice(0, 360),
          ),
        );
        throw error;
      }
    },
    "events",
  );
try {
  const { dm, sessionToken, characterId } = await prepareTrip(app);
  const subject = "The crossing at Greywater";
  await app.call("mail.send", {
    sessionToken: dm,
    commandId: "greywater",
    subject,
    body: "Rowan,\n\nThe ford has flooded. Look for a blue lantern on the northern shore at dusk. My boatman will wait until the last bell.\n\nMira",
    from: { voice: "dm" },
    to: { playerId: "player", characterId },
  });
  const title = "The lost abbey";
  const enter = async (ui) => {
    await ui.find(".atlas-frame");
    await ui.click(".chat-trigger");
    await ui.find(".events-layout");
  };
  await check("player", async (ui, shots) => {
    await ui.find(".atlas-frame");
    await ui.click(".inbox-trigger");
    await ui.click(".mail-row", subject);
    await ui.find(".mail-body", "ford");
    await ui.find(".mail-actions button", "Mark unread");
    await shots("Letter", ".mail-dialog");
    await ui.click(".mail-writing button", "Letters");
    await ui.input(".mail-filters input", "Greywater");
    await ui.find(".mail-row", subject);
    await shots("Inbox", ".mail-dialog");
    await ui.click(".mail-close");
    await enter(ui);
    await ui.find(".events-page");
    await ui.resize(1440);
    await ui.click(".desktop-nav .nav-link", "Journal");
    await ui.absent(".events-page");
    await ui.click(".desktop-nav .nav-link", "Events");
    await ui.find(".events-page");
    await ui.resize(390);
    await ui.click(".mobile-nav .nav-link", "World");
    await ui.absent(".events-page");
    await ui.resize(1440);
    await enter(ui);
    await ui.click(".event-create:not(:disabled)");
    await ui.input(".event-request select", characterId);
    await ui.input(".event-request input", title);
    await ui.input(
      ".event-request textarea",
      "I follow the old pilgrims’ road to the ruined abbey and look for signs of the missing caravan.",
    );
    await shots("Request", ".chat-window");
    await ui.click(".event-primary");
    await ui.find(".event-proposal", title);
    await shots("Pending", ".chat-window");
  });
  const board = await app.call("adventure.requests", { sessionToken: dm });
  assert.equal(board.requests[0].characterId, characterId);
  await check("dm", async (ui, shots) => {
    await enter(ui);
    await ui.click(".event-create");
    await ui.find(".new-event-chat", "New event");
    await ui.click(".chat-back");
    await ui.click(".event-proposal", title);
    await ui.input(
      ".event-request textarea",
      "The abbey bell sounds once. A cart lies on its side at the gate. The tracks in the mud lead inside.",
    );
    await ui.input(
      ".event-request label:last-of-type textarea",
      "What do you do?",
    );
    await ui.click(".event-primary", "Review opening");
    await ui.find(".event-request article", title);
    await shots("Review", ".chat-window");
    await ui.click(".event-primary", "Open adventure");
    await ui.find(".chat-stream", "abbey bell");
    await ui.find(".reference-toggle", "HP");
    await shots("Referee", ".chat-window");
  });
  assert.equal(
    (await app.call("adventure.requests", { sessionToken: dm })).requests
      .length,
    0,
  );
  await check("player", async (ui, shots) => {
    await enter(ui);
    await ui.click(".chat-row", title);
    await ui.find(".chat-stream", "abbey bell");
    await ui.input(
      ".chat-form textarea",
      "I check the tracks for fresh prints before approaching the gate.",
    );
    await ui.click(".chat-send");
    await ui.find(".chat-stream .chat-mine", "fresh prints");
    await shots("Adventure", ".chat-window");
    await ui.input(".chat-form textarea", "I wait for a sign.");
    await ui.click(".reference-toggle");
    await ui.find(".reference-side .reference-identity");
    assert(
      await ui.evaluate(() => {
        const rect = (sel) =>
          document.querySelector(sel).getBoundingClientRect();
        return (
          rect(".chat-window").width === innerWidth &&
          rect(".chat-list").right <= rect(".chat-stream").left + 1 &&
          rect(".chat-stream").right <= rect(".reference-side").left + 1 &&
          rect(".chat-stream").width > 500
        );
      }),
      "Sheet must leave the conversation visible",
    );
    await ui.capture("Sheet-1440", ".chat-window");
    await ui.resize(390);
    await ui.click(".reference-toggle");
    await ui.find(".reference-drawer .reference-identity");
    await ui.capture("Sheet-390", ".reference-drawer");
    await ui.click(".reference-drawer .reference-close");
    assert.equal(
      await ui.evaluate(
        () => document.querySelector(".chat-form textarea").value,
      ),
      "I wait for a sign.",
    );
    await ui.click(".chat-back");
    await ui.click(".chat-row", title);
    await ui.find(".chat-form textarea");
    assert.equal(
      await ui.evaluate(
        () => document.querySelector(".chat-form textarea").value,
      ),
      "I wait for a sign.",
    );
    await ui.click(".main-area > .mobile-nav .roster-link");
    await ui.absent(".chat-window");
  });
  console.log(
    "PASS reading, search, solo request, opening review, narration and replies at 320, 390 and 1440",
  );
} finally {
  await app.close();
}
