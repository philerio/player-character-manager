import assert from "node:assert/strict";
import { campaign } from "./campaign.mjs";
import { checkWorld, tap } from "./world-client.mjs";

// Cold player entry after restoring a map built with an interrupted DM session.
// The disposable server handles every write, even the one whose reply is lost.
const app = await campaign();
const hexId = "damocles/F5",
  characterId = "player-character";
const check = (role, run) => checkWorld(app, role, run, "world-integration");
const home = '.desktop-nav [aria-label="DM Home"]';
const back = '[aria-label="Back to Damocles"]';
const fit = '[aria-label="Recenter map"]';
const region = ".atlas-art canvas[data-ready]";
const globe = '.atlas-art img[alt*="Eordeweard"]';
const at = async (ui) =>
  ui.evaluate(async () => {
    const el = document.querySelector(".atlas-surface");
    el.scrollIntoView({ block: "center" });
    await new Promise(requestAnimationFrame);
    const r = el.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
const count = (table) =>
  app.db.prepare("SELECT count(*) n FROM " + table).first("n");

try {
  const sessionToken = await app.login("dm");
  const read = () => app.call("world.editor", { sessionToken, hexId });
  const change = (w, operation, draft) =>
    app.call("world.editor.change", {
      sessionToken,
      hexId,
      operation,
      base: w.base,
      expectedVersion: w.version,
      draft,
    });
  await check("dm", async (ui) => {
    await ui.locate("F5");
    await ui.click(".atlas-selection .atlas-open", "Open local map");
    await ui.click(".local-sheet button", "Edit map");
    await ui.find(".brush-grid");
    const network = (offline) =>
      ui.send("Network.emulateNetworkConditions", {
        offline,
        latency: 80,
        downloadThroughput: 625000,
        uploadThroughput: 625000,
      });
    await network(true);
    await ui.click(".brush-grid button", "Forest");
    await ui.click(".cart-fill");
    await ui.find(".cart-message", "Offline");
    for (const exit of [back, home, '.desktop-nav [aria-label="Characters"]']) {
      await ui.click(exit);
      await ui.find(".cart-message", "Offline");
      await ui.find(".brush-grid");
    }
    const warning = await ui.evaluate(() => {
      let question = "";
      const confirm = window.confirm;
      try {
        window.confirm = (text) => {
          question = text;
          return false;
        };
        document.querySelector(".sign-out-button").click();
      } finally {
        window.confirm = confirm;
      }
      return question;
    });
    assert.match(warning, /unsaved changes/);
    await ui.find(".brush-grid");
    assert.equal((await read()).draft, undefined);
    await network(false);
    await ui.click(".cart-message button", "Retry save");
    await ui.find(".cart-save", "Draft saved");
    const saved = await read();
    assert.equal(saved.version, 1);
    assert.equal(
      Object.values(saved.draft.cells).filter((c) => c.terrain === "Forest")
        .length,
      61,
    );
    console.log(
      "PASS offline breadcrumb and top navigation retained all 61 cells through retry",
    );

    let lost = 0,
      verified = 0;
    app.intercept((event) => {
      if (
        event.action === "world.editor.change" &&
        event.status === 200 &&
        ++lost === 1
      )
        return new Response("Lost reply", { status: 502 });
      if (lost && event.action === "world.editor") verified++;
    });
    await ui.click(".brush-grid button", "Plain");
    await tap(ui, "4.4");
    await ui.click(home);
    await ui.find(".dm-home h1", "DM Home");
    app.intercept(undefined);
    assert.equal(lost, 1);
    assert.equal(verified, 1);
    const second = await read();
    assert.equal(second.version, 2);
    assert.equal(second.draft.cells["4.4"].terrain, "Plain");
    console.log(
      "PASS interrupted acknowledgement recovered once before navigation",
    );

    await ui.click('.desktop-nav [aria-label="World"]');
    await ui.click(".atlas-quick button", "F5");
    await ui.find(".brush-grid");
    const draft = structuredClone(second.draft);
    Object.assign(draft.cells["3.4"], {
      landmark: "Keep",
      siteName: "Willow Keep",
      ruled: true,
      observable: true,
      notes: "Private cellar",
    });
    await change(second, "save", draft);
    await ui.click(".brush-grid button", "Hills");
    await tap(ui, "3.4");
    await ui.click(back);
    await ui.find(".cart-message", "changed");
    await ui.find(".brush-grid");
    const current = await read();
    assert.equal(current.version, 3);
    assert.deepEqual(current.draft, draft);
    console.log(
      "PASS competing edit blocked exit and preserved the other editor's version",
    );
  });
  const before = await read();
  await app.checkRestore(3, {
    outbox: await count("notification_outbox"),
    reopen: true,
  });
  const reopened = await read();
  assert.deepEqual(reopened.draft, before.draft);
  assert.equal(reopened.version, 3);
  await change(reopened, "publish");
  await app.call("world.move", {
    sessionToken,
    operation: "place",
    expectedVersion: 0,
    characterId,
    commandId: crypto.randomUUID(),
    target: { hexId, cellKey: "3.4" },
  });
  const movements = await count("geo_movements");
  const first = app.responses.length;
  const payloads = [];
  app.intercept((event, data) => {
    if (event.action.startsWith("world.")) payloads.push(data);
  });
  await check("player", async (ui) => {
    await ui.find('[data-current-hex="F5"]');
    await ui.click(".regional-explore .atlas-open", "Open local map");
    await ui.find('.local-selection[data-selected="3.4"] .local-here');
    await ui.find(".local-selection", "Willow Keep");
    // LocalViewer selects the PC at 3.4 but initially fits the whole local map.
    await ui.find(".atlas-controls output", "100%");
    const metrics = await ui.evaluate(async (start) => {
      const cells = document.querySelectorAll("[data-cell]");
      const assets = [
        ...new Set(
          Array.from(document.querySelectorAll(".local-art image"), (el) =>
            el.getAttribute("href"),
          ),
        ),
      ];
      await Promise.all(
        assets.map((url) => {
          const img = new Image();
          img.src = url;
          return img.decode();
        }),
      );
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
      const r = document
        .querySelector(".atlas-surface")
        .getBoundingClientRect();
      const pt = new DOMPoint().matrixTransform(
        document.querySelector('[data-cell="4.4"]').getScreenCTM(),
      );
      return {
        ms: Math.round(performance.now() - start),
        cells: cells.length,
        allVisible: [...cells].every((cell) => {
          const { x, y } = new DOMPoint().matrixTransform(cell.getScreenCTM());
          return x > r.left && x < r.right && y > r.top && y < r.bottom;
        }),
        art: assets.length,
        dx: Math.round(pt.x - r.left - r.width / 2),
        dy: Math.round(pt.y - r.top - r.height / 2),
        deferred: performance
          .getEntriesByType("resource")
          .filter((e) =>
            /\/(MapEditor-|xlsx-|eordeweard[.-]|damocles[.-]|service-banners|Provisioner-|Settlement-)/.test(
              e.name,
            ),
          )
          .map((e) => e.name),
      };
    }, ui.worldStarted);
    const requests = app.responses
      .slice(first)
      .filter((e) => e.action.startsWith("world."));
    console.log(
      "Cold phone entry through decoded tiles and two frames",
      metrics,
      requests,
    );
    assert.equal(metrics.cells, 61);
    assert(metrics.allVisible);
    assert(metrics.art > 0);
    assert(Math.abs(metrics.dx) < 3 && Math.abs(metrics.dy) < 3);
    assert.deepEqual(metrics.deferred, []);
    assert(metrics.ms < 4000, "Cold phone entry exceeded four seconds");
    assert.equal(
      requests.filter((e) => e.action === "world.location").length,
      1,
    );
    // One checked arrival on the regional panel and a new visit check when opening the tiles.
    assert.equal(requests.filter((e) => e.action === "world.local").length, 2);
    await ui.resize(320);
    await ui.resize(390);
    await ui.capture("player-start", ".local-map");
    await ui.click(fit);
    await ui.find(".atlas-controls output", "100%");
    const { x, y } = await at(ui);
    const touch = (type, gap) =>
      ui.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: gap
          ? [-gap, gap].map((dx, id) => ({ x: x + dx, y, id }))
          : [],
      });
    await touch("touchStart", 80);
    await touch("touchMove", 40);
    await touch("touchEnd");
    await ui.find(region);
    await ui.find('[data-current-hex="F5"]');
    await ui.resize(1366);
    await ui.capture("regional", ".atlas-surface");
    await ui.click(fit);
    await ui.find(".atlas-controls output", "100%");
    await ui.send("Input.dispatchMouseEvent", {
      type: "mouseWheel",
      ...(await at(ui)),
      deltaX: 0,
      deltaY: 120,
    });
    await ui.find(globe);
    for (const mode of ["key", "button"]) {
      await ui.click(".atlas-selection button", "Open Damocles");
      await ui.find(region);
      if (mode === "key")
        await ui.evaluate(() => {
          const el = document.querySelector(".atlas-surface");
          el.focus();
          el.dispatchEvent(
            new KeyboardEvent("keydown", { key: "-", bubbles: true }),
          );
        });
      else await ui.click('[aria-label="Zoom out"]');
      await ui.find(globe);
    }
    await ui.locate("AB3");
    await ui.absent(".local-map");
    assert.doesNotMatch(JSON.stringify(payloads), /Private cellar/);
    assert.equal(await count("geo_movements"), movements);
    console.log(
      "PASS restored player sight, pinch, wheel, keyboard and button through all scales without travel",
    );
    // A suspended page can return after a DM moved the character.
    await ui.locate("F5");
    await ui.click(".regional-explore .atlas-open", "Open local map");
    await ui.find(".local-selection", "Willow Keep");
    const transition = (type) =>
      ui.evaluate((type) => {
        window.dispatchEvent(
          new PageTransitionEvent(type, { persisted: true }),
        );
      }, type);
    await transition("pagehide");
    await ui.absent(".local-art,.sight-current,.local-live");
    await app.call("world.move", {
      sessionToken,
      operation: "place",
      expectedVersion: 1,
      characterId,
      commandId: crypto.randomUUID(),
      target: { hexId: "damocles/AB3" },
    });
    const resume = app.responses.length;
    await transition("pageshow");
    await ui.find('[data-current-hex="AB3"]');
    await ui.absent(
      ".local-art,.sight-current,.local-live,.atlas-selection .atlas-open",
    );
    assert.equal(
      app.responses.slice(resume).filter((r) => r.action === "world.local")
        .length,
      0,
    );
    console.log(
      "PASS simulated page suspension and resume after DM relocation",
    );
  });
} finally {
  await app.close();
}
