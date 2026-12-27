import assert from "node:assert/strict";
import { campaign } from "./campaign.mjs";
import { checkWorld } from "./world-client.mjs";
import { cargoRace } from "./travel-cargo.mjs";
const app = await campaign();
try {
  const characterId = "player-character",
    hexId = "damocles/I5",
    siteId = "printed/I5",
    dm = await app.login("dm");
  const pc = { characterId, sessionToken: await app.login("player") };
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
  await app.call("world.site.save", {
    sessionToken: dm,
    expectedVersion: 0,
    siteId,
    commandId: "shop",
    details: {
      hexId,
      name: "Damocles",
      kind: "City",
      notes: "",
      panorama: {
        open: true,
        culture: "Lowland",
        entries: [
          { id: "stall", type: "Provisioner", name: "Stall" },
          { id: "stable", type: "Stable" },
        ],
      },
    },
  });
  await app.call("world.move", {
    characterId,
    sessionToken: dm,
    operation: "place",
    expectedVersion: 0,
    commandId: "place",
    target: { hexId, siteId },
  });
  const { version, accountId } = await app.call("finance.open", {
    ...pc,
    collect: false,
  });
  await app.call("finance.post", {
    ...pc,
    accountId,
    version,
    kind: "income",
    label: "Travel money",
    commandId: "funds",
    coin: "gp",
    amount: 300,
  });
  const at = { ...pc, hexId, visit: 1 };
  const key = (await app.call("world.local", at)).settlements[0].key;
  for (const itemId of ["wagon", "e090", "e124"]) {
    const selection = {
      ...at,
      key,
      serviceId: itemId === "e124" ? "stall" : "stable",
      accountId,
      itemId,
      quantity: itemId === "e124" ? 3 : 1,
    };
    const { quoteId } = await app.call("world.quote", selection);
    await app.call("world.purchase", {
      ...selection,
      quoteId,
      commandId: "buy" + itemId,
    });
  }
  const show = () => app.call("world.transport", pc);
  const act = async (operation, extra) =>
    app.call("world.transport.change", {
      ...pc,
      commandId: crypto.randomUUID(),
      stamp: (await show()).stamp,
      operation,
      ...extra,
    });
  const b = await show(),
    wagon = b.wagons[0].id;
  await act("load", { wagon, item: b.gear[0].id, quantity: 2 });
  await act("unload", {
    wagon,
    item: (await show()).wagons[0].cargo[0].id,
    quantity: 1,
  });
  await checkWorld(
    app,
    "player",
    async (ui) => {
      await ui.resize(1440);
      await ui.click(".sheet-link");
      await ui.click(".sheet-pages button", "Mounts & vehicles");
      await ui.click(".wagon-card button", "Attach & drive");
      await ui.find(".wagon-card", "Hitched");
      assert.equal((await app.call("world.location", pc)).travelMode, "Drive");
      await ui.click(".wagon-card button", "Park wagon and horse");
      await ui.find(".wagon-card", "Parked · I5");
      assert.equal(
        (await app.call("world.location", pc)).travelMode,
        undefined,
      );
      await ui.click(".wagon-card button", "Attach & ride");
      await ui.find(".wagon-card", "Riding");
      assert.equal((await app.call("world.location", pc)).travelMode, "Ride");
      await ui.click(".wagon-card button", "Attach & drive");
      await ui.find(".wagon-card", "Driving");
      await ui.find(".transport-panel", "22.5 mi/day");
      await ui.click(".wagon-card summary", "Move coins");
      await ui.input(".cargo-coins label:nth-child(2) input", "20");
      await ui.find(".cargo-transfer", "After transfer");
      await ui.click(".cargo-confirm");
      await ui.find(".wagon-card", "20 gp");
      await ui.find(".wagon-card", "Driving");
      await ui.click(".wagon-card summary", "Move coins");
      await ui.resize(320);
      await ui.resize(390);
      await ui.evaluate(() =>
        document
          .querySelector(".cargo-tabs")
          .scrollIntoView({ block: "center", behavior: "instant" }),
      );
      await ui.capture("loaded", ".cargo-confirm");
      await ui.resize(1366);
      await ui.evaluate(() =>
        document
          .querySelector(".cargo-tabs")
          .scrollIntoView({ block: "center", behavior: "instant" }),
      );
      await ui.capture("desktop", ".cargo-confirm");
      await ui.click('.desktop-nav [aria-label="World"]');
      await ui.find('.party-location [data-travel="Drive"]');
    },
    "transport",
  );
  const loaded = await show();
  assert.equal(loaded.wagons[0].used, 95);
  assert.equal(loaded.choice.mode, "Drive");
  await cargoRace(app, dm, pc, wagon, { hexId, siteId });
  const route = {
    ...pc,
    expectedVersion: 1,
    target: { hexId: "damocles/J2" },
    via: [],
  };
  const plan = await app.call("world.route", route);
  assert.equal(plan.march.normal, 22.5);
  await app.call("world.walk", {
    ...route,
    signature: plan.fastest.signature,
    operation: "start",
    prefer: false,
    commandId: "depart",
  });
  await app.checkRestore(3, {
    outbox: await app.db
      .prepare("SELECT count(*) AS n FROM notification_outbox")
      .first("n"),
    reopen: true,
  });
  const after = await show();
  assert.equal(after.wagons[0].used, 95);
  assert.equal(after.wagons[0].here, true);
  assert.equal(after.travelling, true);
  await act("unload", {
    wagon,
    item: after.wagons[0].cargo[0].id,
    quantity: 1,
  });
  assert.equal((await show()).wagons[0].used, 20);
  console.log(
    "PASS 09.8 stable and provisioner, split stacks, cargo, hitching, journey, backup and recovery.",
  );
} finally {
  await app.close();
}
