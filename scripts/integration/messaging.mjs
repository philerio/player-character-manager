import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { canonicalJSON } from "../../shared/records.mjs";
import { campaign } from "./campaign.mjs";
import { client } from "./client.mjs";
import { populate } from "./world.mjs";

const publicLetters = 1000,
  replies = 10000;
const app = await campaign();
const as =
  (token) =>
  (action, input = {}, expected = 200) =>
    app.call(
      "mail." + action,
      { ...input, sessionToken: token },
      false,
      expected,
    );

async function fill(player, dm) {
  const name = await app.db
    .prepare(
      "SELECT json_extract(data,'$.name') name FROM characters WHERE id='other-character'",
    )
    .first("name");
  const { contact } = await player("lookup", { name });
  const first = await player("send", {
    from: { voice: "character", characterId: "player-character" },
    to: contact,
    commandId: "road",
    subject: "The old road",
    body: "Private opening",
  });
  // Exercise the ordinary Worker audience, commit and fan-out for every announcement.
  const send = (i) =>
    dm("announce", {
      audience: { all: true },
      commandId: "public-" + i,
      subject: "Town news " + i,
      body: "Market day " + i,
    });
  for (let i = 0; i < publicLetters; i += 10) {
    await Promise.all(Array.from({ length: 10 }, (_, n) => send(i + n)));
    if ((i + 10) % 250 === 0) console.log("05.11 delivered", (i + 10) * 100);
  }
  const { messageId: replyTo, threadId } = first;
  const actual = await app.db
    .prepare("SELECT count(*) n FROM mail_deliveries")
    .first("n");
  assert.equal(actual, 1 + publicLetters * 100);
  console.log("PASS 05.11", actual - 1, "announcement deliveries");
  // Bulk fixture for a single long conversation. Use actual deliveries, immutable
  // receipts, preference triggers and a shared timestamp to stress keyset paging.
  const stamp = Date.now();
  const insert = app.db
    .prepare(`INSERT INTO mail_messages(thread_id,author_id,sender_name,body,sent_ms,reply_to,command_id,request_hash)
   SELECT a.thread_id,a.player_id,a.display_name,json_extract(j.value,'$[0]'),?,?,json_extract(j.value,'$[1]'),json_extract(j.value,'$[2]')
   FROM mail_active_members a CROSS JOIN json_each(?) j WHERE a.thread_id=? AND a.player_id='other'`);
  for (let start = 0; start < replies; start += 100) {
    const rows = Array.from({ length: 100 }, (_, offset) => {
      const i = start + offset,
        body = "Private dispatch " + i,
        commandId = "road-reply-" + i;
      const hash =
        createHash("sha256")
          .update(
            canonicalJSON({
              threadId,
              body,
              commandId,
              releaseMs: null,
              replyTo,
              author: "other",
              recipient: null,
              source: null,
              opening: null,
            }),
          )
          .digest("base64url") + "=";
      return [body, commandId, hash];
    });
    await insert.bind(stamp, replyTo, JSON.stringify(rows), threadId).run();
  }
  console.log("PASS 05.11", replies, "tied private replies");
  return first;
}
async function measure(label, run, limit) {
  const times = [];
  let result;
  for (let n = 0; n < 7; n++) {
    const begin = performance.now();
    result = await run();
    times.push(performance.now() - begin);
  }
  times.sort((a, b) => a - b);
  const bytes = Buffer.byteLength(JSON.stringify(result));
  console.log(
    "05.11",
    label,
    "median ms",
    times[3].toFixed(1),
    "max",
    times[6].toFixed(1),
    "bytes",
    bytes,
  );
  assert(times[3] < 250, label + " median exceeded 250 ms locally");
  assert(bytes <= limit, label + " grew beyond its payload budget");
  return result;
}
async function loads(player, other, dm, first) {
  const counts = await measure(
    "unread and alerts",
    () => player("counts", { afterAlert: publicLetters + replies }),
    220,
  );
  assert.equal(counts.unread, publicLetters + replies);
  assert.deepEqual(counts.alerts, {
    cursor: counts.unread,
    banner: false,
    eligible: false,
  });
  const caughtUp = await measure(
    "catch up after 11,000 deliveries",
    () => player("counts", { afterAlert: 0 }),
    220,
  );
  assert.deepEqual(caughtUp.alerts, {
    cursor: counts.unread,
    banner: true,
    eligible: true,
  });
  const latest = await measure("inbox", () => player("inbox"), 12000);
  assert.equal(latest.items.length, 20);
  assert(
    latest.items.every((x) => x.threadId === first.threadId && !("body" in x)),
  );
  const before = {
    time: latest.next.time,
    messageId: latest.items[0].messageId - replies + 20,
  };
  const deep = await measure(
    "deep inbox",
    () => player("inbox", { before }),
    12000,
  );
  assert.equal(
    deep.items.at(-1).messageId,
    latest.items[0].messageId - replies,
  );
  const sent = await measure(
    "sent",
    () => other("inbox", { folder: "sent" }),
    12000,
  );
  assert.deepEqual(
    latest.items.map((m) => m.messageId),
    sent.items.map((m) => m.messageId),
  );
  const pending = await measure(
    "decisions",
    () => player("inbox", { folder: "decisions" }),
    512,
  );
  assert.deepEqual(pending.items, []);
  const archived = await measure(
    "archive",
    () => player("inbox", { folder: "archived" }),
    512,
  );
  assert.deepEqual(archived.items, []);
  await measure(
    "scheduled",
    () => other("inbox", { folder: "scheduled" }),
    512,
  );
  const thread = await measure(
    "conversation",
    () => player("thread", { threadId: first.threadId }),
    14000,
  );
  assert.deepEqual(
    thread.messages.map((m) => m.body),
    Array.from(
      { length: 20 },
      (_, i) => "Private dispatch " + (replies - 1 - i),
    ),
  );
  await dm("thread", { threadId: first.threadId }, 404);
  // Neither the 100,000 announcement deliveries nor the 10,000 private
  // replies should appear in a DM's pending correspondence.
  const queue = () => dm("inbox", { folder: "replies" });
  assert.deepEqual((await queue()).items, []);
  const { threadId, messageId } = await player("send", {
    from: { voice: "character", characterId: "player-character" },
    to: { dm: true },
    commandId: "question-for-dm",
    subject: "Question for the DM",
    body: "Where is the ford?",
  });
  const pendingMail = await measure("DM replies", queue, 1024);
  assert.deepEqual(
    pendingMail.items.map((m) => m.messageId),
    [messageId],
  );
  await dm("dismiss", { threadId, messageId });
  assert.deepEqual((await queue()).items, []);
  return latest;
}
async function simultaneousRefresh(player, other, first) {
  const readers = [player, other];
  for (let start = 1; start <= 98; start += 5) {
    const group = Array.from(
      { length: Math.min(5, 99 - start) },
      (_, i) => "user-" + (start + i),
    );
    readers.push(
      ...(await Promise.all(group.map(async (id) => as(await app.login(id))))),
    );
  }
  assert.equal(readers.length, 100);
  const elapsed = [];
  const publicIds = (await readers[2]("inbox")).items.map((m) => m.messageId);
  assert.equal(publicIds.length, 20);
  for (let start = 0; start < readers.length; start += 20) {
    const group = readers.slice(start, start + 20);
    const begin = performance.now();
    const badges = await Promise.all(
      group.map((read) => read("counts", { afterAlert: 0 })),
    );
    elapsed.push(Math.round(performance.now() - begin));
    const pages = await Promise.all(group.map((read) => read("inbox")));
    for (const [i, badge] of badges.entries()) {
      const id = start + i;
      assert.equal(
        badge.unread,
        publicLetters + (id === 0 ? replies : id === 1 ? 1 : 0),
      );
      assert.deepEqual(
        badge.alerts,
        id === 0
          ? { cursor: publicLetters + replies, eligible: true, banner: true }
          : { cursor: 0, eligible: false, banner: false },
      );
      const rows = pages[i].items;
      assert.equal(rows.length, 20);
      if (id === 0) assert(rows.every((m) => m.threadId === first.threadId));
      else {
        assert(
          rows.every(
            (m) =>
              m.kind === "announcement" &&
              !("body" in m) &&
              !("destination" in m),
          ),
        );
        assert.deepEqual(
          rows.map((m) => m.messageId),
          publicIds,
        );
      }
    }
  }
  console.log(
    "PASS 05.11 all 100 badges and first pages match, 20 concurrent badge requests per group (ms)",
    elapsed,
  );
}

async function phoneCheck() {
  const phone = await client(app.origin, "player");
  try {
    await phone.send("Emulation.setDeviceMetricsOverride", {
      width: 320,
      height: 740,
      deviceScaleFactor: 1,
      mobile: true,
    });
    await phone.signIn();
    await phone.find(".inbox-trigger b", "99+");
    const start = app.responses.length;
    const samples = [];
    for (let n = 0; n < 3; n++) {
      const began = await phone.evaluate(() => performance.now());
      await phone.click(".inbox-trigger");
      const list = await phone.find(".mail-row", "The old road");
      await phone.click(".mail-row", "The old road");
      const opened = await phone.find(
        ".mail-body",
        "Private dispatch " + (replies - 1),
      );
      assert(
        await phone.evaluate(
          () =>
            document.querySelectorAll(".mail-row").length === 20 &&
            document.querySelectorAll(".mail-body").length === 20 &&
            [
              ...document.querySelectorAll(
                ".mail-dialog,.mail-heading,.mail-scroll,.mail-actions",
              ),
            ].every((el) => el.scrollWidth <= el.clientWidth + 1),
        ),
      );
      await phone.click(".mail-reader .mail-paging button", "Older");
      await phone.find(".mail-body", "Private dispatch " + (replies - 21));
      await phone.click(".mail-close");
      samples.push({ list: Math.round(list - began), thread: opened - list });
    }
    console.log("05.11 simulated phone ms", samples);
    for (const key of ["list", "thread"])
      assert(
        samples.map((s) => s[key]).sort((a, b) => a - b)[1] < 2000,
        "Slow phone " + key,
      );
    assert(
      !app.responses
        .slice(start)
        .some((x) =>
          ["mail.change", "mail.decide", "bootstrap"].includes(x.action),
        ),
    );
  } finally {
    await phone.close();
  }
}

async function verifyPages(player, other, first, latest) {
  const inboxIds = new Set();
  const last = latest.items[0].messageId;
  for (const offset of [0, 20, 40, replies - 20]) {
    const before = offset
      ? { time: latest.next.time, messageId: last - offset + 1 }
      : undefined;
    const [received, sent, thread] = await Promise.all([
      player("inbox", { before, forCharacter: "player-character" }),
      other("inbox", { before, folder: "sent" }),
      player("thread", {
        threadId: first.threadId,
        beforeId: before?.messageId,
      }),
    ]);
    const ids = Array.from({ length: 20 }, (_, i) => last - offset - i);
    for (const messages of [received.items, sent.items, thread.messages]) {
      assert.deepEqual(
        messages.map((m) => m.messageId),
        ids,
      );
    }
    assert.equal(
      received.next?.messageId,
      offset === replies - 20 ? undefined : ids.at(-1),
    );
    for (const id of ids) {
      assert(!inboxIds.has(id));
      inboxIds.add(id);
    }
  }
  const opening = await player("thread", {
    threadId: first.threadId,
    beforeId: last - replies + 1,
  });
  assert.deepEqual(
    opening.messages.map((m) => m.body),
    ["Private opening"],
  );
  const retry = await other("reply", {
    commandId: "road-reply-0",
    threadId: first.threadId,
    replyTo: first.messageId,
    body: "Private dispatch 0",
  });
  assert.equal(retry.messageId, last - replies + 1);
  console.log(
    "PASS 05.11 stable tied pages, deep character filter, original opening and exact reply retry",
  );
}
try {
  await populate(app.db);
  const [player, other, dm] = await Promise.all(
    ["player", "other", "dm"].map(async (role) => as(await app.login(role))),
  );
  await player("preferences.save", {
    expectedVersion: 0,
    banners: true,
    topics: ["letters", "decisions"],
  });
  const first = await fill(player, dm);
  const latest = await loads(player, other, dm, first);
  await verifyPages(player, other, first, latest);
  await phoneCheck();
  await simultaneousRefresh(player, other, first);
  assert.equal((await player("counts")).unread, publicLetters + replies);
  await app.restart();
  assert.deepEqual(await player("inbox"), latest);
  console.log(
    "PASS 05.11 identical page after restart and explicit read state",
  );
} finally {
  await app.close();
}
