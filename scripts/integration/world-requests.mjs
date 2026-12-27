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
      commandId: "purse",
      kind: "income",
      amount,
      coin: "gp",
      label: "Library test",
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
  const pc = await prepare("player", 50);
  const { npcId } = await app.call("mail.npc", {
    sessionToken: dm,
    commandId: "add-clerk",
    name: "Hale",
    title: "Clerk",
  });
  await app.call("mail.contact", {
    sessionToken: dm,
    npcId,
    playerId: "player",
    characterId: pc.characterId,
    expectedVersion: 0,
    mode: "contact",
  });
  await app.call("world.site.save", {
    sessionToken: dm,
    siteId: "printed/I5",
    expectedVersion: 0,
    commandId: "visits",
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
            id: "guild",
            type: "Guildhall",
            name: "Carpenters",
            profile: { name: "Jules", description: "Private guild notes" },
          },
          {
            id: "library",
            type: "Library",
            name: "Royal Archives",
            profile: { name: "Vale", tendencies: "Secret notes" },
          },
          { id: "residence", type: "Noble residence", name: "Hale House" },
          {
            id: "secret",
            type: "Library",
            name: "Secret library",
            characters: [],
          },
          {
            id: "closed",
            type: "Guildhall",
            name: "Closed guild",
            closed: true,
          },
          { id: "magic", type: "Magical services" },
        ],
      },
    },
  });
  const trip = {
    ...pc,
    expectedVersion: 1,
    target: { hexId: "damocles/G4" },
    via: [],
  };
  const { fastest } = await app.call("world.route", trip);
  const start = {
    ...trip,
    operation: "start",
    prefer: false,
    signature: fastest.signature,
    commandId: "walk",
  };
  const balance = async () => (await app.call("finance.read", pc)).balance.gp;
  const queue = async () =>
    (await app.call("decisions.list", { sessionToken: dm, filter: "chat" }))
      .items;
  const close = '[aria-label="Close chats"]',
    field = '[aria-label="Chat message"]';
  let thread;
  const send = (
    sessionToken,
    kind,
    expectedRevision,
    research,
    body = "",
    status = 200,
  ) =>
    app.call(
      "chat.send",
      {
        ...pc,
        sessionToken,
        thread,
        kind,
        body,
        expectedRevision,
        commandId: crypto.randomUUID(),
        research,
      },
      false,
      status,
    );
  const fit = async (ui, selector) =>
    assert(
      await ui.evaluate((sel) => {
        const el = document.querySelector(sel);
        return el.scrollWidth <= el.clientWidth + 1;
      }, selector),
      "Overflow in " + selector,
    );
  await checkWorld(
    app,
    "player",
    async (ui) => {
      await ui.locate("I5");
      await ui.click(".settlement-open", "Visit Damocles");
      await ui.find(".service-door", "Carpenters");
      await ui.absent('[aria-label="Custom order · Closed guild"]');
      await ui.absent('[aria-label="Research · Secret library"]');
      await ui.resize(320);
      await fit(ui, ".settlement-view");
      await ui.evaluate(async () => {
        await Promise.all(
          [...document.querySelectorAll(".settlement-view img")].map((el) =>
            el.decode(),
          ),
        );
      });
      await ui.capture("services", ".settlement-view");
      await ui.click(".service-door", "Carpenters");
      await ui.click('[aria-label="Custom order · Carpenters"]');
      await ui.find(".chat-intro", "Jules");
      await ui.absent(".chat-bio");
      assert.equal((await queue()).length, 0);
      await ui.input(field, "Hire two joiners for the tower.");
      await fit(ui, ".chat-window");
      await ui.capture("guild", ".chat-window");
      await ui.click(".chat-send", "Send request");
      await ui.find(".chat-stream", "Hire two joiners");
      thread = (await queue())[0].thread;
      const guild = await app.call("chat.read", {
        ...pc,
        sessionToken: dm,
        thread,
      });
      assert.equal(guild.profile.description, "Private guild notes");
      assert.match(guild.lines[0].body, /Custom order/);
      assert.equal(guild.kind, "request");
      await send(dm, "reply", 1, { action: "quote", gp: 1, days: 1 }, "", 403);
      await ui.click(close);
      await ui.click(".return-services", "Leave ");
      await ui.click(".service-door", "Hale House");
      await ui.click('[aria-label="Request audience/talk · Hale House"]');
      await ui.input(field, "May I petition Lord Hale?");
      await ui.click(".chat-send", "Send request");
      await ui.find(".chat-stream", "Request audience");
      await ui.click(close);
      await ui.click(".return-services", "Leave ");
      await ui.click(".service-door", "Royal Archives");
      await ui.click('[aria-label="Seek information · Royal Archives"]');
      await ui.find(".chat-intro", "Vale");
      await ui.click(close);
      await ui.resize(390);
      await ui.click('[aria-label="Research · Royal Archives"]');
      await ui.find(".chat-intro", "Vale");
      await ui.input(field, "Trace the old river crossing.");
      await ui.capture("request", ".chat-window");
      await ui.click(".chat-send", "Send request");
      await ui.find(".chat-stream", "river crossing");
      const pending = await queue();
      assert.equal(pending.length, 3);
      assert(
        pending.some((q) => q.title.includes("Custom order · Carpenters")),
      );
      assert(
        pending.some((q) => q.title.includes("Audience request · Hale House")),
      );
      assert(
        pending.some((q) =>
          q.title.includes("Research request · Royal Archives"),
        ),
      );
      thread = pending.find((q) => q.title.includes("Royal Archives")).thread;
      assert.equal(await balance(), 50);
      await send(
        pc.sessionToken,
        "say",
        1,
        { action: "quote", gp: 1, days: 1 },
        "",
        403,
      );
      await send(dm, "reply", 1, { action: "quote", gp: 5, days: 0 }, "", 400);
      await send(dm, "reply", 1, { action: "quote", gp: 60, days: 2 });
      await ui.find(".library-desk", "60 gp");
      await send(
        pc.sessionToken,
        "say",
        2,
        { action: "accept", quote: 2 },
        "",
        409,
      );
      await ui.click(".library-desk button", "Decline");
      await ui.find(".chat-stream", "offer declined");
      assert.equal(await balance(), 50);
      await checkWorld(
        app,
        "dm",
        async (referee) => {
          await referee.click('.desktop-nav [aria-label="DM Home"]');
          await referee.click(".decision-row", "Royal Archives");
          await referee.find(".chat-stream", "river crossing");
          await referee.click(".library-desk summary", "Quote research");
          await referee.input('[name="fee"]', "8");
          await referee.input('[name="days"]', "2");
          await referee.capture("offer", ".chat-window");
          await referee.click(".library-desk button", "Send offer");
          await ui.find(".library-desk", "8 gp");
          await ui.absent(".chat-bio");
          await fit(ui, ".chat-window");
          await ui.capture("accept", ".chat-window");
          await send(
            pc.sessionToken,
            "say",
            4,
            { action: "accept", quote: 2 },
            "",
            409,
          );
          await ui.click(".library-desk button", "Pay 8 gp");
          await ui.find(".library-desk", "in progress");
          await referee.find(".library-desk", "in progress");
          await send(
            pc.sessionToken,
            "say",
            4,
            { action: "accept", quote: 4 },
            "",
            409,
          );
          await send(
            dm,
            "reply",
            5,
            { action: "result", quote: 4 },
            "Too soon",
            409,
          );
          await send(pc.sessionToken, "end", 5, undefined, "", 409);
          assert.equal(await balance(), 42);
          assert(!(await queue()).some((i) => i.thread === thread));
        },
        "requests",
      );
      await ui.click(close);
    },
    "requests",
  );
  await app.checkRestore(3, {
    outbox: await app.db
      .prepare("SELECT count(*) AS n FROM notification_outbox")
      .first("n"),
    reopen: true,
  });
  const active = await app.call("chat.read", { ...pc, thread });
  assert.equal(active.research.days, 2);
  assert.equal(active.research.gp, 8);
  assert(!JSON.stringify(active).includes("Secret notes"));
  assert(
    (await app.call("world.location", pc)).blockers.some((s) =>
      s.includes("library"),
    ),
  );
  await app.call("world.walk", start, false, 409);
  await app.db
    .prepare(
      "UPDATE records SET data=json_set(data,'$.due',?) WHERE kind='library-research' AND id=?",
    )
    .bind(Date.now() - 1000, thread)
    .run();
  assert(
    (await queue()).some(
      (i) => i.thread === thread && i.title.includes("Research result due"),
    ),
  );
  assert.deepEqual((await app.call("world.location", pc)).blockers, []);
  await checkWorld(
    app,
    "dm",
    async (referee) => {
      await referee.click('.desktop-nav [aria-label="DM Home"]');
      await referee.click(".decision-row", "Research result due");
      await referee.input(field, "The crossing is below the weir.");
      await referee.click("button", "Send result");
      await referee.find(".chat-stream", "below the weir");
    },
    "requests",
  );
  assert(!(await queue()).some((i) => i.thread === thread));
  assert.equal(
    (await app.call("chat.read", { ...pc, thread })).research,
    undefined,
  );
  await checkWorld(
    app,
    "player",
    async (ui) => {
      await ui.locate("I5");
      await ui.click(".settlement-open", "Visit Damocles");
      await ui.click(".service-door", "Hale House");
      await ui.click('[aria-label="Deliver message · Hale House"]');
      await ui.find('[name="npc"] option', "Hale");
      await ui.input('[name="npc"]', npcId);
      await ui.find(".letter-postage", "Foot courier");
      await ui.find(".letter-postage", "Mounted courier");
      await ui.find(".letter-postage", "Magical");
      await ui.capture("letter", ".mail-dialog");
    },
    "requests",
  );
  assert.equal(await balance(), 42);
  await app.call("world.walk", start);
  console.log(
    "PASS guild orders, audience requests, letters and quoted library research including restored payment, travel lock and results",
  );
} finally {
  await app.close();
}
