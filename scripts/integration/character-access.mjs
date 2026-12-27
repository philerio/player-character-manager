// Run against a fresh local fixture. No user's browser or account is involved.
import assert from "node:assert/strict";
import { campaign } from "./campaign.mjs";
import { client } from "./client.mjs";

const app = await campaign();
const dm = await client(app.origin, "dm");
async function checkRecord(width) {
  await dm.send("Emulation.setDeviceMetricsOverride", {
    width,
    height: 850,
    mobile: width < 760,
    deviceScaleFactor: 1,
  });
  const nav = width <= 900 ? ".mobile-nav" : ".desktop-nav";
  await dm.nav("Characters");
  await dm.click('.dm-entry[aria-label="Test player"] .roster-preview');
  await dm.find(".dm-roster .pc-summary");
  await dm.click('.pc-details[aria-label="Details · Test player"]');
  await dm.find(".pc-info-head", "Test player");
  await dm.click(".pc-info-tools button", "Name and portrait");
  await dm.find(".portrait-upload-button");
  assert.equal(
    await dm.evaluate(
      () => document.querySelector(".character-modal input[name=name]").value,
    ),
    "Test player",
  );
  await dm.click(".edit-delete-button");
  await dm.find(".delete-character-modal", "remain in the database");
  await dm.click(".delete-actions button", "Cancel");
  assert(
    !app.responses.some((r) =>
      [
        "character.register",
        "character.delete",
        "finance.open",
        "sync-revisions",
      ].includes(r.action),
    ),
  );
  for (const [tool, selector] of [
    ["record-status", ".record-status .backend-status"],
    ["journal", ".journal-grid,.empty-journal"],
    ["retainers", ".household"],
    ["territories", ".territory-list"],
    ["wallet", ".wallet-actions"],
  ]) {
    await dm.click('.pc-info-tools [data-tool="' + tool + '"]');
    await dm.find(selector);
    await dm.find(".dm-record strong", "Test player");
    if (tool === "record-status") {
      await dm.click(".backend-status summary");
      await dm.find(".backend-status h4", "Device saves");
      await dm.find(".workflow-status button", "Refresh now");
      assert(!app.responses.some((r) => r.action === "finance.open"));
    }
    assert(
      await dm.evaluate((nav) => {
        const home = document.querySelector(nav + ' [aria-label="DM Home"]');
        return (
          home?.getBoundingClientRect().width > 0 &&
          !document.querySelector(
            ".character-button,.character-menu,.registration-modal,.roster-open,.mobile-nav [aria-label=Wallet]",
          ) &&
          document.querySelector(".character-identity").ariaLabel ===
            "Dungeon Master" &&
          !Object.keys(localStorage).some(
            (k) =>
              k.startsWith("pcm-bootstrap-cache-latest:") &&
              !!localStorage.getItem(k),
          )
        );
      }, nav),
      "DM role or navigation changed for " + tool,
    );
    assert(
      await dm.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
      tool + " overflow at " + width,
    );
    await dm.click(".dm-record button", "Back to details");
    await dm.find(".pc-info-head", "Test player");
  }
  await dm.click(nav + ' [aria-label="DM Home"]');
  await dm.find(".dm-home h1", "DM Home");
  console.log(
    "PASS 06.4 DM identity, cancellation, recovery, record tools, no remembered PC, return at",
    width,
  );
}
try {
  await dm.signIn();
  await checkRecord(320);
  app.responses.length = 0;
  await checkRecord(1280);
  // Use the same browser for both accounts, including any in-flight roster read.
  await dm.click(".account-toggle");
  await dm.click(".sign-out-button");
  await dm.submit(".auth-card", {
    email: "player@example.test",
    password: "local-test-password",
  });
  await dm.click('.roster-open[aria-label="Select Character · Test player"]');
  await dm.find(".world-atlas");
  await dm.click(".sheet-link");
  await dm.find(".active-sheet .character-record");
  await dm.click(".account-toggle");
  await dm.click(".sign-out-button");
  await dm.submit(".auth-card", {
    email: "dm@example.test",
    password: "local-test-password",
  });
  await dm.find(".dm-home h1", "DM Home");
  await dm.nav("Administration");
  await dm.find(".dm-tools button", "Financial oversight");
  assert(
    await dm.evaluate(
      () =>
        !document.querySelector(
          ".active-sheet, .wallet-link, .dm-home > [role=alert]",
        ),
    ),
  );
  console.log("PASS 14.2 switching roles from an open sheet restores DM tools");
} finally {
  await dm.close();
  await app.close();
}
