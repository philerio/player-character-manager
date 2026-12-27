import assert from "node:assert/strict";
export async function reviews(player, dm, open, name, check = async () => {}) {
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

  await dm.login();
  await dm.nav("Players");
  await dm.click(".management-page .review-toggle", "Sheet changes");
  await dm.find(".review-inbox li", name);
  await check(dm, "inbox");
  await dm.evaluate(
    (name) =>
      [...document.querySelectorAll(".management-page .review-inbox li")]
        .find((el) => el.textContent.includes(name))
        .querySelector("button")
        .click(),
    name,
  );
  await dm.find(".character-record h3", name);
  await dm.click(".review-panel .review-toggle", "Review changes");
  await dm.find(".review-panel fieldset");
  while (
    await dm.evaluate(
      () => !!document.querySelector(".review-panel fieldset:disabled"),
    )
  ) {
    await dm.click(".review-panel button", "Show older changes");
    await dm.evaluate(async () => {
      while (document.querySelector(".review-panel [role=status]"))
        await new Promise(requestAnimationFrame);
    });
  }
  await input(dm, "[name=reviewDecision]", "correction");
  await input(dm, "[name=reviewFeedback]", "Check your AC");
  await input(dm, "[name=reviewPrivate]", "Private review 412");
  await check(dm, "decision");
  // The player already has the editor open when the DM posts a correction.
  await open(player);
  await player.click(".record-mode", "Edit Sheet");
  await player.find(".sheet-status", "Saved changes take effect immediately");
  await dm.click(".review-panel fieldset button", "Request correction");
  await dm.find(".review-panel", "DM only");
  await input(player, "input[name=armorClass]", "-4");
  await player.click(".record-mode", "Done");
  await player.find(".record-value", "-4");
  await dm.leave();
  await player.find(".review-panel", "Check your AC");
  assert(
    !(await player.evaluate(
      () =>
        document.body.textContent.includes("Private review 412") ||
        !!document.querySelector(".review-panel button"),
    )),
  );
  await player.leave();
  await open(dm);
  await dm.click(".review-panel .review-toggle", "Review changes");
  await dm.find(".review-panel li", "Open correction");
  await dm.find(".review-panel li", "→ -4");
  await dm.click(".review-panel fieldset button", "Mark reviewed");
  await dm.find(".review-panel", "Reviewed by DM");
  await dm.leave();
  await open(player);
  await player.find(".record-revision", "Reviewed by DM");
  await player.leave();
  // The record editor must use the same cursor and feedback as the roster.
  await dm.signIn();
  await dm.searchRoster(name);
  await dm.click('.dm-entry[aria-label="' + name + '"] .roster-preview');
  await dm.click('.pc-details[aria-label="Details · ' + name + '"]');
  await dm.click(".pc-info-tools button", "Name and portrait");
  await dm.find(".character-modal .review-panel", "Reviewed by DM");
  await dm.click(".character-modal .review-toggle", "Review changes");
  await dm.find(
    ".character-modal .review-panel",
    "No outstanding player changes.",
  );
  await dm.find(".character-modal [name=reviewPrivate]");
  assert.equal(
    await dm.evaluate(
      () => !!document.querySelector(".character-modal [name=reviewFeedback]"),
    ),
    false,
  );
  await dm.leave();
  console.log(
    "PASS 04.12 DM inbox, private note, public correction, follow-up edit and review",
  );
}
