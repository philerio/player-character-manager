import assert from "node:assert/strict";

export async function playerInbox(app, player) {
  const dm = await app.login("dm");
  const second = await app.login("player");
  const counts = () => app.call("mail.counts", { sessionToken: second });
  const start = (await counts()).unread;
  const subject = "Road to Greywater";
  const { messageId } = await app.call("mail.send", {
    sessionToken: dm,
    commandId: "inbox-test",
    subject,
    body: "Look for the blue lantern.\n\n<script>Never run</script>",
    from: { voice: "dm" },
    to: { playerId: "player", characterId: "second" },
  });
  const select = (label, value) =>
    player.evaluate(
      async (label, value) => {
        const element = document.querySelector(
          '.mail-filters [aria-label="' + label + '"]',
        );
        element.value = value;
        element.dispatchEvent(new Event("change", { bubbles: true }));
        await new Promise(requestAnimationFrame);
      },
      label,
      value,
    );
  const resize = (width) =>
    player.send("Emulation.setDeviceMetricsOverride", {
      width,
      height: 770,
      deviceScaleFactor: 1,
      mobile: width < 761,
    });
  const fits = async () =>
    assert(
      await player.evaluate(() =>
        [
          document.documentElement,
          document.querySelector(".mail-dialog"),
          ...document.querySelectorAll(".mail-scroll,.mail-list,.mail-actions"),
        ].every((node) => node.scrollWidth <= node.clientWidth + 1),
      ),
    );
  await resize(320);
  const from = app.responses.length;
  await player.signIn();
  await player.find(".inbox-trigger b", String(start + 1));
  assert(
    !app.responses
      .slice(from)
      .some((x) => ["mail.inbox", "mail.thread"].includes(x.action)),
  );
  await player.click(".inbox-trigger");
  await player.find(".mail-row", subject);
  await select("Filter by character", "second");
  await player.find(".mail-row", subject);
  await fits();
  assert(!app.responses.slice(from).some((x) => x.action === "mail.thread"));
  await player.click(".mail-row", subject);
  await player.find(".mail-body", "<script>Never run</script>");
  await fits();
  assert(
    !(await player.evaluate(
      () => !!document.querySelector(".mail-body script"),
    )),
  );
  assert.equal((await counts()).unread, start + 1);
  assert(
    !app.responses
      .slice(from)
      .some(
        (x) =>
          x.action === "mail.change" ||
          x.action === "bootstrap" ||
          x.action.startsWith("finance."),
      ),
  );
  // Another device marks this read while our phone still has the old revision.
  await app.call("mail.change", {
    sessionToken: second,
    messageId,
    expectedVersion: 1,
    field: "read",
    on: true,
  });
  await player.click(".mail-actions button", "Mark read");
  await player.find(".mail-notice", "another device");
  await player.find(".mail-actions button", "Mark unread");
  await player.click(".mail-actions button", "Mark unread");
  await player.find(".mail-actions button", "Mark read");
  await player.find(".mail-heading", String(start + 1) + " unread");
  await player.click(".mail-actions button", "Archive");
  await player.find(".mail-notice", "archived");
  await player.find(".mail-heading", String(start) + " unread");
  await select("Mailbox folder", "archived");
  await player.click(".mail-row", subject);
  await player.click(".mail-actions button", "Restore");
  await player.find(".mail-notice", "Restored");
  await player.find(".mail-heading", String(start + 1) + " unread");
  await select("Mailbox folder", "inbox");
  await player.click(".mail-row", subject);
  await player.click(".mail-actions button", "Mark read");
  await player.find(".mail-actions button", "Mark unread");
  await player.click(".mail-back");
  await player.click(".mail-row", "Payment requested");
  await player.find(".mail-body", "Stable");
  await player.find(".notice-current", "Paid in full");
  assert(
    await player.evaluate(
      () => !document.querySelector(".notice-current .request-actions"),
    ),
    "A settled invoice offered a second payment",
  );
  assert(await player.evaluate(() => !document.querySelector(".mail-reply")));
  await player.find(".mail-actions button", "Mark read");
  await fits();
  assert.equal((await counts()).unread, start);
  console.log(
    "PASS 05.6 mobile bill preview, no reply control or implicit read",
  );
  await player.click(".mail-close");
  assert(
    await player.evaluate(
      () =>
        document.activeElement.classList.contains("inbox-trigger") &&
        !document.querySelector(".mail-dialog") &&
        document.body.style.overflow !== "hidden",
    ),
  );
  // Finish initial character loading while the inbox covers an unsaved sheet.
  // The status indicator changing height must not shift the reading position.
  const held = Promise.withResolvers();
  let before;
  app.intercept(async (r) => {
    if (r.action === "territory-status") await held.promise;
  });
  try {
    await player.choose("Test player");
    await resize(1220);
    await player.click(".desktop-nav .roster-link");
    await player.click(".sheet-link");
    await player.click(".character-record button", "Edit Sheet");
    const field = '.roster-editor .sheet-body input[name="strength"]';
    await player.find(field);
    const y = await player.evaluate(async (field) => {
      const input = document.querySelector(field);
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      ).set.call(input, "99");
      input.dispatchEvent(new Event("input", { bubbles: true }));
      await new Promise(requestAnimationFrame);
      window.scrollTo(0, 150);
      return scrollY;
    }, field);
    before = app.responses.length;
    await player.click(".inbox-trigger");
    await player.click(".mail-row", subject);
    await player.find(".mail-actions button", "Mark unread");
    await fits();
    held.resolve();
    await player.find(".workflow-status", "Campaign changes confirmed");
    await player.send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key: "Escape",
      code: "Escape",
      windowsVirtualKeyCode: 27,
    });
    await player.evaluate(async () => {
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
    });
    const after = await player.evaluate(
      (field) => ({
        open: !!document.querySelector(".mail-dialog"),
        value: document.querySelector(field)?.value,
        name: document.querySelector(".character-identity").ariaLabel,
        scroll: scrollY,
      }),
      field,
    );
    assert(!after.open, "Inbox did not close");
    assert.equal(after.value, "99", "Inbox changed the sheet draft");
    assert.equal(
      after.name,
      "Test player",
      "Inbox changed the running character",
    );
    assert(
      Math.abs(after.scroll - y) < 2,
      "Inbox moved the page from " + y + " to " + after.scroll,
    );
  } finally {
    app.intercept(null);
    held.resolve();
  }
  assert(
    !app.responses
      .slice(before)
      .some(
        (r) =>
          r.action === "sheet.update" ||
          r.action === "bootstrap" ||
          r.action === "finance.open",
      ),
  );
  assert.equal((await counts()).unread, start);
  console.log(
    "PASS 05.4 phone and desktop inbox, manual read, device conflict, archive, restore, safe text, selection and unsaved edit",
  );
}
