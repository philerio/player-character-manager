import { localCorrespondent } from "./local-correspondent.mjs";
import assert from "node:assert/strict";
import { campaign } from "./campaign.mjs";
import { personalBot } from "./personal-bot.mjs";

const { issue, verifyBotCaller } = personalBot();
const app = await campaign("dist", { testBot: true, verifyBotCaller });
try {
  const dm = await app.login("dm"),
    player = await app.login("player");
  const call = (action, data = {}, expected = 200, sessionToken = dm) =>
    app.call(action, { sessionToken, ...data }, false, expected);
  const delegate = (enabled, expectedRevision) =>
    call("chronicle.delegate", {
      enabled,
      expectedRevision,
      commandId: crypto.randomUUID(),
    });
  const read = (id) => call("drafts.read", { id });
  const list = async () => (await call("drafts.list")).items;
  const review = (r, status = 200) =>
    call("drafts.preview", { id: r.id, expectedRevision: r.revision }, status);
  const change = (r, operation, extra = {}) => ({
    id: r.id,
    expectedRevision: r.revision,
    operation,
    commandId: crypto.randomUUID(),
    ...extra,
  });
  const approve = async (r) => {
    const { reviewKey } = await review(r);
    const request = change(r, "approve", { reviewKey });
    const saved = await call("drafts.change", request);
    assert.equal(saved.state, "approved");
    assert.deepEqual(await call("drafts.change", request), saved);
    await call(
      "drafts.change",
      { ...request, commandId: crypto.randomUUID() },
      409,
    );
  };
  const create = (draft, grantRevision = 1) => ({
    grantRevision,
    commandId: crypto.randomUUID(),
    draft,
  });
  const direct = (
    args,
    expected = 200,
    proof = issue(args, {}, "prepareDraft"),
  ) => app.bot(args, expected, { direct: "drafts", proof });
  const propose = (draft, grantRevision) =>
    direct(create(draft, grantRevision));
  const pc = { characterId: "player-character", playerId: "player" };
  const letter = {
    kind: "letter",
    ...pc,
    subject: "Bridge patrol",
    from: { voice: "dm" },
    body: "Check the bridge.",
  };
  const count = async (table) =>
    app.db.prepare("SELECT count(*) n FROM " + table).first("n");
  const letters = () => count("mail_messages");
  await delegate(true, 0);
  const first = create(letter);
  await direct(first, 403, issue(first));
  await direct(first, 403, issue(first, { personal: false }, "prepareDraft"));
  await direct(
    first,
    403,
    issue(
      { ...first, draft: { ...letter, body: "changed" } },
      {},
      "prepareDraft",
    ),
  );
  for (const wrong of [
    { publish: true },
    { notes: "Private source" },
    { releaseMs: 1234 },
    { action: "mail.send" },
    { from: { voice: "account" } },
  ])
    await direct(create({ ...letter, ...wrong }), 400);
  assert.equal((await list()).length, 0);
  const proof = issue(first, {}, "prepareDraft");
  const rpc = await app.bot(
    {
      id: 1,
      method: "tools/call",
      params: { name: "prepareDraft", arguments: first },
    },
    200,
    { proof },
  );
  const proposed = rpc.result.structuredContent;
  assert.equal(proposed.state, "pending");
  assert(!JSON.stringify(proposed).includes(letter.body));
  await direct(first, 403, proof);
  assert.deepEqual(await direct(first), proposed);
  await direct({ ...first, draft: { ...letter, body: "Replaced" } }, 409);
  assert.equal((await list()).length, 1);
  assert.equal(await letters(), 0);
  assert.equal(
    (await call("decisions.list", { filter: "all" })).counts.drafts,
    1,
  );
  await call("drafts.list", {}, 403, player);
  await app.db
    .prepare(
      `INSERT INTO players(id,email,role,active,password_salt,password_hash,data)
 SELECT 'referee','referee@example.test','dm',1,password_salt,password_hash,data FROM players WHERE id='dm'`,
    )
    .run();
  const referee = await app.login("referee");
  assert.equal((await call("drafts.list", {}, 200, referee)).items.length, 0);
  await call("drafts.read", { id: proposed.id }, 409, referee);
  await call("drafts.change", change(proposed, "discard"), 409, referee);
  await delegate(false, 1);
  await direct(create(letter), 403);
  await app.restart();
  const original = await read(proposed.id);
  const { reviewKey } = await review(original);
  await call(
    "drafts.change",
    change(original, "edit", { draft: { ...letter, characterId: "second" } }),
    400,
  );
  const updated = await call(
    "drafts.change",
    change(original, "edit", {
      draft: { ...letter, body: "Check the east bridge." },
    }),
  );
  await call("drafts.change", change(original, "approve", { reviewKey }), 409);
  await call("drafts.change", change(updated, "approve", { reviewKey }), 409);
  assert.equal(await letters(), 0);
  await approve(updated);
  assert.equal(await letters(), 1);
  assert.equal(
    await app.db.prepare("SELECT body FROM mail_messages").first("body"),
    "Check the east bridge.",
  );
  await delegate(true, 2);
  const npc = (await call("mail.sync")).npcs[0];
  await localCorrespondent(app, dm, { npcId: npc.npcId, free: true });
  const npcDraft = await propose(
    { ...letter, from: { voice: "npc", npcId: npc.npcId } },
    3,
  );
  await approve(npcDraft);
  const inbox = (await call("mail.inbox", {}, 200, player)).items;
  const entry = inbox.find((r) => r.sender.name === npc.name);
  assert(entry);
  const answer = () =>
    call(
      "mail.reply",
      {
        commandId: crypto.randomUUID(),
        threadId: entry.threadId,
        replyTo: entry.messageId,
        body: "A player response",
        postage: { method: "foot", price: 0 },
      },
      200,
      player,
    );
  const reply = async () => ({
    kind: "reply",
    threadId: entry.threadId,
    replyTo: (await answer()).messageId,
    body: "A reviewed answer.",
  });
  const outdated = await propose(await reply(), 3);
  const preview = await review(outdated);
  const current = await propose(await reply(), 3);
  await call(
    "drafts.change",
    change(outdated, "approve", { reviewKey: preview.reviewKey }),
    409,
  );
  await call("drafts.change", change(outdated, "discard"));
  await approve(current);
  assert.equal(
    await app.db
      .prepare("SELECT sender_name FROM mail_messages ORDER BY id DESC LIMIT 1")
      .first("sender_name"),
    npc.name,
  );
  const news = {
    kind: "announcement",
    audience: { all: true },
    subject: "The fair",
    body: "Market tomorrow.",
  };
  const broad = await propose(news, 3);
  const all = await review(broad);
  assert.match(all.messages[0].to, /Test other/);
  await app.db.prepare("UPDATE players SET active=0 WHERE id='other'").run();
  await call(
    "drafts.change",
    change(broad, "approve", { reviewKey: all.reviewKey }),
    409,
  );
  await call("drafts.change", change(broad, "discard"));
  await app.db.prepare("UPDATE players SET active=1 WHERE id='other'").run();
  await approve(
    await propose({ ...news, audience: { playerIds: ["player"] } }, 3),
  );
  const { results: members } = await app.db
    .prepare(
      "SELECT player_id FROM mail_members WHERE thread_id=(SELECT id FROM mail_threads WHERE kind='announcement') ORDER BY player_id",
    )
    .all();
  assert.deepEqual(
    members.map((x) => x.player_id),
    ["dm", "player"],
  );
  const event = {
    kind: "ruling",
    title: "The toll",
    recipients: [{ ...pc, outcome: "Safe crossing.", fee: null }],
  };
  const ruling = await propose(event, 3);
  assert.equal(await count("ruling_events"), 0);
  await review(ruling);
  assert.equal(await count("ruling_events"), 0);
  await approve(ruling);
  assert.equal(await count("ruling_events"), 1);
  assert.equal(await count("campaign_entries"), 1);
  assert.equal((await list()).length, 0);
  console.log(
    "PASS private proposals, verified tickets, duplicate sends, DM editing after revocation and restart, letters, NPC replies, announcement scope and rulings",
  );
  if (process.argv.includes("--browser")) {
    await propose(
      { ...letter, from: { voice: "mask", name: "River warden" } },
      3,
    );
    await propose({ ...event, title: "Ferry report" }, 3);
    await propose({ ...news, subject: "Cancel this announcement" }, 3);
    const { reviewInBrowser } = await import("./bot-draft-browser.mjs");
    await reviewInBrowser(app);
    assert.equal((await list()).length, 0);
  }
  if (process.argv.includes("--restore")) {
    const saved = await propose(news, 3);
    await app.checkRestore(3, {
      outbox: await count("notification_outbox"),
      reopen: true,
    });
    assert.equal((await read(saved.id)).draft.subject, news.subject);
  }
} finally {
  await app.close();
}
