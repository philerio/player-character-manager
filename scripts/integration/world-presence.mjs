import assert from "node:assert/strict";
import { build } from "vite";
import { campaign } from "./campaign.mjs";
import { checkWorld } from "./world-client.mjs";

const app = await campaign();
const moves = () =>
  app.db.prepare("SELECT count(*) AS n FROM geo_movements").first("n");
const check = (role, run) => checkWorld(app, role, run);
try {
  await check("dm", async (ui) => {
    await ui.find("#location-character");
    await ui.absent(".world-presence .atlas-result");
    await ui.input("#location-character", "test player");
    await ui.click(".world-presence .atlas-result", "Test player");
    await ui.find(".where-current", "Location not set");
    await ui.locate("M4");
    await ui.input(".where-target select", "cell");
    await ui.input('[aria-label="Subhex"]', "8.8");
    await ui.find(".where-target [role=alert]");
    await ui.absent(".where-target button:enabled");
    await ui.input('[aria-label="Subhex"]', "4.4");
    await ui.click(".where-target button", "Place here");
    assert.equal(await moves(), 0);
    await ui.click(".where-review button", "Confirm placement");
    await ui.find(".where-current", "Hex M4 · Subhex 4.4");
    await ui.find(".where-target", "Already here.");
    await ui.find('.where-pin[data-current-hex="M4"]');
    await ui.capture("dm");
    await ui.click('.desktop-nav [aria-label="DM Home"]');
    await ui.find(".dm-home h1", "DM Home");
    assert.equal(await moves(), 1);
  });
  await check("player", async (ui) => {
    await ui.find('.local-selection[data-selected="4.4"]');
    await ui.click('[aria-label="Back to Damocles"]');
    await ui.find(".where-current", "Subhex 4.4");
    await ui.find(".world-presence details", "Travel unavailable");
    await ui.click(".where-current button");
    await ui.find('.where-pin[data-current-hex="M4"]');
    await ui.locate("AB3");
    await ui.absent(".where-target, #location-character");
    await app.call("sheet.update", {
      sessionToken: await app.login("player"),
      characterId: "player-character",
      section: "basics",
      expectedRevision: 1,
      commandId: "ready",
      changes: {
        strength: 18,
        intelligence: 14,
        wisdom: 12,
        dexterity: 16,
        constitution: 15,
        charisma: 11,
        currentHp: 0,
        maximumHp: 8,
        armorClass: 0,
        race: "Human",
        alignment: "Neutral",
      },
    });
    await ui.click('[aria-label="Refresh location"]');
    await ui.find(".where-target select");
    await ui.click(".walking-pace summary");
    await ui.find(".walking-pace", "minimum");
    await ui.locate("N5");
    await ui.find(".walking-pace", "M4 → N5");
    await ui.find(".walking-pace", "27 mi");
    await ui.find(".walking-pace", "Estimated arrival");
    await ui.resize(320);
    await ui.resize(390);
    await ui.evaluate(async () => {
      document
        .querySelector(".walking-pace")
        .scrollIntoView({ block: "center" });
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      );
    });
    await ui.capture("pace", ".walking-pace");
    await ui.locate("M5");
    await ui.find(".walking-pace", "Open water");
    await ui.absent(".walking-pace [role=alert]");
    await ui.click(".walking-pace summary");
    await ui.click(".where-target button", "Plan route");
    await ui.find(".route-issue", "No connected walking route");
    await ui.absent(".route-overlay");
    await ui.click('[aria-label="Close route preview"]');
    await ui.locate("G4");
    await ui.click(".where-target button", "Plan route");
    await ui.find(".route-options", "Prefer Kingsroad");
    await ui.find(".route-overlay");
    await ui.find(".route-numbers", "189 mi");
    await ui.click(".route-options button", "Prefer Kingsroad");
    await ui.find(".route-numbers", "243 mi");
    await ui.resize(320);
    await ui.resize(390);
    await ui.capture("route-phone", ".walking-route");
    await ui.resize(1366);
    await ui.capture("route", ".walking-route");
    await ui.click(".atlas-locate", "Add stop");
    assert.equal(
      await ui.evaluate(() => document.activeElement.id),
      "route-search",
    );
    await ui.evaluate(() =>
      document.querySelector(".atlas-frame").scrollIntoView({ block: "start" }),
    );
    const [x, y] = await ui.evaluate(() => {
      const line = document.querySelector(".route-overlay polyline");
      const p = line.points.getItem(1).matrixTransform(line.getScreenCTM());
      return [p.x, p.y];
    });
    for (const type of ["mousePressed", "mouseReleased"])
      await ui.send("Input.dispatchMouseEvent", {
        type,
        x,
        y,
        button: "left",
        clickCount: 1,
      });
    await ui.find('[aria-label="Remove stop L3"]');
    await ui.click('[aria-label="Remove stop L3"]');
    await ui.find(".route-numbers", "243 mi");
    await ui.input('[aria-label="Add a route stop"]', "N5");
    await ui.click(".route-via form button", "Stonebridge");
    await ui.find('[aria-label="Remove stop N5"]');
    await ui.input('[aria-label="Action at N5"]', "wait");
    await ui.find(".walk-confirm", "Stop and wait at Stonebridge");
    await ui.input('[aria-label="Action at N5"]', "pass");
    await ui.find(".walk-confirm", "Arrive at Calvrey");
    await ui.find(".route-overlay");
    await ui.click('[aria-label="Remove stop N5"]');
    await ui.find(".route-numbers", "243 mi");
    await ui.click(".atlas-style");
    await ui.find(".route-overlay");
    await ui.click(".atlas-style");
    await ui.click(".route-return");
    await ui.resize(390);
    const dmToken = await app.login("dm");
    for (const cellKey of ["4.4", "5.4", "6.4"]) {
      await app.call("world.report", {
        sessionToken: dmToken,
        characterId: "player-character",
        place: { hexId: "damocles/M4", cellKey },
        commandId: crypto.randomUUID(),
        description: "Grassland",
        date: "2026-12-19",
        source: "Table",
        art: { terrain: "Plain" },
      });
    }
    await ui.locate("M4");
    await ui.click(".atlas-selection .atlas-open", "Open local map");
    await ui.input('[aria-label="Select subhex"]', "6.4");
    await ui.click(".route-trigger", "Plan route");
    await ui.find(".route-numbers", "6 mi");
    await ui.find(".route-overlay");
    await ui.capture("route-local", ".walking-route");
    await ui.click(".route-return");
    await ui.click('[aria-label="Back to Damocles"]');
    await ui.locate("AB3");
    assert.equal(await moves(), 1);
    await ui.input(".where-target select", "site");
    await ui.click(".where-target button", "Plan route");
    await ui.find(".walk-confirm", "Winterfell (AB3)");
    await ui.click(".walk-confirm button", "Start walk");
    await ui.click(".walk-confirm button", "Cancel");
    assert.equal(await moves(), 1);
    await ui.click(".walk-confirm button", "Start walk");
    await ui.click(".walk-confirm button", "Confirm departure");
    await ui.find(".walk-progress", "Pause walk");
    await ui.click(".walk-progress button", "Pause walk");
    await ui.find(".walk-progress", "Walk paused");
    await ui.click(".walk-progress button", "Resume walk");
    await ui.find(".walk-progress", "Pause walk");
    await ui.find(".walk-marker");
    await ui.capture("walking", ".walk-progress");
    await ui.find(".where-current", "In transit to");
    await ui.absent(".where-pin, .where-target");
    await ui.find(".atlas-selection", "locked during travel");
    await ui.absent(".atlas-selection .atlas-open,.local-art");
    await ui.locate("M4");
    await ui.find(".atlas-selection", "locked during travel");
    await ui.absent(".atlas-selection .atlas-open,.local-art");
    await ui.resize(320);
    await ui.resize(390);
    await ui.capture("player");
    assert.equal(await moves(), 2);
  });
  await app.checkRestore(3, {
    outbox: await app.db
      .prepare("SELECT count(*) AS n FROM notification_outbox")
      .first("n"),
    reopen: true,
  });
  await check("player", async (ui) => {
    await ui.find(".where-current", "In transit to");
    await ui.find('.atlas-selection[data-hex-id="damocles/AB3"]');
    await ui.absent(".local-art,.where-pin,.atlas-selection .atlas-open");
    await ui.locate("M4");
    // Advance the real scheduler service in the disposable restored database.
    const { output } = await build({
      configFile: false,
      logLevel: "silent",
      build: { ssr: "worker/walks.ts", write: false, minify: false },
    });
    const { advanceWalks } = await import(
      "data:text/javascript;base64," +
        Buffer.from(output.find((o) => o.isEntry).code).toString("base64")
    );
    const due = await app.db
      .prepare("SELECT arrival_ms FROM geo_walks WHERE state='walking'")
      .first("arrival_ms");
    assert(due > Date.now());
    assert.equal(await advanceWalks(app.db, due, (sides) => sides), 0);
    assert.equal(await advanceWalks(app.db, due, (sides) => sides), 0);
    await ui.click('[aria-label="Refresh location"]');
    await ui.find(".walk-progress", "Walk complete");
    await ui.find(".where-current", "Currently at");
    await ui.click(".where-current button", "Winterfell (AB3)");
    await ui.find('.where-pin[data-current-hex="AB3"]');
    await ui.find(".atlas-selection h2", "Winterfell");
    await ui.find(".where-target", "Already here.");
    await ui.capture("arrival");
    await ui.locate("G4");
    await ui.click(".route-trigger", "Plan route");
    await ui.input('[aria-label="Add a route stop"]', "N5");
    await ui.click(".route-via form button", "Stonebridge");
    await ui.input('[aria-label="Action at N5"]', "wait");
    await ui.find(".walk-confirm", "Stop and wait at Stonebridge");
    await ui.click(".walk-confirm button", "Start walk");
    await ui.click(".walk-confirm button", "Confirm departure");
    await ui.find(".walk-heading", "Stonebridge");
    const pauseAt = await app.db
      .prepare("SELECT arrival_ms FROM geo_walks WHERE state='walking'")
      .first("arrival_ms");
    assert.equal(await advanceWalks(app.db, pauseAt, (sides) => sides), 0);
    await ui.click('[aria-label="Refresh location"]');
    await ui.find(".where-current", "Stonebridge");
    await ui.click(".walk-progress button", "Continue route");
    await ui.find(".walk-confirm", "Arrive at Calvrey");
    await ui.click(".route-return");
    await ui.select("Zelda");
    await ui.ready("Zelda");
    await ui.nav("World");
    await ui.find(".where-current", "Location not set");
    await ui.locate("AB3");
    await ui.absent(".where-pin, .where-target");
    assert.equal(await moves(), 5);
  });
  console.log(
    "PASS 08.3, 09.5 and 09.6 DM placement, incomplete PC, route comparison, tap and search stops, local walking, phone travel, cancellation, restore, settlement, switching PCs",
  );
} finally {
  await app.close();
}
