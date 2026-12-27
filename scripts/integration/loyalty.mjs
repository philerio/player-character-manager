// Disposable campaign only. No private check is rolled against live data.
import assert from "node:assert/strict";
import { campaign } from "./campaign.mjs";
import { checkWorld } from "./world-client.mjs";

const app = await campaign();
try {
  const characterId = "player-character",
    player = await app.login("player");
  const hire = async (data) =>
    (
      await app.call("retainer.create", {
        sessionToken: player,
        commandId: crypto.randomUUID(),
        characterId,
        amount: 30,
        costCoin: "gp",
        wageFrequency: "monthly",
        ...data,
      })
    ).retainer.retainerId;
  const id = await hire({
    type: "force",
    name: "River guard",
    role: "Footman, light",
    hiringDate: "2026-10-01",
    roster: [{ soldierType: "Footman, light", men: 30 }],
  });
  await hire({ type: "individual", name: "Edmund", role: "Scout" });
  const note = "Held the ford while the lord escaped.";
  const saved = () =>
    app.db
      .prepare("SELECT count(*) FROM settings WHERE key LIKE 'dm.loyalty.%'")
      .first("count(*)");
  assert.equal(await saved(), 0);
  await checkWorld(
    app,
    "dm",
    async (ui) => {
      await ui.click('.desktop-nav [aria-label="DM Home"]');
      await ui.input(".dm-directory input", "Test player");
      await ui.click(".dm-directory .dm-link", "Test player");
      await ui.click(".dm-highlight button", "Loyalty");
      const pop = ".loyalty-panel";
      await ui.input(pop + " select", id);
      await ui.find(pop + " h2", "River guard");
      await ui.click(pop + " button", "Morale");
      await ui.input(".loyalty-adjust input", "-10");
      await ui.click(pop + " button", "Roll d100");
      await ui.find(".loyalty-result", "Morale ·");
      assert.equal(await saved(), 0);
      await ui.click(pop + " summary");
      await ui.submit(pop + " form", { base: "68", since: "2024-01-01", note });
      await ui.find(pop + " details", "Private record saved");
      await ui.click(pop + " summary");
      await ui.capture("desktop", pop);
      await ui.resize(390);
      await ui.click(pop + " button", "Loyalty");
      await ui.click(pop + " button", "Roll d100");
      await ui.find(".loyalty-result", "Loyalty ·");
      await ui.capture("check", pop);
      assert(
        await ui.evaluate(
          () =>
            document.querySelector("dialog[open]").scrollWidth <=
            document.querySelector("dialog[open]").clientWidth + 1,
        ),
      );
      await ui.click('[aria-label="Close loyalty"]');
      await ui.absent(pop);
      await ui.click(".dm-highlight button", "Details");
      await ui.click(".pc-info-tools button", "Hirelings");
      await ui.click(".household nav button", "Fighting forces");
      await ui.click("button.house-row", "River guard");
      await ui.click(".house-profile button", "Loyalty");
      await ui.find(pop + " blockquote", note);
      assert.equal(
        await ui.evaluate(
          () => document.querySelector(".loyalty-adjust input").value,
        ),
        "0",
      );
      await ui.click('[aria-label="Close loyalty"]');
      assert(
        !(
          await ui.evaluate(() =>
            JSON.stringify([localStorage, sessionStorage]),
          )
        ).includes(note),
      );
    },
    "loyalty",
  );
  await checkWorld(
    app,
    "player",
    async (ui) => {
      await ui.nav("Hirelings");
      await ui.click(".household nav button", "Fighting forces");
      await ui.click("button.house-row", "River guard");
      await ui.find(".house-profile", "River guard");
      assert.doesNotMatch(
        await ui.evaluate(() => document.body.innerText),
        /loyalty|morale|Held the ford/i,
      );
    },
    "loyalty",
  );
  assert.equal(await saved(), 1);
  await app.checkRestore(3, {
    reopen: true,
    outbox: await app.db
      .prepare("SELECT count(*) AS n FROM notification_outbox")
      .first("n"),
  });
  const address = { characterId, retainerId: id };
  const restored = await app.call("loyalty.read", {
    sessionToken: await app.login("dm"),
    ...address,
  });
  assert.deepEqual(restored.profile, {
    base: 68,
    since: "2024-01-01",
    note,
    version: 1,
  });
  await app.call(
    "loyalty.read",
    { sessionToken: await app.login("player"), ...address },
    false,
    403,
  );
  console.log(
    "PASS private checks, explicit saves, DM and player views, mobile width and restore",
  );
} finally {
  await app.close();
}
