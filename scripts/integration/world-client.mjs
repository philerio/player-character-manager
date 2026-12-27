import { columns } from "../../shared/plate.ts";
import { chart } from "../../shared/waterChart.ts";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { client } from "./client.mjs";

export async function tap(ui, key) {
  const [x, y] = await ui.evaluate(async (key) => {
    const el = document.querySelector('[data-cell="' + key + '"]');
    el.closest(".local-map").scrollIntoView({ block: "center" });
    await new Promise(requestAnimationFrame);
    const p = new DOMPoint().matrixTransform(el.getScreenCTM());
    return [p.x, p.y];
  }, key);
  for (const type of ["mousePressed", "mouseReleased"])
    await ui.send("Input.dispatchMouseEvent", {
      type,
      x,
      y,
      button: "left",
      clickCount: 1,
    });
  await ui.evaluate(() => new Promise(requestAnimationFrame));
  assert.equal(
    await ui.evaluate(() => document.querySelector("#cart-key").value),
    key,
  );
}

export async function checkWorld(app, role, run, directory = "presence") {
  const ui = await client(app.origin, role);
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
    assert(
      await ui.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
      "Overflow at " + width,
    );
  };
  const capture = async (name, section = ".world-presence") => {
    if (!process.argv.includes("--screens")) return;
    await ui.evaluate(async (section) => {
      const plate = document.querySelector(".atlas-art img");
      if (plate) await plate.decode();
      else {
        await Promise.all(
          [...document.querySelectorAll(".local-art image")].map((el) => {
            const img = new Image();
            img.src = el.getAttribute("href");
            return img.decode();
          }),
        );
        await new Promise(requestAnimationFrame);
        return;
      }
      if (innerWidth < 760 || section !== ".world-presence")
        document.querySelector(section).scrollIntoView({ block: "end" });
      await new Promise(requestAnimationFrame);
    }, section);
    const { data } = await ui.send("Page.captureScreenshot", { format: "png" });
    mkdirSync(".wrangler/" + directory, { recursive: true });
    writeFileSync(
      ".wrangler/" + directory + "/" + name + ".png",
      Buffer.from(data, "base64"),
    );
  };
  const input = async (selector, value) => {
    await ui.find(selector);
    await ui.evaluate(
      async (sel, value) => {
        const el = document.querySelector(sel);
        Object.getOwnPropertyDescriptor(
          Object.getPrototypeOf(el),
          "value",
        ).set.call(el, value);
        el.dispatchEvent(
          new Event(el.tagName === "SELECT" ? "change" : "input", {
            bubbles: true,
          }),
        );
        await new Promise(requestAnimationFrame);
      },
      selector,
      value,
    );
  };
  const locate = async (place) => {
    if (role !== "dm") {
      if (
        await ui.evaluate(
          () => !!document.querySelector('[aria-label="Back to Damocles"]'),
        )
      )
        await ui.click('[aria-label="Back to Damocles"]');
      if (await ui.evaluate(() => !!document.querySelector(".close-region")))
        await ui.click(".close-region");
      await ui.find(".region-screen .atlas-art canvas[data-ready=true]");
      const [letter, num] = [
        place.replace(/\d+$/, ""),
        Number(place.match(/\d+$/)[0]),
      ];
      const cell = chart.get(place);
      const col = cell?.column ?? Object.keys(columns).indexOf(letter),
        half = cell?.halfRow ?? 2 * (columns[letter][0] + num - 1);
      const center = async () =>
        ui.evaluate(
          async (col, row) => {
            const el = document.querySelector(".atlas-art");
            await new Promise(requestAnimationFrame);
            const b = el.getBoundingClientRect(),
              r = el.parentElement.getBoundingClientRect();
            const x = b.left + ((10 + col * 1.5) * b.width) / 53,
              y = b.top + (row * b.height) / 73;
            return [
              x,
              y,
              x > r.left && x < r.right && y > r.top && y < r.bottom,
            ];
          },
          col,
          half,
        );
      let [x, y, visible] = await center();
      if (!visible) {
        await ui.click(".atlas-controls button", "Fit map");
        [x, y] = await center();
      }
      for (const type of ["mousePressed", "mouseReleased"])
        await ui.send("Input.dispatchMouseEvent", {
          type,
          x,
          y,
          button: "left",
          clickCount: 1,
        });
      await ui.find('.atlas-selection[data-hex-id$="/' + place + '"]');
      return;
    }
    // Leave a local visit before looking up a regional destination.
    await ui.find(
      '.atlas-index form[role="search"],[aria-label="Back to Damocles"]',
    );
    if (
      await ui.evaluate(
        () => !!document.querySelector('[aria-label="Back to Damocles"]'),
      )
    )
      await ui.click('[aria-label="Back to Damocles"]');
    if (await ui.evaluate(() => !!document.querySelector(".full-atlas")))
      await ui.click('[aria-label="Search map"]');
    await ui.submit('.atlas-index form[role="search"]', { place });
    await ui.find('.atlas-selection[data-hex-id="damocles/' + place + '"]');
  };
  const absent = async (selector) =>
    assert(
      await ui.evaluate((sel) => !document.querySelector(sel), selector),
      "Unexpected " + selector,
    );
  try {
    let worldStarted;
    if (role === "dm") {
      await resize(1366);
      await ui.signIn();
      worldStarted = await ui.evaluate(() => performance.now());
      await ui.click('.desktop-nav [aria-label="World"]');
    } else {
      await resize(390);
      await ui.signIn();
      worldStarted = await ui.evaluate(() => performance.now());
      await ui.click(
        role === "other"
          ? '.roster-open[aria-label="Select Character · Test other"]'
          : '.roster-open[aria-label="Select Character · Test player"]',
      );
    }
    await run({ ...ui, resize, capture, input, locate, absent, worldStarted });
  } catch (e) {
    console.error(
      await ui.evaluate(
        () => document.querySelector(".world-atlas")?.innerText,
      ),
    );
    throw e;
  } finally {
    await ui.close();
  }
}
