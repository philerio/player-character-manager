// Real Worker, temporary campaign and separate DM browser.
import assert from "node:assert/strict";
import { campaign } from "./campaign.mjs";
import { client } from "./client.mjs";
const app = await campaign(process.argv[2]);
const dm = await client(app.origin, "dm");
async function size(width) {
  await dm.send("Emulation.setDeviceMetricsOverride", {
    width,
    height: 850,
    mobile: width < 760,
    deviceScaleFactor: 1,
  });
}
async function fits() {
  for (const width of [320, 390, 1280]) {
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
      const n = document.querySelector(selector);
      Object.getOwnPropertyDescriptor(
        Object.getPrototypeOf(n),
        "value",
      ).set.call(n, value);
      n.dispatchEvent(
        new Event(n.tagName === "SELECT" ? "change" : "input", {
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
  const sessionToken = await app.login("player");
  const pc = { sessionToken, characterId: "player-character" };
  const advance = async (change) => {
    const { sheetRevision, revision } = await app.call("progress.read", pc);
    await app.call("progress.change", {
      ...pc,
      sheetRevision,
      expectedRevision: revision,
      commandId: crypto.randomUUID(),
      change,
    });
  };
  await advance({ kind: "start", slot: 1, amount: 100 });
  await size(1280);
  await dm.signIn();
  await dm.click(".decision-row", "Sheet review");
  await dm.find(".decision-detail", "100 XP");
  await fill("[name=reviewDecision]", "correction");
  await fill("[name=reviewFeedback]", "Check the award");
  await fill("[name=reviewPrivate]", "Only for me");
  await dm.click(".decision-detail button", "Request correction");
  await dm.click(".decision-history button", "Awaiting correction");
  await dm.click(".decision-row", "Awaiting player correction");
  await dm.find(".decision-detail", "Only for me");
  assert(
    !JSON.stringify(await app.call("sheet.read", pc, true)).includes(
      "Only for me",
    ),
  );
  await dm.click(".decision-queue button", "Back to decisions");
  await advance({ kind: "award", amount: 20 });
  await fill(".decision-filter select", "all");
  await dm.click(".decision-row", "Correction follow-up");
  await dm.find(".decision-detail", "Check the award");
  await dm.click(".decision-detail button", "Mark reviewed");
  await dm.find(".decision-queue", "No decisions pending");
  await fill(".dm-directory input", "Test player");
  await dm.click(".dm-directory .dm-link", "Test player");
  await dm.click(".dm-highlight button", "Review and advancement");
  await dm.click(".dm-advancement button", "Add XP");
  await fill(".dm-advancement input[type=number]", "2500");
  await dm.find(".dm-advancement", "2,001 XP");
  assert(
    await dm.evaluate(
      () =>
        !!document.querySelector(
          ".dm-advancement .xp-form button.magic-primary:disabled",
        ),
    ),
  );
  await fill(
    ".dm-advancement input[maxlength='300']",
    "Local private DM reason",
  );
  await fits();
  await dm.click(".dm-advancement button", "Confirm XP");
  await dm.find(".dm-advancement .xp-class", "2,001 XP");
  await dm.find(".dm-advancement details", "Local private DM reason");
  const record = await app.call("progress.read", pc);
  assert.equal(record.revision, 3);
  assert(!JSON.stringify(record).includes("Local private DM reason"));
  assert(
    !app.responses.some((r) =>
      ["finance.open", "bootstrap", "mail.change"].includes(r.action),
    ),
  );
  console.log(
    "PASS 06.5 review, waiting, correction, review, private reason and XP cap without character activation",
  );
  await dm.nav("Players");
  await dm.click('[aria-label="Manage characters for Test player"]');
  await dm.click(".roster-admin button", "Delete player");
  await fill('[aria-label="Action for Test player"]', "reassign");
  await fill('[aria-label="New owner for Test player"]', "other");
  await fill('[aria-label="Action for Zelda"]', "archive");
  await fill(".roster-plan input[maxlength='300']", "Synthetic mixed plan");
  await fits();
  await dm.click(".roster-plan button", "Review changes");
  await dm.find(".roster-plan", "Reassign to Test other");
  await fill(".roster-plan input", "Test player");
  await fits();
  await dm.click(".roster-plan button", "Confirm permanent deletion");
  await dm.find(".management-page", "Saved roster changes");
  await dm.click(".roster-archive summary");
  await dm.find(".roster-archive", "Zelda");
  await dm.click(".roster-archive button", "Manage PC");
  await fill('[aria-label="Action for Zelda"]', "reassign");
  await fill('[aria-label="New owner for Zelda"]', "other");
  await fill(".roster-plan input[maxlength='300']", "Returning PC");
  await dm.click(".roster-plan button", "Review changes");
  await fill(".roster-plan input", "Zelda");
  await dm.click(".roster-plan button", "Confirm changes");
  await dm.find(".roster-archive", "No archived");
  await app.call("auth.session", { sessionToken }, false, 401);
  await app.checkRestore(3, { outbox: 0, reopen: true });
  const other = await app.login("other");
  const roster = await app.call(
    "account-roster",
    { sessionToken: other },
    true,
  );
  assert.equal(roster.characters.length, 3);
  assert(roster.characters.every((c) => c.playerId === "other"));
  const saved = await app.call(
    "sheet.read",
    { ...pc, sessionToken: other },
    true,
  );
  assert.equal(saved.sheet.classes[0].xp, 2001);
  console.log(
    "PASS 06.5 mixed player removal, archive reassignment, session revocation, ownership and verified restore",
  );
  await app.db
    .prepare(
      "UPDATE characters SET player_id='dm',data=json_set(data,'$.playerId','dm') WHERE id='second'",
    )
    .run();
  await dm.leave();
  await dm.signIn();
  await dm.click(".desktop-nav .roster-link");
  await dm.find(".roster-caption", "2 characters");
  assert(
    !(await dm.evaluate(
      () => !!document.querySelector('.roster-entry[aria-label="Zelda"]'),
    )),
  );
  assert.equal(
    (
      await app.db
        .prepare("SELECT active FROM characters WHERE id='second'")
        .first()
    ).active,
    1,
  );
  console.log("PASS 06.5 hidden DM character remains intact");
} finally {
  await dm.close();
  await app.close();
}
