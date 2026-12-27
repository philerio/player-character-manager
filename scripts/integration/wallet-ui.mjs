import assert from "node:assert/strict";
import { campaign } from "./campaign.mjs";
import { checkWorld } from "./world-client.mjs";
import { prepareTrip } from "./travel-fixture.mjs";

const app = await campaign();
try {
  const { dm, sessionToken, characterId } = await prepareTrip(app);
  const pc = { sessionToken, characterId };
  const receiver = {
    sessionToken: await app.login("other"),
    characterId: "other-character",
  };

  await app.call("world.move", {
    sessionToken: dm,
    characterId,
    expectedVersion: 1,
    operation: "place",
    target: { hexId: "damocles/I5", siteId: "printed/I5" },
    commandId: "bank-visit",
  });
  await app.db.batch([
    app.db.prepare(
      "INSERT OR IGNORE INTO geo_local_maps(hex_id) VALUES('damocles/I5')",
    ),
    app.db.prepare(
      "INSERT INTO geo_territories VALUES('territory','damocles/I5')",
    ),
  ]);
  await checkWorld(
    app,
    "player",
    async (ui) => {
      const shots = async (name, selector = ".wallet-page") => {
        for (const w of [320, 390, 1440]) {
          await ui.resize(w);
          await ui.evaluate((name) => {
            window.scrollTo(0, 0);
            if (name === "Bank") {
              const dialog = document.querySelector(".settlement-view");
              dialog.scrollTop = dialog.scrollHeight;
            }
          }, name);
          if (w !== 320) await ui.capture(name + "-" + w, selector);
        }
      };
      await ui.locate("I5");
      await ui.find(".settlement-open", "Visit Damocles");
      await ui.nav("Wallet");
      await ui.click(".wallet-actions button", "Add funds");
      await ui.submit(".transaction-modal form", {
        amount: 100,
        label: "Share of treasure",
        note: "From the monastery",
      });
      await ui.find(".wallet-row", "Share of treasure");
      await ui.click(".wallet-actions button", "Record expense");
      await ui.submit(".transaction-modal form", {
        amount: 10,
        label: "Room and board",
      });
      await ui.find(".wallet-row", "Room and board");
      await ui.click(".wallet-recent button", "View all");
      await ui.submit(".ledger-tools", { query: "Room" });
      await ui.find(".wallet-row", "Room and board");
      await ui.click(".wallet-row", "Room and board");
      await ui.click(".wallet-detail button", "Edit");
      await ui.submit(".wallet-detail form", {
        label: "Room for the night",
        amount: 4,
      });
      await ui.find(".wallet-row", "Room for the night");
      assert.equal(
        await ui.evaluate(
          () => document.querySelector(".ledger-tools input").value,
        ),
        "Room",
      );
      await ui.click(".wallet-row", "Room for the night");
      await ui.find(".wallet-detail", "96 gp");
      await shots("Detail");
      await ui.click(".wallet-detail button", "Remove");
      await ui.click(".wallet-detail button", "Confirm removal");
      await ui.find(".wallet-row", "Removed");
      await ui.click(".wallet-ledger > .wallet-back");
      await ui.find(".wallet-purse [data-coin=gp] b", "100");
      assert.deepEqual(
        await ui.evaluate(() =>
          [...document.querySelectorAll(".purse-coins [data-coin]")].map(
            (el) => [
              el.dataset.coin,
              el.querySelector("span").textContent,
              !!el.querySelector("svg.wallet-coin"),
            ],
          ),
        ),
        [
          ["pp", "Platinum", true],
          ["gp", "Gold", true],
          ["sp", "Silver", true],
          ["cp", "Copper", true],
        ],
      );
      await shots("Purse");
      await ui.click(".wallet-actions button", "Transfer to other PC");
      await ui.input(".pc-payment [name=recipient]", "oth");
      await ui.find(".purse-matches button", "Test other");
      await shots("Recipients");
      await ui.click(".purse-matches button", "Test other");
      await ui.find(".wallet-coins .wallet-denomination", "GP");
      await ui.absent(".pc-payment [name=code]");
      await ui.input(".pc-payment [name=gp]", "20");
      await ui.input(".pc-payment [name=note]", "Your share of the treasure");
      await ui.click(".pc-payment button", "Review transfer");
      await ui.find(".transfer-review", "80 gp");
      await ui.click(".transfer-review button", "Edit");
      assert.equal(
        await ui.evaluate(
          () => document.querySelector(".pc-payment [name=gp]").value,
        ),
        "20",
      );
      await ui.click(".pc-payment button", "Review transfer");
      await ui.find(".transfer-review", "80 gp");
      await shots("Review");
      await ui.click(".transfer-review button", "Confirm transfer");
      await ui.find(".wallet-detail", "Transfer complete");
      assert.equal((await app.call("finance.read", receiver)).balance.gp, 20);
      await ui.click(".wallet-detail button", "Done");
      await ui.click(".wallet-row", "To Test other");
      await ui.find(".wallet-detail", "both accounts");
      await ui.absent(".wallet-detail .wallet-pair");
      await ui.click(".wallet-ledger > .wallet-back");
      assert.equal((await app.call("finance.read", receiver)).balance.gp, 20);
      await ui.nav("World");
      await ui.locate("I5");
      await ui.click(".settlement-open", "Visit Damocles");
      await ui.click(".service-door", "Moneychanger");
      await ui.find(".visitor-service", "Transfer between accounts");
      await shots("Moneychanger", ".settlement-view");
      await ui.click(".visitor-service button", "Coin storage");
      await ui.find(".coin-store", "80 gp");
      await ui.input(
        '[aria-label="Location note"]',
        "Strongbox under the stairs",
      );
      await ui.input('[aria-label="Move gp"]', "10");
      await ui.click(".coin-confirm", "Store coins");
      await ui.find(".coin-store li", "Strongbox under the stairs");
      await shots("Storage", ".coin-store");
      await ui.click(".coin-store li button", "Retrieve");
      await ui.input('[aria-label="Move gp"]', "5");
      await ui.click(".coin-confirm", "Return to purse");
      await ui.find(".coin-store li", "5 gp");
      await ui.click('[aria-label="Close coin storage"]');
      await ui.click(".visitor-service button", "Transfer between accounts");
      await ui.find(".counter-balances", "75 gp");
      await ui.input(".moneychanger [name=gp]", "25");
      await ui.find(".moneychanger .transfer-review", "24 gp");
      await shots("Bank", ".settlement-view");
      await ui.click(".moneychanger .service-buy", "Confirm transfer");
      await ui.find(".service-receipt", "24 gp");
      await ui.find(".counter-balances", "50 gp");
      const result = await app.call("finance.read", pc);
      assert.equal(result.balance.gp, 50);
      assert.equal(result.treasuries.territory.gp, 24);
      assert.equal(
        (await app.call("gear.storage", pc)).locations[0].balance.gp,
        5,
      );
      await ui.click('[aria-label="Close settlement"]');
      await ui.nav("Wallet");
      await ui.find(".wallet-purse [data-coin=gp] b", "50");
      await ui.click(".wallet-tools .treasury summary");
      await ui.click(".treasury button", "View treasury ledger");
      await ui.find(".wallet-row", "Moneychanger fee");
      const id = await ui.evaluate(
        () =>
          document.querySelector(".wallet-results select option:nth-child(2)")
            .value,
      );
      assert.equal(
        await ui.evaluate(
          () => document.querySelector(".wallet-results select").value,
        ),
        id,
      );
      await ui.find(".wallet-row", "Moneychanger fee");
      await ui.click(".wallet-row", "Moneychanger fee");
      await ui.find(".wallet-detail", "24 gp");
      await ui.absent(".wallet-detail .wallet-pair");
      await ui.resize(320);
      console.log(
        "PASS 14.5 correction history, filters, purse transfer, private storage, local treasury fee and read-only entries",
      );
    },
    "wallet-ui",
  );
} finally {
  await app.close();
}
