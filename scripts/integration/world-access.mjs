import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { campaign } from "./campaign.mjs";
import { checkWorld } from "./world-client.mjs";

// One isolated campaign through travel, remote orders, a restore and a
// return to the same coordinates. No user profile, service or saved data.
const app = await campaign();
const pc = "player-character",
  second = "second",
  home = "damocles/M4",
  destination = "damocles/F5";
const cell = (hexId, cellKey = "4.4") => ({ hexId, cellKey });
const results = [];
const requests = (start) =>
  app.responses.slice(start).filter((r) => r.action === "world.local");
const check = (run) => checkWorld(app, "player", run, "map-access");
const one = (sql) => app.db.prepare(sql).first("n");
const browsing = async () =>
  Promise.all([
    one("SELECT count(*) n FROM geo_movements"),
    one("SELECT count(*) n FROM geo_sight_memory"),
    one("SELECT count(*) n FROM records"),
    one("SELECT count(*) n FROM notification_outbox"),
  ]);
const open = async (ui) => {
  await ui.click(".atlas-selection .atlas-open", "Open local map");
  await ui.find(".local-art");
};
const storage = async (ui) => {
  const saved = await ui.evaluate(() =>
    JSON.stringify([localStorage, sessionStorage]),
  );
  assert.doesNotMatch(
    saved,
    /Northwatch|Linden Mere|Lantern patrol|Amber mill|Sealed passage|Quiet archive|West orchard/,
  );
};
async function savedView(ui) {
  return ui.evaluate(() => {
    const el = document.querySelector(".atlas-art"),
      r = el.getBoundingClientRect();
    return [
      document.querySelector(".atlas-controls output").textContent,
      document.querySelector(".atlas-selection")?.dataset.hexId ??
        document.querySelector(".local-selection")?.dataset.selected,
      ...[r.x, r.y, r.width, r.height].map(Math.round),
    ];
  });
}
async function plate(ui, name) {
  await ui.find(
    name === "Damocles"
      ? ".atlas-art canvas[data-ready]"
      : '.atlas-art img[alt*="' + name + '"]',
  );
  await ui.evaluate(async () => {
    const image = document.querySelector(".atlas-art img,.atlas-art canvas");
    await image.decode?.();
    await new Promise(requestAnimationFrame);
  });
}
async function press(ui, x, y) {
  for (const type of ["mousePressed", "mouseReleased"])
    await ui.send("Input.dispatchMouseEvent", {
      type,
      x,
      y,
      button: "left",
      clickCount: 1,
    });
}
async function hit(ui, x, y) {
  const point = await ui.evaluate(
    (x, y) => {
      const img = document.querySelector(".atlas-art img,.atlas-art canvas"),
        rect = img.getBoundingClientRect();
      return [
        rect.x + (rect.width * x) / (img.naturalWidth || 3000),
        rect.y + (rect.height * y) / (img.naturalHeight || 3579),
      ];
    },
    x,
    y,
  );
  await press(ui, ...point);
}

// Hold a legitimate refresh for the first PC until a different PC's
// map is visible. A stale completion must not replace the board or poll.
async function switchDuringRefresh(ui) {
  const held = Promise.withResolvers(),
    released = Promise.withResolvers();
  let caught = false;
  const replies = [];
  app.intercept(async (event, data) => {
    if (event.action !== "world.local") return;
    replies.push(data.characterId);
    if (data.characterId === pc && !caught) {
      caught = true;
      held.resolve();
      await released.promise;
    }
  });
  try {
    // Use the normal polling refresh, with no manual refresh or tab change.
    await Promise.race([
      held.promise,
      delay(10000, null, { ref: false }).then(() => {
        throw Error("No live map refresh");
      }),
    ]);
    await ui.input(".map-character select", second);
    await ui.find('.local-selection[data-selected="4.1"] .local-here', "Zelda");
    await ui.find(".local-selection", "Linden Mere");
    await ui.find(".local-live", "Boats unloading");
    released.resolve();
    // Wait for a new response for the second character, not just one frame.
    const first = replies.length;
    await ui.evaluate(async () => {
      await new Promise(requestAnimationFrame);
      window.dispatchEvent(new Event("focus"));
    });
    for (let i = 0; i < 100 && replies.length === first; i++) await delay(50);
    assert.deepEqual(replies.slice(first), [second]);
    await ui.find(".local-selection", "Linden Mere");
    assert.doesNotMatch(
      await ui.evaluate(
        () => document.querySelector(".world-atlas").textContent,
      ),
      /West orchard|Rebuilding the arch|Sealed passage/,
    );
    await storage(ui);
  } finally {
    released.resolve();
    app.intercept(undefined);
  }
}
async function order(ui) {
  await ui.nav("Territories");
  await ui.click(".territory-missions");
  await ui.click(".active-missions-heading button", "Issue Orders");
  await ui.input(
    ".custom-orders-panel textarea[required]",
    "Repair the boundary posts",
  );
  await ui.input(
    ".custom-orders-panel input[placeholder^='Where']",
    "Test Territory",
  );
  await ui.input(".custom-orders-soldiers input", "10");
  await ui.click(".custom-orders-panel button[type=submit]", "Finalize Orders");
  await ui.find(".custom-mission-card", "Repair the boundary posts");
  await ui.find(".custom-mission-card .scouting-status-active", "Underway");
  assert.equal(
    await one(
      "SELECT count(*) n FROM records WHERE kind='custom' AND territory_id='territory' AND character_id='player-character' AND json_extract(data,'$.objective')='Repair the boundary posts'",
    ),
    1,
  );
  await ui.click('[aria-label="Close active missions"]');
  await ui.nav("World");
}
try {
  const dmToken = await app.login("dm"),
    playerToken = await app.login("player");
  const dm = (action, input) =>
    app.call("world." + action, { sessionToken: dmToken, ...input });
  const player = (action, input) =>
    app.call(action, {
      sessionToken: playerToken,
      characterId: pc,
      commandId: crypto.randomUUID(),
      ...input,
    });
  const place = (characterId, expectedVersion, target) =>
    dm("move", {
      operation: "place",
      commandId: crypto.randomUUID(),
      characterId,
      expectedVersion,
      target,
    });
  const fact = (
    place,
    description,
    terrain,
    landmark,
    activity,
    observable = true,
    expectedVersion = 0,
  ) =>
    dm("fact", {
      place,
      description,
      terrain,
      landmark,
      activity,
      observable,
      expectedVersion,
    });
  const denied = async (hexId, visit, expected = 403, characterId = pc) => {
    const result = await app.call(
      "world.local",
      { characterId, hexId, visit, sessionToken: playerToken },
      false,
      expected,
    );
    for (const key of ["facts", "observed", "remembered", "scouted"])
      assert(!(key in result));
  };
  await player("sheet.update", {
    section: "basics",
    expectedRevision: 1,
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
  await fact(cell(home), "Northwatch", "Forest", "Keep", "Lantern patrol");
  await fact(
    cell(home, "4.1"),
    "Linden Mere",
    "Pond",
    undefined,
    "Boats unloading",
  );
  await fact(
    cell(home, "5.4"),
    "Sealed passage",
    "Hills",
    "Dungeon",
    "Quiet archive",
    false,
  );
  await app.db.batch([
    app.db.prepare(
      "UPDATE territories SET data=json_set(data,'$.hexNumber','M4') WHERE id='territory'",
    ),
    app.db
      .prepare("INSERT INTO geo_territories VALUES ('territory',?)")
      .bind(home),
  ]);
  // A legitimate remote order uses the owner's own squads, never the
  // character's presence or the destination's private facts.
  const recruit = (characterId) =>
    player("retainer.create", {
      characterId,
      type: "force",
      name: "Garrison",
      role: "Footman, light",
      amount: 30,
      costCoin: "gp",
      wageFrequency: "monthly",
      hiringDate: "2026-10-01",
      roster: [{ soldierType: "Footman, light", men: 30 }],
    });
  await recruit(pc);
  const visitingForce = await recruit(second);
  await denied(home, 0);
  await place(pc, 0, cell(home));
  await place(second, 0, cell(home, "4.1"));
  const visitor = await app.call("world.local", {
    sessionToken: playerToken,
    characterId: second,
    hexId: home,
    visit: 1,
  });
  assert.deepEqual(
    visitor.observed.map((o) => o.description),
    ["Linden Mere"],
  );
  const deniedOrder = await app.call(
    "mission.custom.create",
    {
      sessionToken: playerToken,
      characterId: second,
      territoryId: "territory",
      commandId: crypto.randomUUID(),
      objective: "Visitor order",
      missionLocation: "M4",
      startDate: new Date().toISOString().slice(0, 10),
      durationDays: 1,
      allocations: [
        {
          retainerId: visitingForce.retainer.retainerId,
          soldierType: "Footman, light",
          men: 10,
        },
      ],
    },
    false,
    404,
  );
  assert.match(deniedOrder.error, /Territory not found/);
  assert.equal(deniedOrder.ok, false);
  assert.equal(
    await one("SELECT count(*) n FROM records WHERE kind='custom'"),
    0,
  );
  app.intercept((event, data) => {
    if (event.action.startsWith("world."))
      results.push({ action: event.action, data });
  });
  await check(async (ui) => {
    await ui.resize(1366);
    await ui.find('.local-selection[data-selected="4.4"]', "Northwatch");
    await ui.find(".atlas-controls output", "220%");
    assert.equal(requests(0).length, 1);
    await ui.click('[aria-label="Back to Eordeweard"]');
    await plate(ui, "Eordeweard");
    const before = await browsing();
    const publicStart = results.length;
    await hit(ui, 183, 995);
    await plate(ui, "Damocles");
    await ui.click('[aria-label="Recenter map"]');
    await ui.find(".atlas-controls output", "100%");
    // Returning to the region also restores the active PC's selection.
    // Only the current location can supply the "In sight" panel.
    await ui.find(".sight-current", "Lantern patrol");
    const localReads = results
      .slice(publicStart)
      .filter((r) => r.action === "world.local");
    assert.deepEqual(
      localReads.map(({ data }) => [data.hexId, data.visit]),
      [[home, 1]],
    );
    await hit(ui, 1585, 1324);
    await ui.find('.atlas-selection[data-hex-id="damocles/M4"]');
    await ui.find(".sight-current", "Lantern patrol");
    await ui.find(".atlas-controls output", "600%");
    const region = await savedView(ui);
    await open(ui);
    await ui.find(".local-selection", "Northwatch");
    await ui.capture("home", ".local-map");
    await ui.click('[aria-label="Zoom in"]');
    await ui.input('[aria-label="Select subhex"]', "3.4");
    await ui.find(".local-selection", "Unknown");
    const local = await savedView(ui);
    await ui.click('[aria-label="Back to Damocles"]');
    await plate(ui, "Damocles");
    assert.deepEqual(await savedView(ui), region);
    await ui.click('[aria-label="Back to Eordeweard"]');
    await plate(ui, "Eordeweard");
    await ui.absent(".local-art,.local-sheet,.world-knowledge");
    await ui.click(".atlas-open", "Open Damocles");
    await plate(ui, "Damocles");
    assert.deepEqual(await savedView(ui), region);
    await open(ui);
    await ui.find(".local-selection", "Unknown");
    assert.deepEqual(await savedView(ui), local);
    await ui.click(".atlas-locate");
    await ui.submit(".local-sheet form", { "local-search": "Sealed passage" });
    await ui.find(".local-sheet [role=status]", "No matching");
    assert.doesNotMatch(
      JSON.stringify(results),
      /Linden Mere|Boats unloading|Sealed passage|Quiet archive/,
    );
    await storage(ui);
    assert.deepEqual(await browsing(), before);
    console.log(
      "PASS round trip, saved cameras, private search, no movement or discovery on browse",
    );
    await ui.click(".local-toolbar button", "Back");
    await ui.locate("F5");
    await ui.find(".atlas-selection", "outside this hex");
    await ui.input(".where-target select", "cell");
    await ui.input('[aria-label="Subhex"]', "4.4");
    await ui.click(".where-target button", "Plan route");
    await ui.click(".walk-confirm button", "Start walk");
    await ui.click(".walk-confirm button", "Confirm departure");
    await ui.find(".where-current", "In transit");
    const start = app.responses.length;
    await fact(
      cell(destination),
      "Amber mill",
      "Plain",
      "Dwelling",
      "Turning the waterwheel",
    );
    await denied(home, 1);
    await denied(home, 2);
    await denied(destination, 2);
    await ui.locate("M4");
    await ui.find(".sight-memory", "Northwatch");
    await ui.absent(".local-art,.atlas-selection .atlas-open,.sight-current");
    const version = (await dm("local", { hexId: home })).facts.find(
      (f) => f.place.cellKey === "4.4",
    ).version;
    await fact(
      cell(home),
      "West orchard",
      "Plain",
      "Ruins",
      "Rebuilding the arch",
      true,
      version,
    );
    await ui.click('[aria-label="Refresh map details"]');
    await ui.find(".sight-memory", "Northwatch");
    await ui.locate("F5");
    await ui.find(".atlas-selection", "locked during travel");
    await ui.absent(".local-art,.atlas-selection .atlas-open,.sight-current");
    assert.equal(requests(start).length, 0);
    assert.doesNotMatch(
      JSON.stringify(results),
      /West orchard|Amber mill|Rebuilding the arch/,
    );
    await ui.resize(390);
    await place(pc, 2, cell(destination));
    await ui.click('[aria-label="Refresh location"]');
    await ui.find(".sight-current", "Turning the waterwheel");
    await open(ui);
    await ui.find(".local-selection", "Amber mill");
    await ui.capture("arrived", ".local-map");
    await ui.click(".local-toolbar button", "Back");
    await ui.locate("M4");
    await ui.find(".sight-memory", "Northwatch");
    await ui.absent(".local-art,.atlas-selection .atlas-open,.sight-current");
    await denied(home, 3);
    const away = app.responses.length;
    await order(ui);
    await ui.find(".local-selection", "Amber mill");
    await ui.click('[aria-label="Back to Damocles"]');
    await ui.find(".where-current", "Hex F5");
    await ui.locate("M4");
    await ui.find(".sight-memory", "Northwatch");
    await ui.absent(".local-art,.atlas-selection .atlas-open,.sight-current");
    assert(requests(away).length > 0);
    assert(
      !results.some(
        (r) =>
          r.action === "world.local" &&
          r.data.hexId === home &&
          r.data.visit === 3,
      ),
    );
    assert.equal(await one("SELECT count(*) n FROM geo_movements"), 4);
    assert.doesNotMatch(
      JSON.stringify(results),
      /West orchard|Rebuilding the arch|Sealed passage/,
    );
    await storage(ui);
    console.log(
      "PASS departure, both transit locks, construction before arrival, remote orders without sight",
    );
  });
  app.intercept(undefined);
  await app.checkRestore(3, {
    outbox: await one("SELECT count(*) n FROM notification_outbox"),
    reopen: true,
  });
  await denied(home, 3);
  assert.equal(
    await one(
      "SELECT count(*) n FROM records WHERE kind='custom' AND territory_id='territory'",
    ),
    1,
  );
  await check(async (ui) => {
    await ui.find(".local-selection", "Amber mill");
    await ui.click('[aria-label="Back to Damocles"]');
    await ui.find(".where-current", "Hex F5");
    await ui.locate("M4");
    await ui.find(".sight-memory", "Northwatch");
    await ui.input(".where-target select", "cell");
    await ui.input('[aria-label="Subhex"]', "4.4");
    await ui.click(".where-target button", "Plan route");
    await ui.click(".walk-confirm button", "Start walk");
    await ui.click(".walk-confirm button", "Confirm departure");
    await ui.find(".where-current", "In transit");
    await denied(home, 4);
    await denied(destination, 4);
    await place(pc, 4, cell(home));
    await ui.click('[aria-label="Refresh location"]');
    await ui.find(".sight-current", "Rebuilding the arch");
    await denied(home, 1, 409);
    await open(ui);
    await ui.find(".local-selection", "West orchard");
    await ui.find(".local-selection", "Ruins · Plain");
    await ui.capture("return", ".local-map");
    await storage(ui);
    await switchDuringRefresh(ui);
    // Another DM session changes the character's actual position.
    // Do not click Refresh. The open map must close by itself.
    await place(second, 1, cell(destination));
    await ui.find(".atlas-selection", "outside this hex");
    await ui.absent(".local-art,.local-live,.atlas-selection .atlas-open");
    await ui.find(".sight-memory", "Linden Mere");
    const start = app.responses.length;
    await delay(5200);
    assert.equal(
      requests(start).length,
      0,
      "Polling persisted after departure",
    );
    await storage(ui);
    await ui.locate("F5");
    await open(ui);
    await ui.find(".local-selection", "Amber mill");
    await ui.send("Network.enable");
    const online = (offline) =>
      ui.send("Network.emulateNetworkConditions", {
        offline,
        latency: 0,
        downloadThroughput: -1,
        uploadThroughput: -1,
      });
    await online(true);
    await ui.find(".world-presence [role=alert]", "Offline");
    await ui.absent(".local-art,.sight-current,.local-live");
    await place(second, 2, cell(home, "4.1"));
    const reconnect = app.responses.length;
    await online(false);
    await ui.find(".where-current", "Subhex 4.1");
    await ui.find(".sight-memory", "Amber mill");
    await ui.absent(
      ".local-art,.sight-current,.local-live,.atlas-selection .atlas-open",
    );
    assert.equal(
      requests(reconnect).length,
      0,
      "Attempted a stale local read on reconnect",
    );
    await storage(ui);
    console.log(
      "PASS delayed response after PC switch, automatic closure, stopped polling and revalidation on reconnect",
    );
  });
  console.log(
    "PASS restore, return to updated terrain and denial of obsolete visit",
  );
} finally {
  await app.close();
}
