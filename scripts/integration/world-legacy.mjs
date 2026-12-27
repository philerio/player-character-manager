import assert from "node:assert/strict";
import { campaign } from "./campaign.mjs";
import { checkWorld } from "./world-client.mjs";

const app = await campaign();
try {
  const player = await app.login("player");
  const characterId = "player-character",
    hexId = "damocles/M4";
  const original = () =>
    app.db
      .prepare("SELECT * FROM records WHERE kind='scouting' ORDER BY id")
      .all()
      .then((r) => r.results);
  const count = async () =>
    Promise.all(
      [
        "geo_movements",
        "geo_sight_memory",
        "notification_outbox",
        "command_receipts",
        "geo_sight_facts",
      ].map((t) => app.db.prepare("SELECT count(*) n FROM " + t).first("n")),
    );
  await app.db.batch([
    app.db.prepare(
      "UPDATE territories SET data=json_set(data,'$.hexNumber','M4','$.name','Alder Wood') WHERE id='territory'",
    ),
    ...[
      ["patrol", "completed", "2025-02-15"],
      ["second", "completed", "2025-02-16"],
      ["waiting", "completed", ""],
      ["missing", "failed", "2025-02-14"],
    ].map(([id, status, resultsViewedAt]) =>
      app.db
        .prepare(
          "INSERT INTO records (kind,id,character_id,territory_id,updated_at,data) VALUES ('scouting',?,'player-character','territory','2025-02-16',?)",
        )
        .bind(
          id,
          JSON.stringify({
            missionId: id,
            characterId,
            territoryId: "territory",
            status,
            resultsViewedAt,
            hexNumber: id === "patrol" ? "2" : "4.4",
            encounteredInhabitants: "94 secret goblins",
          }),
        ),
    ),
  ]);
  const before = await original(),
    totals = await count();
  const audit = await app.call("world.legacy", {
    sessionToken: await app.login("dm"),
  });
  const data = {
    campaignId: audit.campaignId,
    reports: [
      {
        mission: "patrol",
        characterId,
        territoryId: "territory",
        hexId,
        cellKey: "2.0",
        opened: "2025-02-15",
        landmark: "Ruins",
        terrain: "Forest",
        date: "Midwinter",
        source: "Returning patrol",
        description: "Goblin tracks among the ruins.",
      },
    ],
  };
  data.reports.push({
    ...data.reports[0],
    mission: "second",
    cellKey: "4.4",
    opened: "2025-02-16",
    description: "Wolf tracks near the watch.",
  });
  await checkWorld(
    app,
    "dm",
    async (ui) => {
      await ui.click(".atlas-index button", "Territories & scouting");
      await ui.find(".legacy-review select");
      await ui.input(".legacy-review > label select", "territory");
      await ui.click(".legacy-link button", "Review link");
      await ui.find(".legacy-link", "Link Alder Wood");
      assert.deepEqual(await count(), totals);
      await ui.click(".legacy-link button", "Link to M4");
      await ui.find(".legacy-note", "61 controlled");
      await ui.find(".legacy-counts", "1 unopened");
      await ui.find(".legacy-counts", "1 failed");
      await ui.resize(390);
      assert.ok(
        await ui.evaluate(() => {
          const d = document.querySelector(".legacy-review");
          return d.scrollWidth <= d.clientWidth + 1;
        }),
      );
      await ui.capture("phone", ".legacy-review");
      await ui.click(".legacy-review .holding-open", "Holding record");
      await ui.find(".holding-register", "Alder Wood");
      await ui.click(".register-review summary", "Needs review");
      await ui.find(".register-review", "Published census incomplete");
      assert.ok(
        await ui.evaluate(() => {
          const dialog = document.querySelector(".holding-register");
          return dialog.scrollWidth <= dialog.clientWidth;
        }),
      );
      await ui.capture("dm-holding", ".holding-register");
      await ui.click('[aria-label="Close holding record"]');
      await ui.absent(".holding-register");
      await ui.find(".legacy-note", "61 controlled");
      await ui.resize(1366);
      await ui.click(".legacy-file summary");
      await ui.evaluate((data) => {
        const input = document.querySelector(".legacy-file input");
        const dt = new DataTransfer();
        dt.items.add(new File([JSON.stringify(data)], "drafts.json"));
        input.files = dt.files;
        input.dispatchEvent(new Event("change", { bubbles: true }));
      }, data);
      await ui.find(".legacy-file", "2 matched");
      await ui.input(".legacy-review > label:last-of-type select", "patrol");
      await ui.click(".legacy-form button", "Preview memory");
      await ui.find(".legacy-form", "Goblin tracks");
      await ui.capture("preview", ".legacy-form");
      assert.equal(
        await app.db
          .prepare("SELECT count(*) n FROM geo_holding_reports")
          .first("n"),
        0,
      );
      await ui.click(".legacy-form button", "Save memory");
      await ui.find(".legacy-review [role=status]", "Dated memory saved");
      await ui.find(".legacy-file", "1 matched");
      await ui.input(".legacy-review > label:last-of-type select", "second");
      await ui.click(".legacy-form button", "Preview memory");
      await ui.find(".legacy-form", "Wolf tracks");
      await ui.find(".legacy-note", "61 controlled");
      await ui.click(".legacy-review header button", "Close");
      await ui.absent(".legacy-review");
    },
    "world-legacy",
  );
  assert.deepEqual(await original(), before);
  assert.deepEqual(await count(), totals);
  const accounts = await app.call("world.knowledge", {
    sessionToken: player,
    characterId,
    hexId,
  });
  assert.equal(accounts.accounts.length, 1);
  assert.equal(
    accounts.accounts[0].description,
    "Goblin tracks among the ruins.",
  );
  assert.doesNotMatch(JSON.stringify(accounts), /94|secret|waiting|missing/);
  await checkWorld(
    app,
    "dm",
    async (ui) => {
      await ui.click(".atlas-index button", "Territories & scouting");
      await ui.input(".legacy-review > label select", "territory");
      await ui.click(".legacy-review .holding-open");
      await ui.click(".record-section > summary", "Population and workforce");
      await ui.click(".census-panel summary");
      await ui.resize(390);
      await ui.input('.census-panel input[name="residents"]', "201");
      await ui.input('.census-panel input[name="taxable"]', "101");
      await ui.input(
        '.census-panel input[name="reason"]',
        "Private census note",
      );
      await ui.capture("census", ".census-panel");
      await ui.click(".census-panel button", "Confirm census");
      await ui.find(".census-panel", "Current 201");
      await ui.input(".census-panel select", "change");
      await ui.input('.census-panel input[name="delta"]', "10");
      await ui.input('.census-panel input[name="reason"]', "Private event");
      await ui.click(".census-panel button", "Record change");
      await ui.find(".census-panel", "Current 211");
      await ui.input(".census-panel select", "growth");
      await ui.input('.census-panel input[name="rate"]', "1.25");
      await ui.click(".census-panel button", "Save growth rate");
      await ui.find(".census-panel summary", "1.25%");
      assert.ok(
        await ui.evaluate(() => {
          const d = document.querySelector(".holding-register");
          return d.scrollWidth <= d.clientWidth + 1;
        }),
      );
    },
    "world-legacy",
  );
  await checkWorld(
    app,
    "player",
    async (ui) => {
      await ui.absent(".legacy-review");
      await ui.locate("M4");
      await ui.find(".holding-status", "61 controlled subhexes");
      await ui.click(".holding-status button", "Open property");
      await ui.click(".holding-open", "Holding record");
      await ui.find(".register-work", "106");
      await ui.input(".register-find select", "recorded");
      await ui.find(".register-list", "211 residents");
      await ui.absent(".census-panel");
      assert.doesNotMatch(
        await ui.evaluate(
          () => document.querySelector(".holding-register").innerText,
        ),
        /Private census note|Private event/,
      );
      await ui.click('[aria-label="Close holding record"]');
      await ui.click(".property-back");
      await ui.locate("F5");
      await ui.absent(".holding-status");
    },
    "world-legacy",
  );
  await app.checkRestore(3, { outbox: totals[2], reopen: true });
  assert.equal(
    await app.db.prepare("SELECT count(*) n FROM geo_census_log").first("n"),
    3,
  );
  assert.equal(
    await app.db
      .prepare("SELECT count(*) n FROM geo_holding_reports")
      .first("n"),
    1,
  );
  console.log(
    "PASS DM inventory, link and review, private kit, phone, owner status, no side effects, backup and restore",
  );
} finally {
  await app.close();
}
