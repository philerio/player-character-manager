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
    roster: [{ soldierType: "Footman, heavy", men: 17, armor: "Chain mail" }],
  });
  await checkWorld(
    app,
    "player",
    async (ui) => {
      await ui.find(".atlas-art");
      await ui.locate("M4");
      await ui.click(".party-toggle", "Travel party");
      await ui.find(".party-nearby .party-card", "Test other");
      await ui.find(".party-troops .party-card", "17");
      await ui.absent(".party-panel input");
      await ui.click(".party-troops .party-card", "Keep Guard");
      await ui.find(".party-toggle", "17 soldiers");
      await ui.find(".party-card[aria-pressed=true]", "Keep Guard");
      for (const width of [390, 1440]) {
        await ui.resize(width);
        await ui.capture("Party-" + width, ".party-panel");
      }
      await ui.click(".party-nearby .party-card", "Test other");
      await ui.find(".party-panel", "You lead");
      await ui.find(".party-row", "Invited");
      const [invitation] = (await board(b)).invitations;
      assert(invitation.here);
      await change(b, "accept", { invite: invitation.id });
      const next = await board(a);
      assert.equal(next.members.length, 2);
      assert(next.members[0].self && next.members[0].leader);
      assert.equal(next.members[0].soldiers, 17);
      await ui.click(".party-refresh");
      await ui.find(".party-toggle", "2 PCs");
      await ui.find(".party-row", "Test other");
      await ui.click(".party-troops .party-card");
      await ui.find(".party-troops [aria-pressed=false]");
      assert.equal((await board(a)).units[0].assigned, 0);
    },
    "party-cards",
  );
  console.log(
    "PASS invites, leadership and all 17 soldiers on mobile and desktop",
  );
} finally {
  await app.close();
}
