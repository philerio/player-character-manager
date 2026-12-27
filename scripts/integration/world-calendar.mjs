// Run against the built app and a disposable local campaign only.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { campaign } from "./campaign.mjs";
import { client } from "./client.mjs";

const app = await campaign();
try {
  for (const role of ["player", "dm"]) {
    const ui = await client(app.origin, role);
    try {
      const size = async (width) => {
        await ui.send("Emulation.setDeviceMetricsOverride", {
          width,
          height: width === 320 ? 640 : width < 760 ? 844 : 900,
          mobile: width < 760,
          deviceScaleFactor: 1,
        });
        await ui.evaluate(() => new Promise(requestAnimationFrame));
      };
      const check = async (name) => {
        const overflow = await ui.evaluate(() =>
          [
            document.documentElement,
            ...document.querySelectorAll(
              ".world-calendar,.cal-window,.cal-body,.cal-tools,.cal-list,.cal-days,.cal-details",
            ),
          ]
            .filter((el) => el.scrollWidth > el.clientWidth + 1)
            .map((el) => [el.className, el.scrollWidth, el.clientWidth]),
        );
        assert.deepEqual(overflow, [], name);
        if (process.argv.includes("--screens")) {
          const { data } = await ui.send("Page.captureScreenshot", {
            format: "png",
          });
          writeFileSync(
            ".wrangler/092-" + role + name + ".png",
            Buffer.from(data, "base64"),
          );
        }
      };
      const date = async (value) =>
        ui.evaluate(async (value) => {
          const el = document.querySelector(".cal-tools input");
          Object.getOwnPropertyDescriptor(
            HTMLInputElement.prototype,
            "value",
          ).set.call(el, value);
          el.dispatchEvent(new Event("input", { bubbles: true }));
          await new Promise(requestAnimationFrame);
        }, value);
      await size(role === "dm" ? 1280 : 390);
      await ui.send("Emulation.setTimezoneOverride", {
        timezoneId: role === "player" ? "Asia/Tokyo" : "Pacific/Honolulu",
      });
      if (role === "dm") {
        // A calendar outage must leave the DM Home usable.
        const { value } = await app.db
          .prepare("SELECT value FROM settings WHERE key='world.calendar'")
          .first();
        await app.db
          .prepare("DELETE FROM settings WHERE key='world.calendar'")
          .run();
        await ui.signIn();
        await ui.click(".campaign-date");
        await ui.find(".cal-loading button", "Retry");
        await app.db
          .prepare(
            "INSERT INTO settings(key,value) VALUES ('world.calendar',?)",
          )
          .bind(value)
          .run();
        await ui.click(".cal-loading button", "Retry");
        await ui.find(".cal-days [aria-current=date]");
        await ui.click('[aria-label="Close calendar"]');
      } else await ui.signIn();
      await ui.find(".campaign-date time", "ET");
      await check("header");
      if (role === "player") {
        await size(320);
        await check("compact");
        await size(390);
      }
      await ui.click(".campaign-date");
      await ui.find(".world-calendar[open] .cal-days [aria-current=date]");
      const eastToday = () =>
        new Intl.DateTimeFormat("sv-SE", {
          timeZone: "America/New_York",
        }).format();
      assert.equal(
        await ui.evaluate(
          () => document.querySelector(".cal-tools input").value,
        ),
        eastToday(),
      );
      await date("2028-02-29");
      await ui.find(".cal-day h3", "Low Morning 29");
      assert.equal(
        await ui.evaluate(
          () => document.querySelectorAll(".cal-days button").length,
        ),
        29,
      );
      await ui.click('[aria-label="Next month"]');
      await ui.find(".cal-day h3", "First Seed 29");
      await ui.click(".cal-tools button", "All holidays");
      await ui.find(".cal-list button", "Remembrance Day");
      assert.equal(
        await ui.evaluate(
          () => document.querySelectorAll(".cal-list button small").length,
        ),
        14,
      );
      await check("list");
      await ui.click(".cal-list button", "St. Elysia");
      await ui.find(".cal-details article", "Day 1 of 2");
      await ui.click('.cal-days [aria-pressed="true"] + button');
      await ui.find(".cal-details article", "Day 2 of 2");
      for (const width of [1280, 820, 390, 320]) {
        await size(width);
        await check(width);
      }
      await ui.click(".cal-tools button", "Today");
      await ui.find(".cal-days [aria-current=date][aria-pressed=true]");
      assert.equal(
        await ui.evaluate(
          () => document.querySelector(".cal-tools input").value,
        ),
        eastToday(),
      );
      await ui.click('[aria-label="Close calendar"]');
      await ui.find(
        role === "dm" ? ".dm-home h1" : ".pc-roster .roster-heading",
      );
      assert.equal(
        await ui.evaluate(
          () => document.querySelector("dialog.world-calendar") === null,
        ),
        true,
      );
      if (role === "player") {
        await ui.choose();
        await size(390);
        await check("wallet");
        assert.equal(
          await ui.evaluate(() =>
            performance
              .getEntriesByType("resource")
              .some((e) => /\/(equipment|PurchaseModal)-/.test(e.name)),
          ),
          false,
        );
        assert(
          await ui.evaluate(
            () =>
              !document
                .querySelector(".wallet-actions")
                .textContent.includes("Purchase"),
          ),
        );
        await ui.click(".wallet-actions button", "Record expense");
        await ui.find(".transaction-modal");
        await ui.click(".transaction-modal .modal-close");
        await ui.ready("Test player");
      }
      console.log(
        "PASS",
        role,
        "Eastern date, leap day, holidays and responsive layout",
      );
    } finally {
      await ui.close();
    }
  }
} finally {
  await app.close();
}
