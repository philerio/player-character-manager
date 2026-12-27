import assert from "node:assert/strict";
import { campaign } from "./campaign.mjs";
import { checkWorld } from "./world-client.mjs";

const app = await campaign();
try {
  const dm = await app.login("dm");
  async function prepare(role, amount) {
    const user = {
      sessionToken: await app.login(role),
      characterId: role + "-character",
    };
    await app.call("sheet.update", {
      ...user,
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
        currentHp: 8,
        maximumHp: 8,
        armorClass: 0,
        race: "Human",
        alignment: "Neutral",
      },
    });
    const { accountId, version } = await app.call("finance.read", user);
    await app.call("finance.post", {
      ...user,
      accountId,
      version,
      commandId: "travel-money",
      kind: "income",
      amount,
      coin: "gp",
      label: "Circle test",
    });
    await app.call("world.move", {
      ...user,
      sessionToken: dm,
      operation: "place",
      expectedVersion: 0,
      target: { hexId: "damocles/I5", siteId: "printed/I5" },
      commandId: crypto.randomUUID(),
    });
    return user;
  }
  const a = await prepare("player", 650),
    b = await prepare("other", 415);
  const team = (who) => app.call("world.party", who);
  const change = async (who, operation, rest) =>
    app.call("world.party.change", {
      ...who,
      operation,
      stamp: (await team(who)).stamp,
      commandId: crypto.randomUUID(),
      ...rest,
    });
  await change(a, "invite", { name: "Test other" });
  await change(b, "accept", { invite: (await team(b)).invitations[0].id });
  const inspect = (who, run) =>
    checkWorld(
      app,
      who,
      async (ui) => {
        await ui.locate("I5");
        await ui.click(".settlement-open", "Visit Damocles");
        await ui.click(".service-door", "Teleportation circle");
        await ui.find(".circle-fare", "1,000 gp");
        await run(ui);
      },
      "circle",
    );
  await inspect("player", async (ui) => {
    await ui.click(".return-services", "Leave ");
    await ui.click(".service-door", "Teleportation circle");
    await ui.find(".circle-fare", "1,000 gp");
    await ui.input(".circle-travel select", "printed/A2");
    await ui.input(".circle-person input[type=number]", "400");
    await ui.find(".circle-person", "600 gp");
    await ui.resize(320);
    assert(
      await ui.evaluate(() => {
        const d = document.querySelector(".circle-travel");
        return d.scrollWidth <= d.clientWidth + 1;
      }),
    );
    await ui.resize(390);
    await ui.capture("split", ".circle-travel");
    await ui.click(".circle-main", "Review trip");
    await ui.click(".circle-main", "Request approval");
    await ui.find(".circle-travel", "Waiting for Test other");
  });
  assert.equal((await app.call("finance.read", a)).balance.gp, 650);
  await app.call("world.site.save", {
    sessionToken: dm,
    siteId: "printed/I5",
    expectedVersion: 0,
    commandId: "circle-visit",
    details: {
      name: "Damocles",
      kind: "City",
      hexId: "damocles/I5",
      notes: "",
      panorama: {
        open: true,
        culture: "Lowland",
        entries: [{ id: "market", type: "Provisioner" }],
      },
    },
  });
  await inspect("other", async (ui) => {
    await ui.find(".circle-travel", "Varum");
    await ui.capture("approve", ".circle-travel");
    await ui.click(".circle-main", "Approve 400 gp");
    await ui.find(".circle-secondary", "Withdraw approval");
  });
  assert.equal((await app.call("finance.read", b)).balance.gp, 415);
  const restore = async () =>
    app.checkRestore(3, {
      outbox: await app.db
        .prepare("SELECT count(*) AS n FROM notification_outbox")
        .first("n"),
      reopen: true,
    });
  await app.restart();
  await inspect("player", async (ui) => {
    await ui.resize(1366);
    await ui.find(".circle-main", "Teleport now");
    await ui.capture("depart", ".circle-travel");
    await ui.click(".circle-main", "Teleport now");
    await ui.find(
      '.atlas-selection[data-hex-id="damocles/A2"]',
      "Arrived by teleportation circle",
    );
    await ui.find(".settlement-open", "Visit Varum");
  });
  await restore();
  for (const [who, amount] of [
    [a, 50],
    [b, 15],
  ]) {
    assert.equal((await app.call("finance.read", who)).balance.gp, amount);
    assert.equal(
      (await app.call("world.location", who)).current.siteId,
      "printed/A2",
    );
  }
  console.log(
    "PASS phone split, companion approval, desktop departure, purse charges and restored locations",
  );
} finally {
  await app.close();
}
