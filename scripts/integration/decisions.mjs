// Disposable campaign. Exercise the home-to-inbox direction without relying
// on any previously delivered mail, active PC or live campaign credentials.
import assert from "node:assert/strict";
import { campaign } from "./campaign.mjs";
import { client } from "./client.mjs";

const app = await campaign();
const dm = await client(app.origin, "dm");
const size = async (width) =>
  dm.send("Emulation.setDeviceMetricsOverride", {
    width,
    height: 840,
    deviceScaleFactor: 1,
    mobile: width < 760,
  });
async function fits() {
  for (const width of [320, 390, 768, 1280]) {
    await size(width);
    assert(
      await dm.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
      "Overflow at " + width,
    );
  }
}
async function fill(selector, value) {
  await dm.find(selector);
  await dm.evaluate(
    async (selector, value) => {
      const input = document.querySelector(selector);
      Object.getOwnPropertyDescriptor(
        Object.getPrototypeOf(input),
        "value",
      ).set.call(input, value);
      input.dispatchEvent(
        new Event(input.tagName === "SELECT" ? "change" : "input", {
          bubbles: true,
        }),
      );
      await new Promise(requestAnimationFrame);
    },
    selector,
    value,
  );
}
try {
  const student = {
    sessionToken: await app.login("player"),
    characterId: "player-character",
  };
  const change = async (change) => {
    const { revision, sheetRevision } = await app.call(
      "progress.read",
      student,
    );
    return app.call("progress.change", {
      ...student,
      expectedRevision: revision,
      sheetRevision,
      change,
      commandId: crypto.randomUUID(),
    });
  };
  await change({ kind: "start", slot: 1, amount: 2001 });
  await change({ kind: "request", slot: 1 });
  await size(1280);
  await dm.signIn();
  await dm.find(".decision-queue", "2 pending");
  await dm.find(".dm-dates", "No scheduled");
  await dm.find(".decision-row", "Training");
  await dm.evaluate(() => window.dispatchEvent(new Event("offline")));
  await dm.find(".decision-queue [role=alert]", "Offline");
  assert(
    !(await dm.evaluate(() =>
      document
        .querySelector(".decision-queue")
        .textContent.includes("No decisions pending"),
    )),
  );
  await dm.evaluate(() => window.dispatchEvent(new Event("online")));
  await dm.find(".decision-queue", "2 pending");
  assert(
    await dm.evaluate(() => !document.querySelector(".dm-directory .dm-link")),
  );
  await fill(".dm-directory input", "Zelda");
  await dm.click(".dm-directory .dm-link", "Zelda");
  await dm.find(".dm-highlight", "Zelda");
  await fits();
  await fill(".decision-filter select", "training");
  await dm.find(".decision-row", "Training");
  assert.equal(
    await dm.evaluate(() => document.querySelectorAll(".decision-row").length),
    1,
  );
  await dm.click(".decision-row", "Training");
  await dm.find(".training-status", "2,001 XP");
  await dm.click(".decision-detail button", "Review training");
  await fits();
  await size(360);
  await fill(
    ".decision-detail input[type=date]",
    new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10),
  );
  await fill(".decision-detail input[type=number]", "0");
  await dm.click(".decision-detail button", "Approve free training");
  await dm.find(".decision-queue", "1 pending");
  await dm.find(".dm-dates .dm-link", "Training");
  await fill(".decision-filter select", "all");
  await dm.click(".decision-row", "Sheet review");
  await dm.find(".decision-detail fieldset", "Mark reviewed");
  await fits();
  await size(360);
  await dm.click(".decision-detail button", "Mark reviewed");
  await dm.find(".decision-queue", "No decisions pending");
  assert(
    await dm.evaluate(
      () =>
        !!document.querySelector(".dm-highlight") &&
        document.querySelector(".character-identity").ariaLabel ===
          "Dungeon Master" &&
        !document.querySelector(
          ".character-button, .character-menu, .dm-record, .roster-heading .roster-primary",
        ),
    ),
  );
  assert(
    !app.responses.some((r) =>
      ["finance.open", "mail.change", "bootstrap"].includes(r.action),
    ),
  );
  await dm.click(".inbox-trigger");
  await dm.click(".mail-row", "Training requested");
  await dm.find(".notice-current", "In training");
  await dm.find(".mail-actions", "Mark read");
  await dm.click(".mail-back");
  await dm.click(".mail-row", "Sheet review");
  await dm.find(".notice-current", "Sheet reviewed");
  await dm.find(".mail-actions", "Mark read");
  console.log(
    "PASS 06.3 direct training and sheet decisions, dates, highlighted search, mobile layout, original unread notices and no PC activation",
  );
  await dm.click(".mail-close");
  await dm.click(".dm-dates .dm-link", "Training");
  await dm.find(".dm-dates .decision-detail", "2,001 XP");
  await fits();
  await dm.click(".date-focus button", "Upcoming dates");
  await dm.click(".dm-dates button", "+ Reminder");
  await fill("input[name=reminderTitle]", "Duke follow-up");
  await fill("textarea[name=reminderNote]", "Private audience on Friday");
  await fits();
  await dm.click(".date-focus button", "Save reminder");
  await dm.find(".dm-dates .dm-link", "Duke follow-up");
  const author = await app.login("dm");
  await app.call("mail.send", {
    sessionToken: author,
    commandId: "dates-letter",
    from: { voice: "dm" },
    to: { playerId: "player", characterId: student.characterId },
    subject: "A sealed dispatch",
    body: "Signed by the duke",
    releaseMs: Date.now() + 5400000,
  });
  await dm.signIn();
  await dm.find(".dm-dates .dm-link", "Duke follow-up");
  await fill(".date-filters select", "reminders");
  await dm.click(".dm-dates .dm-link", "Duke follow-up");
  await dm.find(".date-note", "Private audience");
  await dm.click(".date-focus button", "Edit reminder");
  await fill("input[name=reminderTitle]", "Council visit");
  await dm.click(".date-focus button", "Save reminder");
  await dm.click(".dm-dates .dm-link", "Council visit");
  await dm.click(".date-focus button", "Mark done");
  await dm.find(".dm-dates", "Reminder marked done");
  await dm.click(".dm-dates .dm-link", "A sealed dispatch");
  await dm.find(".mail-dispatch", "Scheduled for");
  await dm.click(".mail-dispatch button", "Cancel delivery");
  await dm.click(".mail-dispatch button", "Confirm cancellation");
  await dm.find(".mail-dispatch", "Canceled");
  await dm.click(".mail-close");
  await fill(".date-filters select", "mail");
  await dm.find(".dm-dates", "No dates in this category");
  await fill(".date-filters select", "all");
  await size(360);
  console.log(
    "PASS 06.9 training, private reminder, reload, edit, completion, targeted mail cancellation and four widths",
  );
  await dm.click(".decision-tools button", "New event");
  await dm.click(".pick-option", "Test player");
  await fill("select[name=eventType]", "question");
  await fill(".ruling-editor input[maxlength='240']", "Gatehouse watch");
  await fill(".event-question textarea", "Who stands first watch?");
  await fill("input[aria-label='Choice 1']", "I do");
  await fill("input[aria-label='Choice 2']", "The guards");
  await dm.click("input[name=scheduleEvent]");
  await dm.send("Emulation.setTimezoneOverride", { timezoneId: "Asia/Tokyo" });
  await dm.find(".event-timing", "Delivery time (Eastern)");
  await fill("select[name=repeatUnit]", "week");
  await fill("input[name=repeatEvery]", "2");
  await fits();
  await size(360);
  await dm.click(".ruling-primary", "Review event");
  await dm.find(".event-preview", "Every 2 weeks");
  await dm.find(".event-preview", "America/New_York");
  await dm.find(".event-preview", " ET");
  await dm.click(".ruling-primary", "Confirm schedule");
  await dm.find(".dm-dates .dm-link", "Gatehouse watch");
  await dm.find(".decision-queue", "No decisions pending");
  await dm.click(".dm-dates .dm-link", "Gatehouse watch");
  await dm.find(".date-controls", "The guards");
  await dm.click(".date-controls button", "Edit content");
  await fill(".scheduled-content textarea", "Who takes the midnight watch?");
  await fill(".scheduled-content input[maxlength='120']", "I volunteer");
  await fits();
  await dm.click(".date-controls button", "Review changes");
  await dm.find(".scheduled-content", "I volunteer");
  await dm.click(".date-controls button", "Save event");
  await dm.find(".dm-dates", "Event updated");
  await dm.click(".dm-dates .dm-link", "Gatehouse watch");
  await dm.find(".date-controls", "Who takes the midnight watch?");
  await dm.find(".date-controls", "I volunteer");
  await dm.click(".date-controls button", "Change schedule");
  await dm.find(".event-timing", "Delivery time (Eastern)");
  await dm.send("Emulation.setTimezoneOverride", { timezoneId: "" });
  await fill("select[name=repeatUnit]", "month");
  await fits();
  await dm.click(".date-controls button", "Save schedule");
  await dm.find(".dm-dates .dm-link", "Every 2 months");
  await dm.click(".dm-dates .dm-link", "Gatehouse watch");
  await dm.click(".date-controls button", "Send now");
  await dm.click(".date-controls button", "Confirm send");
  await dm.find(".decision-tools button", "Waiting on players · 1");
  await dm.click(".dm-dates .dm-link", "Gatehouse watch");
  await dm.click(".date-controls button", "Cancel series");
  await dm.click(".date-controls button", "Confirm cancellation");
  await dm.find(".dm-dates", "Future delivery canceled");
  await dm.click(".decision-tools button", "New event");
  await dm.click(".pick-option", "Test player");
  await fill(".ruling-editor input[maxlength='240']", "The courier returns");
  await fill(".ruling-fields label:last-child textarea", "Meet at the bridge.");
  await dm.click("input[name=scheduleEvent]");
  await dm.click(".ruling-primary", "Review event");
  await dm.find(".event-preview", "Once");
  await dm.click(".ruling-primary", "Confirm schedule");
  await dm.find(".dm-dates .dm-link", "The courier returns");
  await dm.click(".dm-dates .dm-link", "The courier returns");
  await dm.click(".date-controls button", "Edit content");
  await fill(".scheduled-content textarea", "Meet at the west gate.");
  await dm.click(".date-controls button", "Review changes");
  await dm.click(".date-controls button", "Save event");
  await dm.find(".dm-dates", "Event updated");
  await dm.find(".dm-dates .dm-link", "Training");
  await dm.leave();
  await app.checkRestore(3, { outbox: 0, reopen: true });
  const sessionToken = await app.login("dm");
  const restored = await app.call("events.list", { sessionToken });
  assert.equal(restored.events.length, 1);
  assert.equal(restored.events[0].title, "The courier returns");
  const { events } = await app.call("events.list", {
    sessionToken,
    id: restored.events[0].id,
  });
  assert.equal(events[0].preview.body, "Meet at the west gate.");
  await app.db
    .prepare(
      "UPDATE event_schedules SET due_ms=1,version=version+1 WHERE state='scheduled'",
    )
    .run();
  await app.tick();
  await app.tick();
  const inbox = await app.call("mail.inbox", {
    sessionToken: await app.login("player"),
  });
  assert.equal(
    inbox.items.filter((r) => r.subject.includes("The courier returns")).length,
    1,
  );
  assert.equal(
    inbox.items.filter((r) => r.subject.includes("Gatehouse watch")).length,
    1,
  );
  console.log(
    "PASS 06.3a recurring question, reschedule, send now, cancel series, one-time outcome after restore and duplicate scheduler checks",
  );
} catch (e) {
  console.error(
    app.responses.slice(-6),
    await dm
      .evaluate(() => document.body.innerText.slice(0, 1000))
      .catch(() => null),
  );
  throw e;
} finally {
  await dm.close();
  await app.close();
}
