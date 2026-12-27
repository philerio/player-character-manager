import assert from "node:assert/strict";

function noActivation(app, from) {
  const writes = app.responses
    .slice(from)
    .filter(
      (r) =>
        r.action.startsWith("finance.") ||
        r.action === "bootstrap" ||
        r.action === "sync-revisions",
    );
  assert.deepEqual(
    writes,
    [],
    "Preview activated character data or accessed a wallet",
  );
}
export async function freshPlayer(app, player) {
  const from = app.responses.length;
  await player.signIn();
  assert(
    await player.evaluate(() =>
      [".mobile-nav", ".desktop-nav"].every((nav) => {
        const bar = document.querySelector(nav);
        return (
          bar.querySelector(".roster-link").getAttribute("aria-current") ===
            "page" &&
          [...bar.querySelectorAll("button:not(.roster-link)")].every((b) =>
            b.matches(".chat-trigger,[aria-label=World]")
              ? !b.disabled
              : b.disabled,
          )
        );
      }),
    ),
  );
  await player.find(
    '.roster-entry[aria-label="Test player"]',
    "Test player needs Strength",
  );
  assert.equal(
    await player.evaluate(
      () => document.querySelectorAll(".roster-entry").length,
    ),
    2,
  );
  noActivation(app, from);
  await player.click('.roster-entry[aria-label="Test player"] .roster-open');
  await player.find(".world-atlas");
  await player.click(".sheet-link");
  await player.find(".roster-editor .sheet-body", "Test player");
  await player.find(".character-record button", "Edit Sheet");
  assert.equal(
    await player.evaluate(
      () =>
        document.querySelectorAll(
          ".character-record input,.character-record textarea",
        ).length,
    ),
    0,
  );
  assert(
    await player.evaluate(() =>
      document.activeElement.classList.contains("character-record"),
    ),
    "Browsing the sheet should keep the phone keyboard closed",
  );
  assert(
    await player.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    "Roster is wider than the mobile screen",
  );
  await player.click(".roster-back");
  await player.find(".world-atlas");
  await player.nav("Wallet");
  await player.ready("Test player");
  await player.nav("Characters");
  await player.find(".workflow-status", "Campaign changes confirmed");
  assert.equal(
    app.responses.slice(from).filter((r) => r.action === "finance.open").length,
    1,
  );
  await player.click(".roster-back");
  assert(
    await player.evaluate(() =>
      [".desktop-nav", ".mobile-nav"].every((selector) => {
        const buttons = document.querySelectorAll(selector + " button");
        return (
          buttons[0].textContent === "World" &&
          buttons[1].textContent === "Characters" &&
          buttons[2].textContent === "Journal" &&
          buttons[4].classList.contains("chat-trigger") &&
          !!document.querySelector(".campaign-tools .wallet-link")
        );
      }),
    ),
  );
  await player.click(".mobile-nav .roster-link");
  await player.find(".pc-roster");
  await player.find('.roster-entry[aria-label="Test player"] small', "Current");
  await player.click(".sheet-link");
  await player.find(".character-record button", "Edit Sheet");
  await player.click(".roster-back");
  await player.ready("Test player");
  assert.equal(
    app.responses.slice(from).filter((r) => r.action === "finance.open").length,
    1,
  );
  await player.nav("Characters");
  await player.find(".pc-roster");
  await player.choose("Zelda");
  await player.reopen(true, "Zelda");
  await player.nav("Characters");
  await player.find('.roster-entry[aria-label="Zelda"] small', "Current");
  await player.choose("Test player");
  console.log(
    "PASS 04.3 isolated previews, explicit activation and restoring the last choice on reopen",
  );
}
export async function rosterNavigation(app, player) {
  const from = app.responses.length;
  for (const desktop of [true, false]) {
    await player.send(
      "Emulation.setDeviceMetricsOverride",
      desktop
        ? { width: 1280, height: 840, deviceScaleFactor: 1, mobile: false }
        : { width: 390, height: 844, deviceScaleFactor: 2, mobile: true },
    );
    const nav = desktop ? ".desktop-nav" : ".mobile-nav";
    const go = player.nav;
    for (const [label, selector, value] of [
      ["Journal", ".journal-entry", "Log "],
      ["Hirelings", "button.house-row", "Guard "],
      ["Territories", ".territory-name", "Test Territory"],
    ]) {
      await go(label);
      await player.find(selector, value);
      if (label === "Journal") {
        await player.click(".journal-entry .text-button", "Read note");
        await player.find(".journal-note.expanded");
      }
      const before = await player.evaluate((selector) => {
        window.scrollTo(0, 420);
        return {
          scroll: window.scrollY,
          items: Array.from(
            document.querySelectorAll(selector),
            (el) => el.textContent,
          ),
        };
      }, selector);
      await go("Characters");
      await player.find(".pc-roster");
      await player.click(".sheet-link");
      await player.find(".character-record button", "Edit Sheet");
      assert(
        await player.evaluate((nav) => {
          const bar = document.querySelector(nav);
          return (
            bar.getBoundingClientRect().width > 0 &&
            bar.querySelector('[aria-current="page"]').textContent ===
              "Characters" &&
            !bar.querySelector("button:disabled") &&
            document.documentElement.scrollWidth <= innerWidth
          );
        }, nav),
        "Roster should keep navigation visible and usable",
      );
      await go(label);
      await player.find(nav + ' [aria-current="page"]', label);
      await player.find('.character-identity[aria-label="Test player"]');
      const after = await player.evaluate((selector) => {
        const items = [...document.querySelectorAll(selector)];
        return {
          scroll: window.scrollY,
          items: items
            .filter((el) => el.getClientRects().length)
            .map((el) => el.textContent),
        };
      }, selector);
      assert.deepEqual(
        after,
        before,
        "Changed " + label + " while viewing the active sheet",
      );
      if (label === "Journal") await player.find(".journal-note.expanded");
      await go("Characters");
      await player.find(".pc-roster");
    }
    await go("Wallet");
    await player.ready("Test player");
  }
  assert(
    !app.responses.slice(from).some((r) => r.action === "finance.open"),
    "Viewing the roster must not reopen a wallet",
  );
  console.log(
    "PASS 04.3 desktop and mobile navigation keep the current journal, hirelings, territory and scroll position",
  );
}

export async function freshDm(app, dm) {
  const stamp = "2026-01-01T00:00:00.000Z";
  await app.db
    .prepare(
      `INSERT INTO character_commitments(character_id,kind,source_id,started_at)
 VALUES('world-1','training','course-1',?),('world-2','adventure','outing-1',?)`,
    )
    .bind(stamp, stamp)
    .run();
  const from = app.responses.length;
  await dm.signIn();
  await dm.find(".dm-home .decision-queue .dm-meta", "pending");
  noActivation(app, from);
  assert.equal(
    await dm.evaluate(
      () => document.querySelectorAll(".dm-directory .dm-link").length,
    ),
    0,
  );
  await dm.nav("Characters");
  await dm.find(".roster-caption", "500 characters");
  assert.equal(
    await dm.evaluate(() => document.querySelectorAll(".roster-entry").length),
    24,
  );
  await dm.searchRoster("Guild member 99");
  await dm.find(".roster-empty", "No matching");
  await dm.searchRoster("Guild member 1");
  await dm.find('.roster-entry[aria-label="Warrior 1"]', "In training");
  await dm.searchRoster("Warrior 2");
  await dm.find('.roster-entry[aria-label="Warrior 2"]', "On an adventure");
  await dm.searchRoster("Warrior 3");
  await dm.find(
    '.roster-entry[aria-label="Warrior 3"]',
    "Ready for map adventures",
  );
  await dm.click('.roster-entry[aria-label="Warrior 3"] .roster-preview');
  await dm.find(".character-record button", "Edit Sheet");
  noActivation(app, from);
  await dm.find(".roster-caption", "Grouped by player");
  await dm.nav("Players");
  await dm.find(".management-page .review-inbox");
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
  await dm.nav("Characters");
  await dm.find(".roster-caption", "500 characters");
  await app.db
    .prepare(
      "UPDATE character_commitments SET released_at='2026-01-02T00:00:00.000Z' WHERE released_at IS NULL",
    )
    .run();
  await dm.choose("Test other");
  assert(
    await dm.evaluate(() => {
      const buttons = [...document.querySelectorAll(".mobile-nav button")];
      return buttons.every(
        (b) =>
          b.offsetTop === buttons[0].offsetTop &&
          b.scrollWidth <= b.clientWidth + 1,
      );
    }),
    "DM mobile navigation must fit one row",
  );
  console.log(
    "PASS 04.3 DM owner search, bounded roster, training, adventure and ready states",
  );
}

// Exercise completeness independently of the earlier sheet conflict case.
export async function finishSheet(app, player) {
  await player.signIn();
  await player.choose("Zelda");
  const from = app.responses.length;
  await player.click(".sheet-link");
  await player.click(".character-record button", "Edit Sheet");
  await player.find('.roster-editor input[name="strength"]');
  assert.equal(
    await player.evaluate(() => document.activeElement.name),
    "strength",
  );
  await player.evaluate(() => {
    const values = {
      strength: 16,
      dexterity: 11,
      intelligence: 10,
      wisdom: 13,
      constitution: 12,
      charisma: 9,
      race: "Human",
      alignment: "Neutral",
      currentHp: 0,
      maximumHp: 4,
      armorClass: 0,
    };
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    ).set;
    for (const [key, value] of Object.entries(values)) {
      const field = document.querySelector(
        '.roster-editor input[name="' + key + '"]',
      );
      setter.call(field, String(value));
      field.dispatchEvent(new Event("input", { bubbles: true }));
    }
  });
  await player.click(".roster-editor button", "Done");
  await player.find(".character-record button", "Edit Sheet");
  await player.nav("Characters");
  await player.find(
    '.roster-entry[aria-label="Zelda"] .roster-readiness',
    "Ready for map adventures",
  );
  await player.find(
    '.roster-entry[aria-label="Test player"] .roster-readiness',
    "Sheet incomplete",
  );
  noActivation(app, from);
  await player.leave();
  console.log(
    "PASS 04.3 completing one sheet in the roster enables only its adventure access",
  );
}
