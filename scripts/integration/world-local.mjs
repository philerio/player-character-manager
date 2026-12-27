import assert from "node:assert/strict";
import { campaign } from "./campaign.mjs";
import { checkWorld } from "./world-client.mjs";
const app = await campaign();
const hexId = "damocles/M4",
  characterId = "player-character";
const moves = () =>
  app.db.prepare("SELECT count(*) AS n FROM geo_movements").first("n");
const open = async (ui) => {
  await ui.click(".atlas-selection .atlas-open", "Open local map");
  await ui.find(".local-art");
};
async function explore(ui) {
  await ui.locate("M4");
  await ui.click(".regional-explore .atlas-open", "Explore hex");
  await ui.find(".local-art");
}
async function tapAll(ui, touch) {
  const checked = await ui.evaluate(() => {
    const svg = document.querySelector(".local-art");
    const box = svg.getBoundingClientRect();
    const cells = [...svg.querySelectorAll("[data-cell]")];
    return {
      corner: [box.x + 2, box.y + 2],
      list: cells.map((el) => {
        const p = new DOMPoint().matrixTransform(el.getScreenCTM());
        return [el.dataset.cell, p.x, p.y];
      }),
    };
  });
  assert.equal(checked.list.length, 61);
  const tap = async (x, y) => {
    if (touch) {
      await ui.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x, y }],
      });
      await ui.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
      });
    } else {
      for (const type of ["mousePressed", "mouseReleased"])
        await ui.send("Input.dispatchMouseEvent", {
          type,
          button: "left",
          clickCount: 1,
          x,
          y,
        });
    }
  };
  for (const [key, x, y] of checked.list) {
    await tap(x, y);
    await ui.find('.local-selection[data-selected="' + key + '"]');
  }
  await tap(...checked.corner);
  assert.equal(
    await ui.evaluate(
      () => document.querySelector(".local-selection").dataset.selected,
    ),
    "6.8",
  );
}
try {
  const sessionToken = await app.login("dm");
  const dm = (action, input) =>
    app.call("world." + action, { sessionToken, ...input });
  const place = async (id, expectedVersion, cellKey, parent = hexId) =>
    dm("move", {
      operation: "place",
      commandId: crypto.randomUUID(),
      expectedVersion,
      characterId: id,
      target: { hexId: parent, cellKey },
    });
  await checkWorld(
    app,
    "dm",
    async (ui) => {
      await ui.locate("M4");
      await open(ui);
      await ui.click(".local-example");
      await ui.find(".local-selection", "Ignis Keep");
      await ui.capture("example");
      await tapAll(ui, false);
      await ui.resize(390);
      await ui.evaluate(() => window.scrollTo(0, 0));
      await ui.capture("mobile");
      await tapAll(ui, true);
      const mid = await ui.evaluate(() => {
        const rect = document
          .querySelector(".atlas-surface")
          .getBoundingClientRect();
        return [rect.x + rect.width / 2, rect.y + rect.height / 2];
      });
      for (const [type, gap] of [
        ["touchStart", 35],
        ["touchMove", 70],
        ["touchEnd", 0],
      ]) {
        await ui.send("Input.dispatchTouchEvent", {
          type,
          touchPoints: gap
            ? [-1, 1].map((n, i) => ({ id: i, x: mid[0] + n * gap, y: mid[1] }))
            : [],
        });
      }
      await ui.find(".atlas-controls output", "200%");
      await ui.find('.local-selection[data-selected="6.8"]');
      await ui.evaluate(() => document.querySelector(".atlas-surface").focus());
      await ui.send("Input.dispatchKeyEvent", {
        type: "keyDown",
        key: "Home",
        code: "Home",
      });
      await ui.find(".atlas-controls output", "100%");
      for (const w of [320, 768, 1050, 1366]) await ui.resize(w);
      await ui.click(".local-example");
      await ui.click(".atlas-locate");
      await ui.submit(".local-sheet form", { "local-search": "4.4" });
      await ui.find('.local-selection[data-selected="4.4"]');
      await ui.click(".sight-add", "Add local detail");
      await ui.input('.sight-form [name="terrain"]', "Forest");
      await ui.input('.sight-form [name="landmark"]', "Keep");
      await ui.input('.sight-form [name="description"]', "Eastern gate");
      await ui.input('.sight-form [name="activity"]', "Lowering drawbridge");
      await ui.click('[name="observable"]');
      await ui.click(".sight-actions button", "Save detail");
      await ui.find(".local-selection", "Keep · Forest");
      await ui.click('[aria-label="Zoom in"]');
      const zoom = await ui.evaluate(
        () => document.querySelector(".atlas-controls output").textContent,
      );
      await ui.click(".local-toolbar button", "Back");
      await ui.find('.atlas-selection[data-hex-id="damocles/M4"]');
      await open(ui);
      await ui.find(".atlas-controls output", zoom);
      await ui.find('.local-selection[data-selected="4.4"]');
      assert.equal(await moves(), 0);
    },
    "local-viewer",
  );
  await dm("fact", {
    place: { hexId, cellKey: "4.1" },
    terrain: "Pond",
    description: "Reed beds",
    activity: "Fishing",
    observable: true,
    expectedVersion: 0,
  });
  await dm("fact", {
    place: { hexId, cellKey: "5.1" },
    landmark: "Dungeon",
    description: "Private entrance",
    activity: "Ghost",
    observable: false,
    expectedVersion: 0,
  });
  // A standalone sighting no longer finalizes a local map for players.
  const { base, version, published } = await dm("editor", { hexId });
  await dm("editor.change", {
    hexId,
    base,
    operation: "save",
    expectedVersion: version,
    draft: published,
  });
  await dm("editor.change", {
    hexId,
    base,
    operation: "publish",
    expectedVersion: version + 1,
  });
  await place(characterId, 0, "4.4");
  await checkWorld(
    app,
    "player",
    async (ui) => {
      await explore(ui);
      await ui.find(".local-selection", "Lowering drawbridge");
      await ui.send("Network.enable");
      const connect = (offline) =>
        ui.send("Network.emulateNetworkConditions", {
          offline,
          latency: 0,
          downloadThroughput: -1,
          uploadThroughput: -1,
        });
      await connect(true);
      await ui.find(
        "[role=alert]",
        "Offline. Reconnect to check this location.",
      );
      await ui.absent(
        ".local-sheet,.local-art,.sight-current,.atlas-selection .atlas-open",
      );
      await connect(false);
      await explore(ui);
      await ui.find(".local-selection", "Lowering drawbridge");
      await ui.capture("player");
      await ui.absent(".sight-dm, .local-example");
      assert.doesNotMatch(
        await ui.evaluate(
          () => document.querySelector(".world-atlas").innerText,
        ),
        /Private entrance|Ghost|Reed beds|Fishing/,
      );
      await ui.click(".local-toolbar button", "Layers");
      await ui.click('[name="coordinates"]');
      await ui.absent(".local-coordinate");
      await ui.click(".atlas-locate");
      await ui.submit(".local-sheet form", { "local-search": "4.1" });
      await ui.find(".local-selection", "Unknown");
      await ui.absent(".local-live");
      await ui.click('[aria-label="Back to Damocles"]');
      await explore(ui);
      await ui.find('.local-selection[data-selected="4.1"]');
      await ui.absent(".local-coordinate");
      const id = "second";
      await place(id, 0, "4.1");
      await ui.nav("Characters");
      await ui.click('.roster-open[aria-label="Select Character · Zelda"]');
      await explore(ui);
      await ui.find(
        '.local-selection[data-selected="4.1"] .local-here',
        "Zelda",
      );
      await ui.find(".local-coordinate");
      await ui.find(".local-selection", "Fishing");
      assert.doesNotMatch(
        await ui.evaluate(
          () => document.querySelector(".world-atlas").innerText,
        ),
        /Eastern gate|Lowering drawbridge|Ghost/,
      );
      await place(id, 1, "4.4", "damocles/F5");
      await ui.click('[aria-label="Refresh local map"]');
      await ui.find(".region-screen .atlas-art");
      await ui.locate("M4");
      await ui.absent(".local-layout,.regional-explore .atlas-open");
      await ui.absent(".local-live,.dm-site,.regional-reports");
      const remembered = await app.call("world.knowledge", {
        sessionToken: await app.login("player"),
        characterId: id,
        hexId,
      });
      assert.match(JSON.stringify(remembered.accounts), /Reed beds/);
      assert.equal(await moves(), 3);
    },
    "local-viewer",
  );
  console.log(
    "PASS 08.5 DM and player, all 61 cells with mouse and touch, corners, symbols, view restoration, changing PCs and revoked access",
  );
} finally {
  await app.close();
}
