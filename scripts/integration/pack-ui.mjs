import { initializePrintedServices } from "../printed-services.mjs";
import { catalogGear, catalogById } from "../../shared/gear.ts";
import assert from "node:assert/strict";
import { campaign } from "./campaign.mjs";
import { checkWorld } from "./world-client.mjs";
const app = await campaign();
try {
  const characterId = "player-character",
    pc = { characterId, sessionToken: await app.login("player") },
    dm = await app.login("dm");
  const origin = { hexId: "damocles/D14", siteId: "printed/D14" };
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
        weightLb: 160,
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
      amount: 1000,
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
  const call = (action, data) =>
    app.call(action, { ...data, sessionToken: dm });
  await initializePrintedServices(call);
  await call("world.water.save", {
    id: "joy",
    kind: "boat",
    expectedVersion: 0,
    details: {
      name: "Sea Pearl",
      owner: characterId,
      port: origin.hexId,
      vessel: "Small merchant",
      propulsion: "Sail",
      mounts: true,
      wagons: true,
      capacity: 24,
    },
  });
  const gear = () => app.call("gear.read", pc);
  await app.call("gear.change", {
    ...pc,
    expectedRevision: (await gear()).revision,
    commandId: "spikes",
    change: { kind: "add", item: catalogGear(catalogById.get("e128"), 8) },
  });
  const board = () => app.call("world.transport", pc);
  await checkWorld(
    app,
    "player",
    async (ui) => {
      const shot = async (name, selector) => {
        for (const w of [1440, 390]) {
          await ui.resize(w);
          await ui.capture(name + "-" + w, selector);
        }
      };
      await ui.find(".campaign-date svg");
      await ui.locate("D14");
      await ui.click(".settlement-open", "Visit");
      await ui.find(".service-door", "Stables");
      assert.ok(
        await ui.evaluate(() =>
          document
            .querySelector(".settlement-banner")
            .src.includes("coastal-town"),
        ),
      );
      await shot("Town", ".place-panorama");
      await ui.click(".service-door", "Stables");
      await ui.click(".shop-link", "Mounts & supplies");
      for (const name of ["Horse, medium war", "Saddle bags, large", "Wagon"])
        await ui.click(".shop-goods button", name);
      await ui.find(".shop-terms");
      await shot("Basket", ".shop");
      await ui.click(".shop-buy", "Confirm purchase");
      await ui.find(".shop-success", "Paid");
      assert.equal((await board()).balance.gp, 621);
      await ui.resize(1440);
      await ui.click(".settlement-view button[aria-label*='Close']");
      await ui.locate("F1");
      await ui.find(".departure-choices .mount-actions", "Attach & ride");
      await shot("Travel", ".atlas-index");
      await ui.click(".mount-actions button", "Attach & ride");
      await ui.find(".wagon-card", "Riding");
      await ui.click(".atlas-selection .route-trigger", "Travel here");
      await ui.find(".route-head", "Travel route");
      await ui.find(".route-numbers");
      await ui.click('[aria-label="Close route preview"]');
      await ui.resize(1440);
      await ui.click(".sheet-link");
      await ui.click(".sheet-pages button", "Mounts & vehicles");
      await ui.click(".mount-tack button", "Equip Saddle bags");
      await ui.find(".mount-tack button", "Remove Saddle bags");
      await ui.find(".pack-store", "Move coins");
      await ui.click(".pack-store summary", "Move coins");
      await ui.find(".cargo-coins input");
      await shot("Packs", ".character-record");
    },
    "packs",
  );
  const b = await board();
  assert.equal(b.choice.mode, "Ride");
  assert.equal(b.holds.length, 2);
  const spike = (await gear()).items.find((i) => i.catalogId === "e128");
  const coins = { gp: 12, sp: 0, pp: 0, cp: 0 };
  const transfer = async (action) =>
    app.call("world.transport.change", {
      ...pc,
      ...action,
      stamp: (await board()).stamp,
      commandId: crypto.randomUUID(),
    });
  for (const w of b.holds) {
    await transfer({ operation: "pack", hold: w.id, coins });
    await transfer({
      operation: "pack",
      hold: w.id,
      item: spike.id,
      quantity: 2,
    });
    const result = (await board()).holds.find((h) => h.id === w.id);
    assert.equal(result.used, 32);
    assert.equal(result.balance.gp, 12);
  }
  assert.equal((await board()).balance.gp, 597);
  assert.equal((await app.call("finance.read", pc)).balance.gp, 621);
  await app.checkRestore(3, {
    outbox: await app.db
      .prepare("SELECT count(*) AS n FROM notification_outbox")
      .first("n"),
    reopen: true,
  });
  for (const w of (await board()).holds) {
    assert.equal(w.balance.gp, 12);
    assert.equal(w.cargo.length, 1);
    await transfer({
      operation: "unpack",
      hold: w.id,
      item: w.cargo[0].id,
      quantity: 2,
    });
    await transfer({ operation: "unpack", hold: w.id, coins });
  }
  assert.equal((await board()).balance.gp, 621);
  assert.ok((await board()).holds.every((w) => w.used === 0));
  assert.equal(
    (await gear()).items
      .filter((i) => i.catalogId === "e128")
      .reduce((total, i) => total + i.quantity, 0),
    8,
  );
  await transfer({
    operation: "pack",
    hold: b.holds.find((h) => h.ship).id,
    coins,
  });
  assert.equal((await app.call("finance.read", pc)).balance.gp, 621);
  await call("world.move", {
    characterId,
    operation: "place",
    expectedVersion: 1,
    commandId: crypto.randomUUID(),
    target: { hexId: "damocles/F1", siteId: "printed/F1" },
  });
  assert.equal((await app.call("finance.read", pc)).balance.gp, 609);
  await checkWorld(
    app,
    "player",
    async (ui) => {
      await ui.locate("F1");
      await ui.click(".settlement-open", "Visit");
      await ui.find(".service-door", "Stables");
      assert.ok(
        await ui.evaluate(() =>
          document
            .querySelector(".settlement-banner")
            .src.includes("coastal-city"),
        ),
      );
      for (const w of [1440, 390]) {
        await ui.resize(w);
        await ui.capture("City-" + w, ".place-panorama");
      }
    },
    "packs",
  );
  console.log(
    "PASS single checkout, map riding, sheet tack, cargo and restore",
  );
} finally {
  await app.close();
}
