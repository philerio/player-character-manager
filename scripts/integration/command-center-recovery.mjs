import assert from "node:assert/strict";
import { campaign } from "./campaign.mjs";

const app = await campaign();
try {
  // Two devices for one referee, plus a distinct referee for shared records.
  await app.db
    .prepare(
      `INSERT INTO players(id,email,role,active,password_salt,password_hash,data)
    SELECT 'referee','referee@example.test','dm',1,password_salt,password_hash,
      json_set(data,'$.playerId','referee','$.displayName','Other referee','$.email','referee@example.test')
      FROM players WHERE id='dm'`,
    )
    .run();
  const dm = await app.login("dm"),
    device = await app.login("dm"),
    referee = await app.login("referee");
  const characterId = "player-character";
  const player = { sessionToken: await app.login("player"), characterId };
  const page = (sessionToken, section) =>
    app.call("chronicle.list", { sessionToken, section });
  const queue = async (sessionToken) =>
    (await app.call("decisions.list", { sessionToken, filter: "all" })).counts;
  const sheet = async (user) =>
    (await app.call("sheet.read", user, true)).sheet;
  const balance = async (user) =>
    (await app.call("finance.snapshot", user)).balance;
  const privateText = /Secret hex|Hidden encounter|For my eyes|Private review/;
  for (const [action, input] of [
    ["decisions.list", { filter: "all" }],
    ["dates.list", { filter: "all" }],
    ["chronicle.list", { section: "history" }],
    ["chronicle.bot", { after: 0 }],
    ["sheet.inbox", { characterId }],
  ])
    await app.call(
      action,
      { sessionToken: player.sessionToken, ...input },
      false,
      403,
    );

  const { accountId, version } = await app.call("finance.open", {
    ...player,
    collect: false,
  });
  // Enough to pay in full. The player's choice is still required.
  await app.call("finance.post", {
    ...player,
    accountId,
    version,
    commandId: "fund",
    kind: "income",
    coin: "gp",
    amount: 3,
    label: "Travel funds",
  });
  const before = await balance(player);
  assert.equal(before.gp, 3);
  const update = async (currentHp) =>
    app.call("sheet.update", {
      ...player,
      expectedRevision: (await sheet(player)).revision,
      section: "basics",
      commandId: "hp-" + currentHp,
      changes: { currentHp, maximumHp: 12 },
    });
  await update(10);
  const progress = await app.call("progress.read", player);
  await app.call("progress.change", {
    ...player,
    commandId: "start-xp",
    sheetRevision: progress.sheetRevision,
    expectedRevision: progress.revision,
    change: { kind: "start", slot: 1, amount: 150 },
  });
  const review = async (sessionToken) => {
    const { sheetRevision, through } = await app.call("sheet.inbox", {
      sessionToken,
      characterId,
    });
    return {
      sessionToken,
      characterId,
      expectedRevision: sheetRevision,
      decision: "approved",
      details: { through, feedback: "", privateNote: "Private review" },
    };
  };
  const staleReview = await review(dm);
  const event = {
    id: "event-crossing",
    revision: 0,
    characterId,
    playerId: "player",
    answerId: null,
    title: "Crossing",
    situation: "Hidden encounter",
    notes: "For my eyes",
    location: "Secret hex",
    outcome: "Take the ford",
    fee: {
      payee: "Remove from play",
      destination: null,
      coins: { pp: 0, gp: 1, sp: 0, cp: 0 },
    },
    others: [
      {
        characterId: "other-character",
        playerId: "other",
        outcome: "Companion goes north",
        fee: null,
      },
    ],
  };
  const draft = await app.call("rulings.save", {
    sessionToken: dm,
    record: event,
    commandId: "draft",
    publish: false,
  });
  assert.equal((await queue(device)).ruling, 1);
  assert.equal((await queue(referee)).ruling, 0);
  const confirmed = async () => {
    const effect = { hp: -3, xp: 100, slot: 1 };
    const { sheetRevision, progressRevision, summary } = await app.call(
      "rulings.preview",
      { sessionToken: dm, characterId, playerId: "player", effect },
    );
    return {
      ...event,
      revision: draft.revision,
      effect,
      preview: { sheetRevision, progressRevision, summary },
    };
  };
  const stale = await confirmed();
  await update(9);
  await app.call(
    "sheet.review",
    { ...staleReview, commandId: "old-review" },
    false,
    409,
  );
  await app.call(
    "rulings.save",
    {
      sessionToken: dm,
      commandId: "old-preview",
      record: stale,
      publish: true,
    },
    false,
    409,
  );
  assert.equal((await sheet(player)).fields.currentHp, 9);
  assert.equal((await page(dm, "drafts")).items.length, 0);
  assert.equal((await queue(device)).review, 1);
  await app.call("sheet.review", {
    ...(await review(device)),
    commandId: "latest-review",
  });
  assert.equal((await queue(dm)).review, 0);
  console.log(
    "PASS ongoing player edits invalidate stale review and ruling, latest review clears",
  );

  // Compete with a different outcome. Replaying the winner after a lost
  // acknowledgement must return the original receipt even on a fresh server.
  async function race(action, requests) {
    const answers = await Promise.all(
      requests.map((q) => app.call(action, q, false, [200, 409])),
    );
    assert.equal(
      answers.filter((r) => r.ok).length,
      1,
      JSON.stringify(answers),
    );
    const index = answers.findIndex((r) => r.ok);
    return {
      request: requests[index],
      receipt: answers[index],
      loser: requests[1 - index],
    };
  }
  const record = await confirmed();
  const ruling = await race("rulings.save", [
    { sessionToken: dm, commandId: "send-ford", record, publish: true },
    {
      sessionToken: device,
      commandId: "send-bridge",
      record: { ...record, outcome: "Take the bridge" },
      publish: true,
    },
  ]);
  assert.equal((await queue(dm)).ruling, 0);
  const { items } = await page(referee, "drafts");
  assert.equal(items.length, 1);
  assert.doesNotMatch(JSON.stringify(items), privateText);
  const entry = items[0];
  assert.deepEqual(
    entry.people.map((p) => p.outcome),
    [ruling.request.record.outcome, event.others[0].outcome],
  );
  const approval = {
    kind: "entry",
    id: entry.id,
    expectedRevision: entry.revision,
    day: entry.day,
    worldDay: "14 Highsummer",
    state: "approved",
    title: entry.title,
    people: [
      entry.people[0],
      { ...entry.people[1], outcome: "Approved companion account" },
    ],
  };
  const log = await race("chronicle.save", [
    {
      ...approval,
      sessionToken: dm,
      commandId: "approve-dm",
      body: "The rainy crossing",
    },
    {
      ...approval,
      sessionToken: referee,
      commandId: "approve-referee",
      body: "The ford at night",
    },
  ]);
  await app.call("chronicle.save", {
    kind: "note",
    id: "note-crossing",
    title: event.title,
    body: "For my eyes",
    sessionToken: dm,
    archived: false,
    commandId: "private",
    expectedRevision: 0,
  });
  console.log(
    "PASS competing rulings and competing DM approvals each commit one version",
  );

  await app.checkRestore(3, { outbox: 0, reopen: true });
  const master = await app.login("dm"),
    second = await app.login("referee");
  const retry = (action, command, sessionToken, status = 200) =>
    app.call(action, { ...command, sessionToken }, false, status);
  assert.deepEqual(
    await retry("rulings.save", ruling.request, master),
    ruling.receipt,
  );
  await retry("rulings.save", ruling.loser, master, 409);
  await retry(
    "rulings.save",
    { ...ruling.loser, commandId: ruling.request.commandId },
    master,
    409,
  );
  assert.deepEqual(
    await retry(
      "chronicle.save",
      log.request,
      log.request.sessionToken === dm ? master : second,
    ),
    log.receipt,
  );
  const restored = { sessionToken: await app.login("player"), characterId };
  const saved = await sheet(restored);
  assert.equal(saved.fields.currentHp, 6);
  assert.equal(saved.classes[0].xp, 250);
  assert.deepEqual(await balance(restored), before);
  const bills = await app.db
    .prepare("SELECT status FROM current_obligations")
    .all();
  assert.deepEqual(bills.results, [{ status: "open" }]);
  assert.equal((await queue(master)).ruling, 0);
  assert.equal((await page(second, "notes")).items.length, 0);
  assert.equal((await page(master, "notes")).items[0].body, "For my eyes");
  assert.doesNotMatch(
    JSON.stringify(await page(second, "history")),
    privateText,
  );
  const own = ruling.request.record.outcome,
    companion = event.others[0].outcome;
  for (const [sessionToken, expected, hidden] of [
    [restored.sessionToken, own, companion],
    [await app.login("other"), companion, own],
  ]) {
    const inbox = await app.call("mail.inbox", { sessionToken });
    const letters = inbox.items.filter((m) => m.subject === event.title);
    assert.equal(letters.length, 1);
    const thread = await app.call("mail.thread", {
      sessionToken,
      threadId: letters[0].threadId,
    });
    assert(thread.messages[0].body.includes(expected));
    assert(!JSON.stringify(thread).includes(hidden));
    assert.doesNotMatch(JSON.stringify(thread), privateText);
  }
  const { enabled, configured, preview } = await app.call("chronicle.bot", {
    sessionToken: second,
    after: 0,
  });
  assert(!enabled && !configured);
  assert.equal(preview.events.length, 1);
  assert.equal(preview.events[0].summary, log.request.body);
  assert.equal(
    preview.events[0].outcomes[1].outcome,
    approval.people[1].outcome,
  );
  assert.doesNotMatch(JSON.stringify(preview), privateText);
  assert(!JSON.stringify(preview).includes(companion));
  console.log(
    "PASS restore and retries preserve one HP/XP change, one unpaid bill, private mail and one approved offline event",
  );
} finally {
  await app.close();
}
