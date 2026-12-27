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
        currentHp: 7,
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
      commandId: "recruit-money",
      kind: "income",
      amount,
      coin: "gp",
      label: "Recruitment test",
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
  const pc = await prepare("player", 850);

  const { sheetRevision, revision, today } = await app.call(
    "progress.read",
    pc,
  );
  await app.call("progress.change", {
    ...pc,
    sheetRevision,
    expectedRevision: revision,
    commandId: "start-training",
    change: { kind: "start", slot: 1, amount: 2001 },
  });
  // A fixed saved offer keeps the browser assertions independent of the daily dice.
  const offer = {
    characterId: pc.characterId,
    playerId: "player",
    offerId: "city-offer",
    rollDate: today,
    recruitmentSite: "printed/I5",
    quantity: 4,
    percentileRoll: 31,
    quantityRoll: 2,
    soldierType: "footman, light",
    status: "available",
    wageGpPerSoldier: 1,
  };
  await app.db
    .prepare(
      "INSERT INTO records(kind,id,character_id,updated_at,data) VALUES ('recruitment',?,?,?,?)",
    )
    .bind(
      offer.offerId,
      pc.characterId,
      new Date().toISOString(),
      JSON.stringify(offer),
    )
    .run();
  await app.call("world.site.save", {
    sessionToken: dm,
    siteId: "printed/I5",
    expectedVersion: 0,
    commandId: "prepare-recruiter",
    details: {
      name: "Damocles",
      kind: "City",
      hexId: "damocles/I5",
      notes: "",
      panorama: {
        open: true,
        culture: "Lowland",
        entries: [
          {
            id: "recruit",
            type: "Recruitment",
            name: "City Guard",
            profile: { name: "Hale", description: "Private note" },
          },
          {
            id: "academy",
            type: "Training",
            name: "Academy",
            profile: { name: "Fenn" },
          },
        ],
      },
    },
  });
  await checkWorld(
    app,
    "player",
    async (ui) => {
      await ui.locate("I5");
      await ui.click(".settlement-open", "Visit Damocles");
      const services = () => ui.click(".return-services", "Leave ");
      const fit = async () =>
        assert(
          await ui.evaluate(() => {
            const d = document.querySelector(".settlement-view");
            return d.scrollWidth <= d.clientWidth + 1;
          }),
        );
      await ui.click(".service-door", "City Guard");
      await ui.click(".visitor-service button", "Seek henchmen");
      await ui.find(".chat-intro", "City Guard");
      assert.match(
        await ui.evaluate(
          () => document.querySelector('[aria-label="Chat message"]').value,
        ),
        /henchman/,
      );
      await ui.click('[aria-label="Close chats"]');
      await ui.click(".visitor-service button", "Hire specialists");
      await ui.click(".recruiter label", "Weapon maker");
      await ui.input('.recruiter input:not([type="radio"])', "Wren");
      await ui.resize(320);
      await fit();
      await ui.capture("specialists", ".settlement-view");
      await ui.click(".recruiter button", "Hire for 100 gp/month");
      await ui.find(".recruiter .service-receipt", "Wren");
      await services();
      await ui.click(".service-door", "City Guard");
      await ui.click(".visitor-service button", "Recruit troops");
      await ui.click(".recruiter button", "Check today");
      await ui.find(".recruiter", "4 × footman, light");
      await ui.input(".recruiter input", "Gate Watch");
      await ui.input(".recruit-kit select", "Leather armor");
      await ui.find(".recruiter", "13 gp");
      await ui.find(".recruiter button", "Pay 24 gp");
      await fit();
      await ui.resize(390);
      await ui.capture("troops", ".settlement-view");
      await ui.click(".recruiter button", "Pay 24 gp");
      await ui.find(".recruiter .service-receipt", "Gate Watch");
      await services();
      await ui.click(".service-door", "Academy");
      await ui.click(".visitor-service button", "View training");
      await ui.find(".trainer button", "Request training");
      await fit();
      await ui.capture("training", ".settlement-view");
      await ui.click(".trainer button", "Request training");
      await ui.find(".trainer", "Awaiting DM approval");
      await ui.click('[aria-label="Close settlement"]');
      await ui.nav("Hirelings");
      await ui.find("button.house-row", "Wren");
      await ui.click(".household nav button", "Fighting forces");
      await ui.find("button.house-row", "Gate Watch");
    },
    "recruitment",
  );
  await app.checkRestore(3, {
    outbox: await app.db
      .prepare("SELECT count(*) AS n FROM notification_outbox")
      .first("n"),
    reopen: true,
  });

  const { balance } = await app.call("finance.read", pc);
  assert.equal(balance.gp, 826);
  const book = await app.call("progress.read", { ...pc, sessionToken: dm });
  assert.equal(book.state.requests[0].trainer, "Damocles · Academy · Fenn");
  console.log(
    "PASS recruitment, henchman chat, specialist wages, training request and backup recovery",
  );
} finally {
  await app.close();
}
