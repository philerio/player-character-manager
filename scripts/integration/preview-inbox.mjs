// Local, disposable browser preview. Use the built client and an isolated
// synthetic Worker. The normal development service and its database stay idle.
import assert from "node:assert/strict";
import { mkdtempDisposableSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "vite";
import { campaign } from "./campaign.mjs";

// The server holds its assets in memory. Keep the synthetic sign-in buttons
// in a separate preview build and leave the normal dist directory alone.
async function preview() {
  const directory = mkdtempDisposableSync(join(tmpdir(), "pcm-inbox-"));
  try {
    await build({
      mode: "inbox-preview",
      logLevel: "error",
      build: { outDir: directory.path, emptyOutDir: false },
    });
    return await campaign(directory.path);
  } finally {
    directory.remove();
  }
}
const app = await preview();
try {
  const dm = await app.login("dm");
  const player = await app.login("player");
  const write = (characterId, subject, body) =>
    app.call("mail.send", {
      sessionToken: dm,
      commandId: crypto.randomUUID(),
      subject,
      body,
      from: { voice: "dm" },
      to: { playerId: "player", characterId },
    });
  const change = (messageId, field) =>
    app.call("mail.change", {
      sessionToken: player,
      messageId,
      expectedVersion: 1,
      field,
      on: true,
    });
  const old = await write(
    "second",
    "A receipt from the stable",
    "Two mules, one saddle and a chest have been returned to the west stable.",
  );
  await change(old.messageId, "archived");
  const letter = await write(
    "player-character",
    "The miller’s key",
    "The key is yours until the full moon. Can you bring it back to the mill by then?",
  );
  await change(letter.messageId, "read");
  const answer = await app.call("mail.reply", {
    sessionToken: player,
    commandId: crypto.randomUUID(),
    threadId: letter.threadId,
    replyTo: letter.messageId,
    body: "We will be back before the gates close tomorrow.",
  });
  await app.call("mail.reply", {
    sessionToken: dm,
    commandId: crypto.randomUUID(),
    threadId: letter.threadId,
    replyTo: answer.messageId,
    body: "Good. Leave it with the night watch if the mill is dark.",
  });
  await app.call("mail.announce", {
    sessionToken: dm,
    commandId: crypto.randomUUID(),
    audience: { all: true },
    subject: "Next session at the Keep",
    body: "We’ll begin at the north gate. Please bring your marching order and a list of the supplies you’ve packed.",
  });
  await write(
    "second",
    "The crossing at Greywater",
    "The eastern road is flooded. I can get you and your companions across at dawn, but you’ll need to leave the wagon at the mill.\n\nLook for a blue lantern on the south bank.\n\n— The ferryman",
  );
  // Exercise the same commands a student, trainer and DM use. Keep all
  // sample gameplay in this disposable campaign, including the unpaid bill.
  const other = await app.login("other");
  const characterId = "player-character";
  const purse = (sessionToken, characterId) =>
    app.call("finance.open", { sessionToken, characterId, collect: true });
  for (const id of [characterId, "second"]) {
    const { accountId, version } = await purse(player, id);
    await app.call("finance.post", {
      sessionToken: player,
      characterId: id,
      accountId,
      version,
      kind: "income",
      amount: 30,
      coin: "gp",
      label: "Practice funds",
      commandId: crypto.randomUUID(),
    });
  }
  const trainer = await purse(other, "other-character");
  const zelda = await app.call("finance.snapshot", {
    sessionToken: player,
    characterId: "second",
  });
  const advance = async (sessionToken, change) => {
    const { revision, sheetRevision } = await app.call("progress.read", {
      sessionToken: player,
      characterId,
    });
    return app.call("progress.change", {
      sessionToken,
      characterId,
      change,
      sheetRevision,
      expectedRevision: revision,
      commandId: crypto.randomUUID(),
    });
  };
  await advance(player, { kind: "start", slot: 1, amount: 1999 });
  await advance(player, { kind: "award", amount: 2 });
  const course = await advance(player, { kind: "request", slot: 1 });
  await advance(dm, {
    kind: "approve",
    id: course.state.requests[0].id,
    day: new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10),
    fee: 10,
    payee: trainer.accountId,
  });
  await app.call("finance.obligation", {
    sessionToken: other,
    characterId: "other-character",
    accountId: trainer.accountId,
    version: trainer.version,
    commandId: crypto.randomUUID(),
    kind: "request",
    description: "Stabling at the Keep",
    debtorId: zelda.accountId,
    debtorName: "Zelda",
    coins: { pp: 0, gp: 3, sp: 0, cp: 0 },
  });
  assert.equal(
    (await app.call("mail.counts", { sessionToken: player })).unread,
    6,
  );
  for (const sessionToken of [player, dm, other])
    await app.call("auth.logout", { sessionToken });
  if (process.argv.includes("--check")) {
    const { interactiveNotices } = await import("./interactive-notices.mjs");
    await interactiveNotices(app);
    const { npcLetters } = await import("./npc-letters.mjs");
    await npcLetters(app);
  } else {
    console.log("Disposable inbox preview", app.origin);
    console.log(
      "Choose Quick Login as Player or Quick Login as DM. Press Ctrl+C to discard this preview.",
    );
    await new Promise((resolve) => {
      process.once("SIGINT", resolve);
      process.once("SIGTERM", resolve);
    });
  }
} finally {
  await app.close();
}
