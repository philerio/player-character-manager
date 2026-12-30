import assert from "node:assert/strict";
import { campaign } from "./campaign.mjs";
import { checkWorld } from "./world-client.mjs";

const app = await campaign();
try {
  const dm = await app.login("dm");
  const pc = {
    sessionToken: await app.login("player"),
    characterId: "player-character",
  };
  await app.call("sheet.update", {
    ...pc,
    section: "basics",
    expectedRevision: 1,
    commandId: "complete",
    changes: {
      strength: 18,
      intelligence: 14,
      wisdom: 12,
      dexterity: 16,
      constitution: 15,
      charisma: 11,
      currentHp: 7,
      maximumHp: 8,
      armorClass: 0,
      race: "Human",
      alignment: "Neutral",
    },
  });
  const { accountId, version } = await app.call("finance.read", pc);
  await app.call("finance.post", {
    ...pc,
    accountId,
    version,
    commandId: "silver",
    kind: "income",
    amount: 1000,
    coin: "sp",
    label: "Silver",
  });
  await app.call("world.move", {
    ...pc,
    sessionToken: dm,
    operation: "place",
    expectedVersion: 0,
    target: { hexId: "damocles/I5", siteId: "printed/I5" },
    commandId: "visit",
  });
  await checkWorld(
    app,
    "player",
    async (ui) => {
      await ui.locate("I5");
      await ui.click(".settlement-open", "Visit Damocles");
      await ui.click(".service-door", "Moneychanger");
      await ui.click(".visitor-service button", "Exchange currency");
      await ui.find(".counter-balances", "1,000 sp");
      await ui.input('.moneychanger [name="sp"]', "1000");
      await ui.find(".counter-preview", "48 gp");
      await ui.find(".counter-preview", "2 gp");
      await ui.capture("exchange", ".settlement-view");
      const fit = async () =>
        assert(
          await ui.evaluate(() => {
            const d = document.querySelector(".settlement-view");
            return d.scrollWidth <= d.clientWidth + 1;
          }),
        );
      await ui.resize(320);
      await fit();
      await ui.click(".moneychanger .service-buy", "Confirm exchange");
      await ui.find(".service-receipt", "Received 48 gp");
      await ui.click(".counter-tabs button", "Deposit");
      await ui.input('.moneychanger [name="gp"]', "25");
      await ui.find(".counter-preview", "23 gp");
      await ui.click(".moneychanger .service-buy", "Confirm deposit");
      await ui.find(".service-receipt", "Deposited 25 gp");
      await ui.click(".counter-tabs button", "Withdraw");
      await ui.click(".counter-enter button", "All");
      await ui.find(".counter-preview", "24 gp");
      await fit();
      await ui.resize(390);
      await ui.capture("withdraw", ".settlement-view");
      await ui.click(".moneychanger .service-buy", "Confirm withdrawal");
      await ui.find(".service-receipt", "Received 24 gp");
      await ui.find(".counter-balances", "47 gp");
      await ui.click(".counter-tabs button", "Deposit");
      await ui.input('.moneychanger [name="gp"]', "2");
      await ui.click(".moneychanger .service-buy", "Confirm deposit");
      await ui.find(".service-receipt", "Deposited 2 gp");
    },
    "moneychanger",
  );
  await checkWorld(
    app,
    "dm",
    async (ui) => {
      await ui.nav("Administration");
      await ui.click(".decision-tools button", "Settlements & places");
      await ui.click(".resale-settings summary", "Moneychangers");
      await ui.input(".resale-settings[open] input", "3");
      await ui.click(".resale-settings[open] button", "Save exchange fee");
      await ui.find(
        ".resale-settings[open] [role=status]",
        "Exchange fee saved",
      );
    },
    "moneychanger",
  );
  await app.checkRestore(3, {
    outbox: await app.db
      .prepare("SELECT count(*) AS n FROM notification_outbox")
      .first("n"),
    reopen: true,
  });
  assert.deepEqual((await app.call("finance.read", pc)).balance, {
    pp: 0,
    gp: 45,
    sp: 0,
    cp: 0,
  });
  const stored = await app.call("gear.storage", pc);
  assert.equal(stored.deposits[0].balance.gp, 2);
  assert.deepEqual(stored.locations, []);
  assert.equal(
    (await app.call("world.exchangeRate", { sessionToken: dm })).percent,
    3,
  );
  console.log(
    "PASS automatic city counter, mobile exchange, deposits, withdrawals, DM fee setting and restored ledgers",
  );
} finally {
  await app.close();
}
