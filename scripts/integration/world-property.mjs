import assert from "node:assert/strict";
import { campaign } from "./campaign.mjs";
import { checkWorld } from "./world-client.mjs";

const app = await campaign();
const characterId = "player-character",
  hexId = "damocles/M4";
// Login initializes each PC's wallet. Count all other entries, including every treasury change.
const counts = () =>
  Promise.all([
    ...[
      "geo_movements",
      "geo_sight_memory",
      "records",
      "notification_outbox",
      "command_receipts",
    ].map((name) =>
      app.db.prepare("SELECT count(*) n FROM " + name).first("n"),
    ),
    app.db
      .prepare(
        "SELECT count(*) n FROM account_events e JOIN finance_accounts a ON a.id=e.account_id WHERE a.kind<>'character' OR e.command_id <> 'opening' OR e.version<>0",
      )
      .first("n"),
  ]);
try {
  const sessionToken = await app.login("dm");
  const call = (action, input) =>
    app.call("world." + action, {
      sessionToken,
      characterId,
      commandId: crypto.randomUUID(),
      ...input,
    });
  await call("fact", {
    place: { hexId, cellKey: "4.4" },
    terrain: "Hills",
    landmark: "Dungeon",
    description: "Secret passage",
    observable: false,
    activity: "Hidden patrol",
    expectedVersion: 0,
  });
  await app.db.batch([
    app.db.prepare(
      "UPDATE territories SET data=json_set(data,'$.name','Alder Wood','$.hexNumber','M4','$.assets',json('[{\"name\":\"East farm\",\"quantity\":1,\"type\":\"Farmland\"}]')) WHERE id='territory'",
    ),
    app.db
      .prepare("INSERT INTO geo_territories VALUES ('territory',?)")
      .bind(hexId),
    app.db.prepare(`INSERT INTO account_events
    SELECT id,0,'test-reserves',NULL,'player','opening','opening','2026-01-01',
    '{"transactions":[{"label":"Reserve","kind":"income","coins":{"pp":0,"gp":840,"sp":0,"cp":0}}]}'
    FROM finance_accounts WHERE entity_id='territory' AND kind='territory' AND slot='primary'`),
  ]);
  for (const [cellKey, terrain, landmark, drawing] of [
    ["4.4", "Forest", "Keep", 8],
    ["3.4", "Pond"],
    ["2.4", "Pond"],
    ["4.3", "Forest"],
    ["3.3", "Forest"],
    ["2.3", "Forest", "Hamlet"],
    ["5.3", "Forest"],
    ["6.3", "Hills"],
    ["6.4", "Plain", "Tower"],
    ["5.4", "Plain", undefined, 4096],
    ["4.5", "Plain"],
    ["3.5", "Forest", undefined, 9],
    ["2.5", "Forest", undefined, 9],
    ["1.5", "Plain", undefined, 9],
    ["5.5", "Marsh"],
    ["4.2", "Forest"],
    ["3.2", "Forest"],
    ["4.6", "Hills"],
    ["3.6", "Forest"],
  ]) {
    await call("report", {
      place: { hexId, cellKey },
      source: "Patrol",
      date: "14 Highsummer",
      description:
        landmark === "Keep"
          ? "The keep overlooks a wooded valley."
          : landmark || terrain,
      art: { terrain, landmark, drawing },
    });
  }
  const before = await counts();
  const check = (run) => checkWorld(app, "player", run, "world-property");
  await check(async (ui) => {
    await ui.locate("M4");
    await ui.find(".atlas-owned[data-holding=M4]");
    await ui.click(".atlas-land input");
    await ui.absent(".atlas-owned");
    await ui.click(".holding-status button", "Open property");
    await ui.find(".property-info", "Alder Wood");
    await ui.find('.property-choice[data-selected="4.4"]');
    await ui.find(".property-summary", "840 gp");
    assert.equal(
      await ui.evaluate(
        () => document.querySelectorAll("[data-controlled]").length,
      ),
      61,
    );
    assert.doesNotMatch(
      await ui.evaluate(() => document.querySelector(".property").innerHTML),
      /Secret passage|Hidden patrol|Dungeon/,
    );
    await ui.capture("phone", ".property");
    await ui.click(".holding-open", "Holding record");
    await ui.find(".holding-register", "Alder Wood");
    await ui.absent(".register-list");
    await ui.input(".register-find select", "recorded");
    await ui.find(".register-list", "Pond");
    await ui.absent(".register-review");
    assert.ok(
      await ui.evaluate(() => {
        const dialog = document.querySelector(".holding-register");
        return (
          dialog.scrollWidth <= dialog.clientWidth &&
          !/Dungeon|Secret passage|Hidden patrol/.test(dialog.innerHTML) &&
          [...dialog.querySelectorAll(".register-totals dt")].some(
            (item) =>
              item.textContent === "Taxable residents" &&
              item.nextElementSibling?.textContent === "Unknown",
          )
        );
      }),
    );
    await ui.capture("holding", ".holding-register");
    await ui.input(
      '.holding-register [aria-label="Land register filter"]',
      "all",
    );
    assert.equal(
      await ui.evaluate(
        () =>
          document.querySelectorAll(".holding-register [data-parcel]").length,
      ),
      61,
    );
    await ui.input('.holding-register input[type="search"]', "3.4");
    assert.equal(
      await ui.evaluate(
        () =>
          document.querySelectorAll(".holding-register [data-parcel]").length,
      ),
      1,
    );
    await ui.click('[aria-label="Close holding record"]');
    await ui.absent(".holding-register");
    for (const key of ["3.4", "4.4"]) {
      const { x, y } = await ui.evaluate((key) => {
        const p = new DOMPoint().matrixTransform(
          document.querySelector('[data-cell="' + key + '"]').getScreenCTM(),
        );
        return { x: p.x, y: p.y };
      }, key);
      await ui.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x, y }],
      });
      await ui.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
      });
      await ui.find('.property-choice[data-selected="' + key + '"]');
    }
    await ui.click(".property-more", "Details");
    await ui.find("#parcel-details[data-expanded=true]", "wooded valley");
    await ui.click(".property-layers button");
    for (const name of [
      "control",
      "roads",
      "rivers",
      "terrain",
      "sites",
      "coordinates",
      "history",
    ])
      await ui.click('.property-layers input[name="' + name + '"]');
    await ui.absent(
      ".property [data-controlled],.property [data-drawing],.property [data-landmark],.property .local-coordinate",
    );
    await ui.find('.property [data-selected-cell="4.4"]');
    for (const name of [
      "control",
      "roads",
      "rivers",
      "terrain",
      "sites",
      "coordinates",
      "history",
    ])
      await ui.click('.property-layers input[name="' + name + '"]');
    await ui.click(".property-layers button");
    await ui.resize(1366);
    await ui.capture("desktop", ".property");
    await ui.click(".property-actions button", "Manage territory");
    await ui.find(".territory-management-modal", "Alder Wood");
    await ui.click(".territory-management-modal .modal-close");
    await ui.click(".property-actions button", "Active missions");
    await ui.find(".active-missions-heading");
    await ui.click('[aria-label="Close active missions"]');
    await ui.click(".holding-open", "Holding record");
    await ui.input(".register-find input", "3.4");
    await ui.find('.holding-register [data-parcel="3.4"]');
    await ui.click('.holding-register [data-parcel="3.4"] button');
    await ui.absent(".holding-register");
    await ui.find('.property-choice[data-selected="3.4"]');
    await ui.find(".property-features", "Pond");
    await ui.send("Network.enable");
    const connect = (offline) =>
      ui.send("Network.emulateNetworkConditions", {
        offline,
        latency: 0,
        downloadThroughput: -1,
        uploadThroughput: -1,
      });
    await connect(true);
    await ui.find(".property [role=alert]");
    await ui.absent(".property-info,.property-actions,[data-controlled]");
    await connect(false);
    await ui.find('.property-choice[data-selected="3.4"]');
    await ui.click(".property-back", "Damocles");
    await ui.find('.atlas-selection[data-hex-id="damocles/M4"]');
    await ui.resize(390);
    await ui.nav("Territories");
    await ui.click(".territory-property", "Open property");
    await ui.find('.property-choice[data-selected="3.4"]');
    await ui.click(".property-actions button", "Active missions");
    await ui.find(".active-missions-heading");
    await ui.click('[aria-label="Close active missions"]');
    await ui.click(".property-back", "Territories");
    await ui.find(".territory-missions");
    await ui.click(".territory-property");
    await ui.find(".property-info", "Alder Wood");
    await ui.input(".property-head select", "second");
    await ui.find(".territory-empty");
    await ui.absent(".property-info,.territory-property,.property-actions");
    assert.equal(
      app.responses.filter((r) => r.action === "world.local").length,
      0,
    );
  });
  assert.deepEqual(await counts(), before);
  console.log(
    "PASS shared property, layers, two entrances, same coordinate, remote tools, private knowledge and PC switch",
  );
  await call("move", {
    operation: "place",
    expectedVersion: 0,
    target: { hexId, cellKey: "3.4" },
  });
  await check(async (ui) => {
    await ui.locate("M4");
    await ui.click(".atlas-selection button", "Open local map");
    await ui.find(".local-selection");
    await ui.input(".local-coordinate-row select", "4.3");
    await ui.click(".local-selection button", "Open property");
    await ui.find('.property-choice[data-selected="4.3"]');
    await ui.click(".property-back", "Local map");
    await ui.find('.local-selection[data-selected="4.3"]');
    await ui.click(".local-selection button", "Open property");
    await ui.find(".property-info");
    await app.db
      .prepare("UPDATE territories SET active=0 WHERE id='territory'")
      .run();
    await ui.click('[aria-label="Refresh property"]');
    await ui.find(".property [role=alert]");
    await ui.absent(".property-info,.property-actions,[data-controlled]");
  });
  console.log("PASS on-site selection, local map return and loss of control");
  await app.db.batch([
    app.db.prepare("UPDATE territories SET active=1 WHERE id='territory'"),
    app.db.prepare(
      'INSERT INTO territories(id,character_id,active,data) VALUES(\'other-holding\',\'player-character\',1,\'{"name":"Alder Bank","hexNumber":"F5"}\')',
    ),
    app.db.prepare(
      "INSERT OR IGNORE INTO geo_local_maps(hex_id) VALUES('damocles/F5')",
    ),
    app.db.prepare(
      "INSERT INTO geo_territories VALUES('other-holding','damocles/F5')",
    ),
  ]);
  const baseline = await counts();
  await check(async (ui) => {
    await ui.locate("M4");
    await ui.click(".holding-status button", "Open property");
    await ui.find(".property-title h1", "Alder Wood");
    await ui.input(".property-choice select", "5.4");
    await ui.input('[aria-label="Switch holding"]', "other-holding");
    await ui.find(".property-title h1", "Alder Bank");
    await ui.find('.property-choice[data-selected="4.4"]');
    await ui.input('[aria-label="Switch holding"]', "territory");
    await ui.find(".property-title h1", "Alder Wood");
    await ui.find('.property-choice[data-selected="5.4"]');
  });
  assert.deepEqual(await counts(), baseline);
  console.log("PASS separate holdings, saved selections and no PC movement");
} finally {
  await app.close();
}
