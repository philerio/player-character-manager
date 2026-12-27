import assert from "node:assert/strict";
import { campaign } from "./campaign.mjs";
import { checkWorld } from "./world-client.mjs";
const app = await campaign();
try {
  const sessionToken = await app.login("dm"),
    hexId = "damocles/M4",
    characterId = "player-character",
    territoryId = "territory",
    place = { hexId, cellKey: "4.4" };
  await app.call("world.fact", {
    sessionToken,
    characterId,
    place,
    terrain: "Forest",
    description: "Secret patrol",
    activity: "",
    observable: false,
    expectedVersion: 0,
  });
  await app.db.batch([
    app.db.prepare(`INSERT INTO account_events
      SELECT a.id,coalesce(b.revision,0),'trade-funds',NULL,c.player_id,'trade-funds','trade-funds','2026-01-01',
      '{"transactions":[{"label":"Trade funds","kind":"income","coins":{"pp":0,"gp":400,"sp":0,"cp":0}}]}'
      FROM finance_accounts a JOIN territories t ON t.id=a.entity_id JOIN characters c ON c.id=t.character_id
      LEFT JOIN account_totals b ON b.account_id=a.id WHERE a.kind='territory' AND t.id='territory' AND a.slot='primary'`),
    app.db.prepare(
      "UPDATE territories SET data=json_set(data,'$.hexNumber','M4','$.name','Alder Wood') WHERE id='territory'",
    ),
    app.db.prepare(
      "INSERT INTO geo_territories VALUES('territory','damocles/M4')",
    ),
    app.db.prepare(
      `INSERT INTO records(kind,id,character_id,territory_id,hex_key,updated_at,data) VALUES('hex','work-cell','player-character','territory','4.4','2026-01-01','{"hexNumber":"4.4","characterId":"player-character","territoryId":"territory","hexPopulationValue":40,"taxablePopulation":40}') ON CONFLICT DO UPDATE SET data=json_set(records.data,'$.hexPopulationValue',40,'$.taxablePopulation',40)`,
    ),
  ]);
  await app.call("world.report", {
    sessionToken,
    characterId,
    commandId: crypto.randomUUID(),
    place,
    source: "Patrol",
    date: "Summer",
    description: "A wooded valley.",
    art: { terrain: "Forest", landmark: "Keep", drawing: 8 },
  });
  const check = (role, run) =>
    checkWorld(
      app,
      role,
      async (ui) => {
        try {
          await run(ui);
        } catch (e) {
          console.error(
            await ui.evaluate(
              () =>
                document.querySelector(
                  ".land-dialog, .land-panel, .decision-queue",
                )?.innerText,
            ),
          );
          throw e;
        }
      },
      "world-land",
    );
  await check("dm", async (ui) => {
    await ui.click(".atlas-index button", "Territories & scouting");
    await ui.input(".legacy-review > label select", "territory");
    await ui.click(".legacy-review .holding-open");
    await ui.find(".holding-setup", "Pending approval");
    await ui.click(".holding-setup button", "Activate holding");
    await ui.click(".holding-setup button", "Confirm activation");
    await ui.find(".holding-setup button", "Put on hold");
  });
  await app.call("world.move", {
    sessionToken,
    characterId,
    commandId: crypto.randomUUID(),
    expectedVersion: 0,
    operation: "place",
    target: { hexId: "damocles/AB3" },
  });
  await check("player", async (ui) => {
    await ui.locate("M4");
    await ui.click(".holding-status button", "Open property");
    await ui.find(".land-options", "Available orders");
    await ui.click(".land-choice", "Clear woodland");
    await ui.absent("dialog[open]");
    await ui.find(".property-map .local-art");
    await ui.find(".land-size summary", "Whole subhex");
    await ui.click(".land-size summary");
    await ui.input('input[name="workers"]', "8");
    await ui.input('input[name="area"]', "999999999");
    await ui.absent(".land-estimate");
    await ui.input('input[name="area"]', "35");
    await ui.find(".land-estimate", "787d 12h");
    await ui.find(".land-estimate", "6300 worker-days");
    await ui.resize(390);
    await ui.capture("crew", ".property-layout");
    await ui.click(".land-entry button", "Start project");
    await ui.find(".land-panel", "8 laborers");
    await ui.click(".land-dates summary", "Order details");
    await ui.find(".land-dates", "Issued, received and started");
    await ui.click(".land-panel button", "Manage crew");
    await ui.input('input[name="workers"]', "6");
    await ui.find(".land-estimate", "1050d");
    await ui.click(".land-entry button", "Save crew");
    await ui.find(".land-panel", "6 laborers");
    await ui.click(".land-options button", "Request other work");
    await ui.input('input[name="title"]', "Signal beacon");
    await ui.input('textarea[name="request"]', "Use the ridge above the keep.");
    await ui.click(".land-entry button", "Send request");
    await ui.find(".land-panel", "Pending ruling");
    await ui.click(".land-panel button", "Open discussion");
    await ui.find(".chat-stream", "Use the ridge");
    await ui.click('[aria-label="Close chats"]');
    await ui.click(".chat-trigger");
    await ui.click(".chat-row", "Signal beacon");
    await ui.find(".chat-intro", "4.4");
    await ui.find(".chat-stream", "Use the ridge");
    await ui.capture("custom-order", ".chat-panel");
    await ui.input('[aria-label="Chat message"]', "We can supply timber.");
    await ui.click(".chat-form .chat-send", "Send");
    await ui.find(".chat-stream", "We can supply timber.");
    await ui.click(".chat-end", "Close discussion");
    await ui.click(".chat-review .chat-send", "Confirm end");
    await ui.find(".chat-ended", "still awaits a ruling");
    await ui.click('[aria-label="Close chats"]');
    await ui.click(".chat-trigger");
    await ui.click(".chat-switch", "History");
    await ui.click(".chat-row", "Signal beacon");
    await ui.click(".chat-ended button", "Reopen discussion");
    await ui.find(".chat-stream", "Discussion reopened.");
    await ui.click('[aria-label="Close chats"]');
    await ui.resize(1366);
    await ui.capture("projects", ".property");
  });
  console.log(
    "PASS owner orders, percentage, crew adjustment and custom request",
  );
  await check("dm", async (ui) => {
    await ui.click('.desktop-nav [aria-label="DM Home"]');
    await ui.input('[aria-label="Filter upcoming dates"]', "projects");
    await ui.find(".dm-dates .dm-link", "M4 · 4.4");
    await ui.click(".dm-dates .dm-link", "Clear woodland");
    await ui.find(".date-focus", "Needs your decision");
    await ui.find(".date-focus", " ET");
    await ui.resize(360);
    await ui.resize(1366);
    await ui.click(".date-focus button", "Upcoming dates");
    await ui.click(".decision-row", "Signal beacon");
    await ui.find(".chat-stream", "Use the ridge");
    await ui.find(".chat-stream", "We can supply timber.");
    await ui.input('[aria-label="Response type"]', "resolve");
    await ui.click(".chat-private summary", "Private note");
    await ui.input('[aria-label="Private chat note"]', "Private beacon note");
    await ui.input('[aria-label="Chat message"]', "Build it above the pass.");
    await ui.click(".chat-form .chat-send", "Review");
    await ui.find(".chat-review", "Final ruling");
    await ui.capture("custom-ruling", ".chat-panel");
    await ui.click(".chat-review .chat-send", "Confirm and send");
    await ui.find(".chat-ended", "Ruling recorded");
    await ui.click('[aria-label="Close chats"]');
    await ui.find(".decision-queue", "No decisions pending");
    await ui.click('.desktop-nav [aria-label="World"]');
    await ui.click(".atlas-index button", "Territories & scouting");
    await ui.click(".legacy-review button", "Land projects");
    await ui.find(".land-dialog select", "Clear woodland");
    const id = await ui.evaluate(
      () =>
        [...document.querySelector(".land-dialog select").options].find((o) =>
          o.text.includes("Clear woodland"),
        ).value,
    );
    await ui.input(".land-dialog select", id);
    await ui.click(".land-dialog summary", "Adjust duration");
    await ui.input('input[name="workerDays"]', "12");
    await ui.click(".land-dialog button", "Set duration");
    await ui.find(".land-dialog", "12 worker-days in total");
    await ui.click(".land-dialog summary", "Default work times");
    await ui.input('.land-odds input[name="clear"]', "12000");
    await ui.click(".land-dialog button", "Save work times");
    await ui.find(
      ".land-dialog [role=status]",
      "Work times saved for new orders",
    );
    await ui.find(".land-dialog", "12 worker-days in total");
    await ui.input(".land-controls input", "100");
    await ui.click(".land-controls button", "Save progress");
    await ui.find(".land-dialog", "Review completion");
    await ui.find(".land-dialog", "Crew released");
    await ui.click(".land-dialog button", "Review completion");
    await ui.find(".land-confirm", "Clear woodland");
    await ui.capture("confirm", ".land-dialog");
    await ui.click(".land-confirm button", "Confirm and notify");
    await ui.find(".land-dialog", "Completion confirmed");
  });
  console.log(
    "PASS DM queue review, private note, progress and separate confirmation",
  );
  // Leave one active timed project on the synthetic holding across restart.
  const owner = {
    characterId,
    territoryId,
    hexId,
    sessionToken: await app.login("player"),
  };
  // A confirmed 10% field on cleared land contributes exactly 0.8 fields.
  await app.db
    .prepare(
      `UPDATE territories SET data=json_set(data,'$.assets',json('[{"type":"Farmland","name":"Private farm name","quantity":1}]')) WHERE id='territory'`,
    )
    .run();
  const issue = async (token, order) => {
    const { land } = await app.call("world.property", {
      ...owner,
      sessionToken: token,
    });
    return app.call("world.order", {
      ...owner,
      sessionToken: token,
      revision: land.revision,
      commandId: crypto.randomUUID(),
      order: {
        ...order,
        ...(order.op === "complete" ? { setting: land.setting } : {}),
        ...(order.op === "create" ? { rateVersion: land.rateVersion } : {}),
      },
    });
  };
  const field = await issue(owner.sessionToken, {
    op: "create",
    kind: "field",
    cell: "4.4",
    area: 10,
    workers: 2,
    allocations: [],
    request: "",
    title: "",
  });
  await issue(sessionToken, {
    op: "progress",
    progress: 100,
    id: field.projectId,
  });
  await issue(sessionToken, {
    op: "complete",
    id: field.projectId,
    reason: "Ready",
    note: "Private crop note",
    effects: {},
  });
  await check("dm", async (ui) => {
    await ui.click(".atlas-index button", "Territories & scouting");
    await ui.input(".legacy-review > label select", "territory");
    await ui.click(".legacy-review .holding-open");
    await ui.click(".capacity-provisional summary");
    await ui.find(".capacity-provisional", "Private farm name");
    await ui.click(".capacity-sites summary");
    await ui.click(".capacity-site summary", "Match older record");
    const selector = '.capacity-site select[name="source"]';
    await ui.input(
      selector,
      await ui.evaluate(
        () =>
          document.querySelector('.capacity-site select[name="source"]')
            .options[1].value,
      ),
    );
    await ui.click(".capacity-site button", "Confirm match");
    await ui.find(".capacity-site", "Matched record");
    await ui.absent(".capacity-provisional");
  });
  await check("player", async (ui) => {
    await ui.click(".chat-trigger");
    await ui.click(".chat-switch", "History");
    await ui.click(".chat-row", "Signal beacon");
    await ui.find(".chat-stream", "Build it above the pass.");
    await ui.absent(".chat-stream aside");
    await ui.absent(".chat-form");
    await ui.click('[aria-label="Close chats"]');
    await ui.locate("M4");
    await ui.click(".holding-status button", "Open property");
    await ui.click(".land-choice", "Plant orchard");
    await ui.find(".orchard-plan", "Change from fields by harvest");
    await ui.input(".orchard-choice select", "sell");
    await ui.click(".orchard-plan summary", "Mature");
    await ui.find(".orchard-plan", "3 travel days");
    await ui.resize(390);
    await ui.capture("orchard-order", ".orchard-plan");
    await ui.click(".land-entry button", "Available orders");
    await ui.click(".holding-open", "Holding record");
    await ui.resize(390);
    await ui.find(".capacity", "Cereal 0.48");
    await ui.click(".supply-panel button", "New agreement");
    await ui.input('.supply-panel input[type="number"]', "1000");
    await ui.evaluate(() =>
      document
        .querySelector(".supply-panel form")
        .scrollIntoView({ block: "center" }),
    );
    await ui.capture("supply-order", ".supply-panel form");
    await ui.click(".supply-panel button", "Establish agreement");
    await ui.find(".supply-panel li", "Stonebridge");
    await ui.click(".trade-help button", "Decline offer");
    await ui.find(".trade-help", "Offer declined");
    await ui.click(".trade-help button", "Accept offer");
    await ui.find(".trade-help", "Offer accepted");
    await ui.evaluate(() =>
      document.querySelector(".trade-help").scrollIntoView({ block: "center" }),
    );
    await ui.capture("supply-offer", ".trade-help");
    await ui.click(".supply-panel .shipment-review button", "Start deliveries");
    await ui.find(".supply-panel .shipment-review", "Treasury");
    await ui.evaluate(() =>
      document
        .querySelector(".supply-panel .shipment-review")
        .scrollIntoView({ block: "center" }),
    );
    await ui.capture("shipment-order", ".supply-panel .shipment-review");
    await ui.click(".supply-panel .shipment-review button", "Confirm ");
    await ui.find(".supply-panel", "This harvest is booked");
    await ui.find(".supply-panel", "reserved");
    await ui.click(".county-market summary", "Farm or orchard");
    await ui.input(".county-market .orchard-choice select", "cash");
    await ui.click(".county-market .orchard-plan summary", "First");
    await ui.find(".orchard-plan", "500 gp estimated");
    await ui.capture("orchard-record", ".orchard-plan");
    await ui.click(".capacity-sites summary");
    await ui.click(".capacity-site summary", "Change crop mix");
    await ui.input('.capacity input[name="cereal"]', "50");
    await ui.find(".capacity-site", "Total 90%");
    await ui.input('.capacity input[name="pasture"]', "40");
    await ui.evaluate(() =>
      document
        .querySelector(".capacity-site")
        .scrollIntoView({ block: "center" }),
    );
    await ui.capture("crop-plan", ".capacity-site");
    await ui.click(".capacity-site button", "Save crop mix");
    await ui.find(".capacity", "Cereal 0.4 · Cotton 0.08 · Pasture 0.32");
    await ui.click(".capacity-catalog summary");
    await ui.find(".capacity-catalog", "Raw wool");
    assert.ok(
      await ui.evaluate(() => {
        const el = document.querySelector(".holding-register");
        return el.scrollWidth <= el.clientWidth + 1;
      }),
    );
    assert.doesNotMatch(
      await ui.evaluate(
        () => document.querySelector(".holding-register").textContent,
      ),
      /Private farm name|Private crop note|Remove match/,
    );
  });
  console.log("PASS DM farmland matching, mobile crop plan and player privacy");
  const { land } = await app.call("world.property", owner);
  const active = await app.call("world.order", {
    ...owner,
    commandId: crypto.randomUUID(),
    revision: land.revision,
    order: {
      op: "create",
      kind: "clear",
      cell: "4.4",
      area: 5,
      workers: 10,
      allocations: [],
      request: "",
      title: "",
      rateVersion: land.rateVersion,
    },
  });
  const checkResult = async () => {
    const p = await app.call("world.property", {
      sessionToken: await app.login("player"),
      characterId,
      territoryId,
      hexId,
    });
    assert.doesNotMatch(JSON.stringify(p), /Secret patrol|Private beacon note/);
    const order = p.land.projects.find((x) => x.kind === "custom");
    const conversation = await app.call("chat.read", {
      characterId,
      thread: order.discussion,
      sessionToken: await app.login("player"),
    });
    assert.equal(conversation.order.status, "done");
    assert.equal(conversation.lines.at(-1).body, order.result);
    assert.equal(conversation.lines[1].body, "We can supply timber.");
    assert.doesNotMatch(JSON.stringify(conversation), /Private beacon note/);
    const register = await app.call("world.holding", {
      ...owner,
      sessionToken: await app.login("player"),
    });
    assert.equal(register.capacity.fields.cereal, 4000);
    assert.equal(register.supplyPlan.agreements.length, 1);
    assert.equal(register.supplyPlan.agreements[0].planned, 1000);
    assert.equal(register.supplyPlan.agreements[0].status, "active");
    assert.equal(register.supplyPlan.shipments.length, 1);
    assert.equal(register.supplyPlan.shipments[0].amount, 1000);
    assert.equal(register.supplyPlan.shipments[0].status, "reserved");
    assert.equal(register.freight.year.backup.accepted, undefined);
    assert.equal(register.capacity.provisional.length, 0);
    assert.equal(p.land.rates.clear, 12000);
    assert.equal(
      p.land.projects.find((x) => x.kind === "custom").timer,
      undefined,
    );
    assert.equal(
      p.land.projects.find((x) => x.kind === "custom").result,
      "Build it above the pass.",
    );
    const complete = p.land.projects.find(
      (x) => x.kind === "clear" && x.status === "done",
    );
    assert.equal(complete.timer.total, 12 * 86400000);
    const running = p.land.projects.find((x) => x.id === active.projectId);
    assert.equal(running.timer.total, 600 * 86400000);
    assert.equal(running.status, "active");
    assert.equal(running.timer.due - running.opened, 60 * 86400000);
    return running.timer.due;
  };
  const due = await checkResult();
  const overview = async () =>
    app.call("world.economy", {
      sessionToken: await app.login("dm"),
      search: "M4",
    });
  const beforeRestore = await overview();
  assert.equal(beforeRestore.rows[0].name, "Alder Wood");
  await app.checkRestore(3, {
    reopen: true,
    outbox: await app.db
      .prepare("SELECT count(*) n FROM notification_outbox")
      .first("n"),
  });
  assert.equal(await checkResult(), due);
  assert.deepEqual(await overview(), beforeRestore);
  console.log("PASS player visibility and project restore");
  // Reduce the synthetic settlement to fit its partial field. The player
  // must review a paid order and can stop it without spending on the spot.
  await check("dm", async (ui) => {
    await ui.locate("M4");
    await ui.click(".atlas-selection .atlas-open", "Open local map");
    await ui.find(".local-art");
    await ui.input('select[aria-label="Select subhex"]', "4.4");
    await ui.click(".seat-value summary", "Manor or keep value");
    await ui.input(".seat-value input", "1000");
    await ui.find(".seat-value", "200 sp");
    await ui.click(".seat-value button", "Set ruling seat");
    await ui.find(".seat-value", "Current ruling seat");
    await ui.capture("seat", ".seat-value");
  });
  const admin = await app.login("dm");
  await issue(admin, {
    op: "count",
    cell: "4.4",
    residents: 15,
    taxable: 15,
    confirmed: true,
    reason: "Small settlement",
  });
  const fresh = await app.login("player");
  const opened = await app.call("world.holding", {
    ...owner,
    sessionToken: fresh,
  });
  await issue(admin, {
    op: "forecast",
    today: opened.harvest.today,
    harvest: opened.harvest.next,
    soil: "common",
    help: "none",
    reserves: 10000,
  });
  await check("player", async (ui) => {
    await ui.locate("M4");
    await ui.click(".holding-status button", "Open property");
    await ui.click(".holding-open", "Holding record");
    await ui.resize(390);
    await ui.click(".harvest-edit summary", "Attract settlers");
    await ui.input('.harvest-panel input[name="settler-gp"]', "5");
    await ui.input('.harvest-panel input[name="settler-term"]', "3");
    await ui.click(".harvest-edit button", "Review paid order");
    await ui.find(".harvest-edit", "A skipped month extends the order");
    await ui.evaluate(() =>
      document
        .querySelector(".harvest-attraction")
        .scrollIntoView({ block: "center" }),
    );
    await ui.capture("settlers", ".harvest-attraction");
    await ui.click(".harvest-edit button", "Confirm monthly spending");
    await ui.find(".harvest-attraction", "3 payments left");
    await ui.click(".harvest-attraction summary", "Attract settlers");
    await ui.click(".harvest-attraction button", "Stop early");
    await ui.find(".harvest-attraction summary", "Preview");
    await ui.find(".upkeep", "1,000 gp");
    await ui.input(
      '.upkeep input[placeholder="Agreement or purchase"]',
      "Lamp oil",
    );
    await ui.input('.upkeep input[type="number"]', "4");
    await ui.click(".upkeep button", "Add monthly bill");
    await ui.find(".upkeep-row", "Lamp oil");
    await ui.find(".upkeep", "280 sp");
    await ui.evaluate(() =>
      document.querySelector(".upkeep").scrollIntoView({ block: "start" }),
    );
    await ui.capture("upkeep", ".upkeep");
    assert.ok(
      await ui.evaluate(() => {
        const el = document.querySelector(".upkeep");
        return el.scrollWidth <= el.clientWidth + 1;
      }),
    );
    await ui.click(".upkeep-row button", "Stop");
    await ui.find(".upkeep", "No recurring costs assigned");
  });
  const stopped = await app.call("world.holding", {
    ...owner,
    sessionToken: fresh,
  });
  assert.equal(stopped.harvest.attraction, undefined);
  assert.deepEqual(stopped.treasury, opened.treasury);
  console.log(
    "PASS DM ruling seat, mobile treasury bills, settler authorization and early stop",
  );
  await check("dm", async (ui) => {
    await ui.nav("Administration");
    await ui.click(".dm-tools .dm-funds button", "Financial oversight");
    await ui.click(".dm-tools .dm-funds button", "Holding accounts");
    await ui.find(".economy-row", "Alder Wood");
    await ui.input(".economy-view input", "unknown");
    await ui.click(".economy-view button", "Search");
    await ui.find(".economy-view", "No holdings match");
    await ui.click(".economy-view button", "Clear");
    await ui.find(".economy-row", "M4");
    await ui.resize(360);
    await ui.capture("economy-phone", ".economy-view");
    await ui.click(".economy-row", "Alder Wood");
    await ui.find(".holding-register .register-head", "Alder Wood");
    assert(
      await ui.evaluate(() =>
        [".economy-view", ".holding-register"].every((s) => {
          const el = document.querySelector(s);
          return el.scrollWidth <= el.clientWidth + 1;
        }),
      ),
    );
    await ui.click('[aria-label="Close holding record"]');
    await ui.find(".economy-row", "Alder Wood");
    await ui.click('[aria-label="Close economy overview"]');
  });
  console.log("PASS DM economy search, mobile controls and return to overview");
} finally {
  await app.close();
}
