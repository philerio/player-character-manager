import assert from "node:assert/strict";
import { campaign } from "./campaign.mjs";
import { checkWorld } from "./world-client.mjs";
const app = await campaign();
try {
  const characterId = "player-character",
    pc = { characterId, sessionToken: await app.login("player") },
    dm = await app.login("dm");
  const origin = { hexId: "damocles/D14", siteId: "printed/D14" },
    destination = { hexId: "damocles/G16", siteId: "printed/G16" };
  async function prepare(pc) {
    await app.call("sheet.update", {
      ...pc,
      commandId: "ready",
      expectedRevision: 1,
      section: "basics",
      changes: {
        strength: 16,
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
        weightLb: 160,
        heightInches: 72,
      },
    });
    await app.call("finance.open", { ...pc, collect: false });
    const { accountId, version } = await app.call("finance.read", pc);
    await app.call("finance.post", {
      ...pc,
      accountId,
      version,
      commandId: "fare",
      kind: "income",
      amount: 200,
      coin: "sp",
      label: "Passage",
    });
    await app.call("world.move", {
      characterId: pc.characterId,
      sessionToken: dm,
      operation: "place",
      expectedVersion: 0,
      commandId: crypto.randomUUID(),
      target: origin,
    });
  }
  await prepare(pc);
  const other = {
    characterId: "other-character",
    sessionToken: await app.login("other"),
  };
  await prepare(other);
  const visitPort = async (ui, label = "Docks") => {
    await ui.locate("D14");
    await ui.click(".settlement-open", "Visit");
    await ui.click(".service-door", label);
  };
  const tickets = async (ui) => {
    await visitPort(ui);
    await ui.click(".visitor-service button", "Arrange passage");
  };
  const folder = "water";
  await checkWorld(
    app,
    "dm",
    async (ui) => {
      await ui.locate("D14");
      await ui.click(".water-toggle");
      await ui.click(".water-panel button", "New water route");
      const field = (name, value) =>
        ui.input('.water-panel [name="' + name + '"]', value);
      await field("name", "Western passage");
      await field("from", origin.hexId);
      await field("to", destination.hexId);
      await field("miles", "90");
      await ui.click('.water-panel input[value="Small merchant"]');
      await ui.click('.water-panel input[name="service"]');
      await ui.click('.water-panel input[name="dangerous"]');
      await ui.click('.water-panel input[name="open"]');
      await ui.resize(320);
      await ui.resize(1366);
      await ui.capture("route", '.water-panel [type="submit"]');
      await ui.click('.water-panel [type="submit"]');
      await ui.find(".water-panel", "Water route saved");
      await ui.click(".water-panel button", "Assign vessel");
      await field("name", "Morning Star");
      await field("owner", characterId);
      await field("port", origin.hexId);
      await field("vessel", "Small merchant");
      await ui.click('.water-panel [type="submit"]');
      await ui.find(".water-panel", "Vessel saved");
      await ui.find(".water-panel", "Morning Star");
    },
    folder,
  );
  const list = await app.call("world.water", pc);
  assert.equal(list.boats[0].name, "Morning Star");
  const party = (who) => app.call("world.party", who);
  const change = async (who, operation, extra = {}) =>
    app.call("world.party.change", {
      ...who,
      operation,
      commandId: crypto.randomUUID(),
      stamp: (await party(who)).stamp,
      ...extra,
    });
  await change(pc, "invite", { name: "Test other" });
  await change(other, "accept", {
    invite: (await party(other)).invitations[0].id,
  });
  await checkWorld(
    app,
    "player",
    async (ui) => {
      await tickets(ui);
      await ui.click(".water-panel button", "Preview passage");
      await ui.input(".ticket-passenger input", "65");
      await ui.click(".voyage-preview button", "Review updated fare");
      await ui.find(".ticket-passenger output", "79");
      await ui.resize(320);
      await ui.find('.atlas-art canvas[data-ready="true"]');
      await ui.evaluate(() =>
        document
          .querySelector(".ticket-fare")
          .scrollIntoView({ block: "center", behavior: "instant" }),
      );
      await ui.capture("split", ".ticket-fare");
      await ui.click(".voyage-preview button", "Request fare approval");
      await ui.find(".water-panel", "Waiting for approval");
    },
    folder,
  );
  await checkWorld(
    app,
    "other",
    async (ui) => {
      await tickets(ui);
      await ui.find(".water-panel .party-invite", "65 sp");
      await ui.find('.atlas-art canvas[data-ready="true"]');
      await ui.evaluate(() =>
        document
          .querySelector(".water-panel .party-invite")
          .scrollIntoView({ block: "center", behavior: "instant" }),
      );
      await ui.capture("approve", ".water-panel .party-invite");
      await ui.click(".water-panel .party-invite button", "Approve 65 sp");
      await ui.find(".water-panel .party-invite", "Withdraw approval");
    },
    folder,
  );
  await checkWorld(
    app,
    "player",
    async (ui) => {
      await tickets(ui);
      await ui.click(".water-panel button", "Review proposed shares");
      await ui.find(".voyage-preview button", "Pay 79 sp");
    },
    folder,
  );
  await change(pc, "disband");
  assert.equal((await app.call("finance.read", pc)).balance.sp, 200);
  assert.equal((await app.call("finance.read", other)).balance.sp, 200);
  await checkWorld(
    app,
    "player",
    async (ui) => {
      const at = { hexId: origin.hexId, visit: 1 };
      const { settlements } = await app.call("world.local", { ...pc, ...at });
      Object.assign(at, { key: settlements[0].key, serviceId: "@docks" });
      const { thread, revision } = await app.call("chat.read", { ...pc, at });
      await app.call("chat.send", {
        ...pc,
        at,
        thread,
        kind: "say",
        body: "A crew for the Morning Star?",
        expectedRevision: revision,
        commandId: crypto.randomUUID(),
      });
      await app.call("chat.send", {
        sessionToken: dm,
        characterId,
        thread,
        kind: "reply",
        body: "25 gp per month.",
        expectedRevision: revision + 1,
        commandId: crypto.randomUUID(),
      });
      await visitPort(ui);
      await ui.find(".dock-ship", "Negotiate crew");
      await ui.click(".dock-ship summary");
      await ui.input(".dock-ship input[name=wage]", "25");
      await ui.click(".dock-ship button", "Hire crew");
      await ui.find(".dock-ship", "Board Morning Star");
      await ui.click(".visitor-service button", "Arrange passage");
      await ui.click(".water-panel button", "Preview passage");
      await ui.find(".voyage-preview", "Scheduled departure");
      await ui.find(".ticket-fare", "72 sp");

      await ui.absent(".route-overlay polyline, .route-overlay line");
      await ui.find('.atlas-art canvas[data-ready="true"]');
      await ui.resize(320);
      await ui.resize(390);
      await ui.evaluate(() =>
        document
          .querySelector(".voyage-preview")
          .scrollIntoView({ block: "center", behavior: "instant" }),
      );
      await ui.capture("scheduled", ".voyage-preview");
      await ui.click(".voyage-preview button", "Back");
      await ui.click('[aria-label="Close settlement"]');
      await ui.click(".ship-controls button", "Board Morning Star");
      await ui.resize(1440);
      await ui.find(".course-prompt");
      await ui.capture("Chart-1440", ".atlas-frame");
      await ui.locate("G16");
      await ui.click(".ship-controls button", "Preview voyage");
      await ui.find(".ship-controls button", "Set sail");
      await ui.capture("Voyage-1440", ".atlas-index");
      await ui.resize(390);
      await ui.capture("Voyage-390", ".atlas-index");
      await ui.click(".ship-controls button", "Set sail");
      await ui.click(".region-tools button", "Journey");
      await ui.find(".walk-progress", "Morning Star");
      await ui.find('.party-location [data-travel="Sail"]');
      await ui.absent(".walk-progress button");
      await ui.absent(".route-overlay polyline, .walk-marker");
      await ui.resize(390);
      await ui.capture("underway", ".walk-progress");
    },
    folder,
  );
  const trip = await app.call("world.location", pc);
  assert.equal(trip.travelMode, "Sail");
  assert.deepEqual(trip.destination, destination);
  assert.equal(trip.walk.voyage.name, "Morning Star");
  const name = await app.db
    .prepare("SELECT caption FROM geo_printed_labels WHERE site_id=?")
    .bind(origin.siteId)
    .first("caption");
  const docks = (closed, expectedVersion) =>
    app.call("world.site.save", {
      sessionToken: dm,
      siteId: origin.siteId,
      expectedVersion,
      commandId: "port-" + expectedVersion,
      details: {
        name,
        kind: "Town",
        hexId: origin.hexId,
        notes: "",
        panorama: {
          open: true,
          culture: "Lowland",
          entries: [
            {
              id: "port",
              type: "Harbor",
              name: "The Quay",
              profile: { name: "Della" },
              closed,
            },
          ],
        },
      },
    });
  await docks(true, 0);
  await app.call(
    "world.route",
    {
      ...other,
      expectedVersion: 1,
      target: destination,
      boarding: { route: list.routes[0].id },
      via: [],
    },
    false,
    409,
  );
  await docks(false, 1);
  await checkWorld(
    app,
    "other",
    async (ui) => {
      await visitPort(ui, "The Quay");
      await ui.click(".visitor-service button", "Hire vessel");
      await ui.find(".chat-intro", "Della");
      assert.match(
        await ui.evaluate(
          () => document.querySelector('[aria-label="Chat message"]').value,
        ),
        /charter/,
      );
      await ui.click('[aria-label="Close chats"]');
      await ui.click(".visitor-service button", "Arrange passage");
      await ui.click(".dock-menu button", "Preview passage");
      await ui.input(".ticket-passenger select", "Shared berth");
      await ui.click(".dock-menu button", "Review updated fare");
      await ui.find(".dock-menu button", "Pay 180 sp");
      await ui.resize(320);
      assert(
        await ui.evaluate(() => {
          const d = document.querySelector(".settlement-view");
          return d.scrollWidth <= d.clientWidth + 1;
        }),
      );
      await ui.resize(390);
      await ui.capture("docks", ".settlement-view");
      await ui.click(".dock-menu button", "Confirm boarding");
      await ui.click(".region-tools button", "Journey");
      await ui.find(".walk-progress", "Western passage");
      await ui.absent(".settlement-view");
    },
    folder,
  );
  await app.checkRestore(3, {
    outbox: await app.db
      .prepare("SELECT count(*) AS n FROM notification_outbox")
      .first("n"),
    reopen: true,
  });
  const restored = await app.call("world.location", pc);
  assert.equal(restored.walk.arrival, trip.walk.arrival);
  assert.deepEqual(restored.walk.voyage, trip.walk.voyage);
  assert.equal((await app.call("world.water", pc)).boats[0].underway, true);
  assert.equal((await app.call("finance.read", pc)).balance.sp, 200);
  assert.equal(
    (await app.call("world.location", other)).walk.voyage.fareSp,
    180,
  );
  assert.equal((await app.call("finance.read", other)).balance.sp, 20);
  console.log(
    "PASS 09.9 and 10.12g private and paid travel, dock permissions, charter chat, fare, phone layout and recovery.",
  );
} finally {
  await app.close();
}
