import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { campaign } from "./campaign.mjs";
import { client } from "./client.mjs";

const app = await campaign();
const shots = process.argv.includes("--screens");
if (shots) mkdirSync(".wrangler/atlas", { recursive: true });
async function check(role) {
  const start = app.responses.length;
  const ui = await client(app.origin, role);
  const dm = role === "dm";
  const resize = async (width) => {
    await ui.send("Emulation.setDeviceMetricsOverride", {
      width,
      height: width < 760 ? 844 : 900,
      mobile: width < 760,
      deviceScaleFactor: 1,
    });
    await ui.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() =>
            requestAnimationFrame(() => resolve(true)),
          ),
        ),
    );
  };
  const capture = async (name) => {
    if (!shots) return;
    const { data } = await ui.send("Page.captureScreenshot", { format: "png" });
    writeFileSync(
      ".wrangler/atlas/" + name + ".png",
      Buffer.from(data, "base64"),
    );
  };
  const loaded = async (label) => {
    await ui.find(
      label === "Damocles"
        ? ".atlas-art canvas[data-ready]"
        : '.atlas-art img[alt*="' + label + '"]',
    );
    return ui.evaluate(async () => {
      const img = document.querySelector(".atlas-art img,.atlas-art canvas");
      await img.decode?.();
      const end = performance.now() + 10000;
      while (getComputedStyle(img).visibility !== "visible") {
        if (performance.now() > end) throw Error("Map never appeared");
        await new Promise(requestAnimationFrame);
      }
      return [img.naturalWidth || 3000, img.naturalHeight || 3579];
    });
  };
  const tap = async (x, y) => {
    const p = await ui.evaluate(
      (x, y) => {
        const img = document.querySelector(".atlas-art img,.atlas-art canvas"),
          r = img.getBoundingClientRect();
        return {
          x: r.x + (r.width * x) / (img.naturalWidth || 3000),
          y: r.y + (r.height * y) / (img.naturalHeight || 3579),
        };
      },
      x,
      y,
    );
    if (dm) {
      for (const type of ["mousePressed", "mouseReleased"])
        await ui.send("Input.dispatchMouseEvent", {
          type,
          ...p,
          button: "left",
          clickCount: 1,
        });
    } else {
      await ui.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [p],
      });
      await ui.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
      });
    }
  };
  const nav = dm ? ".desktop-nav" : ".mobile-nav";
  const open = () => ui.click(nav + ' [aria-label="World"]');
  const resources = () =>
    ui.evaluate(() =>
      performance
        .getEntriesByType("resource")
        .map((r) => r.name)
        .filter((n) => /WorldView-|eordeweard-|damocles-/.test(n)),
    );
  try {
    await resize(dm ? 1366 : 390);
    await ui.signIn();
    assert.deepEqual(await resources(), []);
    const index = app.responses.length;
    assert(!app.responses.slice(start).some((r) => r.action === "world.atlas"));
    await open();
    assert.deepEqual(await loaded("Eordeweard"), [951, 1201]);
    assert(!(await resources()).some((r) => r.includes("damocles-")));
    await capture(role + "-world");
    await tap(183, 995);
    assert.deepEqual(await loaded("Damocles"), [3000, 3579]);
    await capture(role + "-kingdom");
    await tap(1585, 1324);
    await ui.find(".atlas-selection h2", "Hex M4");
    await ui.find('.atlas-selection[data-hex-id="damocles/M4"] h2', "Hex M4");
    assert.equal(
      app.responses.slice(index).filter((r) => r.action === "world.atlas")
        .length,
      1,
    );
    await ui.find(".atlas-controls output", "600%");
    await capture(role + "-m4");
    await ui.click(".atlas-style", "Printed map");
    await ui.find('.atlas-art img[alt*="Damocles"]');
    await ui.find(".atlas-controls output", "600%");
    await ui.click(".atlas-style", "Terrain map");
    await loaded("Damocles");
    if (dm) {
      const pt = await ui.evaluate(() => {
        const r = document
          .querySelector(".atlas-surface")
          .getBoundingClientRect();
        return { x: r.x + r.width * 0.55, y: r.y + r.height * 0.55 };
      });
      const wheel = (deltaY) =>
        ui.send("Input.dispatchMouseEvent", {
          type: "mouseWheel",
          ...pt,
          deltaX: 0,
          deltaY,
        });
      await wheel(-100);
      await ui.find(".atlas-controls output", "770%");
      await wheel(100);
      await ui.find(".atlas-controls output", "600%");
      await ui.find(".atlas-selection h2", "Hex M4");
    }
    await ui.click(".atlas-head nav button", "Eordeweard");
    await loaded("Eordeweard");
    await ui.click(".atlas-open");
    await loaded("Damocles");
    await ui.find(".atlas-selection h2", "Hex M4");
    await ui.find(".atlas-controls output", "600%");
    await ui.click('[aria-label="Recenter map"]');
    await ui.find(".atlas-controls output", "100%");
    await ui.click('[aria-label="Zoom in"]');
    await ui.find(".atlas-controls output", "160%");
    if (!dm) {
      // Pinching and dragging on the phone must never activate a hex.
      const touch = (type, xs) =>
        ui.send("Input.dispatchTouchEvent", {
          type,
          touchPoints: xs.map((x, id) => ({ x, y: 334, id })),
        });
      await touch("touchStart", [155, 235]);
      await touch("touchMove", [115, 275]);
      await touch("touchEnd", []);
      await ui.find(".atlas-controls output", "320%");
      const left = () =>
        ui.evaluate(
          () =>
            document.querySelector(".atlas-art").getBoundingClientRect().left,
        );
      const before = await left();
      await touch("touchStart", [195]);
      await touch("touchMove", [245]);
      await touch("touchEnd", []);
      await ui.find(".atlas-selection h2", "Hex M4");
      assert((await left()) > before + 35);
    } else {
      await ui.evaluate(() => document.querySelector(".atlas-surface").focus());
      await ui.send("Input.dispatchKeyEvent", {
        type: "keyDown",
        key: "Home",
        code: "Home",
      });
      await ui.find(".atlas-controls output", "100%");
    }
    await ui.submit(".atlas-index form", { place: "AB3" });
    await ui.find(".atlas-selection h2", "Winterfell");
    await ui.find(
      '.atlas-selection[data-hex-id="damocles/AB3"] h2',
      "Winterfell",
    );
    await ui.submit(".atlas-index form", { place: "B3" });
    await ui.find(".atlas-index [role=status]", "No matching");
    await ui.submit(".atlas-index form", { place: "shipton" });
    await ui.find(".atlas-selection h2", "Shipton");
    assert(
      !app.responses
        .slice(index)
        .some((r) =>
          /^(finance\.|territory\.|scouting\.|sheet\.|sync-revisions|bootstrap)/.test(
            r.action,
          ),
        ),
    );
    if (!dm) {
      await ui.nav("Characters");
      await ui.choose();
      await open();
      await loaded("Eordeweard");
      await ui.nav("Characters");
      await ui.nav("World");
      await loaded("Eordeweard");
    }
    for (const width of [320, 390, 768, 1366]) {
      await resize(width);
      const detail = await ui.evaluate(() => {
        const bar = document.querySelector(
          innerWidth <= 760 ? ".mobile-nav" : ".desktop-nav",
        );
        return {
          wide: document.documentElement.scrollWidth > innerWidth + 1,
          clipped: [...bar.querySelectorAll("button")]
            .filter((b) => b.scrollWidth > b.clientWidth + 1)
            .map((b) => b.innerText),
          current: [...bar.querySelectorAll("[aria-current=page]")].map(
            (b) => b.innerText,
          ),
        };
      });
      assert.deepEqual(
        detail,
        { wide: false, clipped: [], current: ["World"] },
        "Layout at " + width + " " + JSON.stringify(detail),
      );
    }
    await resize(dm ? 1366 : 390);
    if (dm) {
      // Simulate missing regional data only in this disposable fixture.
      await app.db
        .prepare(
          "DELETE FROM geo_hexes WHERE code='F4' AND region_id='damocles'",
        )
        .run();
      await ui.click('.desktop-nav [aria-label="DM Home"]');
      await ui.find(".dm-home h1", "DM Home");
      await open();
      await ui.find(".atlas-index [role=status]", "Showing the printed map");
      await ui.submit(".atlas-index form", { place: "F4" });
      await ui.find(".atlas-selection:not([data-hex-id]) h2", "Hex F4");
      await app.db
        .prepare(
          "INSERT INTO geo_hexes VALUES('restored-f4','damocles','F4',5,30)",
        )
        .run();
      await ui.click(".atlas-index [role=status] button", "Retry");
      await ui.find('.atlas-selection[data-hex-id="restored-f4"] h2', "Hex F4");
      await ui.click('.desktop-nav [aria-label="DM Home"]');
      await ui.find(".dm-home h1", "DM Home");
      await ui.click(".desktop-nav .roster-link");
      await ui.find(".dm-roster .roster-preview");
    } else {
      await ui.nav("Wallet");
      await ui.ready("Test player");
      await ui.nav("Territories");
      await ui.find(".territory-map-hit-area");
    }
    console.log(
      "PASS 08.1–08.2",
      role,
      "World before selection, deferred data, map IDs, M4, Back, search, widths and navigation",
    );
  } finally {
    await ui.close();
  }
}
try {
  // Exercise the real D1 grid trigger and restore without opening a local
  // map in the client. Only the original public captions may cross the API.
  const atlas = async () =>
    app.call("world.atlas", { sessionToken: await app.login("player") }, true);
  const initial = await atlas();
  await app.db.batch([
    app.db.prepare(
      "INSERT INTO geo_local_maps(hex_id) VALUES('damocles/M4'),('damocles/F5')",
    ),
    app.db.prepare(
      "INSERT INTO geo_territories VALUES('territory','damocles/M4')",
    ),
    app.db.prepare(
      "INSERT INTO geo_sites VALUES('unlisted','damocles/M4','4.4','keep','Synthetic private place')",
    ),
  ]);
  await app.checkRestore(3, { outbox: 0, reopen: true });
  assert.deepEqual(await atlas(), initial);
  assert.equal(
    await app.db.prepare("SELECT count(*) n FROM geo_cells").first("n"),
    122,
  );
  assert.equal(
    await app.db
      .prepare(
        "SELECT count(*) n FROM geo_legacy_records WHERE hex_id='damocles/M4' AND cell_key IS NOT NULL",
      )
      .first("n"),
    3,
  );
  assert.equal(
    await app.db
      .prepare("SELECT cell_key FROM geo_sites WHERE id='unlisted'")
      .first("cell_key"),
    "4.4",
  );
  await check("player");
  await check("dm");
} finally {
  await app.close();
}
