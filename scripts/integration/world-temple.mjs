import assert from "node:assert/strict";
import { campaign } from "./campaign.mjs";
import { checkWorld } from "./world-client.mjs";

const app = await campaign();
try {
  const dm = await app.login("dm");
  async function prepare(role, amount) {
    const user = {
      sessionToken: await app.login(role),
      characterId: role + "-character",
    };
    await app.call("sheet.update", {
      ...user,
      section: "basics",
      expectedRevision: 1,
      commandId: "complete",
      changes: {
        strength: 18,
        intelligence: 14,
        wisdom: 12,
        dexterity: 16,
        constitution: 15,
        charisma: 11,
        currentHp: 7,
        maximumHp: 8,
        armorClass: 0,
        race: "Human",
        alignment: "Neutral",
      },
    });
    const { accountId, version } = await app.call("finance.read", user);
    await app.call("finance.post", {
      ...user,
      accountId,
      version,
      commandId: "temple-money",
      kind: "income",
      amount,
      coin: "gp",
      label: "Temple test",
    });
    await app.call("world.move", {
      ...user,
      sessionToken: dm,
      operation: "place",
      expectedVersion: 0,
      target: { hexId: "damocles/I5", siteId: "printed/I5" },
      commandId: crypto.randomUUID(),
    });
    return user;
  }
  const pc = await prepare("player", 850);
  const { npcId } = await app.call("mail.npc", {
    sessionToken: dm,
    commandId: "add-clerk",
    name: "Hale",
    title: "Clerk",
  });
  await app.call("mail.contact", {
    sessionToken: dm,
    npcId,
    playerId: "player",
    characterId: pc.characterId,
    expectedVersion: 0,
    mode: "contact",
  });
  await app.call("world.site.save", {
    sessionToken: dm,
    siteId: "printed/I5",
    expectedVersion: 0,
    commandId: "temple-visit",
    details: {
      name: "Damocles",
      kind: "City",
      hexId: "damocles/I5",
      notes: "",
      panorama: {
        open: true,
        culture: "Lowland",
        entries: [
          {
            id: "temple",
            type: "Temple",
            name: "The Abbey",
            profile: { name: "Fenn", description: "Secret notes" },
          },
          { id: "post", type: "Magical services" },
        ],
      },
    },
  });

  await checkWorld(
    app,
    "player",
    async (ui) => {
      await ui.locate("I5");
      await ui.click(".settlement-open", "Visit Damocles");
      await ui.click(".service-door", "The Abbey");
      const services = async () => {
        await ui.click(".return-services", "Leave ");
        await ui.click(".service-door", "The Abbey");
      };
      const fit = async () =>
        assert(
          await ui.evaluate(() => {
            const d = document.querySelector(".settlement-view");
            return d.scrollWidth <= d.clientWidth + 1;
          }),
        );
      await ui.click(".visitor-service button", "Hire cleric");
      await ui.find(".cleric-hire", "Bless");
      await ui.input(".cleric-hire select", "Raise Dead");
      await ui.find(
        ".cleric-hire strong",
        "1,000 gp plus 500 gp per caster level",
      );
      await ui.resize(320);
      await fit();
      await ui.click(".cleric-hire button", "Request Raise Dead");
      await ui.find(".chat-intro", "The Abbey");
      assert.match(
        await ui.evaluate(
          () => document.querySelector('[aria-label="Chat message"]').value,
        ),
        /Raise Dead spell.*500 gp per caster level/,
      );
      await ui.click('[aria-label="Close chats"]');
      await services();
      await ui.click(".visitor-service button", "Seek healing");
      await ui.find(".temple", "7 / 8 HP");
      await ui.absent('.temple-spells [value="critical"]');
      await ui.absent('.temple-spells [value="serious"]');
      await ui.click(".temple-requests button", "Request Heal");
      await ui.find(".chat-intro", "The Abbey");
      assert.match(
        await ui.evaluate(
          () => document.querySelector('[aria-label="Chat message"]').value,
        ),
        /Heal spell.*200 gp/,
      );
      await ui.click('[aria-label="Close chats"]');
      await ui.resize(320);
      await ui.click(".temple-spells label", "Cure Light Wounds");
      await ui.find(".temple button", "Cast for 100 gp");
      await fit();
      await ui.resize(390);
      await ui.capture("healing", ".settlement-view");
      await ui.click(".temple button", "Cast for 100 gp");
      await ui.find(".temple .service-receipt", "Restored 1 HP");
      await ui.find(".temple", "already at full HP");
      await services();
      await ui.click(".visitor-service button", "Donate");
      await ui.input(".temple-amount input", "5");
      await ui.find(".temple", "745 gp");
      await fit();
      await ui.capture("donate", ".settlement-view");
      await ui.click(".temple .service-buy", "Donate 5 gp");
      await ui.find(".temple .service-receipt", "Donated 5 gp");
      await services();
      await ui.click(".visitor-service button", "Request audience/talk");
      await ui.find(".chat-intro", "The Abbey");
      assert.equal(
        await ui.evaluate(
          () => document.querySelector('[aria-label="Chat message"]').value,
        ),
        "",
      );
      await ui.click('[aria-label="Close chats"]');
      await ui.click(".return-services", "Leave ");
      await ui.click(".service-door", "Magical services");
      await ui.click(".visitor-service button", "Send magical letter");
      await ui.find('[name="npc"] option', "Hale");
      await ui.input('[name="npc"]', npcId);
      await ui.find(".letter-postage", "Sending spends 10 gp");
      await ui.input('.letter-composer [name="subject"]', "Temple visit");
      await ui.input('.letter-composer [name="body"]', "Have you met Fenn?");
      await ui.capture("letter", ".mail-dialog");
      await ui.click(".letter-composer footer button", "Send letter");
      await ui.find(".mail-notice", "Letter sent");
    },
    "temple",
  );
  await checkWorld(
    app,
    "dm",
    async (ui) => {
      await ui.nav("DM Home");
      await ui.click(".dm-places button", "Directory");
      await ui.click(".temple-history summary");
      await ui.find(".temple-log", "The Abbey");
      await ui.find(".temple-log", "5 gp");
      await ui.capture("history", ".place-directory");
      await ui.input(
        '.place-directory [aria-label="Search places"]',
        "Damocles",
      );
      await ui.click(".place-list button", "Damocles");
      await ui.click(".panorama-editor summary");
      await ui.click(".pan-select", "The Abbey");
      await ui.find(".temple-config", "Cure Critical Wounds");
      await ui.click(".temple-config .pan-check", "Cure Serious Wounds");
      await ui.click(".place-directory button", "Save record");
      await ui.find(
        ".place-directory [role=status]",
        "Saved in the DM directory",
      );
    },
    "temple",
  );
  await checkWorld(
    app,
    "player",
    async (ui) => {
      await ui.locate("I5");
      await ui.click(".settlement-open", "Visit Damocles");
      await ui.click(".service-door", "The Abbey");
      await ui.click(".visitor-service button", "Seek healing");
      // Full health disables the fieldset but visitors can still see the fee.
      await ui.find(".temple-spells label", "Cure Serious Wounds");
      await ui.find('.temple-spells input[value="serious"]:disabled');
      await ui.absent('.temple-spells [value="critical"]');
    },
    "temple",
  );
  await app.checkRestore(3, {
    outbox: await app.db
      .prepare("SELECT count(*) AS n FROM notification_outbox")
      .first("n"),
    reopen: true,
  });
  const { balance } = await app.call("finance.read", pc);
  assert.equal(
    balance.pp * 1000 + balance.gp * 200 + balance.sp * 10 + balance.cp,
    735 * 200,
  );
  assert.equal(
    (await app.call("world.templeHistory", { sessionToken: dm })).donations
      .length,
    1,
  );
  assert.equal(
    await app.db
      .prepare("SELECT price FROM mail_postage WHERE method='magic'")
      .first("price"),
    200,
  );
  console.log(
    "PASS temple healing, donation log, audience, magical letter and restored payment history",
  );
} finally {
  await app.close();
}
