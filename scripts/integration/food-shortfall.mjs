// An isolated grant with working farms, a hidden site and no map discoveries.
import assert from "node:assert/strict";
import { campaign } from "./campaign.mjs";
import { checkWorld } from "./world-client.mjs";
async function checkStatement(ui, role) {
  const selector = ".holding-register .income-statement";
  await ui.find(selector + " .statement-net", "Net income");
  await ui.find(selector + " thead", "Forecast");
  await ui.absent(selector + " .statement-line");
  assert.equal(
    await ui.evaluate(
      () =>
        document.querySelectorAll(".holding-register .income-statement").length,
    ),
    1,
  );
  for (const w of [320, 1366]) {
    await ui.resize(w);
    await ui.click(selector + " .statement-toggle", "Statement archive");
    await ui.find(selector + " .archive-empty", "No archived statements yet");
    await ui.click(selector + " .statement-toggle", "Current statement");
    await ui.absent(selector + " .archive-empty");
    assert(
      await ui.evaluate(() => {
        const e = document.querySelector(".holding-register .income-statement");
        e.scrollIntoView({ behavior: "instant", block: "center" });
        const button = e.querySelector(".statement-toggle");
        const { x, y, width, height } = button.getBoundingClientRect();
        return (
          e.scrollWidth <= e.clientWidth + 1 &&
          button.contains(
            document.elementFromPoint(x + width / 2, y + height / 2),
          )
        );
      }),
    );
    await ui.capture("statement-" + role + "-" + w, selector);
    await ui.click(selector + " .statement-total button", "Income");
    await ui.find(selector + " .statement-line", "Cloak 5 sp + Hat 7 sp");
    await ui.find(selector + " .statement-line", "Robe 6 sp + Cap 1 sp");
    await ui.find(
      selector + ' .statement-total button[aria-expanded="false"]',
      "Expenses",
    );
    await ui.click(selector + " .statement-total button", "Income");
    await ui.absent(selector + " .statement-line");
  }
}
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
  assert.equal(plan.backup.reserveUnits, Math.round(plan.backup.units / 10));
  assert.equal(
    plan.backup.costCp,
    Math.ceil((plan.backup.units + plan.backup.reserveUnits) / 20),
  );
  assert.equal(plan.backup.costCp, dm.freight.year.backup.costCp);
  await checkWorld(
    app,
    "dm",
    async (ui) => {
      await ui.locate("S13");
      await ui.click(".holding-status button", "Holding record");
      await ui.find(".record-status button", "Activate holding");
      await ui.capture("record", ".holding-register");
      await checkStatement(ui, "dm");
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
  await app.call("finance.open", { ...pc, collect: false });
  const { accountId, version } = await app.call("finance.read", pc);
  const gross = Math.ceil(plan.backup.costCp / 180);
  await app.call("finance.post", {
    ...pc,
    accountId,
    version,
    commandId: "test-reserve",
    kind: "income",
    amount: gross,
    coin: "gp",
    label: "Reserve",
  });
  await checkWorld(
    app,
    "player",
    async (ui) => {
      await ui.nav("Territories");
      await ui.click(".estate-card", "River March");
      await ui.find(".estate-tithe", "Pay church tithe");
      await ui.click(".holding-open", "Holding record");
      await ui.find(".holding-register .harvest-panel", "Awaiting payment");
      await ui.find(".holding-register .food-quote", "Transfer to treasury");
      await ui.find(".holding-register .food-quote", gross + " gp");
      assert.equal(
        await ui.evaluate(
          () =>
            document.querySelector(".holding-register .food-quote button")
              ?.disabled,
        ),
        true,
      );
      for (const w of [390, 1366]) {
        await ui.resize(w);
        await ui.capture("payment-" + w, ".holding-register .food-quote");
      }
      await ui.click('[aria-label="Close holding record"]');
      await ui.nav("Wallet");
      await ui.click(".wallet-actions button", "Transfer to treasury");
      await ui.find(".pc-payment select", "River March");
      await ui.input(".pc-payment select", before.treasury.accountId);
      await ui.input('.pc-payment [name="gp"]', String(gross));
      await ui.find(".delivery-preview", "River March receives");
      await ui.click(".pc-payment button", "Review transfer");
      await ui.find(".transfer-review", "Fee included");
      for (const w of [390, 1366]) {
        await ui.resize(w);
        await ui.capture("delivery-" + w, ".transfer-review");
      }
      await ui.click(".transfer-review button", "Confirm transfer");
      await ui.find(".wallet-detail", "Delivered");
      const credited = (await read()).treasury.balance;
      assert.equal(
        credited.gp * 200 + credited.sp * 10 + credited.cp,
        gross * 180,
      );
      await ui.nav("Territories");
      await ui.click(".estate-card", "River March");
      await ui.click(".estate-action", "Food and trade");
      await ui.find(".food-quote button", "Pay for transport");
      for (const w of [390, 1366]) {
        await ui.resize(w);
        await ui.capture("offer-" + w, ".food-quote");
      }
      await ui.click(".holding-open", "Holding record");
      await ui.click(
        ".holding-register .food-quote button",
        "Pay for transport",
      );
      await ui.find(".holding-register .food-receipt", "Food ordered");
      await ui.find(".holding-register .food-sources", "due at month end");
      await checkStatement(ui, "player");
      await ui.click(".holding-register .statement-total button", "Expenses");
      await ui.find(
        ".holding-register .income-statement",
        "Food imports · annual transport",
      );
      await ui.find(
        ".holding-register .food-coverage",
        "of " +
          before.harvest.residents.toLocaleString("en-US") +
          " residents have food available",
      );
      await ui.absent(".holding-register .food-quote button");
      await ui.find(
        ".holding-register .food-sources",
        plan.backup.units.toLocaleString("en-US"),
      );
      for (const w of [390, 1366]) {
        await ui.resize(w);
        await ui.capture("supply-" + w, ".holding-register .food-sources");
      }
      await ui.click('[aria-label="Close holding record"]');
      await ui.input(".estate-nav select", "Monthly accounts");
      await ui.absent(".statement-line");
      await ui.click(".statement-total button", "Expenses");
      await ui.find(".statement-line", "Food imports · annual transport");
      await ui.click(".statement-total button", "Income");
      await ui.find(".statement-line", "Town rent");
      for (const line of before.monthlyAccounts.next.localTextiles ?? []) {
        await ui.find(
          ".statement-line",
          (line.good === "cotton" ? "Cotton" : "Wool") +
            " textiles · 10% of local sales",
        );
      }
      await ui.find(".statement-line", "Farm rent");
      for (const w of [320, 390, 1366]) {
        await ui.resize(w);
        assert(
          await ui.evaluate(() => {
            const e = document.querySelector(".income-statement");
            return e.scrollWidth <= e.clientWidth + 1;
          }),
        );
        await ui.capture("sources-" + w, ".income-statement");
      }
      await ui.input(".estate-nav select", "Rent and stores");
      await ui.find(".manor-line", "Sales this month");
      for (const w of [1366, 390, 320]) {
        await ui.resize(w);
        const positions = () =>
          ui.evaluate(() =>
            [
              ...document.querySelectorAll(
                ".manor-stock:first-child > div, .manor-split input, .manor-split button",
              ),
            ].map((el) => Math.round(el.getBoundingClientRect().left)),
          );
        const start = await positions();
        for (const value of ["", "100", "0", "25"]) {
          await ui.input('[aria-label="Grain stockpile percentage"]', value);
          await ui.find(
            ".manor-line",
            value ? "Sell " + (100 - Number(value)) + "%" : "Enter 0–100%",
          );
          assert.deepEqual(await positions(), start);
        }
      }
      await ui.resize(1366);
      await ui.find(".manor-line", "Sell 75%");
      await ui.click('[aria-label="Save Grain split"]');
      for (const w of [1366, 390, 320]) {
        await ui.resize(w);
        assert(
          await ui.evaluate(() => {
            const e = document.querySelector(".commodity-stores");
            return e.scrollWidth <= e.clientWidth + 1;
          }),
        );
        await ui.evaluate(() => {
          document.querySelector(".manor-line").scrollIntoView({
            behavior: "instant",
            block: "center",
          });
          // Leave room for the sticky navigation above the stores heading.
          window.scrollBy({ top: -56, behavior: "instant" });
        });
        await ui.capture("manor-" + w, ".commodity-stores");
      }
      await ui.click(".estate-nav button", "Overview");
      await ui.click(".estate-tithe input");
      await ui.input(".estate-nav select", "Monthly accounts");
      await ui.click(".statement-total button", "Expenses");
      await ui.find(".income-statement .statement-line", "Church tithe");
    },
    "food",
  );
  const after = await read();
  const b = after.treasury.balance;
  assert.equal(b.gp * 200 + b.sp * 10 + b.cp, gross * 180 - plan.backup.costCp);
  assert.equal(after.supplyPlan.agreements.length, 0);
  assert.equal(after.freight.year.uncovered, 0);
  assert.equal(
    after.supplyPlan.commodities.lines.find((l) => l.good === "grain")
      .stockpilePercent,
    25,
  );
  assert.equal(after.harvest.reserveRemaining, plan.backup.reserveUnits);
  assert.equal(
    after.harvest.reserveDue,
    Math.ceil(plan.backup.reserveUnits / 12),
  );
  assert.equal(after.freight.year.fundedUnits, plan.backup.units);
  assert.equal(after.monthlyAccounts.next.foodImportsCp, plan.backup.costCp);
  assert.equal(
    after.monthlyAccounts.next.dueCp,
    before.monthlyAccounts.next.dueCp,
  );
  console.log(
    "PASS hidden fields, neighboring farms, DM setup, treasury delivery and holding record payment",
  );
} finally {
  await app.close();
}
