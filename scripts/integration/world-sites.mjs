import assert from "node:assert/strict";
import { campaign } from "./campaign.mjs";
import { checkWorld } from "./world-client.mjs";

const app = await campaign();
try {
  const hexId = "damocles/F5",
    sessionToken = await app.login("dm"),
    characterId = "player-character";
  const directory = () => app.call("world.sites", { sessionToken, hexId });
  const editor = () => app.call("world.editor", { sessionToken, hexId });
  await app.call("world.move", {
    sessionToken,
    operation: "place",
    characterId,
    expectedVersion: 0,
    commandId: crypto.randomUUID(),
    target: { hexId, cellKey: "4.4" },
  });
  await checkWorld(
    app,
    "dm",
    async (ui) => {
      const dlg = ".place-directory",
        action = (label) => ui.click(dlg + " button", label);
      const fill = (label, value) =>
        ui.input(dlg + ' [aria-label="' + label + '"]', value);
      const home = () => ui.nav("Administration");
      const places = () =>
        ui.click(".decision-tools button", "Settlements & places");
      await home();
      await places();
      await ui.find(".place-list", "Axminster");
      await action("Add settlement");
      await fill("Place name", "Pine Walk");
      await fill("Regional hex", "F5");
      await ui.absent(dlg + ' [aria-label="Place origin"]');
      await action("Save record");
      await ui.find(dlg + ' [role="status"]', "Saved in the DM directory");
      const [village] = (await directory()).sites;
      assert.equal(village.cellKey, undefined);
      assert.equal((await editor()).draft, undefined);
      await action("Close");
      await places();
      await fill("Search places", "Pine Walk");
      await ui.click(".place-list button", "Pine Walk");
      await fill("Place subhex", "4.4");
      await ui.capture("desktop", dlg);
      await ui.resize(390);
      assert.ok(
        await ui.evaluate(() => {
          const el = document.querySelector(".place-directory");
          const button = el
            .querySelector(".place-primary")
            .getBoundingClientRect();
          return (
            el.scrollWidth <= el.clientWidth &&
            button.bottom <= el.getBoundingClientRect().bottom
          );
        }),
        "Place controls fit the phone dialog",
      );
      await ui.capture("phone", dlg);
      await action("Save & place in draft");
      await ui.find(dlg + ' [role="status"]', "Saved to the private map draft");
      const cell = (await editor()).draft.cells["4.4"];
      assert.equal(cell.directoryId, village.id);
      assert.equal(cell.access, "private");
      assert.equal(cell.notes, undefined);
      await action("Close");
      await ui.resize(1366);
      await ui.click('.desktop-nav [aria-label="World"]');
      await ui.locate("F5");
      await ui.click(".atlas-selection .atlas-open", "Open local map");
      await ui.click(".local-sheet button", "Places");
      await ui.find(".place-list", "Pine Walk");
      await action("Add point of interest");
      await fill("Place name", "High Hill");
      await fill("Place type", "Tower");
      await action("Save & place in draft");
      await ui.find(".local-sheet", "High Hill");
      await ui.click(".local-sheet button", "Edit map");
      await ui.find(".cart-panel", "High Hill");
      await ui.click(".cart-panel button", "Edit place");
      await ui.find(dlg, "Edit place");
      await fill("Place name", "Pine Wood");
      await action("Save & place in draft");
      await ui.find(".cart-panel", "Pine Wood");
      await ui.find(".cart-save", "Draft saved");
      const updated = (await editor()).draft.cells["4.4"];
      assert.equal(updated.siteName, "Pine Wood");
      assert.equal(updated.directoryId, village.id);
      assert.equal(updated.sites[0].siteName, "High Hill");
      await ui.click(".cart-panel button", "Unlink symbol");
      await ui.click(".cart-panel button", "Register place");
      await action("Use existing record");
      await action("Place in draft");
      await ui.find(
        "body:not(:has(.place-directory)) .cart-save",
        "Draft saved",
      );
      assert.equal((await directory()).sites.length, 2);
      assert.equal((await editor()).draft.cells["4.4"].directoryId, village.id);
      await ui.click(".cart-panel button", "Unlink symbol");
      await ui.input('.cart-panel input[maxlength="120"]', "Pine Landing");
      await ui.click(".cart-panel button", "Register place");
      await ui.find(dlg, "Register place");
      await action("Save & link symbol");
      await ui.find(
        "body:not(:has(.place-directory)) .cart-save",
        "Draft saved",
      );
      const registered = (await editor()).draft.cells["4.4"];
      assert.equal(registered.sites.length, 1);
      assert.ok(registered.directoryId);
      await ui.click(".cart-head button", "Review");
      await ui.click(".cart-panel button", "Publish F5");
      await ui.find(".local-selection", "Pine Landing");
      await home();
      await places();
      await fill("Search places", "High Hill");
      await ui.find(".place-list", "High Hill");
      await ui.capture("list", dlg);
      await action("Close");
    },
    "world-sites",
  );
  const player = await app.login("player");
  const map = await app.call("world.local", {
    sessionToken: player,
    characterId,
    visit: 1,
    hexId,
  });
  assert.doesNotMatch(
    JSON.stringify(map),
    /Pine Wood|Pine Walk|Pine Landing|High Hill|Private census|directoryId/,
  );
  await checkWorld(app, "player", async (ui) => {
    await ui.locate("F5");
    await ui.click(".regional-explore .atlas-open", "Explore hex");
    await ui.find(".local-selection");
    await ui.absent(".local-sheet .secondary-action");
  });
  await app.checkRestore(3, { outbox: 0, reopen: true });
  assert.equal((await directory()).sites.length, 3);
  const restored = (await editor()).published.cells["4.4"];
  assert.equal(restored.siteName, "Pine Landing");
  assert.ok(restored.directoryId);
  assert.equal(restored.sites[0].siteName, "High Hill");
  console.log(
    "PASS 08.8 DM directory, regional drafts, exact placement, linked symbols, independent discovery, small screen and recovery",
  );
} finally {
  await app.close();
}
