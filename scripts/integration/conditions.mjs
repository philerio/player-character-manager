import assert from "node:assert/strict";

export async function conditions(player, dm, open, check = async () => {}) {
  const input = async (user, selector, value) => {
    await user.find(selector);
    await user.evaluate(
      async (selector, v) => {
        const element = document.querySelector(selector);
        Object.getOwnPropertyDescriptor(
          Object.getPrototypeOf(element),
          "value",
        ).set.call(element, v);
        element.dispatchEvent(
          new Event(element.tagName === "SELECT" ? "change" : "input", {
            bubbles: true,
          }),
        );
        await new Promise(requestAnimationFrame);
      },
      selector,
      String(value),
    );
  };

  const show = async (user) => {
    await open(user);
    await user.click(".sheet-pages button", "Combat");
    await user.click(".conditions-toggle");
    await user.find(".conditions-panel");
  };
  const click = (user, text) => user.click(".conditions-panel button", text);
  const field = (key, value) => input(dm, "[name=effect" + key + "]", value);
  await show(dm);
  await dm.find(".conditions-panel", "No active");
  await click(dm, "Add condition");
  await field("Name", "Enchanted sleep");
  await field("Category", "Spell");
  await field("Source", "Cursed ring");
  await field("Private", "Hidden cause");
  await dm.click("[name=effectBlock]");
  await click(dm, "Add adjustment");
  await field("Target0", "armorClass");
  await field("Mode0", "set");
  await field("Value0", -2);
  await click(dm, "Add adjustment");
  await field("Target1", "attack");
  await field("Value1", -3);
  await click(dm, "Add adjustment");
  await field("Target2", "movement");
  await field("Mode2", "set");
  await field("Value2", 0);
  await check(dm, "editor");
  await click(dm, "Apply condition");
  await dm.find(".condition-entry", "Hidden cause");
  await dm.find(".roster-readiness", "Condition restricts play");
  await dm.leave();
  await show(player);
  await player.find(".condition-entry", "Only the DM");
  await player.find(".character-record", "Includes -3 to hit");
  await player.find(".character-record small", "Base ");
  await player.find(".record-value", "-2");
  await player.find(".gear-summary", "0″");
  await player.find(".gear-summary", "Before adjustment");
  assert(
    await player.evaluate(
      () =>
        !document
          .querySelector(".sheet-gear")
          .textContent.includes("Move at least -"),
    ),
  );
  assert(
    await player.evaluate(
      () =>
        !document
          .querySelector(".conditions-panel")
          .textContent.includes("Hidden cause") &&
        !document.querySelector(".condition-entry button"),
    ),
  );
  await check(player, "active");
  await player.click(".record-mode", "Edit Sheet");
  await player.find("input[name=armorClass]");
  assert.notEqual(
    await player.evaluate(
      () => document.querySelector("input[name=armorClass]").value,
    ),
    "-2",
  );
  await player.click(".record-mode", "Done");
  await player.leave();
  await show(dm);
  await dm.find(".condition-entry", "Hidden cause");
  await dm.click(".chart-toggle");
  await dm.find(".chart-popup[open] .attack-matrix");
  assert.equal(
    await dm.evaluate(
      () => document.querySelectorAll(".attack-matrix dd").length,
    ),
    21,
  );
  await dm.click(".chart-popup button", "Close");
  await dm.click(".print-trigger");
  await dm.find(".sheet-paper", "Raise Dead");
  await dm.find(".sheet-paper", "Enchanted sleep");
  await dm.find(".sheet-paper", "Arrow, normal");
  assert(
    await dm.evaluate(() => {
      const copy = document.querySelector(".sheet-paper");
      const values = [...copy.querySelectorAll(".paper-stats strong")].map(
        (e) => e.textContent,
      );
      return (
        !copy.querySelector(".paper-charts") &&
        !copy.textContent.includes("Hidden cause") &&
        values[1] === "-2" &&
        values[2] ===
          document.querySelector(".combat-attack h5 b").textContent &&
        values[3] === "0″" &&
        document.getElementById("root").inert
      );
    }),
  );
  await dm.click(".print-toolbar input");
  await dm.find(".paper-charts", "Required attack totals");
  await dm.send("Emulation.setEmulatedMedia", { media: "print" });
  assert(
    await dm.evaluate(
      () =>
        getComputedStyle(document.querySelector("#root")).display === "none" &&
        getComputedStyle(document.querySelector(".paper-charts"))
          .breakBefore === "page",
    ),
  );
  await dm.send("Emulation.setEmulatedMedia", { media: "screen" });
  await dm.click(".print-toolbar button", "Back to sheet");
  await dm.find(".condition-entry", "Hidden cause");
  assert(
    await dm.evaluate(
      () =>
        !document.querySelector(".sheet-printer") &&
        !document.getElementById("root").inert &&
        document.activeElement.matches(".print-trigger"),
    ),
  );
  console.log(
    "PASS 04.13 compact record, private DM notes excluded, matching live effects, optional charts and restored controls",
  );
  await click(dm, "End condition");
  await click(dm, "Confirm end");
  await dm.find(".conditions-panel", "No active");
  await dm.find(".condition-entry", "Ended by DM");
  assert(
    await dm.evaluate(
      () =>
        !document
          .querySelector(".character-record")
          .textContent.includes("Includes -3 to hit"),
    ),
  );
  await dm.leave();
  console.log(
    "PASS 04.11 DM restriction, adjusted combat, private ruling, separate paper values and manual ending",
  );
}
