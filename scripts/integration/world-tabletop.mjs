// The campaign, browser profiles and restore target are all disposable.
import assert from "node:assert/strict";
import { campaign } from "./campaign.mjs";
import { client } from "./client.mjs";
import { checkWorld } from "./world-client.mjs";

const app = await campaign();
try {
  await checkWorld(
    app,
    "dm",
    async (ui) => {
      await ui.locate("M4");
      await ui.click(".world-presence button", "Record tabletop session");
      await ui.input(".session-find input", "Test player");
      await ui.click(".session-find button", "Test player");
      await ui.find(".session-pc", "Test player");
      await ui.input(".session-dates input", "2099-03-15");
      await ui.input(".session-dates label:last-child input", "2099-03-14");
      await ui.find(".session-pc [role=alert]", "on or after");
      await ui.absent(".tabletop-session footer .primary-action:enabled");
      await ui.input(".session-dates label:last-child input", "2099-03-19");
      await ui.input(".session-pc textarea", "Private trainer note");
      await ui.find(".session-lock", "Ahead");
      await ui.capture("edit", ".tabletop-session");
      await ui.resize(320);
      await ui.resize(390);
      await ui.capture("phone", ".tabletop-session");
      await ui.click(".tabletop-session footer button", "Review placements");
      await ui.find(".session-note", "Private trainer note");
      await ui.click(".tabletop-session footer button", "Confirm placements");
      await ui.find(".where-session", "2099-03-19");
      await ui.find(".where-session details", "Private trainer note");
      await ui.find(".where-current", "M4");
    },
    "tabletop",
  );
  await app.checkRestore(3, {
    outbox: await app.db
      .prepare("SELECT count(*) AS n FROM notification_outbox")
      .first("n"),
    reopen: true,
  });
  const ui = await client(app.origin, "player");
  try {
    await ui.send("Emulation.setDeviceMetricsOverride", {
      width: 390,
      height: 844,
      mobile: true,
      deviceScaleFactor: 1,
    });
    await ui.signIn();
    const pc = '.roster-entry[aria-label="Test player"]';
    await ui.find(pc, "Ahead of campaign time");
    await ui.click(pc + " .roster-open");
    await ui.click(".sheet-link");
    await ui.click(".record-mode", "Edit Sheet");
    await ui.find(".character-record input[name=maximumHp]");
    await ui.evaluate(() => {
      const field = document.querySelector(
        ".character-record input[name=maximumHp]",
      );
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      ).set.call(field, "14");
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await ui.click(".record-mode", "Done");
    await ui.find(".record-mode", "Edit Sheet");
    assert.equal(
      await app.db
        .prepare(
          "SELECT json_extract(fields,'$.maximumHp') AS hp FROM character_sheets WHERE character_id='player-character' ORDER BY revision DESC LIMIT 1",
        )
        .first("hp"),
      14,
    );
    await ui.signIn();
    await ui.click('.roster-open[aria-label="Select Character · Test player"]');
    await ui.find(".time-lock-notice", "2099-03-19");
    await ui.nav("Wallet");
    await ui.find(".wallet-actions", "Add funds");
    assert(
      await ui.evaluate(
        () => document.querySelector(".wallet-actions button").disabled,
      ),
    );
    await ui.nav("World");
    await ui.find(".where-session", "2099-03-15");
    await ui.find(".where-current", "M4");
    assert(
      await ui.evaluate(
        () =>
          !document.querySelector(".where-target") &&
          !document.body.textContent.includes("Private trainer note"),
      ),
    );
    await ui.select("Zelda");
    await ui.ready("Zelda");
    assert(
      await ui.evaluate(() => !document.querySelector(".time-lock-notice")),
    );
  } finally {
    await ui.close();
  }
  console.log(
    "PASS 09.3 DM session, mobile review, restore, private note, sheet editing, restricted wallet, World and switching PCs",
  );
} finally {
  await app.close();
}
