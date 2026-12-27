import { localCorrespondent } from "./local-correspondent.mjs";
import assert from "node:assert/strict";
import { campaign } from "./campaign.mjs";
import { client } from "./client.mjs";
const app = await campaign();
const dm = await client(app.origin, "dm"),
  player = await client(app.origin, "player");
const resize = (width) =>
  dm.send("Emulation.setDeviceMetricsOverride", {
    width,
    height: 840,
    mobile: width < 768,
    deviceScaleFactor: 1,
  });
const fit = async () => {
  for (const width of [360, 390, 768, 1024, 1440]) {
    await resize(width);
    assert(
      await dm.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
      "Overflow at " + width,
    );
  }
};
async function fill(selector, value, index = 0) {
  await dm.find(selector);
  await dm.evaluate(
    async (selector, value, index) => {
      const el = document.querySelectorAll(selector)[index];
      Object.getOwnPropertyDescriptor(
        Object.getPrototypeOf(el),
        "value",
      ).set.call(el, value);
      el.dispatchEvent(
        new Event(el instanceof HTMLSelectElement ? "change" : "input", {
          bubbles: true,
        }),
      );
      await new Promise(requestAnimationFrame);
    },
    selector,
    value,
    index,
  );
}
try {
  const master = await app.login("dm"),
    token = await app.login("player"),
    characterId = "player-character";
  const { accountId, version } = await app.call("finance.open", {
    sessionToken: token,
    characterId,
    collect: false,
  });
  await app.call("finance.post", {
    sessionToken: token,
    characterId,
    accountId,
    version,
    kind: "income",
    coin: "sp",
    amount: 10,
    commandId: "fund",
    label: "Coin test",
  });
  const question = await app.call("mail.send", {
    sessionToken: master,
    commandId: "toll",
    subject: "Crossing at the bridge",
    body: "The gatekeeper demands a toll.",
    from: await localCorrespondent(app, master, {
      name: "Keeper",
      title: "Gate",
    }),
    to: { playerId: "player", characterId },
    choices: ["Turn back", "Negotiate"],
  });
  await dm.signIn();
  await dm.find(".decision-tools button", "Waiting on players · 1");
  await dm.find(".decision-queue", "No decisions pending");
  await fit();
  await dm.nav("Characters");
  await dm.click(".dm-entry .roster-preview");
  await dm.find(".pc-summary", "10 sp");
  await fit();
  assert.equal(
    await dm.evaluate(() => document.querySelectorAll(".pc-owner").length),
    2,
  );
  await dm.click(".pc-details");
  await dm.find(".pc-information");
  await fit();
  await dm.nav("DM Home");
  await dm.click(".decision-tools button", "Waiting");
  await dm.click(".ruling-row", "Crossing");
  await dm.find(".ruling-editor", "Waiting for a decision");
  assert(
    !(await dm.evaluate(
      () => document.querySelector(".ruling-primary") !== null,
    )),
  );
  await app.call("mail.decide", {
    sessionToken: token,
    commandId: "reply",
    threadId: question.threadId,
    messageId: question.messageId,
    choice: 1,
  });
  await dm.click(".ruling-filters button", "Needs ruling");
  await dm.click(".ruling-row", "Crossing");
  await dm.find(".ruling-editor", "Negotiate");
  await fill(".ruling-fields textarea", "Secret marker");
  await fill(".ruling-fields textarea", "You may cross.", 1);
  await dm.click(".ruling-check input");
  await fill(".ruling-fields select", "sp");
  await fill(".ruling-fee input[type=number]", "10");
  await dm.click(".ruling-controls button", "Save draft");
  await dm.find(".ruling-feedback", "Private draft saved");
  await dm.leave();
  await dm.signIn();
  await dm.click(".decision-row", "Crossing");
  await dm.find(".ruling-editor", "Negotiate");
  assert.equal(
    await dm.evaluate(
      () => document.querySelector(".ruling-fields textarea").value,
    ),
    "Secret marker",
  );
  await fit();
  await resize(360);
  await dm.click(".ruling-primary", "Review ruling");
  await dm.find(".ruling-preview", "10 sp");
  assert(
    !(await dm.evaluate(() =>
      document
        .querySelector(".ruling-preview")
        .textContent.includes("Secret marker"),
    )),
  );
  await dm.click(".ruling-screen header button", "DM Home");
  await dm.find(".decision-row", "Crossing");
  await dm.click(".inbox-trigger");
  await dm.click(".mail-row", "Crossing");
  await dm.click(".mail-ruling-status button", "Resolve ruling");
  await dm.find(".mail-ruling .ruling-editor", "Negotiate");
  await dm.click(".mail-ruling .ruling-primary", "Review ruling");
  await dm.find(".mail-ruling .ruling-preview", "10 sp");
  await dm.click(".mail-ruling .ruling-primary", "Confirm and notify");
  await dm.find(".mail-ruling-status", "Ruling published");
  await dm.find(".mail-actions", "Mark read");
  await dm.click(".mail-close");
  await dm.find(".decision-queue", "No decisions pending");
  await player.signIn();
  await player.click(".inbox-trigger");
  await player.click(".mail-row", "Crossing");
  await player.find(".notice-current", "Outstanding 10 sp");
  assert(
    !(await player.evaluate(() =>
      document.body.textContent.includes("Secret marker"),
    )),
  );
  for (const label of ["Pay", "Review payment", "Confirm payment"])
    await player.click(".notice-current button", label);
  await player.find(".notice-current", "Paid in full");
  await player.find(".mail-actions", "Mark read");
  await dm.click(".decision-tools button", "Published rulings");
  await dm.find(".ruling-row", "Paid");
  await dm.click(".ruling-screen header button", "DM Home");
  await dm.click(".decision-tools button", "New event");
  await dm.click(".pick-option", "Test player");
  await fill(".ruling-editor input[maxlength='240']", "Another matter");
  await fill(".ruling-fields textarea", "Outcome two", 1);
  await dm.click(".ruling-check input");
  await fill(".ruling-fee input[type=number]", "2");
  await fill(".ruling-fee select", "purse", 1);
  await dm.click(".ruling-fee .pick-option", "Test other");
  await dm.find(".ruling-fee button", "Initialize purse");
  await dm.evaluate(() => {
    window.confirm = (text) =>
      text.includes("Initialize the ledger for Test other");
  });
  await dm.click(".ruling-fee button", "Initialize purse");
  await dm.find(".ruling-fee:not(:has(p))", "Change purse");
  await dm.click(".ruling-primary", "Review ruling");
  await dm.find(".ruling-preview", "2 gp to Test other");
  await dm.click(".ruling-primary", "Confirm and notify");
  await dm.find(".ruling-feedback", "recorded");
  await player.leave();
  await player.signIn();
  await player.click(".inbox-trigger");
  await player.click(".mail-row", "Another matter");
  await player.find(".notice-current", "Outstanding 2 gp");
  await player.click(".notice-current button", "Pay");
  await player.click(".notice-current button", "Review payment");
  await player.find(".notice-current [role=alert]", "Insufficient coins");
  assert.equal(
    (await app.call("finance.snapshot", { sessionToken: token, characterId }))
      .balance.gp,
    0,
  );
  await dm.click(".ruling-screen header button", "DM Home");
  const asPlayer = { sessionToken: token, characterId };
  const saved = async () =>
    (await app.call("sheet.read", asPlayer, true)).sheet;
  await app.call("sheet.update", {
    ...asPlayer,
    section: "basics",
    commandId: "event-stats",
    expectedRevision: (await saved()).revision,
    changes: { currentHp: 9, maximumHp: 12 },
  });
  const progress = await app.call("progress.read", asPlayer);
  await app.call("progress.change", {
    ...asPlayer,
    expectedRevision: progress.revision,
    sheetRevision: progress.sheetRevision,
    commandId: "event-start",
    change: { kind: "start", slot: 1, amount: 150 },
  });
  await dm.click(".decision-tools button", "New event");
  await dm.click(".pick-option", "Test player");
  await fill(".ruling-editor input[maxlength='240']", "Rescue");
  await fill(".ruling-fields textarea", "Hidden rescue details");
  await fill(".ruling-fields textarea", "You escaped.", 1);
  await dm.click(".ruling-editor button", "Adjust HP or XP");
  await fill('[aria-label="HP direction"]', "loss");
  await fill('[aria-label="HP amount"]', "3");
  await fill('[aria-label="XP amount"]', "100");
  await dm.click(".ruling-add");
  await dm.click(".pick-option", "Test other");
  await fill(".ruling-recipient textarea", "You earned a favor.");
  await dm.click(".ruling-recipient .ruling-check input");
  await fill(".ruling-recipient input[type=number]", "5");
  await fit();
  await dm.click(".ruling-controls button", "Save draft");
  await dm.find(".ruling-feedback", "Private draft saved");
  await dm.signIn();
  await dm.click(".decision-row", "Rescue");
  await dm.find(".ruling-recipient", "Test other");
  await dm.click(".ruling-primary", "Review ruling");
  await dm.find(".ruling-preview", "Current HP 9 → 6");
  await dm.find(".ruling-preview", "250 XP");
  await dm.find(".ruling-preview", "5 gp");
  assert.equal((await saved()).fields.currentHp, 9);
  await fit();
  await dm.click(".ruling-primary", "Confirm and notify");
  await dm.find(".decision-saved", "2 characters");
  assert.equal((await saved()).fields.currentHp, 6);
  assert.equal((await saved()).classes[0].xp, 250);
  for (const [role, own, hidden] of [
    ["player", "You escaped", "earned a favor"],
    ["other", "earned a favor", "You escaped"],
  ]) {
    const sessionToken = await app.login(role);
    const inbox = await app.call("mail.inbox", { sessionToken });
    const group = inbox.items.filter((m) => m.subject === "Rescue");
    assert.equal(group.length, 1);
    const thread = await app.call("mail.thread", {
      sessionToken,
      threadId: group[0].threadId,
    });
    assert(thread.messages[0].body.includes(own));
    assert(!JSON.stringify(thread).includes(hidden));
    assert(!JSON.stringify(thread).includes("Hidden rescue details"));
  }
  await dm.nav("Administration");
  await dm.click('[aria-label="Campaign records"] button', "Campaign log");
  await dm.click(".chronicle-actions button", "Review drafts");
  await dm.click(".chronicle-row summary", "Rescue");
  await dm.click(".chronicle-row[open] button", "Review draft");
  await dm.find(".chronicle-editor", "Character outcomes");
  assert.deepEqual(
    await dm.evaluate(() =>
      Array.from(
        document.querySelectorAll(".chronicle-outcome"),
        (e) => e.value,
      ),
    ),
    ["You escaped.", "You earned a favor."],
  );
  await fill("input[name=worldDay]", "14 Highsummer 576");
  await fill("textarea[name=logBody]", "Rescue shared");
  await fill(".chronicle-outcome", "Revised second result", 1);
  await fit();
  await dm.click(".chronicle-editor button", "Review entry");
  await dm.find(".chronicle-preview", "Revised second");
  await dm.click(".chronicle-editor button", "Approve entry");
  await dm.click(".chronicle-row summary", "Rescue");
  await dm.find(".chronicle-row[open]", "Revised second");
  await dm.click(".chronicle-row[open] button", "Private notes");
  await dm.click(".chronicle-header button", "New note");
  await fill("[name=logTitle]", "Next session");
  await fill("[name=logBody]", "Secret reunion");
  await dm.click(".chronicle-editor button", "Save note");
  await dm.click(".chronicle-row summary", "Next session");
  await dm.find(".chronicle-row[open]", "Secret reunion");
  await fill(".chronicle-actions select", "history");
  await dm.find(".chronicle-row", "Log entry approved");
  await fit();
  await dm.click(".chronicle-actions button", "Administration");
  await dm.nav("DM Home");
  await fill(".dm-directory input", "Test player");
  await dm.click(".dm-directory .dm-link", "Test player");
  await dm.click(".dm-highlight button", "Private notes");
  await dm.find(".chronicle-empty", "No private notes");
  await dm.click(".chronicle-header button", "New note");
  await dm.find(".chronicle-editor", "Test player");
  await fill("[name=logTitle]", "Family");
  await fill("[name=logBody]", "A missing cousin.");
  await dm.click(".chronicle-editor button", "Save note");
  await dm.find(".chronicle-row summary", "Family");
  await fill(".chronicle-actions select", "log");
  await dm.click(".chronicle-header button", "New entry");
  await fill("[name=logTitle]", "At the table");
  await fill("[name=logDate]", "2020-02-29");
  await fill("[name=logBody]", "A visitor arrived.");
  await dm.click(".chronicle-editor button", "Save draft");
  await dm.click(".chronicle-row summary", "At the table");
  await dm.find(".chronicle-row[open]", "A visitor arrived.");
  await dm.click(".chronicle-actions button", "DM Home");
  await dm.nav("Administration");
  await dm.click('[aria-label="Campaign records"] button', "Campaign Bot");
  await dm.find(".bot-access", "Disconnected.");
  await dm.find(".bot-access", "You are the paired DM.");
  const toggle = '.bot-access button[role="switch"]';
  await dm.find(toggle + '[aria-checked="false"]');
  await dm.click(".bot-access button", "Preview event feed");
  await dm.click(".bot-access summary", "Rescue");
  await dm.find(".bot-access .chronicle-copy", "Revised second result");
  const shown = await dm.evaluate(
    () => document.querySelector(".bot-access").innerText,
  );
  assert.match(shown, /14 Highsummer 576/);
  assert.match(shown, /You escaped/);
  assert.doesNotMatch(
    shown,
    /At the table|A visitor arrived|Secret reunion|A missing cousin|You earned a favor|Hidden rescue/,
  );
  await fit();
  await dm.click(toggle);
  await dm.find(toggle + '[aria-checked="true"]');
  await dm.find(".bot-access", "Disconnected.");
  await dm.signIn();
  await dm.nav("Administration");
  await dm.click('[aria-label="Campaign records"] button', "Campaign Bot");
  await dm.click(toggle + '[aria-checked="true"]');
  await dm.find(toggle + '[aria-checked="false"]');
  await fit();
  assert.equal((await saved()).fields.currentHp, 6);
  assert.equal((await saved()).classes[0].xp, 250);
  const letters = await app.call("mail.inbox", { sessionToken: token });
  assert.equal(letters.items.filter((m) => m.subject === "Rescue").length, 1);
  await dm.leave();
  await player.leave();
  await app.checkRestore(3, { outbox: 0, reopen: true });
  const sessionToken = await app.login("dm");
  const page = (section) =>
    app.call("chronicle.list", { sessionToken, section });
  const access = await app.call("chronicle.bot", { sessionToken, after: 0 });
  assert.equal(access.enabled, false);
  assert.equal(access.configured, false);
  assert.equal(access.revision, 2);
  assert.equal(access.preview.events.length, 1);
  assert.equal(
    access.preview.events[0].outcomes[1].outcome,
    "Revised second result",
  );
  console.log(
    "PASS 06.11 disconnected preview, single DM switch, privacy and restore",
  );
  const log = (await page("log")).items;
  assert.equal(log.length, 1);
  assert.equal(log[0].worldDay, "14 Highsummer 576");
  assert.equal(log[0].people[1].outcome, "Revised second result");
  const notes = (await page("notes")).items;
  assert.deepEqual(
    notes.map((n) => n.subject.id),
    [characterId, log[0].id],
  );
  assert.equal(
    (await page("drafts")).items.find((e) => e.title === "At the table").day,
    "2020-02-29",
  );
  assert(!JSON.stringify(await page("history")).includes("Secret reunion"));
  console.log(
    "PASS 06.10 campaign log, individual outcomes, private event note, history and restore",
  );
  const restored = await app.call("rulings.list", {
    sessionToken,
    state: "resolved",
    offset: 0,
  });
  assert.equal(restored.counts.resolved, 3);
  const rescue = restored.items.find((r) => r.title === "Rescue");
  assert.equal(rescue.others[0].billStatus, "open");
  assert.match(rescue.preview.summary, /250 XP/);
  console.log(
    "PASS 06.8 group draft, separate outcomes, HP, XP, bill, five widths and restored history",
  );
  assert.equal(
    restored.items.find((r) => r.title.startsWith("Crossing")).billStatus,
    "settled",
  );
  console.log(
    "PASS 06.2a–b and 06.3 roster, responsive queue, linked NPC decision, private draft, inbox ruling, exact payment and restore",
  );
} catch (e) {
  console.error(app.responses.slice(-6));
  console.error(
    await dm
      .evaluate(() => document.body.innerText.slice(-610))
      .catch(() => null),
  );
  throw e;
} finally {
  await dm.close();
  await player.close();
  await app.close();
}
