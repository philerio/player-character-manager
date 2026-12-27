import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { browser } from "../performance/browser.mjs";

export async function client(origin, role) {
  const { send, close } = await browser();
  async function evaluate(fn, ...args) {
    const { exceptionDetails, result } = await send("Runtime.evaluate", {
      expression: "(" + fn + ")(..." + JSON.stringify(args) + ")",
      returnByValue: true,
      awaitPromise: true,
    });
    if (exceptionDetails)
      throw Error(
        exceptionDetails.exception?.description ?? exceptionDetails.text,
      );
    return result.value;
  }
  async function navigate(url) {
    await send("Page.navigate", { url });
    for (let n = 0; n < 180; n++) {
      try {
        if ((await evaluate(() => location.href)) === url) return;
      } catch {}
      await delay(25);
    }
    throw Error("Navigation failed");
  }
  async function find(selector, text = "", mode = "wait", values) {
    return evaluate(
      async (selector, text, mode, values) => {
        const start = performance.now();
        while (performance.now() - start < 10000) {
          const target = [...document.querySelectorAll(selector)].find(
            (el) => el.textContent.includes(text) && !el.disabled,
          );
          if (target) {
            if (mode === "click") target.click();
            if (mode === "submit") {
              for (const [name, value] of Object.entries(values)) {
                const input = target.elements.namedItem(name);
                const setter = Object.getOwnPropertyDescriptor(
                  Object.getPrototypeOf(input),
                  "value",
                ).set;
                setter.call(input, String(value));
                input.dispatchEvent(new Event("input", { bubbles: true }));
              }
              await new Promise(requestAnimationFrame);
              target.requestSubmit();
            }
            await new Promise(requestAnimationFrame);
            return Math.round(performance.now());
          }
          await new Promise(requestAnimationFrame);
        }
        throw Error(
          "Timed out waiting for " +
            selector +
            " " +
            text +
            " on " +
            document.body.innerText.slice(0, 430),
        );
      },
      selector,
      text,
      mode,
      values,
    );
  }
  const click = (selector, text) => find(selector, text, "click");
  const submit = (selector, values) => find(selector, "", "submit", values);
  async function nav(label) {
    if (label === "Wallet") return click(".wallet-link");
    const compact = await evaluate(
      () => !!document.querySelector(".mobile-nav")?.offsetWidth,
    );
    if (
      compact &&
      role === "dm" &&
      ["Characters", "Administration"].includes(label)
    ) {
      await click(".account-toggle");
      return click(".compact-destination", label);
    }
    return click((compact ? ".mobile-nav" : ".desktop-nav") + " button", label);
  }
  async function ready(name) {
    if (role === "dm") {
      await find(".character-identity", "Dungeon Master");
      await find(".dm-record strong", name);
    } else await find('.character-identity[aria-label="' + name + '"]');
    return find(".wallet-hero .wallet-actions button", "Add funds");
  }
  const initial =
    role === "dm" || role === "other" ? "Test other" : "Test player";
  async function signIn() {
    await navigate("about:blank");
    await send("Storage.clearDataForOrigin", { origin, storageTypes: "all" });
    await navigate(origin + "/");
    const start = await evaluate(() => performance.now());
    await submit(".auth-card", {
      email: role + "@example.test",
      password: "local-test-password",
    });
    const ready =
      role === "dm"
        ? await find(".dm-home h1", "DM Home")
        : await find(".pc-roster .roster-heading", "Choose a character");
    return Math.round(ready - start);
  }
  async function searchRoster(term) {
    if (
      role === "dm" &&
      (await evaluate(() => !!document.querySelector(".dm-home")))
    )
      await nav("Characters");
    await find(".roster-tools input");
    await evaluate(async (term) => {
      const search = document.querySelector(".roster-tools input");
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      ).set.call(search, term);
      search.dispatchEvent(new Event("input", { bubbles: true }));
      await new Promise(requestAnimationFrame);
    }, term);
  }
  async function choose(name = initial) {
    await searchRoster(name);
    if (role === "dm") {
      if (
        !(await evaluate(
          (n) =>
            [...document.querySelectorAll(".dm-entry")]
              .find((el) => el.ariaLabel === n)
              ?.querySelector(".roster-preview")?.ariaExpanded === "true",
          name,
        ))
      )
        await click('.dm-entry[aria-label="' + name + '"] .roster-preview');
      await click('.pc-details[aria-label="Details · ' + name + '"]');
      await click(".pc-info-tools button", "Wallet tools");
    } else {
      await click('.roster-open[aria-label="Select Character · ' + name + '"]');
      await find(".world-atlas");
      await nav("Wallet");
    }
    await ready(name);
  }
  async function login(expectName = initial) {
    await signIn();
    await choose(expectName);
  }
  async function select(name) {
    if (role === "dm") {
      const start = await evaluate(() => performance.now());
      await nav("Characters");
      await choose(name);
      return start;
    }
    await nav("Characters");
    await find(".roster-tools");
    const start = await evaluate(() => performance.now());
    await click('.roster-open[aria-label="Select Character · ' + name + '"]');
    await find('.character-identity[aria-label="' + name + '"]');
    await nav("Wallet");
    return start;
  }
  async function reopen(cold = false, name = initial) {
    await navigate("about:blank");
    if (cold) await send("Network.clearBrowserCache");
    await navigate(origin + "/");
    if (role === "dm") {
      await find(".dm-home h1", "DM Home");
      await choose(name);
    }
    return ready(name);
  }
  async function sample(label) {
    const wallet = await reopen(true);
    const started = await evaluate(() => performance.now());
    if (role === "dm") await click(".dm-record button", "Data and saves");
    else await nav("Characters");
    const opened = await find(".workflow-status");
    const confirmed = await find(
      ".workflow-status",
      "Campaign changes confirmed",
    );
    if (role !== "dm") await click(".roster-back");
    const bytes = await evaluate(() =>
      performance
        .getEntriesByType("resource")
        .filter((e) => e.name.includes("/api"))
        .reduce((sum, e) => sum + e.encodedBodySize, 0),
    );
    const readings = {
      label,
      wallet,
      status: Math.round(opened - started),
      confirmed,
      bytes,
    };
    if (role === "player") {
      const switched = await select("Zelda");
      readings.switch = Math.round((await ready("Zelda")) - switched);
      await select("Test player");
      await ready("Test player");
    }
    console.log("Mobile ms and API bytes", readings);
    assert(
      wallet < 3000 && (!readings.switch || readings.switch < 1000),
      "Mobile loading budget exceeded",
    );
    return readings;
  }
  return {
    send,
    navigate,
    evaluate,
    find,
    click,
    submit,
    nav,
    ready,
    select,
    login,
    signIn,
    searchRoster,
    choose,
    sample,
    reopen,
    close,
    leave: () => navigate("about:blank"),
  };
}
