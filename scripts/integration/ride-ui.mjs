import { catalogGear, catalogById } from "../../shared/gear.ts";
import assert from "node:assert/strict";
import { campaign } from "./campaign.mjs";
import { checkWorld } from "./world-client.mjs";
const app = await campaign();
try {
  const characterId = "player-character",
    pc = { characterId, sessionToken: await app.login("player") },
    dm = await app.login("dm");
  const origin = { hexId: "damocles/J2", siteId: "printed/J2" };
  async function prepare(pc) {
    await app.call("sheet.update", {
      ...pc,
      commandId: "ready",
      expectedRevision: 1,
      section: "basics",
      changes: {
        strength: 16,
        intelligence: 14,
        wisdom: 12,
        dexterity: 16,
        constitution: 15,
        charisma: 11,
        currentHp: 8,
        maximumHp: 8,
        armorClass: 0,
        race: "Human",
        alignment: "Neutral",

        heightInches: 72,
      },
    });
    await app.call("finance.open", { ...pc, collect: false });
    const { accountId, version } = await app.call("finance.read", pc);
    await app.call("finance.post", {
      ...pc,
      accountId,
      version,
      commandId: "fare",
      kind: "income",
      amount: 1483,
      coin: "gp",
      label: "Passage",
    });
    await app.call("world.move", {
      characterId: pc.characterId,
      sessionToken: dm,
      operation: "place",
      expectedVersion: 0,
      commandId: crypto.randomUUID(),
      target: origin,
    });
  }
  await prepare(pc);
  const board = () => app.call("world.transport", pc);
  const gear = () => app.call("gear.read", pc);
  async function add(code, location, quantity = 1) {
    await app.call("gear.change", {
      ...pc,
      commandId: crypto.randomUUID(),
      expectedRevision: (await gear()).revision,
      change: {
        kind: "add",
        item: {
          ...catalogGear(catalogById.get(code), quantity),
          ...(location ? { location } : {}),
        },
      },
    });
    return (await gear()).items.find((i) => i.catalogId === code).id;
  }
  const horse = await add("e093");
  await add("e004", "equipped");
  await add("e007", "equipped");
  await add("e128", "carried", 6);
  await add("e138");
  await add("e145", horse);
  await add("e147", horse);
  await add("e148", horse);
  const start = await board();
  await app.call("world.transport.change", {
    ...pc,
    stamp: start.stamp,
    commandId: crypto.randomUUID(),
    operation: "pack",
    hold: start.holds.find((w) => w.mount === horse).id,
    coins: { gp: 1398, pp: 0, sp: 0, cp: 0 },
  });
  const loaded = await board();
  assert.equal(loaded.personal, 670);
  assert.equal(loaded.animals[0].pack, 1548);
  assert.equal(loaded.animals[0].missing, false);
  const estimate = () =>
    app.call("world.route", {
      ...pc,
      target: { hexId: "damocles/F1", siteId: "printed/F1" },
      via: [],
      wait: [],
      expectedVersion: 1,
    });
  const before = await estimate();
  console.log("Foot", before.fastest?.miles, before.fastest?.days);
  await checkWorld(
    app,
    "player",
    async (ui) => {
      await ui.locate("F1");
      await ui.input(".rider-weight input", "185");
      await ui.click(".mount-actions button", "Attach & ride");
      await ui.find(".wagon-card", "Attached · Riding");
      await ui.find(".wagon-card", "Unload 68 cn");
      await ui.click(".atlas-selection .route-trigger", "Travel here");
      await ui.find(".march-preview", "Riding Medium horse");
      await ui.find('.party-location [data-travel="Ride"]');
      await ui.find(".route-numbers");
      const after = await estimate();
      console.log(
        "Mounted",
        after.fastest.miles,
        after.fastest.days,
        after.march.normal,
      );
      assert.equal(after.march.normal, 18);
      assert.equal(before.fastest.days, 13.5);
      assert.equal(after.fastest.days, 6.75);
      for (const w of [1440, 390]) {
        await ui.resize(w);
        await ui.capture("Ride-" + w, ".walking-route");
      }
    },
    "ride-ui",
  );
  const b = await board();
  assert.equal(b.weightLb, 185);
  assert.equal(b.choice.mode, "Ride");
  assert.equal(b.available.gp, 1483);
  await app.call("world.transport.change", {
    ...pc,
    operation: "pack",
    commandId: "offload",
    stamp: b.stamp,
    hold: b.holds[0].id,
    coins: { gp: 68, pp: 0, cp: 0, sp: 0 },
  });
  assert.equal((await estimate()).fastest.days, 6.75); // Moving the same coins to the horse does not reduce its load.
  const { accountId, version } = await app.call("finance.read", pc);
  await app.call("finance.post", {
    ...pc,
    accountId,
    version,
    kind: "expense",
    label: "Offload",
    coin: "gp",
    amount: 68,
    commandId: "spend68",
  });
  const light = await estimate();
  console.log("Full speed", light.fastest.days);
  assert.equal(light.march.normal, 36);
  assert.equal(light.fastest.days, 3.375);
  console.log("Mounted travel passed.");
} finally {
  await app.close();
}
