import assert from "node:assert/strict";
import { campaign } from "./campaign.mjs";
import { checkWorld } from "./world-client.mjs";
import { personalBot } from "./personal-bot.mjs";
// Only this disposable Worker has a personal caller and an in-process wake receiver.
let wakes = 0;
const { issue, verifyBotCaller } = personalBot();
const app = await campaign("dist", {
  testBot: true,
  verifyBotCaller,
  onBotWake: async () => {
    wakes++;
    return new Response(null, { status: 204 });
  },
});
const tool = async (name, args) => {
  const input = { grantRevision: 1, ...args };
  const rpc = await app.bot(
    { id: 1, method: "tools/call", params: { name, arguments: input } },
    200,
    { proof: issue(input, {}, name) },
  );
  assert(rpc.result && !rpc.result.isError, JSON.stringify(rpc).slice(0, 450));
  return rpc.result.structuredContent;
};
try {
  const dm = await app.login("dm"),
    sessionToken = await app.login("player"),
    characterId = "player-character",
    hexId = "damocles/F5",
    cellKey = "4.4";
  const place = async (expectedVersion, target) =>
    app.call("world.move", {
      sessionToken: dm,
      characterId,
      expectedVersion,
      target,
      operation: "place",
      commandId: crypto.randomUUID(),
    });
  await place(0, { hexId, cellKey });
  // Simulate an existing sheet with the retired weight-only coin count.
  await app.db.batch([
    app.db
      .prepare(
        "INSERT INTO gear_events(character_id,revision,item_id,actor_id,command_id,kind,state) VALUES(?,1,'coins','player','old-count','coins','5')",
      )
      .bind(characterId),
    app.db
      .prepare(
        "INSERT INTO command_receipts(actor_id,mutation_id,action,character_id,payload_hash,response,created_at) VALUES('player','old-count','gear.change',?,hex(zeroblob(32)),?,CURRENT_TIMESTAMP)",
      )
      .bind(
        characterId,
        JSON.stringify({ ok: true, characterId, itemId: "coins", revision: 1 }),
      ),
  ]);
  const wallet = { sessionToken, characterId };
  await app.call("gear.change", {
    ...wallet,
    commandId: "stable-test-mount",
    expectedRevision: 1,
    change: {
      kind: "add",
      item: {
        catalogId: "e094",
        name: "Juniper",
        kind: "Mount",
        quantity: 1,
        location: "stored",
        bulk: 0,
        magic: 0,
        weight: null,
        notes: "",
      },
    },
  });
  await app.call("gear.change", {
    ...wallet,
    commandId: "smith-sale-gear",
    expectedRevision: 2,
    change: {
      kind: "add",
      item: {
        catalogId: "e030",
        name: "Dagger and scabbard",
        kind: "Weapon",
        quantity: 1,
        weight: 10,
        location: "carried",
        bulk: 0,
        magic: 0,
        notes: "Private blade history",
      },
    },
  });
  const opening = await app.call("finance.open", { ...wallet, collect: false });
  await app.call("finance.post", {
    ...wallet,
    accountId: opening.accountId,
    version: opening.version,
    commandId: "shop-money",
    kind: "income",
    amount: 49, // A dagger sale adds 1 gp before shopping.
    coin: "gp",
    label: "Shopping money",
  });
  await app.call("sheet.update", {
    sessionToken: dm,
    characterId,
    section: "basics",
    expectedRevision: 1,
    commandId: "shop-strength",
    changes: { strength: 12 },
  });
  const input = { sessionToken, characterId, hexId, visit: 1 };
  const local = () => app.call("world.local", input);
  const get = async () =>
    app.call("world.settlement", {
      ...input,
      key: (await local()).settlements[0].key,
    });
  const screen = async (ui, name) => {
    await ui.find(".settlement-banner");
    await ui.evaluate(async () => {
      await document.querySelector(".settlement-banner").decode();
      await new Promise(requestAnimationFrame);
    });
    assert(
      await ui.evaluate(() => {
        const d = document.querySelector(".settlement-view");
        return (
          d.scrollWidth <= d.clientWidth + 1 &&
          d.getBoundingClientRect().right <= innerWidth + 1
        );
      }),
    );
    await ui.capture(name, ".settlement-view");
  };
  await checkWorld(
    app,
    "dm",
    async (ui) => {
      const d = ".place-directory",
        btn = (text) => ui.click(d + " button", text);
      const field = (label, value) =>
        ui.input(d + ' [aria-label="' + label + '"]', value);
      const open = async () => {
        await ui.click(".decision-tools button", "Settlements & places");
        await ui.find(".place-list");
      };
      const toggle = (t) => ui.click(d + " .pan-check", t);
      await ui.nav("Administration");
      await open();
      await ui.click(".hospitality-settings summary");
      await ui.find(".hospitality-settings", "Private room");
      await ui.click(".hospitality-settings form button", "Save prices");
      await ui.find(".hospitality-settings [role=status]", "Prices saved");
      await ui.click(".hospitality-settings summary");
      await ui.click(".resale-settings summary");
      await ui.find(".resale-settings form");
      await ui.click(".resale-settings form button", "Save resale rate");
      await ui.find(".resale-settings [role=status]", "Resale rate saved");
      await ui.click(".resale-settings summary");
      await btn("Add settlement");
      await field("Place name", "Briarford");
      await field("Place type", "Town");
      await field("Regional hex", "F5");
      await field("Place subhex", cellKey);
      await field("Map visibility on placement", "automatic");
      await ui.click(".panorama-editor summary");
      await toggle("Open to visitors");
      await ui.find('.pan-services [aria-label="Provisioner"]:checked');
      await ui.find('.pan-services [aria-label="Training"]:checked');
      await ui.find('.pan-services [aria-label="Temple"]:checked');
      await ui.find('.pan-services [aria-label="Guildhall"]:checked');
      await ui.absent('.pan-services [aria-label="Library"]:checked');
      await ui.absent('.pan-services [aria-label="Noble residence"]:checked');
      await ui.absent('.pan-services [aria-label="Magical services"]:checked');
      await ui.find('.pan-services [aria-label="Stables"]:checked');
      await ui.click(".pan-select", "Provisioner");
      await ui.click(".pan-stock summary");
      await field("Search stock", "Plate mail");
      await ui.click(".pan-stock .pan-check", "Plate mail");
      await ui.find(".pan-stock summary", "Custom");
      await field("Stock view", "changes");
      await ui.find(".pan-stock .pan-check", "Plate mail");
      await btn("Reset to trade default");
      await ui.find(".pan-stock summary", "Trade default");
      await ui.find(".pan-stock", "No matching goods");
      await field("Stock view", "all");
      // Add an explicit off-trade exception to just this shop.
      await field("Search stock", "Mule");
      await ui.click(".pan-stock .pan-check", "Mule");
      await ui.find(".pan-stock summary", "Custom");
      await ui.find('.pan-services [aria-label="Tavern"]:checked');
      await btn("Tavern");
      await field("Entry name", "The Golden Hare");
      await field("Visitor description", "Hot cider and a seat by the hearth.");
      await ui.click(".pan-profile summary");
      await field("NPC name", "Bram Reed");
      await field("NPC age", "43");
      await field(
        "NPC tendencies",
        "Generous with travelers, wary of soldiers.",
      );
      await field(
        "NPC description",
        "A former ferryman with a silver earring.",
      );
      await btn("Add another tavern");
      await field("Entry name", "The White Stag");
      await toggle("Temporarily closed");
      await toggle("Black market");
      await btn("+ Person");
      await field("Entry name", "Mira Vale");
      await field("Visitor description", "Keeper of the town records.");
      await btn("+ Landmark");
      await field("Entry name", "The Mill Bridge");
      await btn("+ Rumor");
      await field("Visitor description", "Secret ferryman");
      await btn("Preview Thief");
      await ui.find(".visitor-notes", "Black market");
      await ui.absent(".shop-link");
      await ui.absent(".settlement-view .settlement-map");
      await ui.click('[aria-label="Close settlement"]');
      await btn("Save & place in draft");
      await ui.find(d + " [role=status]", "Saved to the private map draft");
      assert.equal((await local()).settlements, undefined);
      const editor = await app.call("world.editor", {
        sessionToken: dm,
        hexId,
      });
      await app.call("world.editor.change", {
        sessionToken: dm,
        hexId,
        expectedVersion: editor.version,
        operation: "publish",
        base: editor.base,
      });
      let view = await get();
      assert.equal(view.settlement.entries.length, 15);
      assert(view.settlement.entries.some((e) => e.type === "Guildhall"));
      assert(view.settlement.entries.some((e) => e.type === "Moneychanger"));
      assert(view.settlement.entries.some((e) => e.type === "Temple"));
      assert.equal(
        view.settlement.entries.filter((e) => e.type === "Tavern").length,
        2,
      );
      assert.doesNotMatch(
        JSON.stringify(view),
        /ferryman|soldiers|Black market|npcId|profile|tendencies|"age"/,
      );
      await btn("Close");
      await open();
      await field("Search places", "Briarford");
      await ui.click(".place-list button", "Briarford");
      await ui.click(".panorama-editor summary");
      await ui.find(".pan-entry", "The White Stag");
      await ui.resize(390);
      assert(
        await ui.evaluate(() => {
          const d = document.querySelector(".place-directory");
          return d.scrollWidth <= d.clientWidth + 1;
        }),
        "Editor overflow",
      );
      await ui.click(".pan-art summary");
      await ui.evaluate(async () => {
        const c = document.createElement("canvas");
        c.width = 300;
        c.height = 950;
        const ctx = c.getContext("2d");
        ctx.fillStyle = "#eeddba";
        ctx.fillRect(0, 0, 300, 950);
        ctx.fillStyle = "#45290d";
        ctx.fillText("Fictional section", 45, 50);
        const blob = await new Promise((resolve) =>
          c.toBlob(resolve, "image/png"),
        );
        const file = new File([blob], "section.png", { type: "image/png" });
        const dt = new DataTransfer();
        dt.items.add(file);
        const el = document.querySelector('input[aria-label="City map"]');
        el.files = dt.files;
        el.dispatchEvent(new Event("change", { bubbles: true }));
      });
      await ui.find(".pan-plan img");
      await btn("Save record");
      await ui.find(d + " [role=status]", "Saved in the DM directory");
      assert.equal((await get()).settlement.map, undefined);
      await toggle("Share this city map");
      await btn("Save record");
      await ui.find(d + " [role=status]", "Saved in the DM directory");
      assert.match((await get()).settlement.map, /^data:image\/webp/);
      await btn("Close");
    },
    "world-settlement",
  );
  console.log(
    "PASS DM setup, guest previews, typed establishments, publication, reopen and explicit attachment approval",
  );
  await checkWorld(
    app,
    "player",
    async (ui) => {
      await ui.locate("F5");
      await ui.click(".settlement-open", "Visit Briarford");
      await ui.find(".visitor-notes", "The Golden Hare");
      await ui.find(".visitor-service", "Tavern · Bram Reed");
      await ui.find(".visitor-service", "Closed");
      const contents = await ui.evaluate(
        () => document.querySelector(".settlement-view").innerText,
      );
      assert.doesNotMatch(contents, /Secret ferryman|Black market|Rumors/);
      await screen(ui, "phone");
      await ui.click('[aria-label="Repair · Blacksmith"]');
      await ui.find(".equipment-service select");
      await ui.input(".equipment-service textarea", "The tip is bent.");
      await ui.click(".equipment-service button", "Review in chat");
      await ui.find(".chat-intro", "Blacksmith");
      const draft = () =>
        ui.evaluate(
          () => document.querySelector('[aria-label="Chat message"]').value,
        );
      assert.match(await draft(), /Dagger and scabbard.*tip is bent/);
      assert.doesNotMatch(await draft(), /Private blade history/);
      await ui.click('[aria-label="Close chats"]');
      await ui.click(".return-services", "Leave ");
      await ui.click('[aria-label="Commission · Weaponsmith"]');
      await ui.input(".equipment-service textarea", "A new longsword.");
      await ui.input(".equipment-service input", "Mithral from the north");
      await ui.click(".equipment-service button", "Review in chat");
      await ui.find(".chat-intro", "Weaponsmith");
      assert.match(await draft(), /longsword[\s\S]*Mithral from the north/);
      await ui.click('[aria-label="Close chats"]');
      await ui.click(".return-services", "Leave ");
      assert.equal((await app.call("finance.snapshot", wallet)).balance.gp, 49);
      await ui.click('[aria-label="Sell · Blacksmith"]');
      await ui.click(".equipment-service .service-row", "Dagger");
      await ui.click(".equipment-service .service-buy", "Review sale");
      await ui.find(".equipment-service .service-buy", "Confirm sale · 1 gp");
      await ui.capture("resale-phone", ".settlement-view");
      await ui.click(".equipment-service .service-buy", "Confirm sale");
      await ui.find(".equipment-service", "Sale complete");
      assert.equal((await app.call("finance.snapshot", wallet)).balance.gp, 50);
      assert.deepEqual(
        (await app.call("gear.read", wallet)).items.map((i) => i.name),
        ["Juniper"],
      );
      await ui.click(".return-services", "Leave ");
      console.log(
        "PASS private repair and commission drafts, reviewed resale to the smith and purse credit",
      );
      await ui.click(".visitor-service button", "Board mount");
      await ui.find(".hospitality", "5 sp per day");
      await ui.find(".hospitality", "Mounts & wagons");
      await ui.find(".stable-choice", "Juniper");
      await ui.input(".stable-choice input[type=number]", "4");
      await ui.find(".hospitality .service-buy", "Board mount · 1 gp");
      assert(
        await ui.evaluate(() => {
          const panel = document.querySelector(".settlement-view");
          return panel.scrollWidth <= panel.clientWidth + 1;
        }),
        "Stable wider than phone",
      );
      await ui.capture("stable-phone", ".settlement-view");
      await ui.click(".return-services", "Leave ");
      await ui.click(".visitor-service button", "Hire cleric");
      await ui.find(".cleric-hire", "Visit a city");
      assert.doesNotMatch(
        await ui.evaluate(
          () => document.querySelector(".cleric-hire select").innerText,
        ),
        /Raise Dead|Heal|Restoration/,
      );
      await ui.click(".return-services", "Leave ");
      await ui.click(".visitor-service button", "Mounts & supplies");
      await ui.find(".shop-goods button", "Horse, draft");
      await ui.find(".shop-goods button", "Grain, horse meal");
      await ui.find(".shop-goods button", "Pony");
      await ui.find(".shop-goods button", "Wagon");
      await ui.find(".shop-goods button", "Bit and bridle");
      await ui.click(".return-services", "Leave ");
      console.log("PASS stable and feed menu, horse and grain stock on phone");
      await ui.click(".visitor-service button", "Food & drink");
      await ui.find(".hospitality", "Good meal");
      await ui.click(".service-row", "Good meal");
      await ui.find(".service-review", "Total · 5 sp");
      await ui.click(".service-review button", "Change selection");
      await ui.capture("tavern-phone", ".settlement-view");
      await ui.click(".tavern-requests button", "Gather rumors");
      await ui.find(".chat-intro", "Bram Reed");
      assert.match(
        await ui.evaluate(
          () => document.querySelector('[aria-label="Chat message"]').value,
        ),
        /rumors/,
      );
      await ui.click('[aria-label="Close chats"]');
      await ui.click(".return-services", "Leave ");
      for (const [trade, item] of [
        ["Blacksmith", "Chain mail"],
        ["Armorer", "Plate mail"],
        ["Weaponsmith", "Sword, long and scabbard"],
        ["Temple", "Prayer beads"],
      ]) {
        await ui.click('[aria-label="Purchase · ' + trade + '"]');
        await ui.find(".shop-goods button", item);
        if (trade === "Armorer") {
          await ui.click(".shop-goods button", "Plate mail");
          await ui.find(".shop-order [role=alert]", "doesn’t cover");
        }
        if (trade === "Blacksmith") {
          assert.doesNotMatch(
            await ui.evaluate(
              () => document.querySelector(".shop-goods").innerText,
            ),
            /Banded mail|Plate mail|Splint mail/,
          );
          await ui.capture("smith-phone", ".settlement-view");
        }
        await ui.click(".return-services", "Leave ");
      }
      console.log(
        "PASS separate blacksmith, armorer and weaponsmith purchase inventories",
      );
      await ui.click(".settlement-map");
      await ui.find(".settlement-plan img");
      await ui.click('.settlement-scale [aria-label="Zoom in"]');
      assert(
        await ui.evaluate(async () => {
          const i = document.querySelector(".settlement-plan img");
          await i.decode();
          return (
            i.height > i.width * 2 && i.width > i.parentElement.clientWidth
          );
        }),
      );
      await ui.click(".settlement-map");
      await ui.click(".visitor-service button", "Shop");
      await ui.find(".shop-goods button", "Mule");
      await ui.find(".shop-goods button", "Crossbow");
      assert.doesNotMatch(
        await ui.evaluate(
          () => document.querySelector(".shop-goods").innerText,
        ),
        /Pony|Plate mail|Prayer beads|Wagon|Thieves|Dagger/,
      );
      await ui.input('[aria-label="Search goods"]', "Rations");
      await ui.click(".shop-goods button", "Rations, standard");
      await ui.input('[aria-label="Purchase quantity"]', "8");
      await ui.find(".shop-order [role=alert]", "Overloaded");
      await ui.find(".shop-buy", "Buy anyway");
      await ui.input('[aria-label="Purchase quantity"]', "2");
      await ui.find(".shop-buy", "Confirm purchase · 6 gp");
      await ui.find(".shop-terms", "444 cn");
      const fits = () =>
        ui.evaluate(() => {
          const d = document.querySelector(".settlement-view");
          return d.scrollWidth <= d.clientWidth + 1;
        });
      assert(await fits(), "Shop wider than phone");
      await ui.capture("shop-phone", ".settlement-view");
      await ui.resize(1366);
      await ui.input('[aria-label="Search goods"]', "");
      await ui.input('[aria-label="Goods category"]', "Provisions");
      await ui.click(".shop-goods button", "Rations, standard");
      await ui.click('[aria-label="Increase quantity"]');
      await ui.find(".shop-buy", "Confirm purchase · 6 gp");
      assert(await fits(), "Shop wider than desktop");
      await ui.capture("shop-desktop", ".settlement-view");
      await ui.click(".shop-buy");
      await ui.find(".shop-success", "Purchase complete");
      assert.equal(
        (await app.call("gear.read", wallet)).items.find(
          (i) => i.catalogId === "e139",
        ).quantity,
        14,
      );
      assert.equal((await app.call("finance.snapshot", wallet)).balance.gp, 44);
      await ui.click(".shop-success button", "Leave ");
      await ui.click(".service-door", "Moneychanger");
      await ui.click(".visitor-service button", "Coin storage");
      await ui.find(".coin-store", "44 gp");
      await ui.input('[aria-label="Location note"]', "Mill Bridge strongbox");
      await ui.input('[aria-label="Move gp"]', "20");
      await ui.click(".coin-confirm", "Store coins");
      await ui.find(".coin-store li", "Mill Bridge strongbox");
      await ui.find(".coin-store strong", "24 gp");
      await ui.click(".coin-store li button", "Retrieve");
      await ui.input('[aria-label="Move gp"]', "5");
      await ui.capture("storage-phone", ".coin-store");
      await ui.click(".coin-confirm", "Return to purse");
      await ui.find(".coin-store li", "15 gp");
      await ui.click('[aria-label="Close coin storage"]');
      await ui.click(".return-services", "Leave ");
      await ui.resize(1366);
      await screen(ui, "desktop");
      await ui.click('[aria-label="Close settlement"]');
      await ui.click(".atlas-selection .atlas-open", "Open local map");
      await ui.click(".local-selection .settlement-open");
      await ui.find(".visitor-service", "The White Stag");
      await ui.absent('[aria-label="Talk · The White Stag"]');
      await ui.find('[aria-label="Talk · Mira Vale"]');
      await ui.click('[aria-label="Talk · Mira Vale"]');
      await ui.find(".chat-intro", "Mira Vale");
      await ui.click('[aria-label="Close chats"]');
      await checkWorld(
        app,
        "dm",
        async (referee) => {
          const close = '[aria-label="Close chats"]',
            field = '[aria-label="Chat message"]';
          await referee.click('.desktop-nav [aria-label="DM Home"]');
          await referee.find(".decision-queue");
          await ui.resize(390);
          await ui.click('[aria-label="Talk · The Golden Hare"]');
          await ui.find(".chat-intro", "Bram Reed");
          await ui.input('[aria-label="Message type"]', "request");
          await ui.input(field, "Is there a guide who knows the north road?");
          await ui.click(".chat-send", "Send request");
          await ui.find(".chat-stream article", "north road");
          await ui.absent(".chat-bio");
          await referee.find(".chat-trigger b", "1");
          await referee.find(
            ".decision-row",
            "Briarford · F5 · 4.4 · Bram Reed",
          );
          await referee.click(
            ".decision-row",
            "Service request · The Golden Hare",
          );
          await referee.find(".chat-stream", "north road");
          await referee.click(".chat-bio summary", "View bio");
          await referee.find(".chat-bio", "wary of soldiers");
          await referee.capture("proprietor-dm", ".chat-window");
          await referee.click(".chat-bio summary");
          await referee.input('[aria-label="Response type"]', "clarify");
          await referee.input(
            field,
            "Mira knows that road. Are you leaving today?",
          );
          await referee.click(".chat-private summary");
          await referee.input(
            '[aria-label="Private chat note"]',
            "The bridge needs repairs.",
          );
          await referee.click(".chat-send", "Review");
          await referee.click(".chat-send", "Confirm and send");
          await ui.find(".chat-stream", "Mira knows");
          await ui.find(".chat-stream strong", "Bram Reed");
          await ui.absent(".chat-stream aside");
          await ui.capture("dialogue-phone", ".chat-window");
          await ui.click(close);
          await place(1, { hexId, cellKey: "5.4" });
          await ui.evaluate(() => window.dispatchEvent(new Event("focus")));
          await ui.find("body:not(:has(.settlement-view))");
          await ui.click(".chat-trigger");
          await ui.find(".chat-row", "Bram Reed");
          await ui.click(".chat-row", "The Golden Hare");
          await ui.input(field, "Yes, we leave at noon.");
          await ui.click(".chat-send", "Send");
          await referee.find(".chat-stream", "noon");
          await referee.find(".chat-stream aside", "bridge needs repairs");
          await referee.find(".chat-trigger:not(:has(b))");
          await referee.capture("dialogue-dm", ".chat-window");
          await app.call("chronicle.delegate", {
            sessionToken: dm,
            expectedRevision: 0,
            commandId: "test-bot",
            enabled: true,
          });
          const active = await tool("lookupCampaign", { topic: "chats" });
          const thread = active.data.items[0].thread;
          const dialogue = await tool("lookupCampaign", {
            topic: "chat",
            recordId: thread,
          });
          assert.equal(dialogue.data.npc, "Bram Reed");
          assert.doesNotMatch(JSON.stringify(dialogue), /needs repairs/);
          const response = {
            channel: "chat",
            thread,
            turn: dialogue.data.revision,
            commandId: "guide",
            body: "Will you need a horse?",
          };
          const first = await tool("replyToPlayer", response);
          assert.deepEqual(await tool("replyToPlayer", response), first);
          await ui.find(".chat-stream", "need a horse");
          await referee.find(".chat-stream", "Campaign Bot");
          assert.doesNotMatch(
            await ui.evaluate(
              () => document.querySelector(".chat-window").innerText,
            ),
            /Campaign Bot|needs repairs|soldiers/,
          );
          await referee.capture("bot-answer", ".chat-window");
          await ui.input(field, "We have mounts, thank you.");
          await ui.click(".chat-send", "Send");
          await referee.find(".chat-stream", "have mounts");
          assert(wakes > 0, "Expected an in-process work signal");
          await referee.click(".deed-box summary", "Grant property");
          await referee.find(".deed", "Monthly earnings");
          await referee.input(
            ".deed textarea",
            "Agreed price paid separately.",
          );
          await referee.capture("business-grant", ".chat-window");
          await referee.click(".deed button", "Review grant");
          await referee.find(".deed h3", "Confirm grant");
          await referee.find(".deed", "The Golden Hare");
          await referee.capture("business-review", ".chat-window");
          await referee.click(".deed button", "Confirm grant");
          await referee.find(".chat-stream", "Business granted");
          await ui.find(".chat-stream", "Agreed price paid separately");
          await ui.absent(".deed-box");
          const accounts = await app.call("business.list", {
            sessionToken,
            characterId,
          });
          assert.equal(accounts.businesses.length, 1);
          assert.equal(accounts.businesses[0].name, "The Golden Hare");
          await ui.click(close);
          await referee.input('[aria-label="Response type"]', "resolve");
          await referee.input(field, "She will meet you by the mill.");
          await referee.click(".chat-send", "Review");
          await referee.click(".chat-send", "Confirm and send");
          await referee.find(".chat-ended");
          await referee.click(close);
          await referee.click(".chat-trigger");
          await referee.click(".deed-box summary", "Manage earnings");
          await referee.click(".deed-row", "The Golden Hare");
          await referee.input(".deed-fields input", "160");
          await referee.click(".deed button", "Save earnings");
          await referee.find(".deed", "Earnings updated");
          await referee.click(close);
          await ui.find(".chat-trigger b", "1");
          await ui.resize(360);
          await ui.resize(390);
          await ui.click(".chat-trigger");
          await ui.click(".chat-switch", "History");
          await ui.click(".chat-row", "The Golden Hare");
          await ui.find(".chat-stream", "meet you by the mill");
          await ui.find(".chat-ended");
          await ui.absent(field);
          await ui.click(close);
          await ui.find(".chat-trigger:not(:has(b))");
          console.log(
            "PASS two sessions, service chat, private notes, departure, DM grant, rate edit, history and unread badge",
          );
        },
        "world-settlement",
      );
      await ui.evaluate(async () => {
        window.dispatchEvent(new Event("focus"));
      });
      await ui.find("body:not(:has(.settlement-view))");
      await ui.absent(".settlement-open");
      await ui.click(".chat-trigger");
      await ui.find(".chat-list", "No active chats");
      await ui.click('[aria-label="Close chats"]');
      await ui.resize(390);
      await ui.nav("Wallet");
      await ui.find(".business-wallet", "The Golden Hare");
      await ui.find(".business-wallet", "Collect into purse");
      await ui.capture("business-wallet", ".business-wallet");
      assert(
        await ui.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
        "Wallet wider than phone",
      );
      await ui.find('[data-coin="gp"]', "29");
      assert.equal((await app.call("gear.read", wallet)).purse, 29);
      await ui.nav("Characters");
      await ui.click(".sheet-link");
      await ui.find(".gear-summary", "429 cn");
      await ui.find(".sheet-gear", "former carried count was 5");
      await ui.click(".sheet-gear button", "Got it");
      await ui.find(
        ".sheet-gear:not(:has([role=status])) .gear-summary",
        "429 cn",
      );
      assert.equal((await app.call("gear.read", wallet)).carried, null);
      console.log(
        "PASS per-shop stock, overload and price previews, purchase, noted storage, partial retrieval and carried weight",
      );
    },
    "world-settlement",
  );
  const kit = (await tool("lookupCampaign", { topic: "map", recordId: hexId }))
    .data;
  const change = {
    commandId: "bot-map",
    base: kit.base,
    expectedVersion: kit.version,
    changes: {
      format: "campaign-map/v1",
      hexId,
      cells: { 2.2: { terrain: "Pine forest" }, 3.2: { terrain: "Hills" } },
      paths: [{ from: "2.2", to: "3.2", kind: "river", present: true }],
    },
  };
  const saved = await tool("saveMapDraft", change);
  assert.deepEqual(await tool("saveMapDraft", change), saved);
  const history = await app.call("chronicle.list", {
    sessionToken: dm,
    section: "history",
    search: "AI Assistant",
  });
  assert.equal(
    history.items.filter(
      (r) => r.actor === "AI Assistant" && r.target === hexId,
    ).length,
    1,
  );
  const letter = await app.call("mail.send", {
    sessionToken,
    commandId: "letter",
    from: { voice: "character", characterId },
    to: { dm: true },
    subject: "A river crossing",
    body: "Is it open?",
  });
  await tool("replyToPlayer", {
    channel: "letter",
    commandId: "answer",
    thread: letter.threadId,
    turn: letter.messageId,
    body: "The ferryman is on duty.",
  });
  await checkWorld(
    app,
    "dm",
    async (ui) => {
      await ui.click(".inbox-trigger");
      await ui.click(".mail-row", "A river crossing");
      await ui.find(".mail-byline", "Campaign Bot");
      await ui.find(".mail-body", "ferryman is on duty");
    },
    "world-settlement",
  );
  await checkWorld(
    app,
    "dm",
    async (ui) => {
      await ui.click(".inbox-trigger");
      await ui.click(".mail-row", "AI Assistant edited map draft");
      await ui.find(".mail-body", "Changed subhexes");
      await ui.find(".mail-body", "Rivers");
      await ui.find(".notice-current", "Private draft ready for review");
      await ui.capture("map-alert", ".mail-body");
    },
    "world-settlement",
  );
  await checkWorld(
    app,
    "dm",
    async (ui) => {
      await ui.locate("F5");
      await ui.click(".atlas-selection .atlas-open", "Open local map");
      await ui.click(".local-sheet button", "Edit map");
      await ui.find(".cart-save", "Draft saved by AI Assistant");
      await ui.click(".cart-head button", "Review");
      await ui.find(".cart-panel button", "Publish F5");
      await ui.capture("map-review", ".local-map");
    },
    "world-settlement",
  );
  console.log(
    "PASS personal reply attribution, DM handoff, work signal, private map draft and one DM alert",
  );
  await app.checkRestore(3, { outbox: 0, reopen: true });
  console.log(
    "PASS phone, desktop, local and regional entrances, tall map, revocation and recovery",
  );
} finally {
  await app.close();
}
