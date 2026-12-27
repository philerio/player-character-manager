// Disposable campaign only. Exercise the actual DM Home entry points, including
// the DM's ability to answer as an NPC without running the player's character.
import { localCorrespondent } from "./local-correspondent.mjs";
import assert from "node:assert/strict";
import { campaign } from "./campaign.mjs";
import { client } from "./client.mjs";
import { field, fits } from "./correspondence.mjs";

const app = await campaign(process.argv[2]);
const dm = await client(app.origin, "dm");
const count = (n) =>
  dm.find(".decision-history button", "Needs a reply · " + n);
const openReplies = () => dm.click(".decision-history button", "Needs a reply");
const tool = (label) =>
  dm.click('.dm-tools [aria-label="Correspondence"] button', label);
const close = () => dm.click(".mail-close");
const refresh = () =>
  dm.evaluate(() => window.dispatchEvent(new Event("pcm-account-refresh")));
const size = async (width) =>
  dm.send("Emulation.setDeviceMetricsOverride", {
    width,
    height: 800,
    deviceScaleFactor: 1,
    mobile: width < 760,
  });
try {
  const player = await app.login("player");
  await localCorrespondent(app, await app.login("dm"), {
    name: "Elin",
    characterId: "second",
    free: true,
  });
  const from = { voice: "character", characterId: "second" };
  await app.call("mail.send", {
    sessionToken: player,
    from,
    to: { dm: true },
    commandId: "to-dm",
    subject: "For the DM",
    body: "A question about travel.",
  });
  await size(1280);
  await dm.signIn();
  await count(1);
  await dm.nav("Administration");
  await tool("NPC contacts");
  await dm.find(".npc-directory");
  await close();
  await tool("Scheduled mail");
  await dm.find(".mail-empty", "No scheduled deliveries");
  await close();
  await tool("Write letter");
  await dm.find(".letter-composer [name=to]");
  await close();

  await dm.evaluate(() => {
    const el = document.querySelector(".dm-directory input");
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    ).set.call(el, "Zelda");
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await dm.click(".dm-directory .dm-link", "Zelda");
  for (const width of [1280, 768, 390, 320]) {
    await size(width);
    assert(
      await dm.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
      "DM Home overflow " + width,
    );
  }
  await dm.click(".dm-highlight button", "Write letter");
  await dm.find(".letter-composer [name=to]");
  assert.equal(
    await dm.evaluate(
      () => document.querySelector(".letter-composer [name=to]").value,
    ),
    "second",
  );
  await field(dm, "sendAs", "Elin");
  await dm.click(".letter-suggestions button", "Elin");
  await dm.find(".letter-postage", "Arrives immediately");
  await field(dm, "subject", "The ferry");
  await field(dm, "body", "The boat is ready.");
  await fits(dm);
  await dm.click(".letter-composer footer button", "Send letter");
  await dm.find(".mail-notice", "Letter sent");
  await close();
  const note = (
    await app.call("mail.inbox", { sessionToken: player })
  ).items.find((m) => m.subject === "The ferry");
  assert.equal(note.identity.characterId, "second");
  assert.equal(note.sender.name, "Elin");
  const send = (commandId) =>
    app.call("mail.reply", {
      postage: { method: "foot", price: 0 },
      sessionToken: player,
      threadId: note.threadId,
      replyTo: note.messageId,
      commandId,
      body: "Which bank?",
    });
  await send("first");
  await refresh();
  await dm.nav("DM Home");
  await count(2);
  await openReplies();
  await dm.find(".mail-row", "For the DM");
  await dm.find(".mail-row", "Elin");
  await dm.click(".mail-row", "The ferry");
  await dm.find(".mail-actions button", "No reply needed");
  await fits(dm);
  await dm.click(".mail-actions button", "No reply needed");
  await dm.find(".mail-notice", "Cleared");
  await count(1);
  await close();
  const token = await app.login("dm");
  const readThread = async (sessionToken) =>
    (await app.call("mail.thread", { sessionToken, threadId: note.threadId }))
      .messages;
  assert.equal((await readThread(token))[0].delivery.read, false);
  await send("second");
  await refresh();
  await count(2);
  await openReplies();
  await dm.click(".mail-row", "The ferry");
  await dm.click(".mail-picked .mail-reply", "Reply");
  await dm.find(".letter-reply", "Elin");
  await field(dm, "body", "South bank.");
  await dm.click(".letter-composer footer button", "Send reply");
  await dm.find(".mail-notice", "Reply sent");
  await count(1);
  assert.equal((await readThread(player))[0].sender.name, "Elin");
  await close();
  await openReplies();
  await dm.click(".mail-row", "For the DM");
  await dm.click(".mail-actions button", "No reply needed");
  await dm.find(".mail-empty", "No letters need a reply");
  await count(0);
  await close();
  await dm.find(".dm-highlight", "Zelda");
  await dm.find(".character-identity", "Dungeon Master");
  await dm.nav("Administration");
  await tool("Announcement");
  await dm.click('.letter-checks input[value="player"]');
  await field(dm, "subject", "Notice");
  await field(dm, "body", "Meet at the ferry.");
  await dm.click(".letter-composer footer button", "Review announcement");
  await dm.find(".letter-review", "Send to 1 player?");
  await fits(dm);
  await dm.click(".letter-composer footer button", "Send announcement");
  await dm.find(".mail-notice", "Announcement sent");
  await close();
  const inbox = async (sessionToken) =>
    (await app.call("mail.inbox", { sessionToken })).items;
  assert((await inbox(player)).some((m) => m.subject === "Notice"));
  assert(
    !(await inbox(await app.login("other"))).some(
      (m) => m.subject === "Notice",
    ),
  );
  await app.checkRestore(3, { outbox: 0, reopen: true });
  const restored = await app.login("dm");
  assert.deepEqual(
    (
      await app.call("mail.inbox", {
        sessionToken: restored,
        folder: "replies",
      })
    ).items,
    [],
  );
  assert.equal(
    (await inbox(restored)).filter((m) => !m.delivery.read).length,
    3,
  );
  console.log(
    "PASS 06.7 DM Home shortcuts, addressed NPC mail, dismissal, new reply, scoped announcement, mobile layout and restored queue",
  );
} catch (e) {
  console.error(
    app.responses.slice(-6),
    await dm
      .evaluate(
        () =>
          document.querySelector(".mail-dialog")?.innerText ??
          document.body.innerText.slice(0, 1200),
      )
      .catch(() => null),
  );
  throw e;
} finally {
  await dm.close();
  await app.close();
}
