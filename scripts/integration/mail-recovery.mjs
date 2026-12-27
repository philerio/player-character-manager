import { localCorrespondent } from "./local-correspondent.mjs";
import assert from "node:assert/strict";
import { campaign } from "./campaign.mjs";

const app = await campaign();
async function login(role) {
  const sessionToken = await app.login(role);
  return (action, params = {}, status = 200) =>
    app.call("mail." + action, { sessionToken, ...params }, false, status);
}
const to = { characterId: "player-character", playerId: "player" };
const base = {
  to,
  subject: "At the gate",
  body: "Which way?",
  choices: ["East", "West"],
};
const thread = ({ threadId }) => ({ threadId });
const answers = ({ threadId, messageId }, choice) => ({
  threadId,
  messageId,
  choice,
  commandId: "route-" + choice,
});
const schedule = ({ messageId }, operation) => ({
  messageId,
  operation,
  expectedVersion: 1,
});
const folder = { folder: "decisions" };
const counts = { afterAlert: 0 };
try {
  base.from = await localCorrespondent(app, await app.login("dm"), {
    title: "North Gate",
  });
  const player = await login("player"),
    second = await login("player"),
    dm = await login("dm"),
    other = await login("other");
  const prefs = { banners: true, topics: ["decisions"], expectedVersion: 0 };
  await player("preferences.save", prefs);
  await dm("preferences.save", prefs);
  const request = {
    ...base,
    commandId: "delayed",
    releaseMs: Date.now() + 3600000,
  };
  const [sent, retried] = await Promise.all([
    dm("send", request),
    dm("send", request),
  ]);
  assert.deepEqual(sent, retried);
  for (const account of [other, player, second]) {
    await account("thread", thread(sent), 404);
    await account("decide", answers(sent, 1), 404);
    assert.deepEqual((await account("inbox", folder)).items, []);
    assert.deepEqual((await account("counts", counts)).alerts, {
      cursor: 0,
      eligible: false,
      banner: false,
    });
  }
  const queued = await dm("send", { ...request, commandId: "pending" });
  const canceled = await dm("send", { ...request, commandId: "canceled" });
  await dm("schedule", schedule(canceled, "cancel"));
  await dm("schedule", schedule(sent, "now"));
  const arrived = await second("counts", counts);
  assert.equal(arrived.unread, 1);
  assert.deepEqual(arrived.alerts, { cursor: 1, eligible: true, banner: true });
  const change = {
    messageId: sent.messageId,
    expectedVersion: 1,
    field: "read",
    on: true,
  };
  await player("change", change);
  await second("change", { ...change, field: "archived" }, 409);
  assert.equal(
    (await second("inbox", folder)).items[0].messageId,
    sent.messageId,
  );
  const candidates = [player, second, dm],
    choices = [0, 1, "withdraw"];
  const race = await Promise.all(
    candidates.map((account, n) =>
      account("decide", answers(sent, choices[n]), [200, 409]),
    ),
  );
  const won = race.findIndex((r) => r.ok);
  assert.equal(race.filter((r) => r.ok).length, 1);
  const outcome = won === 2 ? "withdrawn" : won;
  const result = await second("thread", thread(sent));
  assert.equal(result.decision.outcome, outcome);
  assert.equal(result.messages.length, 2);
  assert.equal(result.messages[1].delivery.read, true);
  for (const account of [player, dm]) {
    assert.deepEqual((await account("inbox", folder)).items, []);
    const expected = account === player ? won === 2 : won !== 2;
    const badge = await account("counts", counts);
    assert.equal(badge.alerts.eligible, expected);
    assert.equal(badge.unread, Number(expected));
  }
  await other("thread", thread(sent), 404);
  console.log(
    "PASS 05.11 simultaneous NPC sends, two devices answering versus DM withdrawal, one result",
  );
  const active = { ...base, commandId: "second", subject: "Follow-up" };
  const followup = await dm("send", active);
  await player("change", {
    messageId: followup.messageId,
    field: "archived",
    on: true,
    expectedVersion: 1,
  });
  assert.equal(
    (await second("inbox", folder)).items[0].messageId,
    followup.messageId,
  );
  const token = await app.login("player");
  const purse = { sessionToken: token, characterId: to.characterId };
  const { accountId, version } = await app.call("finance.open", {
    ...purse,
    collect: false,
  });
  await app.call("finance.post", {
    ...purse,
    accountId,
    version,
    kind: "income",
    amount: 10,
    coin: "sp",
    label: "Postage",
    commandId: "fund-post",
  });
  const masterToken = await app.login("dm");
  const npcId = base.from.npcId;
  await app.call("mail.contact", {
    sessionToken: masterToken,
    npcId,
    ...to,
    mode: "contact",
    expectedVersion: 0,
  });
  await app.call("mail.address", {
    sessionToken: masterToken,
    npcId,
    code: "B1",
    expectedVersion: 1,
  });
  const dispatch = {
    commandId: "road",
    from: { voice: "character", characterId: to.characterId },
    to: { npcId },
    subject: "Road",
    body: "Is the road clear?",
    postage: { method: "mounted", price: 5 },
  };
  const [a, b] = await Promise.all([
    player("send", dispatch),
    second("send", dispatch),
  ]);
  assert.deepEqual(a, b);
  assert(a.arrival > Date.now());
  await dm("thread", thread(a), 404);
  await player("schedule", schedule(a, "now"), 409);
  const snapshot = async (account) =>
    Promise.all([
      account("counts", counts),
      account("preferences"),
      account("inbox"),
      account("inbox", { folder: "archived" }),
      account("inbox", folder),
      account("inbox", { folder: "scheduled" }),
      account("thread", thread(sent)),
      account("thread", thread(followup)),
    ]);
  const before = await Promise.all([snapshot(player), snapshot(dm)]);
  await app.checkRestore(3, { outbox: 0, reopen: true });
  const restored = await login("player"),
    master = await login("dm"),
    outsider = await login("other");
  assert.deepEqual(
    await Promise.all([snapshot(restored), snapshot(master)]),
    before,
  );
  assert.deepEqual(await master("send", request), sent);
  assert.deepEqual(
    await (won === 2 ? master : restored)(
      "decide",
      answers(sent, choices[won]),
    ),
    race[won],
  );
  await restored("decide", answers(sent, won === 0 ? 1 : 0), 409);
  await restored("thread", thread(canceled), 404);
  await master("schedule", schedule(canceled, "now"), 409);
  await restored("thread", thread(queued), 404);
  await master("schedule", schedule(queued, "now"));
  await app.tick();
  assert.equal((await restored("thread", thread(queued))).messages.length, 1);
  await outsider("thread", thread(queued), 404);
  const position = before[0][0].alerts.cursor;
  const after = await restored("counts", { afterAlert: position });
  assert.deepEqual(after.alerts, {
    cursor: position + 1,
    eligible: true,
    banner: true,
  });
  assert.equal(after.unread, before[0][0].unread + 1);
  assert.equal(
    (await restored("counts", { afterAlert: after.alerts.cursor })).alerts
      .eligible,
    false,
  );
  console.log(
    "PASS 05.11 restored mail, archived decisions, schedule, preferences, unread flags, cursor and command retries on a fresh database",
  );

  const payer = await login("player");
  assert.deepEqual(await payer("send", dispatch), a);
  const wallet = await app.call("finance.snapshot", {
    ...purse,
    sessionToken: await app.login("player"),
  });
  assert.equal(wallet.balance.sp, 5);
  assert.equal(
    (await payer("inbox", { folder: "scheduled" })).items.find(
      (i) => i.messageId === a.messageId,
    ).schedule.dueMs,
    a.arrival,
  );
  console.log(
    "PASS 09.10 concurrent dispatch, available purse, queued mounted courier and recovery",
  );
  await app.call("mail.address", {
    sessionToken: await app.login("dm"),
    npcId,
    code: "I5",
    expectedVersion: 2,
  });
  const later = await master("send", { ...request, commandId: "owner-change" });
  await app.db
    .prepare(
      "UPDATE characters SET player_id='other' WHERE id='player-character'",
    )
    .run();
  await master("schedule", schedule(later, "now"));
  for (const account of [restored, outsider]) {
    for (const message of [sent, followup, queued, later]) {
      await account("thread", thread(message), 404);
      await account("change", { ...change, messageId: message.messageId }, 404);
    }
    const badge = await account("counts", counts);
    assert.equal(badge.unread, 0);
    assert.equal(badge.alerts.eligible, false);
    assert.equal((await account("inbox", folder)).items.length, 0);
  }
  assert.equal(
    (await master("thread", thread(later))).messages[0].schedule.deliveredCount,
    0,
  );
  console.log(
    "PASS 05.11 ownership change protects old letters and skips pending deliveries",
  );
} finally {
  await app.close();
}
