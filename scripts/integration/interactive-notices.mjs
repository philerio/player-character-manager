import assert from "node:assert/strict";
import { client } from "./client.mjs";

export async function interactiveNotices(app) {
  const player = await client(app.origin, "player");
  const dm = await client(app.origin, "dm");
  async function signIn(page, role, width) {
    await page.send("Emulation.setDeviceMetricsOverride", {
      width,
      height: 740,
      deviceScaleFactor: 1,
      mobile: width < 760,
    });
    await page.send("Page.navigate", { url: app.origin + "/" });
    await page.click(".local-login button", "Quick Login as " + role);
    if (role === "DM") await page.find(".dm-home h1", "DM Home");
    else await page.find(".pc-roster .roster-heading", "Choose a character");
    await page.click(".inbox-trigger");
  }
  const inspect = (page) =>
    page.evaluate(() => ({
      notice: document.querySelector(".notice-current")?.innerText,
      overflow: [
        ...document.querySelectorAll(
          ".mail-dialog,.mail-scroll,.notice-current,.notice-bill form",
        ),
      ]
        .filter((n) => n.clientWidth + 2 < n.scrollWidth)
        .map((n) => n.className),
    }));
  async function fits(page) {
    const { overflow } = await inspect(page);
    assert.deepEqual(overflow, []);
  }
  const advance = async (page, label) =>
    page.click(".notice-current button", label);
  const open = async (page, subject) => {
    await page.click(".mail-row", subject);
    await page.find(".notice-current");
  };
  const back = async (page) => page.click(".mail-back");
  try {
    await signIn(player, "Player", 360);
    const start = app.responses.length;
    await open(player, "Payment requested");
    await player.find(".notice-current button", "Approve");
    await fits(player);
    assert(
      !app.responses
        .slice(start)
        .some((r) =>
          [
            "finance.open",
            "finance.obligation",
            "mail.change",
            "bootstrap",
          ].includes(r.action),
        ),
    );
    await advance(player, "Approve");
    await player.find(".notice-confirm", "No coins will move");
    await advance(player, "Confirm decision");
    await player.find(".notice-current", "Outstanding 3 gp");
    await advance(player, "Pay");
    await player.find(".notice-current button", "Review payment");
    await fits(player);
    await advance(player, "Review payment");
    await player.find(".notice-confirm", "Pay 3 gp");
    await advance(player, "Confirm payment");
    await player.find(".notice-current", "Paid in full");
    await advance(player, "Refresh status");
    await player.find(".notice-current", "Paid in full");
    await player.find(".mail-actions", "Mark read");
    await back(player);
    await open(player, "Training approved");
    await player.find(".notice-current", "Outstanding 10 gp");
    await advance(player, "Cancel training");
    await player.find(".notice-current", "nonrefundable");
    await fits(player);
    await advance(player, "Confirm cancellation");
    await player.find(".notice-current", "Training canceled");
    await player.find(".notice-current", "Outstanding 10 gp");
    await back(player);
    await open(player, "XP cap reached");
    await advance(player, "Request training");
    await player.find(".notice-current", "Awaiting DM approval");
    await player.find(".mail-heading", "6 unread");
    await player.click(".mail-close");
    await player.find(".pc-roster .roster-heading", "Choose a character");
    assert(
      !app.responses
        .slice(start)
        .some((r) =>
          ["finance.open", "mail.change", "bootstrap"].includes(r.action),
        ),
    );
    console.log(
      "PASS 05.7 phone acceptance, explicit payment, refresh, cancellation and linked XP, selection and unread state",
    );
    await signIn(dm, "DM", 1220);
    await dm.find(".decision-row", "Training");
    await dm.find(".decision-row", "Sheet review");
    await open(dm, "Training canceled");
    await advance(dm, "Cancel training bill");
    await dm.find(".notice-current input");
    await dm.evaluate(async () => {
      const input = document.querySelector(".notice-current input");
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      ).set.call(input, "Scout for trainer");
      input.dispatchEvent(new Event("input", { bubbles: true }));
      await new Promise(requestAnimationFrame);
    });
    await advance(dm, "Confirm waiver");
    await dm.find(".notice-current", "Balance forgiven");
    await back(dm);
    await open(dm, "Training requested");
    await advance(dm, "Review training");
    await dm.find(".notice-current", "Completion day");
    await dm.evaluate(async () => {
      for (const input of document.querySelectorAll(".notice-current input")) {
        const value =
          input.type === "date"
            ? new Date(Date.now() + 86400000 * 3).toISOString().slice(0, 10)
            : "0";
        Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          "value",
        ).set.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
        await new Promise(requestAnimationFrame);
      }
    });
    await advance(dm, "Approve free training");
    await dm.find(".notice-current", "In training");
    await dm.find(".decision-queue .dm-meta", "1 pending");
    await dm.find(".decision-row", "Sheet review");
    await back(dm);
    await open(dm, "Sheet review");
    await advance(dm, "Review changes");
    await dm.find(".notice-current", "Review action");
    await fits(dm);
    await advance(dm, "Mark reviewed");
    await dm.find(".notice-current", "Sheet reviewed");
    await dm.find(".decision-queue", "No decisions pending");
    await dm.find(".mail-actions", "Mark read");
    console.log(
      "PASS 05.7 DM course waiver, approval, grouped sheet review and live outcomes",
    );

    // A second device settles Zelda's new request while the first device
    // has the payment confirmation open and is running Test player.
    await player.choose("Test player");
    const payer = {
      sessionToken: await app.login("player"),
      characterId: "second",
    };
    const trainer = {
      sessionToken: await app.login("other"),
      characterId: "other-character",
    };
    const wallet = () => app.call("finance.snapshot", payer);
    const before = await wallet();
    const other = await app.call("finance.snapshot", trainer);
    const coins = { pp: 0, gp: 2, sp: 0, cp: 0 };
    const { obligationId } = await app.call("finance.obligation", {
      ...trainer,
      accountId: other.accountId,
      version: other.version,
      debtorId: before.accountId,
      debtorName: "Zelda",
      coins,
      description: "Ferry crossing",
      commandId: crypto.randomUUID(),
      kind: "request",
    });
    const target = {
      ...payer,
      accountId: before.accountId,
      version: before.version,
      obligationId,
    };
    await app.call("finance.obligation", {
      ...target,
      kind: "approve",
      commandId: crypto.randomUUID(),
      revision: 0,
    });
    await player.click(".inbox-trigger");
    await open(player, "Payment requested");
    await player.find(".notice-current", "Ferry crossing");
    await advance(player, "Pay");
    await advance(player, "Review payment");
    await player.find(".notice-confirm", "Pay 2 gp");
    await app.call("finance.obligation", {
      ...target,
      commandId: crypto.randomUUID(),
      kind: "pay",
      revision: 1,
      sourceId: before.accountId,
      sourceRevision: before.accounts.find((a) => a.id === before.accountId)
        .revision,
      party: "Test other",
      coins,
    });
    await advance(player, "Confirm payment");
    await player.find('.notice-current [role="alert"]');
    await advance(player, "Refresh status");
    await player.find(".notice-current", "Paid in full");
    await player.click(".mail-close");
    await player.find('.character-identity[aria-label="Test player"]');
    assert.equal((await wallet()).balance.gp, before.balance.gp - 2);
    console.log(
      "PASS 05.7 a competing payment posts only once and the running character stays selected",
    );
  } catch (error) {
    console.error(
      await inspect(player),
      await inspect(dm),
      app.responses.slice(-10),
    );
    throw error;
  } finally {
    await Promise.all([player.close(), dm.close()]);
  }
}
