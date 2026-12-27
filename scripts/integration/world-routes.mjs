import assert from "node:assert/strict";
import { campaign } from "./campaign.mjs";
import { checkWorld } from "./world-client.mjs";
const app = await campaign();
try {
  const sessionToken = await app.login("dm"),
    hexId = "damocles/F5",
    characterId = "player-character";
  const player = await app.login("player");
  await app.call("world.move", {
    sessionToken,
    characterId,
    operation: "place",
    commandId: crypto.randomUUID(),
    expectedVersion: 0,
    target: { hexId, cellKey: "4.0" },
  });
  const local = () =>
    app.call("world.local", {
      sessionToken: player,
      characterId,
      hexId,
      visit: 1,
    });
  const editor = (id = hexId) =>
    app.call("world.editor", { sessionToken, hexId: id });
  await checkWorld(
    app,
    "dm",
    async (ui) => {
      const dialog = ".route-editor",
        button = (text) => ui.click(dialog + " button", text);
      const fill = (label, value) =>
        ui.input(dialog + ' [aria-label="' + label + '"]', value);
      try {
        await ui.nav("Administration");
        await ui.click(".decision-tools button", "Routes & crossings");
        await ui.input(".route-editor input[list]", "F5");
        await button("Open routes");
        await fill("Route subhex", "4.0");
        await button("Add route");
        await ui.input(dialog + ' [maxlength="80"]', "Private road");
        await ui.input(dialog + " .route-card select", "Paved");
        await ui.click(dialog + " .route-card label", "DM only");
        await fill("Adjacent subhex", "5.0");
        await button("Add segment");
        await ui.click(dialog + " label", "Stop road here");
        await ui.click(dialog + " label", "N exit");
        await fill("N neighboring hex", "damocles/F4");
        await fill("N destination subhex", "4.8");
        await ui.find(dialog, "Pending a matching exit");
        await ui.evaluate(() =>
          document
            .querySelector('[aria-label="N destination subhex"]')
            .scrollIntoView({ block: "center" }),
        );
        await ui.capture("exit", dialog);
        await fill("Route type", "River");
        await button("Add route");
        await ui.input(dialog + ' [maxlength="80"]', "Amber Run");
        await ui.input(dialog + " .route-card select", "true");
        await fill("Adjacent subhex", "5.0");
        await button("Add segment");
        await ui.click(dialog + " label", "Stop river here");
        await ui.find(dialog, "No confirmed crossing");
        await fill("River crossing", "Bridge");
        await ui.resize(390);
        await ui.evaluate(() =>
          document
            .querySelector('[aria-label="River crossing"]')
            .scrollIntoView({ block: "center" }),
        );
        await ui.capture("phone", dialog);
        const layout = await ui.evaluate(() => {
          const d = document.querySelector(".route-scroll");
          return {
            width: d.clientWidth,
            content: d.scrollWidth,
            crossing: d
              .querySelector('[aria-label="River crossing"]')
              .getBoundingClientRect().bottom,
            footer: document
              .querySelector(".route-editor footer")
              .getBoundingClientRect().top,
          };
        });
        assert(
          layout.content <= layout.width + 1 &&
            layout.crossing <= layout.footer,
          JSON.stringify(layout),
        );
        await button("Save route draft");
        await ui.find(dialog, "Draft saved.");
        const draft = (await editor()).draft;
        assert.deepEqual(draft.network.stops, [{ at: "4.0", kind: "River" }]);
        assert.equal(draft.network.routes[0].secret, true);
        assert.equal(draft.network.routes[0].quality, "Paved");
        assert.equal(draft.network.routes[1].navigable, true);
        assert.equal(draft.network.crossings[0].kind, "Bridge");
        assert.doesNotMatch(
          JSON.stringify(await local()),
          /Bridge|Amber|Private road|exit/,
        );
        await button("Close");
        await ui.resize(1366);
        await ui.click('.desktop-nav [aria-label="World"]');
        await ui.locate("F5");
        await ui.click(".atlas-selection .atlas-open", "Open local map");
        await ui.click(".local-sheet button", "Edit map");
        await ui.find('[data-crossing="Bridge"]');
        await ui.find('[data-exit="N"]');
        await ui.absent('[data-drawing="4.0"] [data-continuation]');
        await ui.find('[data-drawing="5.0"] [data-continuation="River"]');
        await ui.click(".cart-head button", "Review");
        await ui.click(".cart-panel button", "Publish F5");
        await ui.input('[aria-label="Select subhex"]', "4.0");
        await ui.find(".local-selection", "Amber Run");
        await ui.click(".world-knowledge button", "Reveal discovery");
        await ui.input(".discovery-form input[type=search]", "Test player");
        await ui.click(".discovery-pcs input");
        await ui.click(".discovery-form label", "Scouted at the table");
        await ui.find(".discovery-form", "Also reveal destination F4");
        await ui.click(".discovery-form button", "Reveal to 1");
        await ui.find(".local-sheet", "Discovery recorded");
        const remembered = (await local()).remembered[0];
        assert.deepEqual(remembered.stops, ["River"]);
        assert.equal(remembered.drawing, 64);
        assert.equal(remembered.crossing, "Bridge");
        assert.match(remembered.description, /Amber Run/);
        assert.match(remembered.description, /exit N/);
        assert.doesNotMatch(
          JSON.stringify(remembered),
          /F4|4\.8|Private road|Paved/,
        );
        await ui.click(".world-knowledge button", "Reveal discovery");
        await ui.input(".discovery-form input[type=search]", "Test player");
        await ui.click(".discovery-pcs input");
        await ui.click(".discovery-form label", "Road exit N");
        await ui.click(".discovery-form label", "Also reveal destination F4");
        await ui.click(".discovery-form button", "Reveal to 1");
        await ui.find(
          "body:not(:has(.discovery-form)) .local-sheet",
          "Discovery recorded",
        );
        const map = await local();
        assert.ok(map.remembered.some((r) => r.description.includes("F4")));
        assert.doesNotMatch(JSON.stringify(map), /4\.8|Private road/);
        await ui.nav("Administration");
        await ui.click(".decision-tools button", "Routes & crossings");
        await ui.input(".route-editor input[list]", "F4");
        await button("Open routes");
        await button("Incoming road from F5");
        await button("Match return to F5");
        await ui.find(dialog, "Return matched.");
        await button("Save route draft");
        await ui.find(dialog, "Draft saved.");
        await button("Close");
        const neighbor = await editor("damocles/F4");
        assert.equal(neighbor.incoming[0].connected, false);
        await app.call("world.editor.change", {
          hexId: "damocles/F4",
          sessionToken,
          operation: "publish",
          expectedVersion: neighbor.version,
          base: neighbor.base,
        });
        assert.equal((await editor()).incoming[0].connected, true);
        assert.doesNotMatch(JSON.stringify(await local()), /4\.8|Private road/);
      } catch (e) {
        console.error(
          await ui.evaluate(
            () => document.querySelector(".route-editor")?.innerText,
          ),
        );
        throw e;
      }
    },
    "world-routes",
  );
  await checkWorld(
    app,
    "player",
    async (ui) => {
      await ui.locate("F5");
      await ui.click(".atlas-selection .atlas-open", "Open local map");
      await ui.find('[data-crossing="Bridge"]');
      await ui.find('[data-exit="N"]');
      await ui.find(".local-selection", "Amber Run");
      await ui.absent('[data-drawing="4.0"] [data-continuation]');
      await ui.absent(".route-editor");
      await ui.capture("report", ".local-selection");
    },
    "world-routes",
  );
  await app.checkRestore(3, { outbox: 0, reopen: true });
  assert.equal((await editor("damocles/F4")).incoming[0].connected, true);
  assert.ok((await local()).remembered.some((r) => r.crossing === "Bridge"));
  console.log(
    "PASS 08.9 route editor, crossing, directional scouting, optional destination, player layers, phone and recovery",
  );
} finally {
  await app.close();
}
