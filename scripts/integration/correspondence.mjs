import assert from "node:assert/strict";

export async function field(browser, name, value) {
  await browser.find('.letter-composer [name="' + name + '"]');
  await browser.evaluate(
    async (name, value) => {
      const el = document.querySelector(
        '.letter-composer [name="' + name + '"]',
      );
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
    name,
    value,
  );
}

export async function fits(browser) {
  assert.deepEqual(
    await browser.evaluate(() =>
      [
        ...document.querySelectorAll(
          ".mail-dialog, .mail-heading, .mail-preferences, .alert-options, .alert-device, .alert-example, .mail-alert, .letter-composer, .letter-paper, .letter-composer footer, .mail-actions, .mail-due, .mail-dispatch",
        ),
      ]
        .filter((el) => el.scrollWidth > el.clientWidth + 1)
        .map((el) => el.className),
    ),
    [],
  );
}

export async function correspondence(app, player, dm) {
  const other = await app.login("other");
  const reader = await app.login("player");
  const person = await app.db
    .prepare(
      "SELECT json_extract(data,'$.name') name FROM characters WHERE id='other-character'",
    )
    .first("name");
  const inbox = async (sessionToken) =>
    (await app.call("mail.inbox", { sessionToken })).items;
  const subject = "The northern ford";
  const gathering = "Council at dawn";
  await player.send("Emulation.setDeviceMetricsOverride", {
    width: 320,
    height: 725,
    deviceScaleFactor: 1,
    mobile: true,
  });
  await player.login();
  await player.click(".inbox-trigger");
  await player.click(".mail-writing button", "Write letter");
  assert.equal(
    await player.evaluate(
      () => document.querySelector('.letter-composer [name="from"]').value,
    ),
    "pc:player-character",
  );
  await field(player, "from", "pc:second");
  await field(player, "character", person);
  await player.click(".letter-check button", "Check name");
  await player.find(".letter-help", "To " + person);
  await field(player, "subject", subject);
  await field(player, "body", "Shall we meet by the old bridge?");
  await fits(player);
  await player.click(".mail-close");
  await player.click(".letter-discard button", "Keep writing");
  await player.click(".letter-composer footer button", "Send letter");
  await player.find(".mail-notice", "Letter sent");
  await player.find(".mail-to", "to " + person);
  const note = (await inbox(other)).find((x) => x.subject === subject);
  assert.equal(note.sender.name, "Zelda");
  assert.equal(note.delivery.read, false);
  await player.click(".mail-close");
  await player.ready("Test player");

  await dm.send("Emulation.setDeviceMetricsOverride", {
    width: 1160,
    height: 840,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await dm.signIn();
  await dm.click(".inbox-trigger");
  await dm.click(".mail-writing button", "Announce");
  await dm.click('.letter-checks input[value="player"]');
  await field(dm, "subject", gathering);
  await field(dm, "body", "Bring the map of the north road.");
  await dm.click(".letter-composer footer button", "Review announcement");
  await dm.find(".letter-review", "Send to 1 player?");
  assert.equal(
    await dm.evaluate(
      () => document.querySelector(".letter-recipients").textContent,
    ),
    "Test player",
  );
  await fits(dm);
  await dm.click(".letter-composer footer button", "Send announcement");
  await dm.find(".mail-notice", "Announcement sent");
  await dm.find(".mail-to", "to 1 player");
  assert(!(await inbox(other)).some((x) => x.subject === gathering));
  await player.click(".inbox-trigger");
  await player.click(".mail-row", gathering);
  await player.find(".mail-reply", "Reply privately");
  await fits(player);
  await player.click(".mail-reply", "Reply privately");
  await player.find(".letter-reply", "Only the DM");
  await field(player, "body", "I will bring my copy.");
  await player.click(".letter-composer footer button", "Send reply");
  await player.find(".mail-notice", "Reply sent");
  await player.find(".mail-body", "I will bring my copy.");
  const original = (await inbox(reader)).find((x) => x.subject === gathering);
  assert.equal(original.delivery.read, false);
  await dm.click(".mail-close");
  await dm.click(".inbox-trigger");
  await dm.click(".mail-row", gathering);
  await dm.find(".mail-body", "I will bring my copy.");
  const response = (await inbox(await app.login("dm"))).find((x) =>
    x.subject.includes(gathering),
  );
  assert.equal(response.kind, "letter");
  assert.notEqual(response.threadId, original.threadId);
  await app.call(
    "mail.thread",
    { sessionToken: other, threadId: response.threadId },
    false,
    404,
  );
  await dm.click(".mail-reply", "Reply");
  await field(dm, "body", "Thank you. See you at dawn.");
  await dm.click(".letter-composer footer button", "Send reply");
  await dm.find(".mail-notice", "Reply sent");
  await dm.find(".mail-body", "Thank you. See you at dawn.");
  const followUp = (await inbox(reader)).find(
    (x) => x.threadId === response.threadId,
  );
  assert.equal(followUp.delivery.read, false);
  assert.equal(
    (await inbox(reader)).find((x) => x.threadId === original.threadId).delivery
      .read,
    false,
  );
  console.log(
    "PASS 05.5 private letter, selected DM announcement, private reply, follow-up and explicit unread state",
  );

  await dm.click(".mail-writing button", "Announce");
  await dm.send("Emulation.setDeviceMetricsOverride", {
    width: 320,
    height: 725,
    deviceScaleFactor: 1,
    mobile: true,
  });
  await dm.click(".letter-options label", "All players (100)");
  await field(dm, "subject", "Gates of the Keep");
  await field(dm, "body", "The gates open at sunrise.");
  await fits(dm);
  await dm.click(".letter-composer footer button", "Review announcement");
  await dm.find(".letter-review", "Send to all 100 players?");
  await fits(dm);
  await dm.click(".letter-composer footer button", "Send announcement");
  await dm.find(".mail-to", "to 100 players");
  const broadcast = (await inbox(other)).find(
    (x) => x.subject === "Gates of the Keep",
  );
  assert.equal(broadcast.destination, undefined);
  const copies = await app.db
    .prepare(
      "SELECT count(*) total, count(DISTINCT player_id) recipients FROM mail_inbox WHERE message_id=?",
    )
    .bind(broadcast.messageId)
    .first();
  assert.deepEqual(copies, { total: 100, recipients: 100 });
  console.log(
    "PASS 05.5 phone review and one announcement per active player across 100 accounts",
  );
}
