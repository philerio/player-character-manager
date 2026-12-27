import { localCorrespondent } from "./local-correspondent.mjs";
import assert from "node:assert/strict";
import { client } from "./client.mjs";
import { field, fits } from "./correspondence.mjs";

export async function npcLetters(app) {
  const player = await client(app.origin, "player"),
    dm = await client(app.origin, "dm");
  async function signIn(page, role, width) {
    await page.send("Emulation.setDeviceMetricsOverride", {
      width,
      height: 740,
      deviceScaleFactor: 1,
      mobile: true,
    });
    await page.send("Page.navigate", { url: app.origin + "/" });
    await page.click(".local-login button", "Quick Login as " + role);
    if (role === "DM") await page.find(".dm-home h1", "DM Home");
    else await page.find(".pc-roster .roster-heading", "Choose a character");
    await page.click(".inbox-trigger");
  }
  try {
    await signIn(dm, "DM", 360);
    await dm.click(".mail-writing button", "NPCs");
    await dm.click(".npc-directory button", "Sync sample NPCs");
    await dm.find(".npc-directory", "Directory updated");
    await dm.click(".npc-postage summary", "Courier prices");
    await field(dm, "foot", "2");
    await fits(dm);
    await dm.click(".npc-postage button", "Save prices");
    await dm.find(".npc-directory", "Courier prices updated");
    await field(dm, "npcSearch", "Mira");
    const id = await dm.evaluate(
      () =>
        document.querySelector(".npc-directory .letter-suggestions button")
          ?.value,
    );
    assert(id);
    const master = await app.login("dm");
    await localCorrespondent(app, master, {
      name: "Orla",
      title: "Gatekeeper",
    });
    await dm.click(".npc-directory .letter-suggestions button", "Mira Quill");
    await field(dm, "code", "I5");
    await dm.click(".npc-directory button", "Save location");
    await dm.find(".npc-directory", "Courier location updated");
    await field(dm, "pc", "player-character");
    await field(dm, "mode", "contact");
    await dm.find(".npc-directory", "Contact permission saved");
    await fits(dm);
    await dm.click(".npc-directory button", "Write as NPC");
    await field(dm, "to", "player-character");
    await field(dm, "subject", "The hidden road");
    await field(dm, "body", "Which path shall we take?");
    await dm.click(".decision-options button", "Request a decision");
    await field(dm, "choice0", "Cross the river");
    await field(dm, "choice1", "Take the ridge");
    await fits(dm);
    await dm.click(".letter-composer footer button", "Send letter");
    await dm.find(".mail-decision", "Awaiting player decision");
    await signIn(player, "Player", 320);
    await player.click(".mail-row", "The hidden road");
    await player.find(".mail-byline", "Mira Quill");
    await player.click(".mail-decision button", "Take the ridge");
    await fits(player);
    await player.click(".mail-decision button", "Confirm decision");
    await player.find(".mail-decision", "Decision recorded");
    await player.find(".mail-actions button", "Mark read");
    await player.click(".mail-back");
    await player.click(".mail-writing button", "Write letter");
    await field(player, "from", "pc:player-character");
    await field(player, "to", "npc");
    await player.find('[name="npc"] option', "Mira Quill");
    await field(player, "npc", id);
    await player.find(".letter-postage", "Sending spends 2 sp");
    await field(player, "subject", "About the ridge");
    await field(player, "body", "Should I bring rope?");
    await fits(player);
    await player.click(".letter-composer footer button", "Send letter");
    await player.find(".mail-notice", "Letter sent");
    assert.equal(
      await app.db
        .prepare(
          "SELECT price FROM mail_postage WHERE transaction_id IS NOT NULL",
        )
        .first("price"),
      2,
    );
    await dm.click(".mail-back");
    await dm.click(".mail-close");
    await dm.click(".inbox-trigger");
    await dm.click(".mail-row", "The hidden road");
    await dm.find(".mail-body", "Decision: Take the ridge");
    await dm.click(".mail-back");
    await dm.click(".mail-row", "About the ridge");
    await dm.click(".mail-reply", "Reply");
    await dm.find(".letter-reply", "Mira Quill");
    await dm.click('.letter-composer [aria-label="Back to inbox"]');
    await dm.click(".mail-back");
    await dm.click(".mail-writing button", "Write letter");
    await field(dm, "sendAs", "Mira");
    await dm.find(".letter-suggestions button", "Old library");
    await dm.click(".letter-suggestions button", "Mira Quill");
    await dm.find(".letter-sender small", "Directory");
    await field(dm, "sendAs", "Orla");
    await dm.click(".letter-suggestions button", "Orla");
    await field(dm, "to", "player-character");
    await field(dm, "subject", "After dark");
    await field(dm, "body", "The gate will be open.");
    await fits(dm);
    await dm.click(".letter-composer footer button", "Send letter");
    await dm.find(".mail-notice", "Letter sent");
    await player.click(".mail-close");
    await player.click(".inbox-trigger");
    await player.click(".mail-row", "After dark");
    await player.find(".mail-byline", "Orla");
    await player.find(".mail-byline", "Gatekeeper");
    await player.click(".mail-reply", "Reply");
    await field(player, "body", "See you there.");
    await player.click(".letter-composer footer button", "Send reply");
    await player.find(".mail-notice", "Reply sent");
    await dm.click(".mail-close");
    await dm.click(".inbox-trigger");
    await dm.click(".mail-row", "After dark");
    await dm.click(".mail-reply", "Reply");
    await dm.find(".letter-reply", "Orla");
    await field(dm, "body", "After midnight.");
    await dm.click(".mail-when input");
    await dm.find(".mail-due small", "Local time");
    await fits(dm);
    await dm.click(".letter-composer footer button", "Schedule reply");
    await dm.find(".mail-dispatch", "Scheduled for");
    await dm.click(".mail-dispatch button", "Change time");
    await dm.find(".mail-dispatch input");
    await fits(dm);
    await dm.click(".mail-dispatch button", "Go back");
    await dm.click(".mail-dispatch button", "Send now");
    await dm.click(".mail-dispatch button", "Confirm send");
    await dm.find(".mail-dispatch", "Delivered");
    await player.click(".mail-close");
    await player.click(".inbox-trigger");
    await player.click(".mail-row", "After dark");
    await player.find(".mail-body", "After midnight.");
    await player.find(".mail-actions button", "Mark read");
    await player.click(".mail-reply", "Reply");
    await field(player, "body", "I will bring a lantern.");
    await player.click(".mail-when input");
    await player.click(".letter-composer footer button", "Schedule reply");
    await player.find(".mail-dispatch", "Scheduled for");
    await player.click(".mail-dispatch button", "Cancel delivery");
    await player.click(".mail-dispatch button", "Confirm cancellation");
    await player.find(".mail-dispatch", "Canceled");
    await fits(player);
    await player.click(".mail-close");
    await dm.click(".mail-close");
    await dm.click(".inbox-trigger");
    await dm.click(".mail-writing button", "Write letter");
    await field(dm, "sendAs", "A travelling stranger");
    await field(dm, "to", "player-character");
    await field(dm, "subject", "The distant pass");
    await field(dm, "body", "The pass is open.");
    await dm.find(".letter-postage", "three-day estimate");
    await dm.click(".letter-composer footer button", "Send letter");
    await dm.find(".mail-dispatch", "Courier arrives");
    assert.equal(
      await dm.evaluate(() =>
        document.querySelector(".mail-dispatch").innerText.includes("Send now"),
      ),
      false,
    );
    await fits(dm);
    await player.click(".inbox-trigger");
    await player.find(".mail-row", "After dark");
    assert.equal(
      await player.evaluate(() =>
        document
          .querySelector(".mail-list")
          .innerText.includes("The distant pass"),
      ),
      false,
    );
    console.log(
      "PASS 09.10 phone rates, paid local letter and one-off signature still in transit",
    );
    const bell = '.mail-heading [aria-label="Notification preferences"]';
    await player.click(bell);
    await player.click(".alert-topic-heading button", "Mute all");
    await player.click(".alert-topics input[name=letters]");
    await player.click(".alert-device input[name=preview]");
    await player.click(".alert-device button", "Preview phone alert");
    await player.find(".alert-example", "You have new campaign mail.");
    await fits(player);
    await player.click(".alert-save");
    await player.find(".mail-notice", "Notification preferences saved");
    await player.click(bell);
    await player.find(".alert-topics input[name=letters]:checked");
    await player.find(".alert-device input[name=preview]:checked");
    await player.click('[aria-label="Back to inbox"]');
    await player.click(".mail-close");
    const sessionToken = await app.login("dm");
    const sync = () =>
      player.evaluate(() =>
        window.dispatchEvent(new CustomEvent("pcm-account-refresh")),
      );
    await app.call("mail.announce", {
      sessionToken,
      commandId: "silent",
      audience: { all: true },
      subject: "Quiet announcement",
      body: "Unseen",
    });
    await sync();
    const send = await app.call("mail.send", {
      sessionToken,
      commandId: "preview",
      from: { voice: "dm" },
      to: { characterId: "player-character", playerId: "player" },
      subject: "At the mill",
      body: "Private text",
    });
    await sync();
    await player.find(".mail-alert", "Phone preview");
    assert.doesNotMatch(
      await player.evaluate(
        () => document.querySelector(".mail-alert").textContent,
      ),
      /mill|Private|Quiet/,
    );
    await fits(player);
    await player.click(".mail-alert button", "Open inbox");
    await player.find(".mail-row", "Quiet announcement");
    await player.click(".mail-row", "At the mill");
    await player.find(".mail-actions button", "Mark read");
    const receipt = await app.call("mail.thread", {
      sessionToken: await app.login("player"),
      threadId: send.threadId,
    });
    assert.equal(receipt.messages[0].delivery.read, false);
    console.log(
      "PASS 05.10 narrow phone preferences, private preview, muted mail and explicit read",
    );
    console.log("PASS 05.9 phone player scheduled reply and cancellation");
    console.log(
      "PASS 05.9 phone scheduling, sender controls, manual delivery and unread reply",
    );
    console.log(
      "PASS 09.10 phone sender suggestions, local couriers and same-identity reply",
    );
    console.log(
      "PASS 05.8 phone sync, character contact, NPC letter, confirmed decision, fresh conversation and reply identity",
    );
  } catch (error) {
    console.error(app.responses.slice(-8));
    throw error;
  } finally {
    await Promise.all([player.close(), dm.close()]);
  }
}
