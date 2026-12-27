import assert from "node:assert/strict";
import { campaign } from "./campaign.mjs";
import { checkWorld } from "./world-client.mjs";

const app = await campaign();
try {
  const characterId = "player-character",
    hexId = "damocles/M4";
  const dm = await app.login("dm"),
    player = await app.login("player");
  const location = { characterId, hexId, visit: 1, sessionToken: player };
  const editor = await app.call("world.editor", { hexId, sessionToken: dm });
  await app.call("world.editor.change", {
    hexId,
    sessionToken: dm,
    commandId: crypto.randomUUID(),
    base: editor.base,
    operation: "save",
    expectedVersion: editor.version,
    draft: { ...editor.published, cells: { 3.4: { terrain: "Plain" } } },
  });
  await app.call("world.editor.change", {
    hexId,
    sessionToken: dm,
    commandId: crypto.randomUUID(),
    base: editor.base,
    operation: "publish",
    expectedVersion: editor.version + 1,
  });
  await app.call("world.move", {
    characterId,
    sessionToken: dm,
    operation: "place",
    expectedVersion: 0,
    commandId: crypto.randomUUID(),
    target: { hexId },
  });
  await app.db
    .prepare(
      `INSERT INTO records(kind,id,character_id,updated_at,data) VALUES('retainer','company','player-character','today','{"retainerId":"company","type":"force","active":true,"name":"Watch","roster":[{"soldierType":"Spears","men":20}]}')`,
    )
    .run();
  const check = (role, run) => checkWorld(app, role, run, "scouting");
  const open = async (ui) => {
    await ui.locate("M4");
    await ui.click(".regional-explore .atlas-open", "Explore hex");
    await ui.find(".local-selection");
  };
  await check("player", async (ui) => {
    await open(ui);
    await ui.click(".local-orders button", "Scout this subhex");
    await ui.click(".local-orders input[type=checkbox]");
    await ui.input(".local-orders input[type=number]", "10");
    await ui.click(".local-orders button", "Send scouts");
    await ui.find(".local-orders", "Expected back");
    await ui.find(".local-orders", "From 4.4");
    await ui.find(".local-orders button", "Recall scouts");
    await ui.resize(390);
  });
  const [{ cellKey, trip, personal }] = (
    await app.call("world.local", location)
  ).orders;
  assert.ok(!personal && trip.due > Date.now());
  // Advance just this synthetic order. Do not touch the local development clock.
  async function advance(trip) {
    const shift = trip.due - Date.now() + 10000;
    const shifted = { ...trip };
    for (const k of ["departure", "arrival", "searched", "due"])
      shifted[k] -= shift;
    await app.db
      .prepare(
        `UPDATE records SET data=json_set(data,'$.trip',json(?)) WHERE kind='map-scout' AND json_extract(data,'$.status')='active'`,
      )
      .bind(JSON.stringify(shifted))
      .run();
    await app.tick();
    await app.tick();
  }
  await advance(trip);
  const pending = await app.call("world.local", location);
  assert.equal(pending.orders[0].status, "review");
  assert.equal(pending.forces.find((f) => f.retainerId === "company").men, 20);
  await app.checkRestore(3, {
    outbox: await app.db
      .prepare("SELECT count(*) n FROM notification_outbox")
      .first("n"),
    reopen: true,
  });
  await check("dm", async (ui) => {
    await ui.click('.desktop-nav [aria-label="DM Home"]');
    await ui.click(".decision-row", "Scouting report · M4");
    await ui.find(".decision-queue .discovery-form", cellKey);
    await ui.resize(390);
    await ui.input(".decision-queue textarea", "Tracks beside a stream");
    await ui.click(".decision-queue button", "Send scouting report");
    await ui.find(".decision-queue", "Inbox notices sent");
  });
  await check("player", async (ui) => {
    await open(ui);
    await ui.find(".local-selection", "Tracks beside a stream");
    await ui.absent(".local-orders textarea");
  });
  assert.equal(
    await app.db
      .prepare(
        "SELECT count(*) n FROM mail_messages WHERE source_kind='map.discovery'",
      )
      .first("n"),
    1,
  );
  console.log(
    "PASS phone troop dispatch, timed return, restore, DM review, player survey and one Inbox notice",
  );
  const restored = { ...location, sessionToken: await app.login("player") };
  await app.db
    .prepare(
      `INSERT INTO geo_sight_facts(hex_id,cell_key,actor_id,terrain,observable,saved_ms,description,activity,discovery)
  VALUES(?,?,'dm','Forest',0,1,'Referee notes','Activity','{"mode":"scout","landmark":"Dungeon","siteName":"The Maelstrom","inhabitants":"73 wolves"}')`,
    )
    .bind(hexId, cellKey)
    .run();
  await app.call("world.scout", {
    ...restored,
    cellKey,
    operation: "start",
    commandId: crypto.randomUUID(),
    personal: false,
    allocations: [{ retainerId: "company", soldierType: "Spears", men: 10 }],
  });
  await advance((await app.call("world.local", restored)).orders[0].trip);
  const held = await app.call("world.local", restored);
  assert.equal(held.orders[0].status, "review");
  assert.doesNotMatch(
    JSON.stringify(held),
    /Maelstrom|Dungeon|Ruins|wolves|searchFact/i,
  );
  await check("dm", async (ui) => {
    await ui.click('.desktop-nav [aria-label="DM Home"]');
    await ui.click(
      ".decision-row",
      "Scouting report · M4 · " + cellKey + " · Dungeon",
    );
    await ui.find(".scout-dungeons", "The Maelstrom");
    await ui.resize(390);
    const preview = () =>
      ui.evaluate(
        () =>
          document.querySelector(".decision-queue .discovery-preview")
            .textContent,
      );
    assert.doesNotMatch(await preview(), /Dungeon|Maelstrom|Ruins|73/);
    await ui.input(".scout-dungeons select", "reveal");
    assert.match(await preview(), /Dungeon · The Maelstrom/);
    await ui.input(".scout-dungeons select", "ruins");
    assert.match(await preview(), /Forest · Ruins · Wolves/);
    await ui.input(".scout-dungeons select", "withhold");
    await ui.capture("dungeon-review", ".decision-queue .discovery-preview");
    await ui.click(".decision-queue button", "Send scouting report");
    await ui.find(".decision-queue", "Inbox notices sent");
  });
  const after = await app.call("world.local", restored);
  assert.equal(after.orders, undefined);
  const report = after.remembered.find((h) => h.terrain === "Forest");
  assert.equal(report.description, "Forest · Wolves");
  assert.doesNotMatch(
    JSON.stringify(after),
    /Dungeon|Ruins|Maelstrom|73 wolves/i,
  );
  assert.equal(
    await app.db
      .prepare(
        "SELECT count(*) n FROM mail_messages WHERE source_kind='map.discovery'",
      )
      .first("n"),
    2,
  );
  console.log(
    "PASS dungeon exception, review choices and a veto without a ruins marker or a duplicate notice",
  );
} finally {
  await app.close();
}
