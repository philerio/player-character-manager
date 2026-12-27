import assert from "node:assert/strict";
import { campaign } from "./campaign.mjs";
import { checkWorld, tap } from "./world-client.mjs";
import * as xlsx from "xlsx";

const app = await campaign();
const hexId = "damocles/F5";
const check = (role, run) => checkWorld(app, role, run, "map-editor");
const open = async (ui, player = false) => {
  await ui.locate("F5");
  await ui.click(
    player ? ".regional-explore .atlas-open" : ".atlas-selection .atlas-open",
    player ? "Explore hex" : "Open local map",
  );
  await ui.find(".local-selection");
};
const edit = async (ui) => {
  await ui.click(".local-sheet button", "Edit map");
  await ui.find(".brush-grid");
};
async function gestures(ui) {
  await ui.find('.atlas-art[style*="visibility: visible"]');
  await ui.click('[aria-label="Recenter map"]');
  const where = () =>
    ui.evaluate(async () => {
      const el = document.querySelector(".atlas-surface");
      el.scrollIntoView({ block: "center" });
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
      const r = el.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    });
  const pt = await where();
  for (const deltaY of [-100, 100]) {
    await ui.send("Input.dispatchMouseEvent", {
      type: "mouseWheel",
      ...pt,
      deltaX: 0,
      deltaY,
    });
    await ui.find(".atlas-controls output", deltaY < 0 ? "128%" : "100%");
  }
  await ui.resize(390);
  const { x, y } = await where();
  const touch = (type, gap) =>
    ui.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: gap
        ? [-gap, gap].map((dx, id) => ({ x: x + dx, y, id }))
        : [],
    });
  await touch("touchStart", 35);
  await touch("touchMove", 70);
  await touch("touchEnd");
  await ui.find(".atlas-controls output", "200%");
  await ui.click('[aria-label="Recenter map"]');
  await ui.resize(1366);
}
try {
  const sessionToken = await app.login("dm");
  const dm = (action, data) =>
    app.call("world." + action, { sessionToken, hexId, ...data });
  await dm("move", {
    operation: "place",
    characterId: "player-character",
    expectedVersion: 0,
    commandId: crypto.randomUUID(),
    target: { hexId, cellKey: "4.4" },
  });
  await check("dm", async (ui) => {
    await ui.click('[aria-label="Back to Eordeweard"]');
    await ui.find(".atlas-art img");
    await gestures(ui);
    await ui.locate("F5");
    await ui.find(".atlas-art canvas[data-ready]");
    await ui.capture("regional-fields", ".atlas-surface");
    await gestures(ui);
    await ui.locate("Y3");
    await ui.capture("regional-pines", ".atlas-surface");
    await ui.locate("M4");
    await ui.capture("regional-oaks", ".atlas-surface");
    if (process.argv.includes("--screens")) {
      await ui.locate("AA7");
      await ui.click('[aria-label="Zoom in"]');
      await ui.click('[aria-label="Zoom in"]');
      await ui.capture("regional-roses", ".atlas-surface");
    }
    await open(ui);
    await gestures(ui);
    await edit(ui);
    await ui.click(".brush-grid button", "Ocean");
    await gestures(ui);
    await ui.absent("[data-drawing]");
    assert.equal((await dm("editor")).draft, undefined);
    console.log(
      "PASS wheel and mobile pinch across world, region, local and editor without accidental paints",
    );
    await ui.click(".brush-grid button", "Mountains");
    await ui.click(".cart-fill");
    await ui.click(".brush-grid button", "Valley");
    const valley = [
      "3.1",
      "3.2",
      "4.2",
      "3.3",
      "4.3",
      "4.4",
      "5.4",
      "4.5",
      "5.5",
      "5.6",
      "5.7",
    ];
    for (const key of valley) await tap(ui, key);
    await ui.click(".cart-tools button", "Select");
    for (const [key, landmark] of [
      ["3.4", "Keep"],
      ["5.5", "Village"],
    ]) {
      await tap(ui, key);
      await ui.input(".cart-panel label select", landmark);
      await ui.find('[data-cell="' + key + '"] use[href$="valleys"]');
    }
    await ui.find(".cart-save", "Draft saved");
    const relief = (await dm("editor")).draft.cells;
    assert.equal(relief["3.4"].terrain, "Mountains");
    assert.equal(relief["5.5"].terrain, "Valley");
    assert.equal(relief["3.4"].landmark, "Keep");
    assert.equal(relief["5.5"].landmark, "Village");
    await ui.capture("valley", ".local-map");
    await ui.resize(390);
    await ui.evaluate(() =>
      document.querySelector(".local-map").scrollIntoView({ block: "center" }),
    );
    await ui.capture("valley-mobile", ".local-map");
    await ui.resize(1366);
    for (let i = 0; i < valley.length + 3; i++)
      await ui.click('[aria-label="Undo"]');
    await ui.absent('use[href$="peaks"],use[href$="valleys"]');
    console.log(
      "PASS mountain and valley paint, open a basin for a keep and undo at phone and desktop widths",
    );
    await ui.click(".brush-grid button", "Pine forest");
    await tap(ui, "4.4");
    await ui.find(".cart-save", "Draft saved");
    assert.equal(
      (await dm("editor")).draft.cells["4.4"].terrain,
      "Pine forest",
    );
    await ui.click(".cart-fill");
    await ui.click(".brush-grid button", "Forest");
    const oaks = [
      "2.2",
      "3.2",
      "2.3",
      "3.3",
      "4.3",
      "1.4",
      "2.4",
      "3.4",
      "4.4",
      "2.5",
      "3.5",
      "4.5",
      "3.6",
      "4.6",
    ];
    for (const key of oaks) await tap(ui, key);
    const treeFrames = () =>
      ui.evaluate(() =>
        Array.from(document.querySelectorAll("[data-grove]"), (el) => [
          el.dataset.grove,
          el.getAttribute("viewBox"),
          el.getAttribute("width"),
        ]),
      );
    const beforeSites = await treeFrames();
    assert.equal(beforeSites.length, 61);
    assert.equal(
      beforeSites.filter(([type]) => type === "oak").length,
      oaks.length,
    );
    assert.equal(new Set(beforeSites.map(([, frame]) => frame)).size, 8);
    await ui.click(".cart-tools button", "Select");
    const places = [
      ["3.3", "Castle"],
      ["4.5", "Village"],
      ["5.3", "Village"],
      ["6.5", "Castle"],
    ];
    for (const [key, type] of places) {
      await tap(ui, key);
      await ui.input(".cart-panel label select", type);
      await ui.find('[data-cell="' + key + '"] [data-grove][data-clearing]');
    }
    const withSites = await treeFrames();
    assert.equal(withSites.length, 61);
    assert.deepEqual(
      withSites.map((row) => row.slice(0, 2)),
      beforeSites.map((row) => row.slice(0, 2)),
    );
    await ui.find(".cart-save", "Draft saved");
    await ui.capture("groves", ".local-map");
    await ui.resize(390);
    await ui.evaluate(() =>
      document.querySelector(".local-map").scrollIntoView({ block: "center" }),
    );
    await ui.capture("groves-mobile", ".local-map");
    await ui.click('[aria-label="Zoom in"]');
    await ui.click('[aria-label="Zoom in"]');
    await ui.capture("groves-zoom", ".local-map");
    await ui.click('[aria-label="Recenter map"]');
    await ui.resize(1366);
    for (const _ of places) await ui.click('[aria-label="Undo"]');
    assert.deepEqual(await treeFrames(), beforeSites);
    for (const _ of oaks) await ui.click('[aria-label="Undo"]');
    await ui.click('[aria-label="Undo"]');
    console.log(
      "PASS four oak and four pine variants keep their trees when castles and villages appear, then restore on undo",
    );
    await ui.click('[aria-label="Undo"]');
    await ui.click(".brush-grid button", "Plain");
    await ui.click(".cart-fill");
    await ui.click(".cart-tools button", "Fields");
    const farmCells = ["3.3", "4.3", "5.3", "3.4", "4.4", "5.4", "4.5", "5.5"];
    for (const key of farmCells) await tap(ui, key);
    await ui.find("[data-plot]");
    assert.deepEqual(
      await ui.evaluate(() =>
        Array.from(document.querySelectorAll('[data-plot="wheat"]'), (plot) =>
          plot.getAttribute("viewBox"),
        ),
      ),
      farmCells.map(() => "8 44 241 168"),
    );
    await ui.capture("fields", ".local-map");
    await ui.resize(390);
    await ui.capture("fields-mobile", ".local-map");
    await ui.resize(1366);
    for (const key of farmCells) await tap(ui, key);
    await ui.absent("[data-plot]");
    await ui.click(".brush-grid button", "Forest");
    await tap(ui, "4.4");
    await tap(ui, "3.4");
    await ui.click(".cart-tools button", "Road");
    await tap(ui, "3.4");
    await tap(ui, "4.4");
    await ui.click(".cart-tools button", "River");
    await tap(ui, "4.4");
    await tap(ui, "4.5");
    await ui.click('[aria-label="Undo"]');
    await ui.absent('[data-drawing="4.5"]');
    await ui.click('[aria-label="Redo"]');
    await ui.find('[data-drawing="4.5"]');
    await ui.click(".cart-tools button", "Fields");
    await tap(ui, "4.4");
    await ui.click(".cart-tools button", "Eraser");
    await tap(ui, "4.4");
    await ui.absent("[data-drawing]");
    await ui.absent("[data-plot]");
    await ui.click('[aria-label="Undo"]');
    await ui.find('[data-drawing="4.4"] [data-plot]');
    await ui.capture("fields-routes", ".local-map");
    for (const key of ["3.4", "4.4", "4.5"])
      await ui.find('[data-drawing="' + key + '"]');
    await ui.click('[aria-label="Undo"]');
    await ui.click(".cart-tools button", "Select");
    await ui.input("#cart-key", "4.4");
    await ui.input(".cart-panel label select", "Keep");
    await ui.click(".cart-panel button", "Move symbol");
    await tap(ui, "3.4");
    await ui.find('[data-cell="3.4"] [data-clearing]');
    await ui.absent('[data-cell="4.4"] [data-clearing]');
    await ui.click(".cart-panel button", "Move symbol");
    await tap(ui, "4.4");
    await ui.find('[data-cell="4.4"] [data-clearing]');
    await ui.absent('[data-cell="3.4"] [data-clearing]');
    await ui.input('.cart-panel textarea[name="description"]', "Boundary Keep");
    await ui.click(".cart-check input"); // Ruler
    await ui.click(".cart-check input:not(:checked)"); // Observable
    await ui.find(".cart-save", "Draft saved");
    await ui.click(".cart-head button", "Back to map");
    await ui.find(".local-selection", "Keep · Forest");
    await ui.find(".local-selection", "DM draft");
    await ui.capture("forest-keep", ".local-map");
    await ui.find(".local-sheet", "Private draft");
    assert.equal((await dm("local")).facts.length, 0);
    await ui.click('[aria-label="Back to Damocles"]');
    await open(ui);
    await ui.find(".local-selection", "Keep · Forest");
    await ui.find(".local-selection", "DM draft");
    await edit(ui);
    await ui.find(".cart-panel", "Boundary Keep");
    // Complete a manual publication without uploading files or using a bot.
    await ui.click(".cart-head button", "Review");
    await ui.click(".cart-panel button", "Publish F5");
    await ui.find(".local-selection", "Keep · Forest");
    await ui.absent(".local-sheet .local-help[data-draft]");
    assert.equal((await dm("local")).facts.length, 61);
    await edit(ui);
    await ui.click(".cart-head button", "Import");
    // Include a conflicting town where a PC is standing. Keep it private.
    const keys = await ui.evaluate(() =>
      [...document.querySelectorAll("[data-cell]")].map((n) => n.dataset.cell),
    );
    const book = xlsx.utils.book_new();
    const data = [
      [
        "Hex",
        "Terrain",
        "Inhabitants",
        "Dungeon?",
        "Settlement?",
        "Settlement Name",
        "Settlement Inhabitants?",
        "Potential Hostile Encounter Population",
        "Hex Population Values",
        "Reaction",
        "DM Only Information",
      ],
      ...keys.map((key, i) => [
        Number(key),
        key === "4.4"
          ? "Forest"
          : key === "6.8"
            ? "unrecognized"
            : [
                "Plain",
                "Plain",
                "Plain",
                "Forest",
                "Forest",
                "Hills",
                "Pond",
                "Scrub",
                "Forest",
              ][i % 9],
        key === "4.4" ? "Marsh deer" : "",
        "no",
        key === "4.4" ? "town" : key === "2.2" ? "village" : "no",
        key === "4.4" ? "Hidden refuge" : "",
        "Private household",
        12,
        55,
        "Cautious",
        "DM secret",
      ]),
    ];
    const sheet = xlsx.utils.aoa_to_sheet(data);
    sheet["!ref"] = "A1:K1000";
    xlsx.utils.book_append_sheet(book, sheet, "Inhabitants");
    const bytes = xlsx.write(book, { type: "base64", bookType: "xlsx" });
    await ui.evaluate(async (bytes) => {
      function attach(selector, file) {
        const box = document.querySelector(selector);
        const dt = new DataTransfer();
        dt.items.add(file);
        box.files = dt.files;
        box.dispatchEvent(new Event("change", { bubbles: true }));
      }
      attach(
        '[accept=".xlsx"]',
        new File(
          [Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0))],
          "Fictional.xlsx",
        ),
      );
    }, bytes);
    await ui.find(".cart-card", "61 addressed cells");
    await ui.find(".cart-conflicts", "Hidden refuge");
    await ui.click(".cart-card .cart-check", "Use all workbook changes");
    await ui.click(".cart-conflicts label", "Add site · Town");
    await ui.evaluate(async () => {
      const canvas = document.createElement("canvas");
      canvas.width = 900;
      canvas.height = 800;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#315551";
      ctx.fillRect(0, 0, 900, 800);
      ctx.fillStyle = "#fff";
      ctx.font = "34px Georgia";
      ctx.fillText("Private alignment guide", 280, 340);
      const blob = await new Promise((r) => canvas.toBlob(r));
      const input = document.querySelector('[accept^="image/png"]');
      const dt = new DataTransfer();
      dt.items.add(new File([blob], "guide.png", { type: "image/png" }));
      input.files = dt.files;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await ui.find(".cart-panel button", "Remove reference");
    await ui.click(".cart-card button", "Apply to draft");
    await ui.find(".cart-attention", "6.8");
    await ui.input(".cart-panel input[type=range]", "0");
    await ui.click(".brush-grid button", "Ocean");
    await tap(ui, "6.8");
    await ui.absent(".cart-attention");
    await ui.input("#cart-key", "4.4");
    await ui.find(".cart-panel", "Hidden refuge");
    await ui.find(".cart-save", "Draft saved");
    await ui.evaluate(() => {
      window.scrollTo(0, 0);
      document.querySelector(".cart-panel").scrollTop = 0;
    });
    await ui.capture("draft", ".local-map");
    await ui.resize(390);
    await ui.capture("mobile", ".local-map");
    await ui.resize(1366);
    await ui.click(".cart-head button", "Preview");
    await ui.input(".cart-panel input[type=search]", "Test player");
    await ui.click(".cart-result", "Test player");
    await ui.find(".cart-read", "Boundary Keep");
    await ui.absent('.local-art image[href^="data:"]');
    assert.doesNotMatch(
      await ui.evaluate(
        () => document.querySelector(".cartographer").textContent,
      ),
      /Hidden refuge|DM secret|Marsh deer|Private household|Cautious/,
    );
    assert.equal(
      await ui.evaluate(
        () => document.querySelectorAll("[data-drawing]").length,
      ),
      1,
    );
    await ui.capture("preview", ".local-map");
    await ui.click(".cart-head button", "Edit draft");
    await ui.click(".cart-head button", "Review");
    await ui.find(".cart-panel", "61 changed cells");
    await ui.click(".cart-panel button", "Compare with published");
    await ui.click(".cart-panel button", "Show draft");
    await ui.click(".cart-panel button", "Publish F5");
    await ui.find(".local-selection", "Keep · Forest");
    assert.equal((await dm("local")).facts.length, 61);
    console.log(
      "PASS blank grid, paint, paths, undo, redo, save, resume, paired files, corrections, phone, preview and publish",
    );
    await edit(ui);
    await ui.click(".brush-grid button", "Ocean");
    await tap(ui, "4.4");
    await ui.find(".cart-save", "Draft saved");
    await ui.click(".cart-bar button", "Discard");
    await ui.click(".cart-panel button", "Discard saved draft");
    await ui.find(".local-selection", "Keep · Forest");
    assert.equal((await dm("editor")).draft, undefined);
    console.log("PASS discard after publication retains the original terrain");
    await ui.click('[aria-label="Back to Damocles"]');
    await ui.click(".atlas-quick button", "F5");
    await ui.find(".local-selection", "Keep · Forest");
    await ui.click(".world-knowledge button", "Reveal discovery");
    await ui.input(".discovery-form input[type=search]", "Test player");
    await ui.click(".discovery-pcs input");
    await ui.input(".discovery-form textarea", "The path is open");
    await ui.find(".discovery-form", "The path is open");
    await ui.click(".discovery-form button", "Reveal to 1");
    await ui.find(".local-sheet", "Discovery recorded");
    await ui.input("#atlas-direct", "M4");
    await ui.click(".local-sheet form button", "Open");
    await ui.find(".atlas-head", "M4");
    await edit(ui);
    await ui.click(".cart-head button", "Import");
    await ui.click(".cart-card summary", "Map Bot");
    await ui.evaluate(() => {
      const el = document.querySelector('[accept=".json"]');
      const dt = new DataTransfer();
      dt.items.add(
        new File(
          [
            JSON.stringify({
              format: "campaign-map/v1",
              hexId: "damocles/M4",
              cells: {
                4.4: {
                  terrain: "Forest",
                  landmark: "Camp",
                  siteName: "Bracken",
                },
              },
            }),
          ],
          "test.json",
        ),
      );
      el.files = dt.files;
      el.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await ui.find(".cart-card", "1 addressed cells");
    await ui.click(".cart-card button", "Apply to draft");
    await ui.find(".cart-panel", "Camp");
    await ui.click(".cart-panel button", "Remove site only");
    await ui.find(".cart-save", "Draft saved");
    const m4 = (await dm("editor", { hexId: "damocles/M4" })).draft.cells[
      "4.4"
    ];
    assert.equal(m4.terrain, "Forest");
    assert.equal(m4.landmark, undefined);
    await ui.click(".cart-head button", "Back to map");
    await ui.find(".local-selection");
    await ui.click('[aria-label="Back to Damocles"]');
    await ui.click(".atlas-quick button", "M4 · Draft");
    await ui.find(".cart-head", "M4");
    await ui.find(".brush-grid button", "Pine forest");
    console.log(
      "PASS DM shortcuts, individual discovery, assistant file and site removal",
    );
  });
  await app.checkRestore(3, {
    outbox: await app.db
      .prepare("SELECT count(*) n FROM notification_outbox")
      .first("n"),
    reopen: true,
  });
  const result = await dm("editor");
  assert.match(result.published.reference, /^data:image\/webp/);
  assert.equal(result.published.cells["4.4"].landmark, "Keep");
  assert.equal(result.published.cells["4.4"].sites, undefined);
  assert.match(result.published.cells["4.4"].imported, /Hidden refuge/);
  assert.match(result.published.cells["4.4"].imported, /Private household/);
  assert.equal(result.published.cells["4.4"].inhabitants, "Marsh deer");
  await app.call("sheet.update", {
    sessionToken: await app.login("player"),
    characterId: "player-character",
    section: "basics",
    expectedRevision: 1,
    commandId: "scout-ready",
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
  await check("player", async (ui) => {
    await open(ui, true);
    await ui.find(".local-selection", "Boundary Keep");
    await ui.find(".local-selection", "The path is open");
    await ui.resize(390);
    await ui.click(".local-orders button", "Scout this subhex");
    await ui.find(".local-orders fieldset", "Include");
    assert.ok(
      await ui.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await ui.click(".local-orders button", "Cancel");
    await ui.resize(1366);
    await ui.absent(".atlas-quick, .discovery-form, #atlas-direct");
    await ui.absent(
      '.cartographer,.local-sheet .atlas-open,.local-art image[href^="data:"]',
    );
    assert.equal(
      await ui.evaluate(
        () => document.querySelectorAll("[data-drawing]").length,
      ),
      1,
    );
    assert.doesNotMatch(
      await ui.evaluate(
        () => document.querySelector(".local-layout").textContent,
      ),
      /Hidden refuge|DM secret|Marsh deer|Private household|Cautious/,
    );
    await ui.resize(390);
    await ui.click(".local-orders button", "Scout this subhex");
    await ui.click(".local-orders button", "Send scouts");
    await ui.find(".local-orders button", "Recall scouts");
    await ui.absent(".local-orders .discovery-form");
  });
  await check("dm", async (ui) => {
    await ui.click(".atlas-quick button", "Scouting (1)");
    await ui.click(".local-orders button", "Resolve scouting");
    await ui.absent(".local-orders .discovery-pcs");
    await ui.input(".local-orders textarea", "Fresh tracks");
    await ui.find(".local-orders fieldset", "Fresh tracks");
    await ui.click(".local-orders button", "Send report and release scouts");
    await ui.find(".local-sheet", "Discovery recorded");
  });
  await check("player", async (ui) => {
    await open(ui, true);
    await ui.find(".local-selection", "Fresh tracks");
    await ui.find(".local-orders button", "Scout this subhex");
    await ui.absent(".local-orders textarea");
    console.log(
      "PASS phone personal scouting, DM resolution and player report",
    );
  });
  console.log(
    "PASS restore, private annotations, player observation and hidden neighboring drawings",
  );
} finally {
  await app.close();
}
