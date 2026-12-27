import assert from "node:assert/strict";
import { client } from "./client.mjs";

export async function reviewInBrowser(app) {
  const dm = await client(app.origin, "dm");
  try {
    const count = () =>
      app.db.prepare("SELECT count(*) n FROM mail_messages").first("n");
    const before = await count();
    await dm.navigate(app.origin + "/");
    await dm.signIn();
    await dm.click(".decision-queue button", "Campaign Bot drafts");
    await dm.click(".bot-drafts .dm-link", "Bridge patrol");
    await dm.find(".bot-drafts article", "River warden");
    await dm.evaluate(() => {
      const input = document.querySelector(".bot-drafts textarea");
      Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        "value",
      ).set.call(input, "Meet at the bridge at noon.");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await dm.click(".bot-drafts button", "Save and review");
    await dm.find(".draft-body", "Meet at the bridge at noon.");
    assert.equal(await count(), before);
    assert(
      await dm.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    );
    await dm.click(".bot-drafts button", "Approve and send");
    await dm.find(".bot-drafts", "Message sent.");
    assert.equal(await count(), before + 1);
    const last = await app.db
      .prepare(
        "SELECT sender_name,body FROM mail_messages ORDER BY id DESC LIMIT 1",
      )
      .first();
    assert.deepEqual(last, {
      sender_name: "River warden",
      body: "Meet at the bridge at noon.",
    });
    await dm.click(".bot-drafts .dm-link", "Cancel this announcement");
    await dm.click(".bot-drafts button", "Discard draft");
    await dm.click(".bot-drafts button", "Confirm discard");
    await dm.find(".bot-drafts", "Draft discarded.");
    assert.equal(await count(), before + 1);
    await dm.click(".bot-drafts .dm-link", "Ferry report");
    await dm.click(".bot-drafts button", "Adjust HP or XP");
    await dm.find(".ruling-effects", "HP change");
    await dm.click(".bot-drafts button", "Remove sheet changes");
    await dm.click(".bot-drafts button", "Add a bill");
    await dm.find(".draft-bill", "Payment request");
    assert(
      await dm.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    );
    await dm.click(".bot-drafts button", "Remove bill");
    await dm.click(".bot-drafts button", "Save and review");
    await dm.find(".draft-body", "Safe crossing.");
    await dm.click(".bot-drafts button", "Approve and apply ruling");
    await dm.find(".bot-drafts", "Ruling sent");
    await dm.click(".bot-drafts button", "DM Home");
    await dm.find(".dm-home h1", "DM Home");
    console.log(
      "PASS mobile DM Home, editable NPC mask, single delivery, discard and reviewed ruling",
    );
  } finally {
    await dm.close();
  }
}
