import assert from "node:assert/strict";
import { client } from "./client.mjs";

import { conditions } from "./conditions.mjs";
import { reviews } from "./reviews.mjs";
import { training } from "./training.mjs";
export async function registration(app, player, dm) {
  const name = "Zinnia";
  const fields = {
    name,
    className: "Cleric",
    strength: 12,
    intelligence: 10,
    wisdom: 16,
    dexterity: 13,
    constitution: 14,
    charisma: 11,
  };
  const form = ".registration-modal form";
  const editor = ".roster-editor";
  await dm.signIn();
  await dm.nav("Characters");
  await dm.find(".dm-roster");
  assert(
    await dm.evaluate(
      () =>
        !document.querySelector(
          ".roster-heading button,.roster-open,.registration-modal",
        ),
    ),
  );
  await dm.leave();
  await player.login();
  await player.nav("Characters");
  await player.click(".roster-heading button", "Add character");
  await player.find(form);
  const start = app.responses.length;
  const creator = await client(app.origin, "player");
  try {
    await creator.signIn();
    await creator.click(".roster-heading button", "Add character");
    await creator.submit(form, fields);
    await creator.ready(name);
    await creator.find(
      ".registration-success",
      name + " needs Race, Alignment, Current HP, Maximum HP, AC.",
    );
    await creator.click(".registration-success button", "Continue sheet");
    await creator.find(editor + ' input[name="race"]');
    assert.equal(
      await creator.evaluate(() => document.activeElement.name),
      "race",
    );
    await creator.find(editor + " .modifier-wisdom dd", "+2 1st");
    await creator.find(
      editor + " .modifier-wisdom .modifier-note",
      "+2 2nd at Cleric 3",
    );
    await creator.click(".roster-back");
    await creator.ready(name);
  } finally {
    await creator.close();
  }
  // Another session registered the character while this form was open.
  await player.submit(form, fields);
  await player.find(".registration-matches button", "Review " + name);
  assert.equal(
    await player.evaluate(
      () =>
        document.querySelector(".registration-modal input[name=wisdom]").value,
    ),
    "16",
  );
  await player.click(".registration-matches button", "Review " + name);
  await player.find(editor + " .modifier-wisdom dd", "+2 1st");
  await player.click(editor + " button", "Edit Sheet");
  await player.find(editor + ' textarea[name="carriedGear"]');
  await player.evaluate(() => {
    const wisdom = document.querySelector(
      ".character-record input[name=wisdom]",
    );
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    ).set.call(wisdom, "13");
    wisdom.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await player.find(editor + " .modifier-wisdom dd", "+1 1st");
  await player.evaluate(() => {
    const box = document.querySelector(
      '.character-record textarea[name="carriedGear"]',
    );
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    ).set.call(box, "Rope\nSix torches");
    box.dispatchEvent(new Event("input", { bubbles: true }));
    const weapons = document.querySelector(
      '.character-record textarea[name="weapons"]',
    );
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    ).set.call(weapons, "Footman's mace\nSling");
    weapons.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await player.find(".character-record .sheet-status", "Saved sheet");
  await player.click(editor + " button", "Done");
  await player.find(editor + " .record-value", "Six torches");
  await player.click(".roster-back", "Return to Test player");
  await player.ready("Test player");
  await player.leave();
  await player.signIn();
  await player.choose(name);
  const viewing = app.responses.length;
  await player.click(".sheet-link");
  await player.find(".character-record h3", name);
  await player.find(".record-value", "Rope\nSix torches");
  await player.find(editor + " .modifier-wisdom dd", "+1 1st");
  assert.deepEqual(
    await player.evaluate(() =>
      [...document.querySelectorAll(".record-abilities .record-value")].map(
        (el) => el.textContent,
      ),
    ),
    ["12", "10", "13", "13", "14", "11"],
  );
  assert(
    !app.responses
      .slice(viewing)
      .some(
        (r) =>
          r.action.startsWith("finance.") ||
          ["bootstrap", "sync-revisions", "sheet.update"].includes(r.action),
      ),
  );
  await player.click(".roster-back");
  await player.leave();
  // Cleric Wisdom limits are independent of the approved race exception.
  const open = async (user) => {
    await user.signIn();
    await user.searchRoster(name);
    if (user === dm)
      await user.click('.roster-entry[aria-label="Zinnia"] .roster-preview');
    else {
      await user.choose(name);
      await user.click(".sheet-link");
    }
    await user.find(editor + " .character-record h3", name);
  };
  await open(player);
  await player.click(editor + " .record-mode", "Edit Sheet");
  await player.find(editor + " input[name=careerLevel0]");
  await player.evaluate(() => {
    for (const [key, value] of Object.entries({
      careerLevel0: 16,
      race: "Dwarf",
      alignment: "Lawful Good",
      maximumHp: 45,
      currentHp: 40,
      armorClass: 2,
    })) {
      const el = document.querySelector(
        ".character-record input[name=" + key + "]",
      );
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      ).set.call(el, String(value));
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }
  });
  await player.find(".modifier-wisdom dd", "5");
  await player.click(editor + " .record-mode", "Done");
  await player.find(editor + " .record-mode", "Edit Sheet");
  await player.find(editor + " .rule-open", "Dwarf");
  await player.nav("Characters");
  await player.find(
    '.roster-entry[aria-label="Zinnia"] .roster-readiness',
    "Rule check needed",
  );
  await player.click(".sheet-link");
  await player.find(".sheet-rules");
  assert.equal(
    await player.evaluate(
      () => document.querySelector(".sheet-rules button") === null,
    ),
    true,
  );
  await player.leave();
  await open(dm);
  await dm.click(editor + " .rule-open button", "Approve exception");
  await dm.find(editor + " .rule-approved", "DM exception approved");
  await dm.find(editor + " .combat-attack h5", "THAC0 10");
  await dm.find(editor + " .combat-saves", "Poison only · need 2");
  await dm.leave();
  await open(player);
  await player.nav("Characters");
  await player.find(
    '.roster-entry[aria-label="Zinnia"] .roster-readiness',
    "Ready for map adventures",
  );
  await player.click(".sheet-link");
  await player.find(editor + " .rule-approved", "DM exception approved");
  await player.find(editor + " .modifier-wisdom dd", "5");
  const viewed = app.responses.length;
  await player.find(editor + " .combat-attack h5", "THAC0 10");
  assert.deepEqual(
    await player.evaluate(() =>
      [...document.querySelectorAll(".combat-saves tbody td:last-child")].map(
        (el) => Number(el.textContent),
      ),
    ),
    [4, 7, 4, 10, 5],
  );
  await player.click(editor + " .sheet-pages button", "Combat");
  await player.click(editor + " .weapon-toggle");
  await player.find("dialog[open] .weapon-rows h6", "Sling (stone)");
  const selectCard = (field, value) =>
    player.evaluate(
      (key, text) => {
        const el = document.querySelector(
          '.weapon-selectors select[name="' + key + '"]',
        );
        el.value = text;
        el.dispatchEvent(new Event("change", { bubbles: true }));
      },
      field,
      value,
    );
  await selectCard("targetArmor", "Full Plate");
  await player.find(".attack-preview", "Footman’s mace · Full Plate · +1");
  await selectCard("targetAC", "-1");
  await player.find(".attack-preview", "AC -1 requires a total of 11");
  await player.find(".attack-die", "Need 10 or higher");
  await selectCard("attackWeapon", "Longsword");
  await player.find(".attack-preview", "Longsword · Full Plate · -2");
  await player.find(".attack-preview", "AC -1 requires a total of 11");
  await player.find(".attack-die", "Need 13 or higher");
  await player.send("Input.dispatchMouseEvent", {
    type: "mousePressed",
    x: 5,
    y: 110,
    button: "left",
    clickCount: 1,
  });
  await player.send("Input.dispatchMouseEvent", {
    type: "mouseReleased",
    x: 5,
    y: 110,
    button: "left",
    clickCount: 1,
  });
  await player.find(".weapon-popup:not([open])");
  assert(
    await player.evaluate(
      () =>
        document.activeElement.matches(".weapon-toggle") &&
        !document.querySelector(".weapon-rows"),
    ),
  );
  await player.click(".weapon-toggle");
  await player.find(
    ".weapon-popup[open] .attack-preview",
    "No armor adjustment",
  );
  await player.send("Input.dispatchKeyEvent", {
    type: "keyDown",
    key: "Escape",
    code: "Escape",
    windowsVirtualKeyCode: 27,
  });
  await player.send("Input.dispatchKeyEvent", {
    type: "keyUp",
    key: "Escape",
    code: "Escape",
    windowsVirtualKeyCode: 27,
  });
  await player.find(".weapon-popup:not([open])");
  assert(
    !app.responses
      .slice(viewed)
      .some(
        (r) => r.action === "sheet.update" || r.action.startsWith("finance."),
      ),
  );
  console.log(
    "PASS 04.7 DM and player combat, racial saves, weapon type and independent target AC without writes",
  );
  await player.leave();
  console.log(
    "PASS 04.6 career changes, class-based spell access, DM-only exception and restored readiness",
  );
  await player.signIn();
  await player.choose(name);
  await player.click(".wallet-actions button", "Add funds");
  await player.submit(".transaction-modal form", {
    amount: 100,
    label: "Gear money",
  });
  await player.find(".wallet-row", "Gear money");
  assert(
    await player.evaluate(
      () =>
        !document
          .querySelector(".wallet-actions")
          .textContent.includes("Purchase"),
    ),
  );
  // Load a historical purchase into the fixture for the sheet round trip.
  // Settlement purchases exercise the live shop in world-settlement.mjs.
  const pc = {
    sessionToken: await app.login("player"),
    characterId: await app.db
      .prepare(
        "SELECT id FROM characters WHERE player_id='player' AND json_extract(data,'$.name')=?",
      )
      .bind(name)
      .first("id"),
  };
  const { accountId, version } = await app.call("finance.read", pc);
  await app.call("finance.post", {
    ...pc,
    accountId,
    version,
    commandId: "historical-mail",
    kind: "purchase",
    coin: "gp",
    amount: 75,
    quantity: 1,
    itemId: "e002",
  });
  await player.leave();
  await open(player);
  await player.click(".sheet-pages button", "Equipment");
  await player.find(".gear-items", "Paid 75 gp");
  await player.find(".gear-summary", "325 cn");
  await player.click(".record-mode", "Edit Sheet");
  await player.click(".gear-items button[aria-label='Manage Chain mail']");
  await player.click(".gear-dialog button", "Equip");
  const pickGear = async (key, value) =>
    player.evaluate(
      (key, value) => {
        const el = document.querySelector(
          ".gear-dialog select[name=" + key + "]",
        );
        el.value = value;
        el.dispatchEvent(new Event("change", { bubbles: true }));
      },
      key,
      value,
    );
  await player.find(".gear-items", "Equipped");
  await player.find(".sheet-gear", "uncovered head - AC 10 for the head");
  await player.find(".gear-summary", "9″");
  await player.click(".gear-add", "Add item");
  await pickGear("catalog", "e016");
  await player.click(".gear-dialog button", "Add to inventory");
  await player.find(".gear-items", "Arrow, normal");
  await player.find(".gear-summary", "349 cn");
  await player.click(".gear-items button[aria-label='Manage Arrow, normal']");
  await player.click(".gear-dialog button", "Use");
  await player.click(".gear-dialog button", "Confirm use");
  await player.find(".gear-summary", "347 cn");
  await player.click(".gear-add", "Add item");
  await pickGear("catalog", "e003");
  await pickGear("location", "equipped");
  await player.click(".gear-dialog button", "Add to inventory");
  await player.find(".sheet-gear", "Great helm · head AC 1");
  await player.evaluate(() => {
    const input = document.querySelector(
      ".character-record input[name=armorClass]",
    );
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    ).set.call(input, "0");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await player.find(".sheet-gear", "Great helm · Vision limited");
  await player.find(".gear-summary", "447 cn");
  await player.click(".record-mode", "Done");
  await player.leave();
  await open(dm);
  await dm.click(".sheet-pages button", "Equipment");
  await dm.find(".gear-items", "Arrow, normal");
  await dm.find(".gear-summary", "447 cn");
  await dm.find(".sheet-gear", "Great helm · Vision limited");
  await dm.find(".gear-summary", "9″");
  await dm.leave();
  console.log(
    "PASS 04.8 purchase, carried coins, armor speed, owned arrows and consumption after clearing both browser profiles",
  );
  await open(player);
  await player.click(".magic-toggle", "Open spells");
  await player.find(".magic-panel", "6th-level spells require Wisdom 17.");
  await player.find(".magic-panel", "7th-level spells require Wisdom 18.");
  assert.deepEqual(
    await player.evaluate(() =>
      [...document.querySelectorAll(".magic-slots button:disabled")].map(
        (b) => b.dataset.rank,
      ),
    ),
    ["6", "7"],
  );
  await player.click('.magic-slots button[data-rank="5"]');
  await player.find('.spell-editor select[name="spellName"]');
  await player.evaluate(() => {
    const select = document.querySelector(
      '.spell-editor select[name="spellName"]',
    );
    select.value = "Raise Dead";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await player.click(".spell-editor button", "Prepare spell");
  await player.find(".spell-line", "1 ready · 0 spent");
  await player.click(".spell-line button", "Prepare +1");
  await player.find(".spell-line", "2 ready · 0 spent");
  await player.click(".spell-line button", "Cast");
  await player.find(".spell-line", "1 ready · 1 spent");
  await player.leave();
  await open(dm);
  await dm.click(".magic-toggle", "Open spells");
  await dm.find(".spell-line", "1 ready · 1 spent");
  await dm.find(".spell-line", "Raise Dead");
  await dm.click(".spell-line button", "Manage");
  await dm.click(".spell-editor button", "Recover 1");
  await dm.find(".spell-line", "2 ready · 0 spent");
  await dm.leave();
  await open(player);
  await player.click(".magic-toggle", "Open spells");
  await player.find(".spell-line", "2 ready · 0 spent");
  await player.leave();
  console.log(
    "PASS 04.9 Cleric-only Wisdom limits, double preparation, one spent, separate DM recovery and clean player readback",
  );
  await training(app, player, dm, open, 2025001);
  await conditions(player, dm, open);
  await reviews(player, dm, open, name);
  const saves = app.responses
    .slice(start)
    .filter((r) => r.action === "character.register");
  assert.deepEqual(
    saves.filter((r) => r.status !== 409).map((r) => r.status),
    [200],
  );
  const { n } = await app.db
    .prepare(
      "SELECT count(*) n FROM characters c JOIN finance_accounts a ON a.kind='character' AND a.entity_id=c.id WHERE c.player_id='player' AND json_extract(c.data,'$.name')=?",
    )
    .bind(name)
    .first();
  assert.equal(n, 1);
  console.log(
    "PASS 04.4–04.5 player registration, duplicate review from another device, previewed and reloaded Wisdom modifiers, preserved selection and one saved purse",
    saves.map((r) => r.status),
  );
}
