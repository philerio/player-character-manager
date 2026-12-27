import { browser } from "./browser.mjs";
import { serve } from "./fixture.mjs";
import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";

const rounds = Number(process.argv[3] || 3);
assert(
  Number.isSafeInteger(rounds) && rounds > 0,
  "Expected a positive sample count",
);
const samples = [];
const app = await serve(process.argv[2] || "dist");
const { send, close, traceStart, traceEnd } = await browser();
const evaluate = async (fn) => {
  const { result, exceptionDetails } = await send("Runtime.evaluate", {
    expression: "(" + fn + ")()",
    awaitPromise: true,
    returnByValue: true,
  });
  if (exceptionDetails)
    throw Error(
      exceptionDetails.exception?.description ?? exceptionDetails.text,
    );
  return result.value;
};
async function cpu() {
  const { metrics } = await send("Performance.getMetrics");
  return Object.fromEntries(metrics.map((m) => [m.name, m.value * 1000]));
}
async function navigate(url) {
  await send("Page.navigate", { url });
  for (let i = 0; i < 200; i++) {
    try {
      if ((await evaluate(() => location.href)) === url) return;
    } catch {}
    await delay(20);
  }
  throw Error("Navigation failed");
}
async function sample(role, warm) {
  await navigate("about:blank");
  if (!warm) {
    await send("Network.clearBrowserCache");
    await send("Storage.clearDataForOrigin", {
      origin: app.origin,
      storageTypes: "all",
    });
    await app.reset(role);
  }
  app.actions.length = 0;
  await traceStart();
  const before = await cpu();
  await navigate(app.origin + "/");
  const initial = await evaluate(async () => {
    const q = (s) => document.querySelector(s);
    window.measure = async (button, ready, feedback) => {
      const started = button ? performance.now() : 0;
      if (button) {
        const target = q(button);
        if (!target) throw Error("Missing " + button);
        target.click();
      }
      let first;
      while (!q(ready)) {
        if (feedback && q(feedback)) first ??= performance.now();
        if (performance.now() - started > 6500)
          throw Error(
            "Timeout " + ready + ": " + document.body.innerText.slice(0, 350),
          );
        await new Promise(requestAnimationFrame);
      }
      first ??= performance.now();
      await new Promise(requestAnimationFrame);
      const elapsed = Math.round(performance.now() - started);
      return feedback ? [Math.round(first - started), elapsed] : elapsed;
    };
    const character = await window.measure(null, ".character-identity");
    const isDm = !!q('.mobile-nav [aria-label="DM Home"]');
    const landing = await window.measure(
      null,
      isDm
        ? ".dm-home .dm-directory input"
        : ".wallet-hero .wallet-actions button:not(:disabled)",
    );
    const js = performance
      .getEntriesByType("resource")
      .filter((e) => e.name.endsWith(".js"));
    return {
      character,
      landing,
      jsBytes: js.reduce((n, e) => n + e.transferSize, 0),
      scripts: js.length,
    };
  });
  const after = await cpu();
  const trace = await traceEnd();
  const startup = app.actions.slice();
  await delay(900);
  const idle = app.actions.slice(startup.length);
  // DM startup ends at the command center. Exercise the populated wallet
  // separately through the same explicit action a DM uses during transition.
  if (role === "dm") {
    assert(
      ![...startup, ...idle].some(
        (a) => a.startsWith("finance.") || a === "sync-revisions",
      ),
    );
    await evaluate(async () => {
      await window.measure(
        '.desktop-nav [aria-label="Characters"]',
        '.pc-details[aria-label="Details · Test other"]',
      );
      await window.measure(
        '.pc-details[aria-label="Details · Test other"]',
        '.pc-info-tools [data-tool="wallet"]',
      );
      await window.measure(
        '.pc-info-tools [data-tool="wallet"]',
        ".wallet-hero .wallet-actions button:not(:disabled)",
      );
    });
  }
  assert.equal(
    await evaluate(
      () => document.querySelectorAll(".ledger-card .transaction").length,
    ),
    4,
    "Expected the populated test wallet",
  );
  assert.equal(app.actions.filter((a) => a === "finance.open").length, 1);
  const times = await evaluate(async () => {
    const time = window.measure;
    const dm = !!document.querySelector('.mobile-nav [aria-label="Players"]');
    const funds = await time(".wallet-actions button", ".transaction-modal");
    await time(
      ".transaction-modal .modal-close",
      "body:not(:has(.transaction-modal))",
    );
    const ledger = await time(
      ".wallet-recent .wallet-link-text",
      ".wallet-ledger",
    );
    await time(null, ".full-ledger-list .wallet-row:nth-child(50)");
    if (
      document.querySelectorAll(".full-ledger-list .wallet-row").length !== 50
    )
      throw Error("Wrong ledger page size");
    await time(".wallet-ledger > .wallet-back", ".wallet-actions");
    const saveStatus = await time(
      dm
        ? '.dm-record [data-tool="record-status"]'
        : ".mobile-nav .roster-link",
      ".workflow-status",
    );
    const feedback = ".data-refresh-note[role=status], .data-placeholder";
    if (dm) {
      await time(null, ".backend-status");
      const status = await time(
        ".backend-status summary",
        ".backend-status h4",
      );
      const [adminFeedback, admin] = await time(
        '.mobile-nav [aria-label="Players"]',
        ".player-management-card",
        feedback,
      );
      await time(null, ".dm-wallet-row");
      const started = performance.now();
      while (
        !document
          .querySelector(".review-inbox .review-toggle")
          ?.textContent.includes("0 to review")
      ) {
        if (
          document.querySelector(".review-inbox [role=alert]") ||
          performance.now() - started > 5000
        )
          throw Error("DM sheet activity did not load");
        await new Promise(requestAnimationFrame);
      }
      return { funds, ledger, saveStatus, status, adminFeedback, admin };
    }
    const other =
      ".roster-entry:not(:has(.roster-identity small)) .roster-open";
    await time(null, other);
    const name = document
      .querySelector(other)
      .closest(".roster-entry").ariaLabel;
    const change = await time(
      other,
      'body:has(.character-identity[aria-label="' + name + '"]) .world-atlas',
    );
    const journal = await time(
      '.mobile-nav [aria-label="Journal"]',
      ".empty-journal,.journal-grid",
    );
    const [mapFeedback, map] = await time(
      '.mobile-nav [aria-label="Territories"]',
      ".territory-list",
      feedback,
    );
    // Restore the original selection before timing a warm reopen.
    await time(".wallet-link", ".wallet-hero");
    const original =
      '.roster-open[aria-label="Select Character · Test player"]';
    await time(".mobile-nav .roster-link", original);
    await time(
      original,
      'body:has(.character-identity[aria-label="Test player"]) .world-atlas',
    );
    await time(".wallet-link", ".wallet-hero");
    return { funds, ledger, saveStatus, change, journal, mapFeedback, map };
  });
  const sample = {
    role,
    warm,
    ...initial,
    parse: Math.round((trace["v8.parseOnBackgroundParsing"] || 0) / 100) / 10,
    compile: Math.round((trace["v8.compileModule"] || 0) / 100) / 10,
    script: Math.round(after.ScriptDuration - before.ScriptDuration),
    ...times,
  };
  assert(
    ![...startup, ...idle].some(
      (a) =>
        (a.startsWith("finance.") && a !== "finance.open") ||
        a === "backend.status",
    ),
    "Inactive tools should not issue requests",
  );
  assert.deepEqual(
    app.failures,
    [],
    "Unexpected API failure during mobile benchmark",
  );
  samples.push(sample);
  console.log(JSON.stringify(sample));
  await delay(400);
}

async function recovery() {
  app.interrupt();
  await evaluate(async () => {
    const time = window.measure;
    await time('.mobile-nav [aria-label="Journal"]', ".empty-journal");
    await time(".page-title-actions button", ".journal-modal");
    const form = document.querySelector(".journal-modal form");
    form.elements.title.value = "Recovery check";
    form.elements.notes.value = "Keep this note while loading the hirelings.";
    form.requestSubmit();
    await time(null, ".journal-entry");
    await time(
      '.mobile-nav [aria-label="Hirelings"]',
      ".data-error-note button",
    );
    await time(".data-error-note button", ".retainers-view");
    await time('.mobile-nav [aria-label="Journal"]', ".journal-entry");
    if (
      document.querySelector(".journal-entry h2").textContent !==
      "Recovery check"
    )
      throw Error("Draft disappeared");
  });
  await delay(3800);
  if (app.actions.filter((a) => a === "journal.create").length !== 1)
    throw Error("Unexpected autosave count");
  await navigate("about:blank");
  await send("Storage.clearDataForOrigin", {
    origin: app.origin,
    storageTypes: "all",
  });
  await navigate(app.origin + "/");
  await evaluate(async () => {
    const wait = async (selector) => {
      while (!document.querySelector(selector)) {
        if (performance.now() > 6000) throw Error("Missing " + selector);
        await new Promise(requestAnimationFrame);
      }
      return document.querySelector(selector);
    };
    (await wait('.mobile-nav [aria-label="Journal"]')).click();
    if ((await wait(".journal-entry h2")).textContent !== "Recovery check")
      throw Error("Note not recovered");
  });
  console.log("Interrupted download, retry and confirmed autosave passed.");
}

try {
  for (let i = 0; i < rounds; i++) {
    for (const role of ["player", "dm"]) {
      await sample(role, false);
      await sample(role, true);
      if (i === 0 && role === "player" && !process.argv.includes("--baseline"))
        await recovery();
    }
  }
  for (const role of ["player", "dm"])
    for (const warm of [false, true]) {
      const runs = samples.filter((s) => s.role === role && s.warm === warm);
      const median = (key) => {
        const values = runs.map((s) => s[key]).sort((a, b) => a - b);
        return (
          (values[Math.floor((rounds - 1) / 2)] +
            values[Math.floor(rounds / 2)]) /
          2
        );
      };
      const metrics = Object.fromEntries(
        Object.keys(runs[0])
          .filter((key) => typeof runs[0][key] === "number")
          .map((key) => [key, median(key)]),
      );
      console.log("Median", JSON.stringify({ role, warm, ...metrics }));
      if (!process.argv.includes("--baseline")) {
        assert(
          metrics.landing < 3000 &&
            (role !== "player" || metrics.change < 1000),
          "Startup or switching exceeded the target",
        );
        assert(
          metrics.jsBytes < 145000 && (!warm || metrics.jsBytes === 0),
          "Check startup JS and caching",
        );
        assert(
          Math.max(
            metrics.funds,
            metrics.saveStatus,
            metrics.ledger,
            metrics.mapFeedback ?? metrics.adminFeedback,
          ) <= 100,
          "Interaction feedback exceeded 100 ms",
        );
      }
    }
  await navigate("about:blank");
  app.actions.length = 0;
  for (const role of ["player", "dm"]) {
    await navigate(app.origin + "/?demo=" + role);
    await evaluate(async () => {
      const wait = async (selector) => {
        while (!document.querySelector(selector)) {
          if (performance.now() > 6000) {
            throw Error(
              "Demo missing " +
                selector +
                ": " +
                document.body.innerText.slice(0, 350),
            );
          }
          await new Promise(requestAnimationFrame);
        }
        return document.querySelector(selector);
      };
      const banner = await wait(".demo-banner");
      const dm = new URLSearchParams(location.search).get("demo") === "dm";
      if (
        !banner.textContent.includes(
          dm ? "Demo: Dungeon Master" : "Demo: Player",
        )
      )
        throw Error("Wrong demo role");
      await wait(".wallet-hero");
      await wait(".ledger-card .transaction");
      if (
        !document
          .querySelector(".character-identity")
          ?.textContent.includes("Rowan Ashford")
      )
        throw Error("Unexpected demo selection");
    });
  }
  assert.deepEqual(app.actions, [], "Demo contacted the database API");
  console.log("Isolated player and DM demo wallets passed.");
} catch (e) {
  console.error(app.actions);
  throw e;
} finally {
  await close();
  app.close();
}
