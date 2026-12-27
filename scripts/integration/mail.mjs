import assert from "node:assert/strict";

export async function checkMail(app) {
  const dm = await app.login("dm"),
    player = await app.login("player"),
    other = await app.login("other");
  const call = (sessionToken, action, params = {}, expected = 200) =>
    app.call("mail." + action, { sessionToken, ...params }, false, expected);
  const dmBefore = await call(dm, "counts");
  const before = await call(player, "counts");
  const request = {
    commandId: "announcement",
    body: "The council meets at dusk.",
    subject: "Council",
    audience: { all: true },
  };
  const sent = await call(dm, "announce", request);
  const { messageId } = sent;
  const copies = () =>
    app.db
      .prepare("SELECT count(*) n FROM mail_inbox WHERE message_id=?")
      .bind(messageId)
      .first("n");
  assert.equal(await copies(), 100);
  assert.deepEqual(await call(dm, "counts"), dmBefore);
  const first = (await call(player, "inbox")).items[0];
  assert.equal(first.messageId, messageId);
  assert(!("body" in first));
  const updates = await Promise.all(
    ["read", "archived"].map((field) =>
      call(
        player,
        "change",
        { messageId, field, on: true, expectedVersion: first.delivery.version },
        [200, 409],
      ),
    ),
  );
  assert.equal(updates.filter((r) => r.ok).length, 1);
  const prior = await call(player, "counts");
  assert.equal(prior.unread, before.unread);
  assert.equal(prior.version, before.version + 2);
  const name = await app.db
    .prepare(
      "SELECT json_extract(data,'$.name') name FROM characters WHERE id='other-character'",
    )
    .first("name");
  const { contact } = await call(player, "lookup", { name });
  assert.deepEqual(Object.keys(contact).sort(), ["confirmation", "name"]);
  const letter = {
    commandId: "letter",
    subject: "Bridge",
    body: "Meet after the council.",
    from: { voice: "character", characterId: "player-character" },
    to: contact,
  };
  const direct = await call(player, "send", letter);
  await call(dm, "thread", { threadId: direct.threadId }, 404);
  const reply = {
    commandId: "reply",
    threadId: direct.threadId,
    replyTo: direct.messageId,
    body: "Agreed.",
  };
  const answer = await call(other, "reply", reply);
  const after = await call(player, "counts");
  assert.equal(after.unread, before.unread + 1);
  await app.restart();
  assert.deepEqual(await call(dm, "announce", request), sent);
  assert.equal(await copies(), 100);
  assert.deepEqual(await call(player, "send", letter), direct);
  assert.deepEqual(await call(other, "reply", reply), answer);
  assert.deepEqual(await call(player, "counts"), after);
  const thread = await call(player, "thread", { threadId: direct.threadId });
  assert.deepEqual(
    thread.messages.map((m) => m.body),
    [reply.body, letter.body],
  );
  assert.equal(
    await app.db
      .prepare(
        "SELECT count(*) n FROM mail_inbox WHERE message_id=? AND archived_ms IS NULL AND read_ms IS NULL",
      )
      .bind(messageId)
      .first("n"),
    99,
  );
  console.log(
    "PASS 05.3 private letters, DM exclusion, 100 announcement recipients, simultaneous edits and exact retries after restart",
  );
}
