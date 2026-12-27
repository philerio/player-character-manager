import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

async function edit(person, name) {
  const dm = await person.evaluate(
    () => !!document.querySelector(".dm-record"),
  );
  if (dm) await person.click(".dm-record button", "Back to details");
  const start = dm
    ? await person.click(".pc-info-tools button", "Name and portrait")
    : await person.click(
        '.edit-character-button[aria-label="Edit ' + name + '"]',
      );
  const end = await person.find('.sheet-body input[name="strength"]');
  return end - start;
}
const close = (person) => person.click(".character-modal .modal-close");
const fill = (person, key, value) =>
  person.evaluate(
    (key, value) => {
      const input = document.querySelector(
        '.sheet-body input[name="' + key + '"]',
      );
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      ).set.call(input, String(value));
      input.dispatchEvent(new Event("input", { bubbles: true }));
      return performance.now();
    },
    key,
    value,
  );
const value = (person, key) =>
  person.evaluate(
    (k) => document.querySelector('.sheet-body input[name="' + k + '"]').value,
    key,
  );
export async function characterSheets(app, player, dm) {
  const scores = {
    strength: 17,
    intelligence: 13,
    wisdom: 9,
    dexterity: 15,
    constitution: 12,
    charisma: 11,
  };
  const name = "Linnea";
  await player.login();
  const before = app.responses.length;
  const opened = await edit(player, "Test player");
  assert.equal(await value(player, "strength"), "");
  const started = await fill(player, "strength", 16);
  await player.click(".sheet-actions button", "Save sheet");
  const confirmed = await player.find(".sheet-body", "Saved sheet");
  const size = app.responses
    .slice(before)
    .find((r) => r.action === "sheet.read")?.bytes;
  await close(player);
  await player.nav("Characters");
  await player.click(".roster-heading button", "Add character");
  await player.submit(".character-modal form", {
    name,
    className: "Fighter",
    level: 3,
    ...scores,
  });
  await player.ready(name);
  const fresh = await edit(player, name);
  for (const [k, v] of Object.entries(scores))
    assert.equal(await value(player, k), String(v));
  await dm.login(name);
  await edit(dm, name);
  await fill(dm, "wisdom", 14);
  await dm.click(".sheet-actions button", "Save sheet");
  await dm.find(".sheet-body", "Saved sheet");
  await fill(player, "wisdom", 12);
  await player.click(".sheet-actions button", "Save sheet");
  await player.find(".sheet-body", "Wisdom in the campaign");
  assert.equal(await value(player, "wisdom"), "12");
  await player.click(".sheet-actions button", "Discard my edits");
  assert.equal(await value(player, "wisdom"), "14");
  const hold = Promise.withResolvers();
  let committed = false;
  app.intercept(async (result) => {
    if (result.action === "sheet.update" && result.status === 200) {
      committed = true;
      await hold.promise;
    }
  });
  try {
    await fill(player, "armorClass", 0);
    for (let i = 0; i < 80 && !committed; i++) await delay(100);
    assert(committed, "Sheet autosave did not reach the database");
    await close(player);
    await player.select("Zelda");
    await player.ready("Zelda");
  } finally {
    app.intercept(null);
    hold.resolve();
  }
  await edit(player, "Zelda");
  assert.equal(await value(player, "armorClass"), "");
  await player.leave();
  await dm.leave();
  await app.restart();
  await player.login(name);
  await edit(player, name);
  assert.equal(await value(player, "wisdom"), "14");
  assert.equal(await value(player, "armorClass"), "0");
  await player.leave();
  const owned = await app.db
    .prepare(
      "SELECT count(*) n FROM characters c JOIN finance_accounts a ON a.kind='character' AND a.entity_id=c.id WHERE json_extract(c.data,'$.name')=?",
    )
    .bind(name)
    .first();
  assert.equal(owned.n, 1);
  console.log(
    "PASS 04.2 character sheets, roster isolation, concurrent edits, autosave, character switch and restart",
    {
      legacyOpenMs: opened,
      newOpenMs: fresh,
      confirmedMs: Math.round(confirmed - started),
      sheetBytes: size,
    },
  );
}
