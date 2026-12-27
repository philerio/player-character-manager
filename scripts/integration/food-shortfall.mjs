// An isolated grant with working farms, a hidden site and no map discoveries.
import assert from "node:assert/strict";
import { campaign } from "./campaign.mjs";
import { checkWorld } from "./world-client.mjs";
const app = await campaign();
try {
  const sessionToken = await app.login("dm");
  const characterId = "player-character",
    hexId = "damocles/S13";
  // Use a lord eligible for rent so the farm payment is visible.
  await app.db
    .prepare(
      "UPDATE characters SET data=json_set(data,'$.class','Fighter','$.level',9) WHERE id=?",
    )
    .bind(characterId)
    .run();
  const pc = { characterId, sessionToken: await app.login("player") };
  const editor = await app.call("world.editor", { sessionToken, hexId });
  const map = { sessionToken, hexId, base: editor.base };
  const draft = {
    cells: {
      "2.0": { terrain: "Plain", drawing: 4096, notes: "Private landmarks" },
      "3.0": { terrain: "Plain", drawing: 4096 },
      4.4: {
        terrain: "Plain",
        landmark: "Town",
        siteName: "River March",
        hexPopulation: 2500,
        taxablePopulation: 2500,
      },
    },
  };
  const save = await app.call("world.editor.change", {
    ...map,
    operation: "save",
    expectedVersion: editor.version,
    draft,
  });
  await app.call("world.editor.change", {
    ...map,
    operation: "publish",
    expectedVersion: save.version,
  });
  const { territoryId } = await app.call("world.grantHex", {
    sessionToken,
    characterId,
    hexId,
    name: "River March",
    commandId: "give-march",
  });
  // Reveal the community only. The two farms stay undiscovered.
  const recipient = await app.db
    .prepare(
      "SELECT id characterId,player_id playerId,json_extract(data,'$.name') name FROM characters WHERE id=?",
    )
    .bind(characterId)
    .first();
  const fact = await app.db
    .prepare(
      "SELECT max(id) version FROM geo_sight_facts WHERE hex_id=? AND cell_key='4.4'",
    )
    .bind(hexId)
    .first();
  await app.call("world.report", {
    sessionToken,
    characterId,
    commandId: crypto.randomUUID(),
    place: { hexId, cellKey: "4.4" },
    description: "Town · River March",
    source: "At the table",
    date: "Summer",
    reveal: {
      recipients: [recipient],
      selection: {
        level: "Surveyed",
        version: fact.version,
        terrain: false,
        sites: [0],
        ways: [],
        destinations: [],
        fields: false,
        inhabitants: false,
        note: "",
      },
    },
  });
  const read = () => app.call("world.holding", { ...pc, hexId, territoryId });
  const review = () =>
    app.call("world.holdingReview", { sessionToken, territoryId });
  const before = await read(),
    dm = await review();
  assert.equal(dm.capacity.sites.length, 2);
  assert.equal(before.capacity.sites.length, 0);
  assert.equal(before.harvest.food, dm.harvest.food);
  assert.ok(dm.harvest.food > 0);
  assert.doesNotMatch(JSON.stringify(before), /Private landmarks|mapped:2.0/);
  const plan = before.freight.year;
  assert(plan.deliveries.some((d) => d.supplier === "Local farms"));
  assert.equal(plan.missing, 0);
  assert.equal(plan.backup.costCp, Math.ceil(plan.backup.units / 20));
  assert.equal(plan.backup.costCp, dm.freight.year.backup.costCp);
  await checkWorld(
    app,
    "dm",
    async (ui) => {
      await ui.locate("S13");
      await ui.click(".holding-status button", "Holding record");
      await ui.find(".record-status button", "Activate holding");
      await ui.capture("record", ".holding-register");
      await ui.click(".record-section > summary", "Rent, stores and accounts");
      await ui.find(".rent-card", "Monthly silver");
      await ui.click(".rent-harvest summary", "Harvest quantities and prices");
      await ui.find(".rent-harvest", "10 sp/lb");
      await ui.find(".rent-harvest", "6.5 sp/lb");
      for (const w of [1366, 390]) {
        await ui.resize(w);
        await ui.evaluate(() => {
          const details = document.querySelector(".rent-harvest");
          details.scrollIntoView({ block: "center", behavior: "instant" });
        });
        await ui.capture("rent-" + w, ".rent-harvest");
      }
      await ui.resize(1366);
      await ui.click(".record-section > summary", "Rent, stores and accounts");
      await ui.click(".record-section > summary", "Food and trade");
      await ui.find(".food-quote", "5 sp per 1,000");
      await ui.click(".food-quote button", "Make up shortfall");
      await ui.find(".food-quote", "Offer saved");
      assert.deepEqual((await read()).treasury, before.treasury);
      await ui.click(".record-status button", "Activate holding");
      await ui.click(".holding-setup-actions button", "Confirm activation");
      await ui.find(".record-status button", "Put on hold");
    },
    "food",
  );
  await app.db
    .prepare(
      `INSERT INTO account_events SELECT id,0,'test-reserve',NULL,'player','opening','opening','2026-01-01',
    '{"transactions":[{"label":"Reserve","kind":"income","coins":{"pp":0,"gp":5000,"sp":0,"cp":0}}]}'
    FROM finance_accounts WHERE entity_id=? AND kind='territory' AND slot='primary'`,
    )
    .bind(territoryId)
    .run();
  await checkWorld(
    app,
    "player",
    async (ui) => {
      await ui.nav("Territories");
      await ui.click(".estate-card", "River March");
      await ui.click(".estate-action", "Food and trade");
      await ui.find(".food-quote button", "Make up shortfall");
      for (const w of [390, 1366]) {
        await ui.resize(w);
        await ui.capture("offer-" + w, ".food-quote");
      }
      await ui.click(".food-quote button", "Make up shortfall");
      await ui.find(".food-receipt", "Food ordered");
      await ui.find(".harvest-panel", "Deliveries funded");
      await ui.absent(".food-quote button");
    },
    "food",
  );
  const after = await read();
  const b = after.treasury.balance;
  assert.equal(b.gp * 200 + b.sp * 10 + b.cp, 1000000 - plan.backup.costCp);
  assert.equal(after.supplyPlan.agreements.length, 0);
  assert.equal(after.freight.year.uncovered, 0);
  console.log(
    "PASS hidden fields, neighboring farms, DM setup and one-click food delivery",
  );
} finally {
  await app.close();
}
