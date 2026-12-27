import assert from "node:assert/strict";

// Use the synthetic campaign's real Worker and a new browser profile. Leave
// the current DM session available for the existing large-roster checks.
export async function commandCenter(app, dm) {
  const observed = (start) => app.responses.slice(start).map((r) => r.action);
  const passive = (start) =>
    assert.deepEqual(
      observed(start).filter(
        (a) =>
          ![
            "auth.login",
            "account-roster",
            "world.calendar",
            "world.sites",
            "chat.list",
            "mail.counts",
            "sheet.inbox",
            "decisions.list",
            "dates.list",
            "backend.status",
            "sheet.read",
            "character.availability",
            "character.overview",
            "rulings.list",
            "gear.read",
            "conditions.read",
            "magic.read",
            "progress.read",
          ].includes(a),
      ),
      [],
      "DM inspection activated gameplay",
    );
  const start = app.responses.length;
  await dm.signIn();
  await dm.find(".dm-home .decision-queue .dm-meta", "pending");
  await dm.find(".dm-home .dm-dates", "No scheduled");
  assert(observed(start).includes("dates.list"));
  assert(!observed(start).includes("backend.status"));
  await dm.nav("Administration");
  await dm.click(".dm-home .backend-status summary");
  await dm.find(".dm-home .backend-status button", "Download summary");
  await dm.click(".dm-home .backend-status summary");
  await dm.click(".dm-home summary", "Device saves");
  await dm.find(".dm-tools", "No pending commands");
  await dm.click(".dm-home summary", "Device saves");
  await dm.nav("DM Home");
  for (const width of [320, 1280]) {
    await dm.send("Emulation.setDeviceMetricsOverride", {
      width,
      height: 800,
      deviceScaleFactor: 1,
      mobile: width < 760,
    });
    await dm.find(".dm-directory input");
    assert(
      await dm.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
      "DM home should fit without sideways scrolling",
    );
  }
  assert(
    await dm.evaluate(() => !document.querySelector(".dm-directory .dm-link")),
  );
  const search = () =>
    dm.evaluate(() => {
      const field = document.querySelector(".dm-directory input");
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      ).set.call(field, "Zelda");
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
  await search();
  await dm.click(".dm-directory .dm-link", "Zelda");
  await dm.find(".dm-highlight", "Zelda");
  assert(
    await dm.evaluate(
      () =>
        document.querySelector(".dm-directory input").value === "Zelda" &&
        !document.querySelector(".dm-directory .dm-link"),
    ),
  );
  await dm.click(".dm-highlight button", "Clear");
  assert(
    await dm.evaluate(
      () =>
        !document.querySelector(".dm-directory input").value &&
        !document.querySelector(".dm-directory .dm-link"),
    ),
  );
  await search();
  await dm.click(".dm-directory .dm-link", "Zelda");
  await dm.click(".dm-highlight button", "Details");
  await dm.find(".pc-information", "Finances");
  await dm.find(".pc-info-head", "Zelda");
  await dm.click(".desktop-nav [aria-label='DM Home']");
  await dm.find(".dm-directory input");
  await search();
  await dm.click(".dm-directory .dm-link", "Zelda");
  await dm.click(".dm-highlight button", "Character Sheet");
  await dm.find(".character-record h3", "Zelda");
  await dm.find(".character-record button", "Print sheet");
  assert(
    await dm.evaluate(
      () =>
        document.querySelector(".character-identity").ariaLabel ===
          "Dungeon Master" &&
        !document.querySelector(
          ".character-button, .character-menu, .dm-record, .roster-heading .roster-primary",
        ),
    ),
  );
  passive(start);
  await dm.click(".desktop-nav [aria-label='DM Home']");
  await dm.find(".dm-home h1");
  await dm.send("Emulation.setDeviceMetricsOverride", {
    width: 390,
    height: 844,
    deviceScaleFactor: 2,
    mobile: true,
  });
  await dm.searchRoster("Test other");
  await dm.find(".pc-owner", "Test other");
  await dm.click(".dm-entry .roster-preview");
  await dm.find(".pc-summary", "View diplomacy");
  assert(await dm.evaluate(() => !document.querySelector(".roster-open")));
  await dm.click(".pc-details");
  await dm.find(".pc-information", "Finances");
  await dm.find(".pc-information", "Active conditions");
  assert(
    await dm.evaluate(
      () =>
        document.documentElement.scrollWidth <= innerWidth + 1 &&
        document.querySelector(".character-identity").ariaLabel ===
          "Dungeon Master" &&
        !document.querySelector(
          ".character-button, .character-menu, .dm-record, .roster-heading .roster-primary",
        ),
    ),
  );
  passive(start);
  await dm.click(".pc-info-head button");
  await dm.find(".roster-preview");
  await dm.choose("Test other");
  await dm.click(".dm-record button", "Data and saves");
  await dm.find(".workflow-status", "Campaign changes confirmed");
  await dm.find(".record-status .backend-status summary");
  assert(
    await dm.evaluate(
      () =>
        !document.querySelector(
          ".mobile-nav [aria-label=Wallet],.mobile-nav [aria-label=Journal]",
        ),
    ),
  );
  await dm.leave();
  const reload = app.responses.length;
  await dm.send("Page.navigate", { url: app.origin + "/" });
  await dm.find(".dm-home .decision-queue .dm-meta", "pending");
  passive(reload);
  assert(!observed(reload).includes("sheet.read"));
  await dm.choose("Test other");
  await dm.nav("DM Home");
  await dm.find(".dm-home h1");
  await dm.nav("Characters");
  await dm.find(".pc-roster .roster-heading");
  assert(
    await dm.evaluate(
      () =>
        document.querySelector(".character-identity").ariaLabel ===
          "Dungeon Master" &&
        !document.querySelector(
          ".character-button, .character-menu, .dm-record, .roster-heading .roster-primary",
        ),
    ),
  );
  console.log(
    "PASS 06.2 DM landing, diagnostics, device checks, preview and reload without an active PC",
  );
}
