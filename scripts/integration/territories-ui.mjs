import assert from "node:assert/strict";
import { campaign } from "./campaign.mjs";
import { checkWorld } from "./world-client.mjs";
const app = await campaign();
try {
  const sessionToken = await app.login("dm"),
    hexId = "damocles/M4",
    characterId = "player-character",
    territoryId = "territory",
    place = { hexId, cellKey: "4.4" };
  await app.call("world.fact", {
    sessionToken,
    characterId,
    place,
    terrain: "Forest",
    description: "Secret patrol",
    activity: "",
    observable: false,
    expectedVersion: 0,
  });
  await app.db.batch([
    app.db.prepare(`INSERT INTO account_events
      SELECT a.id,coalesce(b.revision,0),'trade-funds',NULL,c.player_id,'trade-funds','trade-funds','2026-01-01',
      '{"transactions":[{"label":"Trade funds","kind":"income","coins":{"pp":0,"gp":400,"sp":0,"cp":0}}]}'
      FROM finance_accounts a JOIN territories t ON t.id=a.entity_id JOIN characters c ON c.id=t.character_id
      LEFT JOIN account_totals b ON b.account_id=a.id WHERE a.kind='territory' AND t.id='territory' AND a.slot='primary'`),
    app.db.prepare(
      "UPDATE territories SET data=json_set(data,'$.hexNumber','M4','$.name','Alder Wood') WHERE id='territory'",
    ),
    app.db.prepare(
      "INSERT INTO geo_territories VALUES('territory','damocles/M4')",
    ),
    app.db.prepare(
      `INSERT INTO records(kind,id,character_id,territory_id,hex_key,updated_at,data) VALUES('hex','work-cell','player-character','territory','4.4','2026-01-01','{"hexNumber":"4.4","characterId":"player-character","territoryId":"territory","hexPopulationValue":40,"taxablePopulation":40}') ON CONFLICT DO UPDATE SET data=json_set(records.data,'$.hexPopulationValue',40,'$.taxablePopulation',40)`,
    ),
  ]);
  await app.call("world.report", {
    sessionToken,
    characterId,
    commandId: crypto.randomUUID(),
    place,
    source: "Patrol",
    date: "Summer",
    description: "A wooded valley.",
    art: { terrain: "Forest", landmark: "Keep", drawing: 8 },
  });

  await app.call("world.report", {
    sessionToken,
    characterId,
    commandId: crypto.randomUUID(),
    place: { hexId, cellKey: "3.4" },
    source: "Survey",
    date: "Summer",
    description: "Open fields",
    art: { terrain: "Plain" },
  });
  const player = await app.login("player");
  const address = { characterId, territoryId, hexId };
  const read = () =>
    app.call("world.property", { ...address, sessionToken: player });
  const board = await read();
  await app.call("world.order", {
    ...address,
    sessionToken,
    revision: board.land.revision,
    order: { op: "setup", pending: false },
    commandId: crypto.randomUUID(),
  });
  // Exercise each choice roll with the same saved daily offer in this disposable campaign.
  const { offer } = await app.call("territory.recruitment.roll", {
    sessionToken: player,
    territoryId,
    characterId,
    commandId: "missile-roll",
  });
  const setOffer = (percentileRoll, soldierType) =>
    app.db
      .prepare("UPDATE records SET data=? WHERE kind='recruitment' AND id=?")
      .bind(
        JSON.stringify({
          ...offer,
          soldierType,
          percentileRoll,
          quantityRoll: 5,
          quantity: 1,
          wageGpPerSoldier: "",
        }),
        offer.offerId,
      )
      .run();
  await checkWorld(
    app,
    "player",
    async (ui) => {
      await ui.find(".atlas-frame");
      await ui.nav("Territories");
      await ui.find(".estate-card .local-art");
      await ui.absent(".territory-card-actions");
      await ui.click(".estate-card", "Alder Wood");
      await ui.find(".estate-totals", "400 gp");
      await ui.find(".estate-tithe", "Pay church tithe");
      assert.doesNotMatch(
        await ui.evaluate(
          () => document.querySelector(".estate-overview").innerText,
        ),
        /Missions/,
      );
      await ui.click(".estate-link", "Rename");
      await ui.input('[aria-label="Holding name"]', "Summer Wood");
      await ui.click(".estate-rename button", "Save name");
      await ui.find(".estate-name", "Summer Wood");
      await ui.click(".estate-nav button", "Map");
      await ui.find(".land-options", "Clear woodland");
      await ui.absent(
        ".property-legend,.property-choice select,.property-info .property-summary",
      );
      assert.doesNotMatch(
        await ui.evaluate(() => document.querySelector(".property").innerHTML),
        /Secret patrol/,
      );
      const tap = async (key) => {
        const [x, y] = await ui.evaluate((key) => {
          const el = document.querySelector(
            '.property-map [data-cell="' + key + '"]',
          );
          const p = new DOMPoint().matrixTransform(el.getScreenCTM());
          return [p.x, p.y];
        }, key);
        for (const type of ["touchStart", "touchEnd"])
          await ui.send("Input.dispatchTouchEvent", {
            type,
            touchPoints: type === "touchStart" ? [{ x, y }] : [],
          });
        await ui.find('.estate-location[data-selected="' + key + '"]');
      };
      await tap("3.4");
      await ui.click(".land-options button", "Prepare fields");
      await ui.absent(".land-size,dialog[open]");
      await ui.input('input[name="workers"]', "8");
      await ui.click('[aria-label="Add worker"]');
      await ui.click('[aria-label="Remove worker"]');
      await ui.find(".order-stat", "1500 days");
      await ui.click(".estate-toggle");
      await ui.find('[data-collapsed="true"]');
      await ui.click(".estate-toggle");
      await ui.click(".land-entry button", "Review order");
      await ui.find(".order-confirm", "Prepare fields");
      await ui.click(".edit-order");
      assert.equal(
        await ui.evaluate(
          () => document.querySelector('[name="workers"]').value,
        ),
        "8",
      );
      await ui.click(".land-entry button", "Review order");
      assert.equal((await read()).land.projects.length, 0);
      await ui.resize(320);
      await ui.resize(1366);
      await ui.click(".land-entry button", "Submit order");
      await ui.find(".land-progress", "8 laborers");
      assert.deepEqual(
        (await read()).land.projects.map((p) => [
          p.kind,
          p.area,
          p.workers,
          p.cell,
        ]),
        [["field", 100, 8, "3.4"]],
      );
      await ui.click(".estate-nav button", "Land");
      await ui.input(".estate-filter input", "3.4");
      await ui.input(".estate-filter select", "orders");
      await ui.click(".estate-table button", "Prepare fields");
      await ui.find('.estate-location[data-selected="3.4"]');
      await ui.click(".estate-nav button", "Land");
      assert.deepEqual(
        await ui.evaluate(() =>
          [...document.querySelectorAll(".estate-filter>*")].map(
            (e) => e.value,
          ),
        ),
        ["3.4", "orders"],
      );
      await ui.click(".holding-open");
      await ui.find(".register-find");
      await ui.absent(".register-list");
      await ui.input(".register-find input", " 3.4 ");
      await ui.find('.register-list [data-parcel="3.4"]', "Prepare fields");
      await ui.absent('.register-list [data-parcel="4.4"]');
      await ui.input(".register-find input", " ");
      await ui.absent(".register-list");
      await ui.input(".register-find select", "work");
      await ui.find('.register-list [data-parcel="3.4"]');
      await ui.input(".register-find input", "4.4");
      await ui.find(".register-list", "No matching subhexes");
      await ui.input(".register-find input", "");
      await ui.input(".register-find select", "");
      await ui.absent(".register-list");
      await ui.input(".register-find select", "all");
      assert.equal(
        await ui.evaluate(
          () =>
            document.querySelectorAll(".register-list [data-parcel]").length,
        ),
        61,
      );
      await ui.click('.register-list [aria-label="Show subhex 3.4"]');
      await ui.absent(".holding-register");
      await ui.find('.estate-location[data-selected="3.4"]');
      await ui.input(".estate-nav select", "Population and workforce");
      await ui.find(".census-table", "4.4");
      await ui.find(".census-table", "40");
      await ui.find(".census-table", "Keep");
      assert.doesNotMatch(
        await ui.evaluate(
          () => document.querySelector(".census-table").innerText,
        ),
        /Secret patrol/,
      );
      await ui.input(".estate-nav select", "Monthly accounts");
      await ui.find(".estate-accounts", "Add monthly bill");
      await ui.find(".income-statement", "Net income");
      if (
        await ui.evaluate(
          () =>
            document
              .querySelector(".statement-total button")
              .getAttribute("aria-expanded") === "false",
        )
      )
        await ui.click(".statement-total button", "Income");
      await ui.find(".statement-line", "rent");
      await ui.click(".statement-total button", "Expenses");
      await ui.find(".statement-line", "No expenses this period.");
      for (const w of [320, 390, 1440]) {
        await ui.resize(w);
        assert(
          await ui.evaluate(() => {
            const e = document.querySelector(".income-statement");
            return e.scrollWidth <= e.clientWidth + 1;
          }),
        );
        if (w !== 320) await ui.capture("Accounts-" + w, ".estate-accounts");
      }
      await ui.absent(".estate-accounts button[aria-label^=Unassign]");
      await ui.input(".estate-nav select", "Food and trade");
      await ui.click(
        ".estate-accounts .estate-link",
        "Manage trade agreements",
      );
      await ui.find(".holding-desk", "Summer Wood");
      await ui.find(".holding-desk", "New agreement");
      await ui.click(".supply-panel button", "New agreement");
      await ui.input('.supply-panel input[type="number"]', "100");
      await ui.click(".supply-panel button", "Establish agreement");
      await ui.click("[data-agreement] button", "Cancel agreement");
      await ui.click("[data-agreement] button", "Confirm cancellation");
      await ui.find(
        ".holding-desk .trade-agreements",
        "No active trade agreements.",
      );
      await ui.absent("[data-agreement]");
      await ui.click(".holding-desk .trade-heading button", "Trade history");
      await ui.find("[data-agreement] .trade-status", "canceled");
      await ui.absent("[data-agreement] button");
      await ui.click(
        ".holding-desk .trade-heading button",
        "Back to agreements",
      );
      await ui.absent("[data-agreement]");
      await ui.click('[aria-label="Close inbox"]');
      await ui.find(".trade-agreements", "No active trade agreements.");
      await ui.absent(".trade-table button");
      await ui.click(".trade-heading button", "Trade history");
      await ui.find(".trade-table button", "canceled");
      for (const w of [1366, 320]) {
        await ui.resize(w);
        await ui.evaluate(() =>
          document
            .querySelector(".trade-agreements")
            .scrollIntoView({ block: "center" }),
        );
        await ui.capture("Trade-history-" + w, ".trade-agreements");
      }
      await ui.click(".trade-table button", "canceled");
      await ui.find(".holding-desk [data-agreement] .trade-status", "canceled");
      await ui.click(
        ".holding-desk .trade-heading button",
        "Back to agreements",
      );
      await ui.absent("[data-agreement]");
      await ui.click('[aria-label="Close inbox"]');
      await ui.resize(1366);
      await ui.click(".estate-nav button", "Overview");
      const chooseType = ".recruitment-force-field select";
      const checkChoices = async (roll, category, expected) => {
        await setOffer(roll, "Select any type of " + category);
        await ui.click(".estate-action", "Recruit Fighting Men");
        await ui.find(".territory-management-modal", "Available Fighting Men");
        await ui.click(
          ".recruitment-section button",
          "Roll for Available Soldiers",
        );
        await ui.find(".recruitment-result", "d100 " + roll);
        await ui.find(chooseType);
        assert.deepEqual(
          await ui.evaluate(
            (sel) =>
              Array.from(document.querySelector(sel).options, (o) => o.value),
            chooseType,
          ),
          expected,
        );
      };
      const dismiss = async () => {
        await ui.click(".territory-management-modal .modal-close");
        await ui.find("body:not(:has(.territory-management-modal))");
      };
      await checkChoices(91, "footman", [
        "footman, heavy",
        "footman, light",
        "footman, pikeman",
      ]);
      await ui.input(chooseType, "footman, pikeman");
      await ui.find(".recruitment-result", "3 gp each");
      await dismiss();
      await checkChoices(97, "horseman", [
        "horseman, archer",
        "horseman, crossbowman",
        "horseman, heavy",
        "horseman, light",
        "horseman, medium",
      ]);
      await ui.input(chooseType, "horseman, medium");
      await ui.find(".recruitment-result", "4 gp each");
      await dismiss();
      await checkChoices(100, "specialist or leader", [
        "artillerist",
        "sapper/miner",
        "captain",
        "lieutenant",
      ]);
      await ui.input(chooseType, "captain");
      await ui.find(".recruitment-result", "Special wage");
      await ui.absent(".recruit-payment");
      await ui.input(chooseType, "sapper/miner");
      await ui.find(".recruitment-result", "4 gp each");
      await dismiss();
      await checkChoices(89, "missile troop", [
        "archer (longbow)",
        "archer (shortbow)",
        "crossbowman",
        "horseman, archer",
        "horseman, crossbowman",
        "slinger",
      ]);
      await ui.input(chooseType, "crossbowman");
      await ui.find(".recruitment-result", "2 gp each");
      await ui.input(
        '.recruitment-section input[placeholder="Choose fighting force name"]',
        "Crossbow Guard",
      );
      const gear = ".recruitment-equipment-list label:nth-child(2) select";
      await ui.input(gear, "Crossbow, heavy");
      await ui.input(gear, "Spear");
      await ui.find(".recruit-payment", "Summer Wood treasury");
      await ui.find(".recruit-payment", "After purchase 379 gp");
      await ui.absent('.recruit-payment option[value="wallet"]');
      for (const w of [390, 1366]) {
        await ui.resize(w);
        await ui.capture("Recruitment-" + w, ".recruitment-section");
        await ui.evaluate(() =>
          document
            .querySelector(".recruit-payment")
            .scrollIntoView({ block: "center" }),
        );
        await ui.capture("Payment-" + w, ".recruit-payment");
      }
      await ui.click(
        ".recruitment-decision-actions button",
        "Recruit 1 Soldier",
      );
      await ui.find(".estate-totals", "379 gp");
      await ui.find("body:not(:has(.territory-management-modal))");
      await ui.input(".estate-nav select", "Monthly accounts");
      await ui.click(".statement-total button", "Expenses");
      await ui.find(".statement-line", "Recruit equipment");
      await ui.find(".statement-line", "420 sp");
    },
    "territories-ui",
  );
  console.log(
    "Territories · renamed holding, mobile selection, review, submission, filters, accounts, trade and treasury recruitment passed",
  );
} finally {
  await app.close();
}
