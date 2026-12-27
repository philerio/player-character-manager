import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

const characterId = "player-character";
async function until(check, label) {
  for (let i = 0; i < 120; i++) {
    if (await check()) return;
    await delay(100);
  }
  throw Error("Timed out waiting for " + label);
}
export async function gameplay(app, player, dm) {
  const sessionToken = await app.login("player"),
    gm = await app.login("dm");
  const read = (token, action, id = characterId, expected = 200) =>
    app.call(action, { characterId: id, sessionToken: token }, true, expected);
  const notes = async () => (await read(gm, "journal-status")).journal;
  const byTitle = async (title) =>
    (await notes()).filter((e) => e.title === title);
  const own = await app.call("account-roster", { sessionToken }, true);
  assert.deepEqual(
    own.characters.map((c) => c.characterId),
    [characterId, "second"],
  );
  assert.equal(own.players.length, 0);
  await read(sessionToken, "journal-status", "other-character", 403);
  await app.call("backend.status", { sessionToken }, true, 403);
  await app.call("finance.wallets", { sessionToken }, false, 403);
  const map = await read(sessionToken, "territory-status");
  assert(
    !JSON.stringify(map).includes("Private trail") &&
      !JSON.stringify(map).includes("DM secret"),
  );
  assert(
    JSON.stringify(await read(gm, "territory-status")).includes("DM secret"),
  );
  assert.equal(
    await player.evaluate(
      () =>
        document.querySelectorAll(
          ".dm-player-button,.mobile-nav [aria-label='Players']",
        ).length,
    ),
    0,
  );
  console.log("PASS permissions and private projections");

  await player.click(".wallet-actions button", "Add funds");
  await player.submit(".transaction-modal form", {
    amount: 25,
    label: "Integration reward",
  });
  await player.find(".wallet-row", "Integration reward");
  assert.equal(
    await player.evaluate(
      () =>
        document.querySelector('[data-coin="gp"]').textContent.split(" ")[0],
    ),
    "25",
  );
  const wallets = (await app.call("finance.wallets", { sessionToken: gm }))
    .wallets;
  const wallet = wallets.find((w) => w.characterId === characterId);
  assert.equal(wallet.balance.gp, 25);
  assert.equal(wallet.total, 1);
  assert.equal(wallets.length, 500);
  assert.equal(
    (
      await app.db
        .prepare("SELECT count(*) n FROM ledger_entries WHERE account_id=?")
        .bind(wallet.accountId)
        .first()
    ).n,
    1,
  );
  await dm.reopen();
  await dm.nav("Players");
  await dm.find(".dm-wallets input[type=search]");
  await dm.evaluate(() => {
    const input = document.querySelector(".dm-wallets input[type=search]");
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    ).set.call(input, "Test player");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await dm.find(".dm-wallet-row", "Test player");
  await dm.evaluate(() => {
    const row = [...document.querySelectorAll(".dm-wallet-row")].find(
      (row) => row.querySelector("strong").textContent === "Test player",
    );
    row.querySelector("button").click();
  });
  await dm.find(".full-ledger-modal", "Integration reward");
  await dm.click(".full-ledger-modal .modal-close");
  await dm.select("Test player");
  await dm.ready("Test player");
  await dm.find(".wallet-row", "Integration reward");
  console.log("PASS player funding and DM ledger review");

  // Hold a committed reply in the test server, then change the selection.
  const hold = Promise.withResolvers();
  let committed = false;
  app.intercept(async (result) => {
    if (result.action === "journal.create" && result.status === 200) {
      committed = true;
      await hold.promise;
    }
  });
  try {
    await player.nav("Journal");
    await player.click(".page-title-actions button", "Add Entry");
    await player.submit(".journal-modal form", {
      title: "Gate watch",
      notes: "Before switching",
    });
    await until(() => committed, "journal commit");
    await player.nav("Wallet");
    await player.select("Zelda");
    await player.ready("Zelda");
  } finally {
    app.intercept(null);
    hold.resolve();
  }
  await player.nav("Journal");
  await player.find(".empty-journal,.journal-grid");
  assert(
    !(await player.evaluate(() =>
      document.body.innerText.includes("Gate watch"),
    )),
  );
  assert(
    !(await read(gm, "journal-status", "second")).journal.some(
      (e) => e.title === "Gate watch",
    ),
  );
  await player.nav("Wallet");
  await player.select("Test player");
  await player.ready("Test player");
  await player.nav("Journal");
  await player.find(".journal-entry", "Gate watch");
  assert.equal((await byTitle("Gate watch")).length, 1);
  console.log("PASS in-flight save stayed with the original character");

  await dm.click(".dm-record button", "Data and saves");
  await dm.click(".workflow-status button", "Refresh now");
  await dm.find(".workflow-status button", "Refresh now");
  await dm.click(".dm-record button", "Back to details");
  await dm.click(".pc-info-tools button", "Journal");
  const edit = '.journal-edit-button[aria-label="Edit Gate watch"]';
  await dm.click(edit);
  await player.click(edit);
  await player.submit(".journal-modal form", { notes: "Player confirmed" });
  await until(
    async () => (await byTitle("Gate watch"))[0]?.notes === "Player confirmed",
    "player edit",
  );
  await dm.submit(".journal-modal form", { notes: "DM conflicting draft" });
  await dm.find(".data-error-note,.journal-modal [role=alert]");
  assert.equal((await byTitle("Gate watch"))[0].notes, "Player confirmed");
  assert(
    await dm.evaluate(
      () =>
        document.body.innerText.includes("DM conflicting draft") ||
        document.querySelector(".journal-modal textarea")?.value ===
          "DM conflicting draft",
    ),
  );
  console.log("PASS conflicting DM edit retained, player record unchanged");

  await player.send("Network.emulateNetworkConditions", {
    offline: true,
    latency: 0,
    downloadThroughput: 0,
    uploadThroughput: 0,
  });
  await player.click(".page-title-actions button", "Add Entry");
  await player.submit(".journal-modal form", {
    title: "Offline entry",
    notes: "Device draft",
  });
  await player.find(".journal-entry", "Offline entry");
  await delay(2900);
  assert.equal((await byTitle("Offline entry")).length, 0);
  await player.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: 80,
    downloadThroughput: 625000,
    uploadThroughput: 125000,
  });
  await until(
    async () => (await byTitle("Offline entry")).length === 1,
    "offline recovery",
  );
  await player.leave();
  await dm.leave();
  await app.restart();
  await player.login();
  await player.find(".wallet-row", "Integration reward");
  await player.nav("Journal");
  await player.find(".journal-entry", "Offline entry");
  await player.find(".journal-entry", "Player confirmed");
  assert.equal((await byTitle("Offline entry")).length, 1);
  assert.equal((await byTitle("Gate watch")).length, 1);
  console.log(
    "PASS offline edit, service restart, clean sign-in and confirmed wallet and journal",
  );
}
