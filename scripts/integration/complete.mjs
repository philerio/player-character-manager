import assert from "node:assert/strict";
import { operations } from "../../shared/apiContracts.ts";

const sheetReads = [
  "sheet.read",
  "gear.read",
  "conditions.read",
  "magic.read",
  "progress.read",
];
const query = (app, action, identity, status = 200) =>
  app.call(action, identity, operations[action].method === "GET", status);

// Keep the three original records as migration and incomplete-sheet controls.
// Exercise the same commands, receipts and privacy rules as real sheet edits.
export async function equipCampaign(app) {
  const { results } = await app.db
    .prepare(
      "SELECT character_id, label FROM character_classes WHERE character_id LIKE 'world-%' AND revision=2",
    )
    .all();
  assert.equal(results.length, 497);
  const sessionToken = await app.login("dm");
  const fill = async ({ character_id: characterId, label }) => {
    const caster = label === "Cleric";
    const base = { sessionToken, characterId, expectedRevision: 0 };
    const weapon = caster ? "Footman’s mace" : "Longsword";
    await app.call("gear.change", {
      ...base,
      commandId: "kit-" + characterId,
      change: {
        kind: "add",
        item: {
          name: weapon,
          kind: "Weapon",
          weapon,
          quantity: 1,
          weight: caster ? 100 : 60,
          magic: 1,
          location: "equipped",
          bulk: 0,
          notes: "",
        },
      },
    });
    if (!caster) return;
    await app.call("conditions.change", {
      ...base,
      sheetRevision: 2,
      commandId: "effect-" + characterId,
      change: {
        kind: "add",
        name: "Watch duty",
        source: "Guard",
        category: "Spell",
        scope: "",
        blocks: false,
        notes: "Night watch",
        privateNote: "DM only " + characterId,
        combine: false,
        delay: 0,
        duration: null,
        adjustments: [{ target: "armorClass", mode: "add", value: -1 }],
      },
    });
    await app.call("magic.change", {
      ...base,
      sheetRevision: 2,
      commandId: "spell-" + characterId,
      change: {
        kind: "add",
        source: "Cleric",
        rank: 1,
        name: "Cure Light Wounds",
        prepare: true,
        book: "",
        notes: "",
      },
    });
    await app.call("progress.change", {
      ...base,
      sheetRevision: 2,
      commandId: "xp-" + characterId,
      change: {
        kind: "start",
        slot: 1,
        amount: 500,
        dmReason: "Synthetic campaign setup",
      },
    });
  };
  for (let i = 0; i < results.length; i += 12)
    await Promise.all(results.slice(i, i + 12).map(fill));
  assert.equal(results.filter((r) => r.label === "Cleric").length, 49);
  console.log(
    "PASS 497 equipped characters including 49 clerics with XP, a prepared spell and a DM condition",
  );
}

// Owner and DM use separate sessions. Changing the inventory in one while
// the other is reviewing a printout must invalidate that printout.
export async function completePreview(app, dm) {
  const owner = {
    sessionToken: await app.login("user-10"),
    characterId: "world-10",
  };
  const before = app.responses.length;
  const rosterMs = await dm.signIn();
  await dm.searchRoster("Warrior 10");
  const row = '.roster-entry[aria-label="Warrior 10"]';
  await dm.find(row);
  const fetched = () =>
    app.responses.slice(before).filter((r) => sheetReads.includes(r.action));
  assert.deepEqual(fetched(), [], "Fetched sheet details for a roster");
  const start = await dm.evaluate(() => performance.now());
  await dm.click(row + " .roster-preview");
  await dm.click(".sheet-pages button", "Combat");
  await dm.find(".armed-list button", "Footman’s mace");
  const ready = await dm.find(".print-trigger");
  const stats = await dm.evaluate(() => ({
    ac: document.querySelector(".quick-stats > div:nth-child(2) .record-value")
      ?.textContent,
    training: document.querySelector(".sheet-shortcuts")?.textContent,
    private: document
      .querySelector(".character-record")
      .textContent.includes("DM only"),
  }));
  assert.equal(stats.ac, "-1");
  assert.match(stats.training, /500 XP/);
  assert(!stats.private);
  const initial = fetched();
  assert.deepEqual(initial.map((r) => r.action).sort(), [
    "conditions.read",
    "gear.read",
    "sheet.read",
  ]);
  // Exercise each named target in the mobile dialog. The mace's own +1
  // affects the attack total, never the armor column printed on the card.
  const mace = {
    "Full Plate": 1,
    "Field Plate": 1,
    "Splint Mail": 0,
    "Chain Mail": 0,
    "Scale Mail": 0,
    "Ring Mail": 0,
    Leather: 0,
    "Shield Only": 1,
    Unarmored: -1,
  };
  await dm.click(".armed-list button", "Footman’s mace");
  for (const [type, value] of Object.entries(mace)) {
    await dm.click(".armor-buttons button", type);
    await dm.find(
      ".attack-preview strong",
      "Footman’s mace · " + type + " · " + (value > 0 ? "+" : "") + value,
    );
  }
  await dm.click('button[aria-label="Close weapon card"]');
  const startPrint = await dm.evaluate(() => performance.now());
  await dm.click(".print-trigger");
  const preview = await dm.find(".sheet-paper", "Cure Light Wounds");
  await dm.find(".sheet-paper", "Watch duty");
  await dm.find(".sheet-paper", "Footman’s mace");
  const printable = await dm.evaluate(() => {
    const record = document.querySelector(".sheet-paper");
    return {
      ac: record.querySelectorAll(".paper-stats strong")[1].textContent,
      text: record.textContent,
      overflow: record.scrollWidth - record.clientWidth,
    };
  });
  assert.equal(printable.ac, stats.ac);
  assert(!printable.text.includes("DM only"));
  assert(printable.overflow <= 1, "Mobile print preview overflow");
  await dm.click(".print-toolbar input");
  await dm.find(".paper-armor", "Footman’s mace");
  assert.deepEqual(
    await dm.evaluate(() => ({
      names: [...document.querySelectorAll(".paper-armor thead th")]
        .slice(1)
        .map((cell) => cell.textContent),
      values: [...document.querySelectorAll(".paper-armor tbody td")].map(
        (cell) => Number(cell.textContent),
      ),
    })),
    { names: Object.keys(mace), values: Object.values(mace) },
  );
  assert(
    !app.responses
      .slice(before)
      .some((r) => r.action.startsWith("finance.") || r.action === "bootstrap"),
  );
  await app.call("gear.change", {
    ...owner,
    commandId: "count-purse",
    expectedRevision: 1,
    change: { kind: "coins", carried: null },
  });
  await dm.evaluate(() => {
    window.print = () => {
      window.unexpectedPrint = true;
    };
  });
  await dm.click(".print-toolbar button", "Print / Save PDF");
  await dm.find(".print-feedback[role=alert]", "changed");
  assert(
    await dm.evaluate(
      () => !window.unexpectedPrint && !document.querySelector(".sheet-paper"),
    ),
  );
  await dm.click(".print-toolbar button", "Back to sheet");
  await dm.find(".print-trigger");
  assert(await dm.evaluate(() => !document.getElementById("root").inert));
  await dm.searchRoster("");
  await dm.find(".roster-more");
  const count = await dm.evaluate(() => {
    const buttons = document.querySelectorAll(".dm-entry .roster-preview");
    buttons[buttons.length - 1].focus();
    return buttons.length;
  });
  assert.equal(count, 24);
  const key = async (code, n) => {
    for (const type of ["keyDown", "keyUp"])
      await dm.send("Input.dispatchKeyEvent", {
        type,
        key: code,
        code,
        windowsVirtualKeyCode: n,
        ...(type === "keyDown" && code === "Enter" ? { text: "\r" } : {}),
      });
  };
  await key("Tab", 9);
  assert(
    await dm.evaluate(
      () => document.activeElement === document.querySelector(".roster-more"),
    ),
  );
  await key("Enter", 13);
  await dm.find(".roster-entry:nth-of-type(48)");
  assert(
    await dm.evaluate(
      () =>
        document.querySelectorAll(".dm-entry .roster-preview").length === 48,
    ),
  );
  await dm.searchRoster("Test other");
  await dm.find(".pc-owner", "Test other");
  await dm.choose("Test other");
  await dm.select("Test player");
  await dm.ready("Test player");
  await dm.reopen(false, "Test player");
  // Restore the DM's starting character for the independent ledger test.
  await dm.select("Test other", "Test other");
  await dm.ready("Test other");
  console.log(
    "PASS 04.14 DM roster, full sheet, nine mace targets in dialog and print, stale print blocked and final player group reachable",
    {
      rosterMs,
      fullSheetMs: Math.round(ready - start),
      sheetBytes: initial.reduce((n, r) => n + r.bytes, 0),
      printMs: Math.round(preview - startPrint),
    },
  );
}

export async function sheetSaves(app, owners) {
  // Different players can reuse the same command ID. A replay must never
  // duplicate a revision or return another player's acknowledgment.
  assert.equal(owners.length, 100);
  const write = (command) => app.call("sheet.update", command);
  const load = async (identity) =>
    (await query(app, "sheet.read", identity)).sheet;
  for (let i = 0; i < owners.length; i += 20) {
    const group = owners.slice(i, i + 20);
    const sheets = await Promise.all(group.map(load));
    const commands = group.map((identity, n) => ({
      ...identity,
      commandId: "skills-round",
      section: "basics",
      expectedRevision: sheets[n].revision,
      changes: { secondarySkills: "Ward " + identity.characterId },
    }));
    const receipts = await Promise.all(commands.map(write));
    assert.deepEqual(await Promise.all(commands.map(write)), receipts);
    const current = await Promise.all(group.map(load));
    for (const [n, sheet] of current.entries()) {
      assert.equal(receipts[n].characterId, group[n].characterId);
      assert.equal(sheet.revision, sheets[n].revision + 1);
      assert.equal(
        sheet.fields.secondarySkills,
        commands[n].changes.secondarySkills,
      );
      assert.deepEqual(sheet.classes, sheets[n].classes);
    }
  }
  console.log(
    "PASS 04.14 100 distinct sheet saves in groups of 20, exact retries and class/XP preservation",
  );
  const owner = owners.find((o) => o.characterId === "world-10");
  const dm = { ...owner, sessionToken: await app.login("dm") };
  const outsider = { ...owner, sessionToken: owners[0].sessionToken };
  const before = await load(owner);
  assert.equal(before.classes[0].xp, 500);
  const update = (identity, hp) => ({
    ...identity,
    commandId: "competing-hp",
    section: "basics",
    expectedRevision: before.revision,
    changes: { currentHp: hp },
  });
  for (const action of sheetReads) await query(app, action, outsider, 403);
  await app.call("sheet.update", update(outsider, 2), false, 403);
  const contenders = [update(owner, 3), update(dm, 5)];
  const results = await Promise.all(
    contenders.map((c) => app.call("sheet.update", c, false, [200, 409])),
  );
  assert.equal(results.filter((r) => r.ok).length, 1);
  const won = results.findIndex((r) => r.ok);
  const winner = await load(owner);
  assert.equal(winner.fields.currentHp, contenders[won].changes.currentHp);
  assert.equal(winner.revision, before.revision + 1);
  const verify = async () => {
    const snapshot = {};
    for (const action of sheetReads) {
      const data = await query(app, action, owner);
      assert.equal(
        data.characterId ?? data.sheet?.characterId,
        owner.characterId,
      );
      assert(
        !JSON.stringify(data).includes("DM only"),
        action + " exposed a private ruling",
      );
      // Ignore server clock readings, including a possible date rollover.
      const { now, today, ...stable } = data;
      snapshot[action] = stable;
    }
    assert.equal(snapshot["gear.read"].items[0].weapon, "Footman’s mace");
    assert.equal(snapshot["magic.read"].entries[0].ready, 1);
    assert.equal(snapshot["conditions.read"].entries[0].name, "Watch duty");
    assert.equal(snapshot["progress.read"].revision, 1);
    const notes = await query(app, "conditions.read", dm);
    assert.equal(notes.entries[0].privateNote, "DM only world-10");
    return snapshot;
  };
  const saved = await verify();
  await app.restart();
  assert.deepEqual(await write(contenders[won]), results[won]);
  await app.call("sheet.update", contenders[1 - won], false, 409);
  assert.deepEqual(await verify(), saved);
  console.log(
    "PASS 04.14 one winner on simultaneous HP edits, denied cross-account access and identical data after restart",
  );
}
