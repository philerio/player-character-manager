import {
  freshPlayer,
  freshDm,
  finishSheet,
  rosterNavigation,
} from "./roster.mjs";
import { characterSheets } from "./sheets.mjs";
import { registration } from "./registration.mjs";
import { campaign } from "./campaign.mjs";
import { commandCenter } from "./command-center.mjs";
import { equipCampaign, completePreview, sheetSaves } from "./complete.mjs";
import { populate } from "./world.mjs";
import { checkMail } from "./mail.mjs";
import { playerInbox } from "./inbox.mjs";
import { correspondence } from "./correspondence.mjs";
import { client } from "./client.mjs";
import { gameplay } from "./gameplay.mjs";
import { finances, groupSaves, jobs } from "./server.mjs";
import { localCorrespondent } from "./local-correspondent.mjs";
import assert from "node:assert/strict";
async function repeat(person, label) {
  const results = [];
  for (let i = 0; i < 3; i++) results.push(await person.sample(label));
  const median = (key) => results.map((r) => r[key]).sort((a, b) => a - b)[1];
  console.log(
    "Medians",
    label,
    Object.fromEntries(
      Object.keys(results[0])
        .filter((key) => key !== "label")
        .map((key) => [key, median(key)]),
    ),
  );
  assert(median("status") <= 100, label + " save status exceeded 100ms");
}
const app = await campaign();
const browsers = [];
try {
  const player = await client(app.origin, "player");
  browsers.push(player);
  await freshPlayer(app, player);
  await player.sample("Small player");
  await player.leave();
  await populate(app.db);
  await equipCampaign(app);
  await repeat(player, "Large campaign");
  await player.leave();
  const dm = await client(app.origin, "dm");
  browsers.push(dm);
  await commandCenter(app, dm);
  await freshDm(app, dm);
  await repeat(dm, "Large DM");
  await completePreview(app, dm);
  await dm.leave();
  await populate(app.db, true);
  await repeat(player, "Busy character");
  await rosterNavigation(app, player);
  await gameplay(app, player, dm);
  await player.leave();
  await finances(app);
  await jobs(app);
  await characterSheets(app, player, dm);
  await finishSheet(app, player);
  await registration(app, player, dm);
  const owners = await groupSaves(app);
  await sheetSaves(app, owners);
  await checkMail(app);
  await playerInbox(app, player);
  await correspondence(app, player, dm);
  const referee = await app.login("dm"),
    reader = await app.login("player");
  const { npcs } = await app.call("mail.sync", { sessionToken: referee });
  const to = { playerId: "player", characterId: "player-character" };
  const npcId = npcs[0].npcId;
  await localCorrespondent(app, referee, { npcId });
  await app.call("mail.contact", {
    sessionToken: referee,
    ...to,
    npcId,
    mode: "contact",
    expectedVersion: 0,
  });
  const { messageId, threadId } = await app.call("mail.send", {
    sessionToken: referee,
    commandId: "crossing",
    from: { voice: "npc", npcId },
    to,
    subject: "The crossing",
    body: "Choose a route.",
    choices: ["Ford", "Bridge"],
  });
  await app.call("mail.decide", {
    sessionToken: reader,
    commandId: "crossing-response",
    messageId,
    threadId,
    choice: 1,
  });
  await app.call("mail.send", {
    sessionToken: referee,
    commandId: "masked",
    to,
    from: { voice: "mask", name: "A stranger", title: "Ferryman" },
    subject: "Fog",
    body: "Watch the water.",
  });
  // Establish both a long-lived queue entry and a letter due during restart.
  const dispatch = {
    sessionToken: referee,
    from: await localCorrespondent(app, referee),
    to,
    subject: "On the road",
    body: "The east gate is open.",
  };
  const pending = await app.call("mail.send", {
    ...dispatch,
    commandId: "next-week",
    releaseMs: Date.now() + 86400000,
  });
  await app.call("mail.schedule", {
    sessionToken: referee,
    messageId: pending.messageId,
    operation: "reschedule",
    expectedVersion: 1,
    releaseMs: Date.now() + 172800000,
  });
  const canceled = await app.call("mail.send", {
    ...dispatch,
    commandId: "withdrawn",
    releaseMs: Date.now() + 60000,
  });
  await app.call("mail.schedule", {
    sessionToken: referee,
    messageId: canceled.messageId,
    operation: "cancel",
    expectedVersion: 1,
  });
  const prefs = await app.call("mail.preferences.save", {
    sessionToken: reader,
    banners: true,
    topics: ["letters"],
    expectedVersion: 0,
  });
  const due = { ...dispatch, commandId: "timed", releaseMs: Date.now() + 2200 };
  const held = await app.call("mail.send", due);
  const open = (letter, status) =>
    app.call(
      "mail.thread",
      { threadId: letter.threadId, sessionToken: reader },
      false,
      status,
    );
  await open(held, 404);
  await app.restart();
  await open(pending, 404);
  await new Promise((resolve) =>
    setTimeout(resolve, Math.max(0, due.releaseMs - Date.now() + 100)),
  );
  await Promise.all([
    app.tick(),
    app.call("mail.counts", { sessionToken: reader }),
  ]);
  assert.deepEqual(await app.call("mail.send", due), held);
  const saved = await app.call("mail.preferences", { sessionToken: reader });
  assert.equal(saved.version, prefs.version);
  assert.deepEqual(saved.topics, ["letters"]);
  const refreshed = await app.call("mail.counts", {
    sessionToken: reader,
    afterAlert: prefs.cursor,
  });
  assert.deepEqual(refreshed.alerts, {
    cursor: prefs.cursor + 1,
    eligible: true,
    banner: true,
  });
  console.log(
    "PASS 05.10 preference and delivery cursor across restart and concurrent refresh",
  );
  const arrived = await open(held, 200);
  assert.equal(arrived.messages.length, 1);
  assert.equal(arrived.messages[0].delivery.read, false);
  assert.equal(arrived.messages[0].delivery.version, 1);
  assert(arrived.messages[0].delivery.deliveredMs >= due.releaseMs);
  await open(canceled, 404);
  await open(pending, 404);
  const announcement = await app.call("mail.announce", {
    sessionToken: referee,
    commandId: "scheduled-all",
    subject: "Summons",
    body: "At dusk.",
    audience: { all: true },
    releaseMs: Date.now() + 60000,
  });
  const race = await Promise.all(
    ["now", "cancel"].map((operation) =>
      app.call(
        "mail.schedule",
        {
          sessionToken: referee,
          messageId: announcement.messageId,
          expectedVersion: 1,
          operation,
        },
        false,
        [200, 409],
      ),
    ),
  );
  assert.equal(race.filter((r) => r.ok).length, 1);
  assert.equal(
    await app.db
      .prepare("SELECT count(*) n FROM mail_inbox WHERE message_id=?")
      .bind(announcement.messageId)
      .first("n"),
    race[0].ok ? 100 : 0,
  );
  console.log(
    "PASS 05.9 restart, simultaneous release and refresh, retries and 100-recipient send/cancel race",
  );
  await app.checkRestore(502);
} catch (e) {
  console.error(app.responses.slice(-10));
  throw e;
} finally {
  try {
    await Promise.all(browsers.map((p) => p.close()));
  } finally {
    await app.close();
  }
}
