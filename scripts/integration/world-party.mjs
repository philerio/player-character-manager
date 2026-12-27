import assert from "node:assert/strict";
import { campaign } from "./campaign.mjs";
import { checkWorld } from "./world-client.mjs";

const app = await campaign();
try {
  const dm = await app.login("dm");
  const pc = async (role) => {
    const base = {
      characterId: role + "-character",
      sessionToken: await app.login(role),
    };
    await app.call("sheet.update", {
      ...base,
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
    await app.call("finance.read", base);
    await app.call("world.move", {
      ...base,
      sessionToken: dm,
      operation: "place",
      target: {
        hexId: "damocles/M4",
        cellKey: role === "player" ? "4.4" : "2.0",
      },
      expectedVersion: 0,
      commandId: crypto.randomUUID(),
    });
    return base;
  };
  const a = await pc("player"),
    b = await pc("other");
  const board = (who) => app.call("world.party", who);
  const change = async (who, operation, extra = {}) =>
    app.call("world.party.change", {
      ...who,
      commandId: crypto.randomUUID(),
      operation,
      stamp: (await board(who)).stamp,
      ...extra,
    });
  await app.call("retainer.create", {
    ...a,
    commandId: "force",
    type: "force",
    name: "Keep Guard",
    role: "Footman, heavy",
    amount: 30,
    costCoin: "gp",
    wageFrequency: "monthly",
    hiringDate: "2026-10-01",
    roster: [{ soldierType: "Footman, heavy", men: 100, armor: "Chain mail" }],
  });
  await change(b, "invite", { name: "Test player" });
  await checkWorld(
    app,
    "player",
    async (ui) => {
      await ui.find('[data-current-hex="M4"]');
      await ui.click(".party-toggle", "1 invitation");
      await ui.find(".party-invite", "Test other");
      await ui.click(".party-invite button", "Join party");
      await ui.find(".party-panel", "Test other leads");
      await ui.click(".party-squads");
      await ui.find(".party-unit", "Chain mail");
      await ui.input(".party-unit input", "100");
      await ui.click(".party-panel button", "Save squads");
      await ui.find(".party-toggle", "100 soldiers");
      await ui.resize(320);
      await ui.resize(390);
      await ui.capture("joined", ".party-panel");
      await change(b, "promote", {
        token: (await board(b)).members.find((p) => !p.self).token,
      });
      await ui.click(".party-refresh");
      await ui.find(".party-panel", "You lead");
      await ui.click(".party-toggle", "2 PCs");
      await ui.locate("G4");
      await ui.click(".atlas-selection .route-trigger", "Travel here");
      await ui.find(".walking-route", "M4");
      await ui.find(".march-preview", "17.1 mi/day");
      await ui.find(".route-overlay");
      await ui.find('.atlas-art canvas[data-ready="true"]');
      await ui.resize(320);
      await ui.resize(390);
      await ui.capture("march", ".walking-route");
      await ui.click(".walk-confirm button", "Start walk");
      await ui.click(".walk-confirm button", "Confirm departure");
      await ui.find(".walk-progress", "End journey");
      await ui.find(".walk-progress .party-toggle", "2 PCs");
      await ui.absent(".transport-toggle");
      assert.equal((await app.call("world.location", b)).walk.state, "walking");
    },
    "party",
  );
  await app.checkRestore(3, {
    outbox: await app.db
      .prepare("SELECT count(*) AS n FROM notification_outbox")
      .first("n"),
    reopen: true,
  });
  await checkWorld(
    app,
    "player",
    async (ui) => {
      await ui.find(".walk-progress", "End journey");
      await ui.click(".party-toggle", "2 PCs");
      await ui.resize(1366);
      await ui.find(".party-panel", "You lead");
      await ui.find(".walk-marker");
      await ui.find('.atlas-art canvas[data-ready="true"]');
      await ui.capture("travelling", ".party-panel");
      await ui.click(".party-actions button", "Leave party");
      await ui.click(".party-confirm button", "Confirm");
      await ui.find(".walk-progress", "End journey");
      await ui.find(".walk-progress:not(:has(.party-toggle))");
      await ui.click(".walk-progress button", "End journey");
      await ui.click(".end-question button", "End journey");
      await ui.find(".regional-explore");
      assert.equal((await app.call("world.location", b)).walk.state, "walking");
      assert.equal((await board(a)).units[0].assigned, 100);
    },
    "party",
  );
  console.log(
    "PASS 09.7 party invitation, squads, leadership, large-force preview, restore, independent split and ending in place",
  );
} finally {
  await app.close();
}
