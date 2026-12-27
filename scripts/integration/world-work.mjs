import * as xlsx from "xlsx";
import assert from "node:assert/strict";
import { campaign } from "./campaign.mjs";
import { checkWorld } from "./world-client.mjs";

// Synthetic holding on M4's printed grid. The test campaign is disposable.
// Use published linework and real dated reports. Never open a private workbook.
const app = await campaign();
const characterId = "player-character",
  hexId = "damocles/M4",
  territoryId = "territory";
const address = { characterId, hexId, territoryId };
const dm = await app.login("dm"),
  player = await app.login("player");
const parcel = (sessionToken = player) =>
  app.call("world.property", { ...address, sessionToken });
async function order(op, sessionToken = player) {
  const { land } = await parcel(sessionToken);
  const command = {
    ...address,
    sessionToken,
    commandId: crypto.randomUUID(),
    revision: land.revision,
    order: op.op === "complete" ? { ...op, setting: land.setting } : op,
  };
  const result = await app.call("world.order", command);
  return {
    id: result.projectId,
    retry: () => app.call("world.order", command),
  };
}
const paths = {
  "Roads To": ["0.5", "1.5", "2.5", "3.5", "4.4"],
  "Rivers To": ["7.2", "6.3", "6.4", "6.5", "6.6", "6.7", "6.8"],
};
function neighbor(path, key) {
  const i = path.indexOf(key);
  return i < 0 ? "" : (path[i + 1] ?? "");
}
async function checkEdges(ui, scope) {
  const result = await ui.evaluate(
    (paths, scope) => {
      const board = document.querySelector(scope + " .local-art");
      const coords = (key) =>
        new DOMPoint().matrixTransform(
          board.querySelector('[data-cell="' + key + '"]').getCTM(),
        );
      const gaps = [];
      for (const [type, keys] of Object.entries(paths)) {
        const paint = type === "Roads To" ? "#efbc77" : "#55bbe8";

        for (const key of keys) {
          const line = board.querySelector(
            '[data-drawing="' + key + '"] path[stroke="' + paint + '"]',
          );
          if (!line) throw Error("Missing " + type + " on " + key);
          const endpoints = line
            .getAttribute("d")
            .split("M0 0 L")
            .slice(1)
            .map((s) => {
              const [x, y] = s.trim().split(" ").map(Number);
              return new DOMPoint(x, y).matrixTransform(line.getCTM());
            });
          const a = coords(key),
            i = keys.indexOf(key);
          const adjacent = [keys[i - 1], keys[i + 1]].filter(Boolean);
          const edge = ["0.5", "7.2", "6.8"].includes(key);
          if (edge) {
            const b = coords(adjacent[0]);
            const miss = Math.min(
              ...endpoints.map(
                (p) =>
                  Math.hypot(
                    p.x - a.x - (a.x - b.x) / 2,
                    p.y - a.y - (a.y - b.y) / 2,
                  ) / Math.hypot(a.x - b.x, a.y - b.y),
              ),
            );
            if (miss > 0.006) gaps.push([type, key, "rim", miss]);
          }
          if (endpoints.length !== adjacent.length + Number(edge))
            throw Error("Extra or missing segment at " + key);
          for (const to of adjacent) {
            const b = coords(to);
            const span = Math.hypot(b.x - a.x, b.y - a.y);
            const miss = Math.min(
              ...endpoints.map(
                (p) =>
                  Math.hypot(p.x - (a.x + b.x) / 2, p.y - (a.y + b.y) / 2) /
                  span,
              ),
            );
            if (miss > 0.006) gaps.push([type, key, to, miss]);
          }
        }
      }
      return gaps;
    },
    paths,
    scope,
  );
  assert.deepEqual(
    result,
    [],
    "Every endpoint must reach the expected shared edge",
  );
}
const artKey = {
  F: "Forest",
  P: "Plain",
  R: "Rough",
  M: "Marsh",
  H: "Hills",
  W: "Pond",
  S: "Scrub",
  T: "Pine forest",
};
const terrainRows = [
  "FFFPF",
  "PRFWPF",
  "FRFFTHF",
  "FFFFFRPF",
  "FPWWFPPFF",
  "PFFFFPFF",
  "FMFFTFT",
  "FFMFFF",
  "MMFFP",
];
async function importRoads() {
  const rows = [
    [
      "Hex",
      "Terrain",
      "Roads To",
      "Rivers To",
      "Fields",
      "DM Only Information",
    ],
  ];
  for (let y = 0; y < 9; y++)
    for (let i = 0; i < 9 - Math.abs(4 - y); i++) {
      const key = [2, 1, 1, 0, 0, 0, 1, 1, 2][y] + i + "." + y;
      rows.push([
        key,
        artKey[terrainRows[y][i]],
        neighbor(paths["Roads To"], key),
        neighbor(paths["Rivers To"], key),
        ["6.8", "5.0"].includes(key) ? "Yes" : "",
        key === "4.4" ? "Private garrison reserve" : "",
      ]);
    }
  const book = xlsx.utils.book_new();
  xlsx.utils.book_append_sheet(
    book,
    xlsx.utils.aoa_to_sheet(rows),
    "Inhabitants",
  );
  const bytes = xlsx.write(book, { type: "base64", bookType: "xlsx" });
  await checkWorld(
    app,
    "dm",
    async (ui) => {
      await ui.locate("M4");
      await ui.click(".atlas-selection .atlas-open", "Open local map");
      await ui.click(".local-sheet button", "Edit map");
      await ui.click(".cart-head button", "Import");
      await ui.find('[accept=".xlsx"]');
      await ui.evaluate((bytes) => {
        const input = document.querySelector('[accept=".xlsx"]');
        const transfer = new DataTransfer();
        transfer.items.add(
          new File(
            [Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0))],
            "M4 Inhabitants.xlsx",
          ),
        );
        input.files = transfer.files;
        input.dispatchEvent(new Event("change", { bubbles: true }));
      }, bytes);
      await ui.find(".cart-card", "61 addressed cells");
      await ui.click(".cart-card button", "Apply to draft");
      await ui.find(".cart-save", "Draft saved");
      await checkEdges(ui, ".cartographer");
    },
    "world-work",
  );
  console.log(
    "PASS Inhabitants XLSX through editor, four road and six river links aligned on both ends",
  );
  return (await app.call("world.editor", { sessionToken: dm, hexId })).draft
    .cells;
}
async function seed() {
  const imported = await importRoads();
  const saved = await app.call("world.editor", { sessionToken: dm, hexId });
  await app.call("world.editor.change", {
    sessionToken: dm,
    hexId,
    expectedVersion: saved.version,
    base: saved.base,
    operation: "publish",
  });
  await app.db.batch([
    app.db.prepare(
      "UPDATE territories SET data=json_set(data,'$.hexNumber','M4','$.name','Ignis Keep') WHERE id='territory'",
    ),
    app.db.prepare(
      "INSERT INTO geo_territories VALUES('territory','damocles/M4')",
    ),
    app.db
      .prepare(`INSERT INTO account_events SELECT id,0,'test-reserves',NULL,'player','opening','opening','2026-01-01',
      '{"transactions":[{"label":"Reserve","kind":"income","coins":{"pp":0,"gp":840,"sp":0,"cp":0}}]}'
      FROM finance_accounts WHERE entity_id='territory' AND kind='territory' AND slot='primary'`),
  ]);
  const sites = {
    4.4: "Keep",
    1.3: "Fort",
    6.4: "Tower",
    "3.0": "Dwelling",
    5.5: "Ruins",
    4.2: "Camp",
    2.6: "Hamlet",
    6.2: "Shrine",
    6.8: "Village",
    1.5: "Dwelling",
    2.1: "Thorp",
    4.7: "Hamlet",
  };
  const reports = [];
  terrainRows.forEach((row, y) =>
    [...row].forEach((ch, i) => {
      const key = [2, 1, 1, 0, 0, 0, 1, 1, 2][y] + i + "." + y;
      const terrain = imported[key].terrain,
        landmark = sites[key];
      const drawing = imported[key].drawing ?? 0;
      reports.push(
        app.db
          .prepare(
            `INSERT INTO geo_sight_memory(character_id,hex_id,cell_key,actor_id,command_id,request_hash,report,source,campaign_date,art,zone)
    VALUES(?,?,?,'dm',?,?,?,?,?,?, 'UTC')`,
          )
          .bind(
            characterId,
            hexId,
            key,
            "field-" + key,
            "a".repeat(64),
            key === "4.4"
              ? "The keep stands above the western road."
              : (landmark ?? terrain),
            "Patrol",
            "14 Highsummer",
            JSON.stringify({ terrain, landmark, drawing }),
          ),
      );
    }),
  );
  assert.equal(reports.length, 61);
  await app.db.batch(reports);
  await order({ op: "setup", pending: false }, dm);
  await order(
    {
      op: "count",
      cell: "4.4",
      residents: 110,
      taxable: 110,
      confirmed: true,
      reason: "Synthetic census",
    },
    dm,
  );
  let focus;
  for (const [cell, kind, progress, op] of [
    ["4.4", "clear", 45],
    ["5.4", "field", 68],
    ["2.2", "prospect", 14],
    ["6.4", "barn", 58, "pause"],
    ["3.6", "timber", 100],
    ["5.5", "well", 20],
    ["3.3", "clear", 25],
    ["3.3", "timber", 32],
    ["2.5", "clear", 100, "complete"],
  ]) {
    const { id } = await order({
      op: "create",
      cell,
      kind,
      workers: cell === "4.4" ? 8 : 3,
      area: cell === "4.4" ? 100 : 25,
      allocations: [],
      request: "",
      title: "",
    });
    if (cell === "4.4") focus = id;
    await order(
      { op: "progress", progress, id, note: "Unpublished project note" },
      dm,
    );
    if (op === "pause") await order({ op, id });
    if (op === "complete")
      await order({ op, id, reason: "", note: "", effects: {} }, dm);
  }
  return focus;
}
const active = '[data-work="4.4"][data-status="active"][data-progress="45"]';
const check = (run) => checkWorld(app, "player", run, "world-work");
async function open(ui) {
  await ui.locate("M4");
  const start = await ui.evaluate(() => performance.now());
  await ui.click(".holding-status button", "Open property");
  const first = await ui.find(".property .local-art");
  console.log("To tiles", Math.round(first - start));
  const elapsed = await ui.evaluate(async (start) => {
    await Promise.all(
      [...document.querySelectorAll(".local-art image")].map((el) => {
        const image = new Image();
        image.src = el.getAttribute("href");
        return image.decode();
      }),
    );
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    return Math.round(performance.now() - start);
  }, start);
  assert.equal(
    await ui.evaluate(
      () => document.querySelectorAll("[data-cell] svg").length,
    ),
    61,
  );
  assert.doesNotMatch(
    await ui.evaluate(() => document.querySelector(".property").innerHTML),
    /Secret patrol|Private garrison|Unpublished project/,
  );
  return elapsed;
}
const marker = (ui, key) =>
  ui.evaluate((key) => {
    const pt = new DOMPoint().matrixTransform(
      document.querySelector('[data-work="' + key + '"]').getScreenCTM(),
    );
    return { x: pt.x, y: pt.y };
  }, key);
async function touch(ui, x, y) {
  await ui.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x, y }],
  });
  await ui.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
}
async function sample(ui, width) {
  await ui.resize(width);
  // Time the same coordinate picker over the entire populated board. Require
  // the visible selection and panel to agree before taking the second frame.
  const result = await ui.evaluate(async () => {
    const menu = document.querySelector(".property-choice select"),
      times = [];
    const frame = () => new Promise(requestAnimationFrame);
    const terrain = document.querySelector("[data-cell]");
    for (const o of menu.options) {
      const start = performance.now();
      menu.value = o.value;
      menu.dispatchEvent(new Event("change", { bubbles: true }));
      await frame();
      await frame();
      if (
        document.querySelector("[data-selected-cell]").dataset.selectedCell !==
          o.value ||
        document.querySelector(".property-choice").dataset.selected !== o.value
      )
        throw Error("Wrong selection: " + o.value);
      times.push(performance.now() - start);
    }
    const sorted = times.sort((a, b) => a - b);
    return {
      n: times.length,
      median: Math.round(sorted[30]),
      p95: Math.round(sorted[57]),
      max: Math.round(sorted[60]),
      stable: terrain === document.querySelector("[data-cell]"),
      overflow: document.documentElement.scrollWidth - innerWidth,
    };
  });
  console.log("Selection to second frame", width, result);
  assert.equal(result.n, 61);
  assert(result.stable && result.overflow <= 1);
  assert(result.p95 <= 200, "Selection p95 over 200 ms");
  await ui.input(".property-choice select", "4.4");
  await ui.click(".property .atlas-controls button", "Fit map");
  await ui.find(".property [data-zoomed=false]");
}

try {
  const id = await seed();
  const done = {
    op: "complete",
    id,
    note: "Unpublished project note",
    reason: "Clearing confirmed.",
    effects: {},
  };
  await check(async (ui) => {
    const elapsed = await open(ui);
    console.log("M4 to decoded art and second frame, ms", elapsed);
    await ui.find(active + " .work-swing");
    await checkEdges(ui, ".property");
    await ui.find('[data-work="3.3"][data-projects="2"]');
    await ui.find('[data-cleared="25"]');
    await ui.find('[data-work="6.4"][data-status="paused"]');
    await ui.find('[data-work="3.6"][data-status="review"]');
    const animations = () =>
      ui.evaluate(
        () =>
          document.querySelector(".map-work").getAnimations({ subtree: true })
            .length,
      );
    const reduce = async (value) =>
      ui.send("Emulation.setEmulatedMedia", {
        features: [{ name: "prefers-reduced-motion", value }],
      });
    await reduce("no-preference");
    assert.equal(await animations(), 1);
    await reduce("reduce");
    assert.equal(await animations(), 0);
    await ui.find(active);
    await ui.find(".land-panel", "45%");
    await ui.capture("phone", ".property");
    await ui.evaluate(() =>
      document
        .querySelector(".property-map")
        .scrollIntoView({ block: "center" }),
    );
    const p = await marker(ui, "5.4");
    await touch(ui, p.x, p.y);
    await ui.find('.property-choice[data-selected="5.4"]');
    await ui.find(".land-panel", "Prepare fields");
    await ui.click(".property-next");
    await ui.find('.property-choice[data-selected="6.4"]');
    await ui.find(".property-map[data-zoomed=true]");
    await ui.click(".property-layers button");
    await ui.click('.property-layers input[name="work"]');
    await ui.absent(".property .map-work,.property-next");
    await ui.find(".land-panel", "Paused");
    await ui.click('.property-layers input[name="work"]');
    await ui.click(".property-layers button");
    await ui.find(active);
    await reduce("no-preference");
    const before = app.responses.filter(
      (x) => x.action === "world.order",
    ).length;
    await sample(ui, 390);
    await sample(ui, 1366);
    assert.equal(
      app.responses.filter((x) => x.action === "world.order").length,
      before,
    );
    await ui.capture("desktop", ".property");
    await ui.evaluate(() =>
      document
        .querySelector(".property-map")
        .scrollIntoView({ block: "center" }),
    );
    const center = await marker(ui, "4.4");
    await ui.send("Input.dispatchMouseEvent", {
      type: "mouseWheel",
      ...center,
      deltaY: -320,
      deltaX: 0,
    });
    await ui.find(".property-map[data-zoomed=true]");
    await ui.capture("zoom", ".property");
    await ui.click('.property [aria-label="Zoom in"]');
    await ui.find('.property .local-art image[href*="terrain-"]');
    await ui.find(active);
    await checkEdges(ui, ".property");
    await ui.click(".land-panel button", "Pause");
    await ui.find(
      '[data-work="4.4"][data-status="paused"][data-progress="45"]',
    );
    assert.equal(await animations(), 0);
    await ui.click('[aria-label="Refresh property"]');
    await ui.find(".land-panel", "Paused");
    await ui.click(".property-back");
    await ui.resize(390);
    await ui.nav("Territories");
    await ui.click(".territory-property", "Open property");
    await ui.find('[data-work="4.4"][data-status="paused"]');
    await ui.click(".land-panel button", "Resume");
    await ui.find(active);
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
    await ui.absent(".map-work,.land-panel,.property-next");
    await connect(false);
    await ui.find(active);
    await ui.input(".property-head select", "second");
    await ui.find(".territory-empty");
    await ui.absent(".map-work,.property-next,.land-panel");
    assert(elapsed <= 4000);
  });
  console.log(
    "PASS both entrances, touch, wheel, motion, reconnect and character switch",
  );
  await app.call("world.move", {
    characterId,
    sessionToken: dm,
    commandId: crypto.randomUUID(),
    operation: "place",
    expectedVersion: 0,
    target: { hexId },
  });
  await check(async (ui) => {
    await ui.locate("M4");
    await ui.click(".atlas-selection button", "Open local map");
    await ui.find(".local-map " + active);
    await ui.find(".local-selection .land-panel", "45%");
    await ui.click(".local-selection .land-panel button", "Manage crew");
    await ui.find(".local-selection .land-entry", "Work crew");
    await ui.absent("dialog[open]");
    await ui.input(
      '.local-selection select[aria-label="Select subhex"]',
      "5.4",
    );
    await ui.find(".local-selection .land-options", "Available orders");
    await ui.absent(".land-entry");
    await ui.click(
      ".local-selection .land-options button",
      "Request other work",
    );
    await ui.input('.land-entry [name="title"]', "Meadow gate");
    await ui.input('.land-entry [name="request"]', "Gate beside the fields");
    await ui.click(".land-entry button", "Send request");
    await ui.find(".local-selection .land-panel", "Meadow gate");
    await ui.find(".local-selection .land-panel", "Pending ruling");
    await ui.find(".local-selection .land-panel button", "Open discussion");
    await ui.absent("dialog[open]");
    await ui.find('.local-map [data-selected-cell="5.4"]');
    await ui.input(
      '.local-selection select[aria-label="Select subhex"]',
      "4.4",
    );
    await checkEdges(ui, ".local-map");
    await ui.click(".local-selection button", "Open property");
    await ui.find(active);
    await order({ op: "progress", id, progress: 100 }, dm);
    await ui.click('[aria-label="Refresh property"]');
    await ui.find('[data-work="4.4"][data-status=review]');
    await ui.find(".property-features", "Forest");
    const closed = await order(done, dm);
    await closed.retry();
    await ui.click('[aria-label="Refresh property"]');
    await ui.find(".property-features", "Plain");
    const updated = await app.call("world.editor", { sessionToken: dm, hexId });
    assert.equal(updated.published.cells["4.4"].terrain, "Plain");
    assert.equal(updated.published.cells["4.4"].drawing, 4);
    await ui.absent('[data-work="4.4"]');
    await checkEdges(ui, ".property");
    await ui.find('[data-work="5.4"]');
    await ui.click(".property-back", "Local map");
    await ui.click('[aria-label="Refresh local map"]');
    await ui.find('.local-selection[data-selected="4.4"]');
    await ui.absent('[data-work="4.4"]');
    await ui.find('[data-work="5.4"]');
    await ui.click(".local-selection button", "Open property");
    await ui.find(".property-features", "Plain");
    await app.db
      .prepare("UPDATE territories SET active=0 WHERE id='territory'")
      .run();
    await ui.click('[aria-label="Refresh property"]');
    await ui.find(".property [role=alert]");
    await ui.absent(".map-work,.property-next,.land-panel,[data-controlled]");
  });
  console.log(
    "PASS return from local map, review, confirmed ground, safe retry and revoked control",
  );
} finally {
  await app.close();
}
