// Exercise the actual browser and disposable D1 campaign, including write paths.
import assert from "node:assert/strict";
import { campaign } from "./campaign.mjs";
import { checkWorld } from "./world-client.mjs";
import { prepareTrip } from "./travel-fixture.mjs";

const app = await campaign();
try {
  const { dm, characterId, sessionToken } = await prepareTrip(app);
  await app.call("gear.change", {
    sessionToken,
    characterId,
    expectedRevision: 0,
    commandId: "weekly",
    change: {
      kind: "add",
      item: {
        catalogId: "e138",
        kind: "Supplies",
        name: "Legacy ration (1 week)",
        quantity: 1,
        weight: 75,
        magic: 0,
        location: "carried",
        bulk: 0,
        notes: "",
      },
    },
  });
  await checkWorld(
    app,
    "player",
    async (ui) => {
      await ui.find(".atlas-frame");
      await ui.click(".sheet-link");
      const page = (name) => ui.click(".sheet-pages button", name);
      const shown = async (selector) =>
        assert(
          await ui.evaluate(
            (sel) => !!document.querySelector(sel)?.getClientRects().length,
            selector,
          ),
          selector + " hidden",
        );
      await ui.find(".print-trigger");
      await shown(".quick-stats");
      await ui.find(".sheet-portrait", "Add portrait");
      await ui.evaluate(async () => {
        const field = document.querySelector(
          'input[aria-label="Portrait image"]',
        );
        const blob = await (
          await fetch("/player-character-manager-icon-192.png")
        ).blob();
        const data = new DataTransfer();
        data.items.add(new File([blob], "crest.png", { type: "image/png" }));
        field.files = data.files;
        field.dispatchEvent(new Event("change", { bubbles: true }));
      });
      await ui.find(".sheet-portrait img");
      for (const w of [1440, 390, 320]) {
        await ui.resize(w);
        await ui.evaluate(
          async () =>
            await document.querySelector(".sheet-portrait img").decode(),
        );
        if (w !== 320) await ui.capture("Portrait-" + w, ".character-record");
      }
      await ui.resize(1440);
      await ui.click(".hp-value");
      await ui.input(".hp-edit input", "7");
      await ui.click('[aria-label="Save HP"]');
      await ui.find(".hp-value", "7 / 8");
      await ui.resize(320);
      await page("Equipment");
      await shown(".gear-summary");
      await ui.click(".gear-items button", "Legacy ration");
      await ui.click(".gear-dialog button", "Unpack into daily uses");
      await ui.find(
        '.gear-items [aria-label="Manage Legacy ration (daily)"]',
        "7 uses",
      );
      await ui.find(".gear-summary", "75 cn");
      await ui.click(".gear-list .gear-add");
      await ui.input('.gear-dialog [name="catalog"]', "e138");
      await ui.click('.gear-dialog button[type="submit"]', "Add to inventory");
      await ui.find(".gear-line", "7 uses");
      await ui.click(".gear-items button", "Rations");
      await ui.click(".gear-dialog button", "Use");
      await ui.click('.gear-dialog button[type="submit"]', "Confirm use");
      await ui.find(".gear-line", "6 uses");
      await ui.find(".gear-summary", "140 cn");
      await ui.click(".print-trigger");
      await ui.find(".sheet-paper", "Legacy ration");
      await ui.click(".print-toolbar button", "Back to sheet");
      await ui.resize(390);
      console.log(
        "PASS manual HP, inventory, remaining ration uses and phone layout",
      );
      await page("Overview");
      await ui.click(".sheet-shortcuts button", "Combat");
      await shown(".sheet-targets");
      await ui.click(".chart-toggle");
      await ui.find("dialog[open] .attack-matrix");
      await ui.click('button[aria-label="Close THAC0 chart"]');
      await ui.click(".conditions-toggle");
      await ui.find(".conditions-panel");
      await page("Training");
      await ui.find(".xp-tools");
      await shown(".xp-tools");
      await ui.resize(768);
      await ui.resize(1440);
      await page("Combat");
      await shown(".conditions-panel");
      await page("Overview");
      await ui.click(".roster-back");
      await shown(".atlas-frame");
      console.log("PASS combat, training, panel retention and World return");
      await ui.click(".sheet-link");
      await ui.click(".sheet-destinations button", "Journal");
      await ui.click(".journal-page .primary-action");
      await ui.input('.journal-modal [name="title"]', "Gate watch");
      await ui.input(".journal-modal textarea", "Two riders");
      await ui.click(".journal-modal .modal-close");
      await ui.nav("World");
      await ui.nav("Journal");
      await ui.click(".journal-page .primary-action", "Resume entry");
      await ui.find(".journal-modal textarea");
      assert.equal(
        await ui.evaluate(
          () => document.querySelector(".journal-modal textarea").value,
        ),
        "Two riders",
      );
      await ui.click('.journal-modal [type="submit"]');
      await ui.find(".journal-entry h2", "Gate watch");
      await ui.find(".journal-page .primary-action", "Add Entry");
      await ui.resize(320);
      await ui.click(".journal-edit-button");
      await ui.input(".journal-modal textarea", "Three riders");
      await ui.send("Input.dispatchKeyEvent", {
        type: "keyDown",
        key: "Escape",
        code: "Escape",
        windowsVirtualKeyCode: 27,
      });
      await ui.find(".journal-edit-button", "Resume edit");
      await ui.click(".journal-edit-button");
      await ui.click('.journal-modal [type="submit"]');
      await ui.find(".journal-entry .journal-note", "Three riders");
      console.log(
        "PASS Journal creation, unsaved new and edit drafts, navigation and Escape",
      );
      await ui.click(".sheet-link");
      await page("Equipment");
      await ui.click(".gear-purse");
      await ui.find(".wallet-actions");
      console.log("PASS selected character Wallet");
    },
    "character-tabs",
  );

  await app.call("world.tabletop", {
    sessionToken: dm,
    characterId,
    commandId: "tabletop",
    placements: [
      {
        characterId,
        ownerId: "player",
        expectedVersion: 1,
        expectedRevision: 0,
        target: { hexId: "damocles/M4" },
        arrived: "2099-03-01",
        available: "2099-03-15",
        note: "Private session note",
      },
    ],
  });
  await checkWorld(
    app,
    "player",
    async (ui) => {
      await ui.find(".atlas-frame");
      await ui.click(".sheet-link");
      await ui.find(".character-record", "Available again on");
      await ui.find(".sheet-portrait img");
      await ui.click(".record-mode");
      await ui.find('input[name="armorClass"]');
      await ui.click(".campaign-date");
      await ui.find(".cal-availability", "2099-03-15");
      await ui.resize(320);
      assert(
        await ui.evaluate(
          () =>
            !document.body.textContent.includes("Private session note") &&
            document.querySelector(".cal-head").getBoundingClientRect().width <=
              innerWidth,
        ),
      );
      console.log(
        "PASS future placement, calendar date, sheet edits and DM note privacy",
      );
    },
    "character-tabs",
  );
} finally {
  await app.close();
}
