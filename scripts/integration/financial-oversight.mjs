// The disposable campaign contains two players, three characters and one territory.
import assert from "node:assert/strict";
import { campaign } from "./campaign.mjs";
import { client } from "./client.mjs";
const app = await campaign(process.argv[2]);
const dm = await client(app.origin, "dm");
const size = (width) =>
  dm.send("Emulation.setDeviceMetricsOverride", {
    width,
    height: 840,
    mobile: width < 760,
    deviceScaleFactor: 1,
  });
async function fits() {
  for (const width of [320, 390, 1280]) {
    await size(width);
    assert(
      await dm.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
      "Horizontal overflow at " + width,
    );
  }
}
const open = (sessionToken, characterId) =>
  app.call("finance.open", { sessionToken, characterId, collect: false });
try {
  const player = await app.login("player"),
    other = await app.login("other");
  const pc = { sessionToken: player, characterId: "player-character" };
  const purse = await open(player, pc.characterId);
  const payee = await open(other, "other-character");
  await app.call("finance.post", {
    ...pc,
    accountId: purse.accountId,
    version: purse.version,
    kind: "income",
    label: "Treasure from the hills",
    amount: 19,
    coin: "gp",
    commandId: "start",
  });
  await app.call("finance.obligation", {
    sessionToken: other,
    characterId: "other-character",
    accountId: payee.accountId,
    version: payee.version,
    kind: "request",
    debtorId: purse.accountId,
    debtorName: "Test player",
    coins: { pp: 0, gp: 4, sp: 0, cp: 0 },
    description: "Winter lodgings",
    commandId: "lodging",
  });
  const start = app.responses.length;
  await size(1280);
  await dm.signIn();
  await dm.nav("Administration");
  await dm.click(".dm-tools .dm-funds button", "Financial oversight");
  await dm.find(".dm-tools .dm-wallet-row", "Unopened wallet");
  await dm.click(".dm-tools .dm-unsettled input");
  await dm.find(".dm-tools .dm-bills-toggle", "1 open");
  assert.equal(
    await dm.evaluate(
      () => document.querySelectorAll(".dm-tools .dm-financial-record").length,
    ),
    2,
  );
  await fits();
  await dm.click(".dm-tools .dm-funds button", "Close financial oversight");
  await dm.evaluate(() => {
    const el = document.querySelector(".dm-directory input");
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    ).set.call(el, "Test player");
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await dm.click(".dm-directory .dm-link", "Test player");
  await dm.click(".dm-highlight .dm-funds button", "Finances");
  await dm.find(".dm-highlight .dm-wallet-row", "19 gp");
  assert.equal(
    await dm.evaluate(
      () =>
        document.querySelectorAll(".dm-highlight .dm-financial-record").length,
    ),
    1,
  );
  await dm.click(".dm-highlight .dm-bills-toggle", "1 open");
  await dm.find(".dm-bill", "Winter lodgings");
  await dm.click(".dm-bill button", "History");
  await dm.find(".dm-bill", "Requested 4 gp");
  await fits();
  await dm.click(".dm-wallet-row button", "View ledger");
  await dm.find(".full-ledger-modal", "Treasure from the hills");
  await dm.click(".full-ledger-modal .modal-close");
  assert(
    !app.responses
      .slice(start)
      .some((r) =>
        [
          "finance.open",
          "finance.read",
          "finance.obligation",
          "finance.post",
          "finance.transfer",
          "finance.adjustTreasury",
          "bootstrap",
          "mail.change",
        ].includes(r.action),
      ),
  );
  await dm.click(".dm-treasury-row button", "Adjust");
  await fits();
  await dm.evaluate(() => {
    window.confirm = (question) => {
      window.checkedAdjustment = question;
      return false;
    };
  });
  const submit = () =>
    dm.submit(".dm-treasury-row form", {
      amount: 7,
      reason: "Bridge repair grant",
    });
  await submit();
  assert.match(
    await dm.evaluate(() => window.checkedAdjustment),
    /Add 7 gp to .*treasury.*Test player.*\nBridge repair grant/,
  );
  assert(
    !app.responses
      .slice(start)
      .some((r) => r.action === "finance.adjustTreasury"),
  );
  await dm.evaluate(() => {
    window.confirm = () => true;
  });
  await submit();
  await dm.find(".dm-treasury-row", "7 gp");
  await dm.click(".dm-treasury-row button", "View ledger");
  await dm.find(".full-ledger-modal", "Bridge repair grant");
  await dm.click(".full-ledger-modal .modal-close");
  await dm.click(".dm-wallet-row:not(.dm-treasury-row) button", "Adjust");
  await dm.submit(".dm-wallet-row:not(.dm-treasury-row) form", {
    amount: 3,
    reason: "Scouting bonus",
  });
  await dm.find(".dm-wallet-row:not(.dm-treasury-row)", "22 gp");
  await dm.find(".character-identity", "Dungeon Master");
  const saved = await app.call("finance.snapshot", pc);
  assert.equal(saved.balance.gp, 22);
  assert.equal(saved.openObligations, 1);
  assert(Object.values(saved.treasuries).some((t) => t.gp === 7));
  assert.equal(saved.transactions[0].note, "Scouting bonus");
  assert.equal(
    app.responses
      .slice(start)
      .filter((r) => r.action === "finance.adjustTreasury").length,
    1,
  );
  assert.equal(
    app.responses.slice(start).filter((r) => r.action === "finance.post")
      .length,
    1,
  );
  await app.checkRestore(3, { outbox: 0, reopen: true });
  console.log(
    "PASS 06.6 read-only inspection, open bills, scoped ledger, phone widths, canceled and confirmed adjustments, untouched player decision and restore",
  );
} catch (error) {
  console.log(
    await dm.evaluate(() => document.body.innerText.slice(0, 1300)),
    app.responses.slice(-6).map((r) => [r.action, r.status]),
  );
  throw error;
} finally {
  await dm.close();
  await app.close();
}
