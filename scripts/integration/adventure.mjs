// Test browser workflows and a restore using a disposable synthetic campaign.
import assert from "node:assert/strict";
import { campaign } from "./campaign.mjs";
import { travelWorker } from "./travel-fixture.mjs";
import { catalogById, catalogGear } from "../../shared/gear.ts";
import { checkWorld } from "./world-client.mjs";
import { personalBot } from "./personal-bot.mjs";
const { issue, verifyBotCaller } = personalBot();
const app = await campaign("dist", { testBot: true, verifyBotCaller });
console.log("Ready · disposable adventure campaign");
// Let the real Worker commit, then lose only the acknowledgement. Each
// interruption must be resolved with a read, without another submission.
const checked = [];
function interrupt(action) {
  let pending = false;
  app.intercept((event, data) => {
    if (event.action === action && event.status === 200) {
      assert(!pending, "Repeated " + action);
      pending = true;
      return new Response(null, { status: 503 });
    }
    if (
      pending &&
      event.action === "recovery.check" &&
      data.originalAction === action
    ) {
      assert.equal(data.confirmed, true);
      checked.push(action);
      console.log("PASS interrupted save", action);
      app.intercept(undefined);
    }
  });
}
const characterId = "player-character",
  privateNotes = "Only the abbess has a key to the tower.",
  npcLine = "Who rang the bell?",
  assistantLine = "I heard it from the courtyard.",
  note = "The watchman serves the abbess.",
  title = "Dusk at the monastery",
  opening =
    "A lantern flares in the bell tower. Someone pulls the gate shut behind you.",
  secret = "Can I hear anyone behind the door?",
  answer = "You hear two voices arguing about the key.",
  response =
    "“Wait for my signal.” I climb the tower and look for the watchman.";
const desk = async (ui) => {
  await ui.click(".chat-trigger");
  await ui.click(".event-adventures");
  await ui.find(".adventure-setup .scene-scroll");
};
try {
  const dm = await app.login("dm");
  const player = {
    sessionToken: await app.login("player"),
    characterId: "player-character",
  };
  const edit = async (changes, pc = player) =>
    app.call("sheet.update", {
      ...pc,
      section: "basics",
      commandId: crypto.randomUUID(),
      expectedRevision: (await app.call("sheet.read", pc, true)).sheet.revision,
      changes,
    });
  const stats = {
    strength: 18,
    intelligence: 14,
    wisdom: 12,
    dexterity: 16,
    constitution: 15,
    charisma: 11,
    currentHp: 8,
    maximumHp: 8,
    armorClass: 0,
    race: "Human",
    alignment: "Neutral",
  };
  await edit(stats);

  await checkWorld(
    app,
    "dm",
    async (ui) => {
      // Retain recovery of a private draft saved before player proposals.
      await app.call("adventure.prepare", {
        sessionToken: dm,
        id: "monastery",
        state: "draft",
        expectedVersion: 0,
        scene: {
          title: "Private draft",
          body: "",
          prompt: "",
          cue: "",
          notes: "",
          location: "",
        },
      });
      await desk(ui);
      await ui.input(".scene-pick select", "monastery");
      await ui.input(".scene-columns section:first-child input", title);
      await ui.input(".scene-columns section:first-child textarea", opening);
      await ui.input(
        ".scene-columns section:first-child label:last-child textarea",
        "What do you do?",
      );
      await ui.input(".scene-private input", "M4 · Old monastery");
      await ui.input(
        ".scene-private textarea",
        "When the traveler slips through the gate at dusk",
      );
      await ui.input(".scene-private label:last-of-type textarea", note);
      await ui.click(".adventure-setup button", "Save draft");
      await ui.find(".adventure-setup", "Draft saved privately");
      await ui.click('[aria-label="Close adventures"]');
    },
    "adventure",
  );
  assert.equal(
    (
      await app.call("chat.list", {
        sessionToken: player.sessionToken,
        view: "active",
      })
    ).active,
    0,
  );
  assert.equal(
    await app.db
      .prepare(
        "SELECT count(*) n FROM character_commitments WHERE released_at IS NULL",
      )
      .first("n"),
    0,
  );
  const { drafts } = await app.call("adventure.desk", { sessionToken: dm });
  console.log("PASS private preparation");
  assert.equal(drafts[0].scene.notes, note);
  await app.call("world.move", {
    sessionToken: dm,
    characterId,
    expectedVersion: 0,
    operation: "place",
    commandId: "place",
    target: { hexId: "damocles/L3" },
  });
  await app.call("finance.read", player);
  await app.call("gear.change", {
    ...player,
    expectedRevision: 0,
    commandId: "pack-food",
    change: { kind: "add", item: catalogGear(catalogById.get("e138")) },
  });
  const trip = {
    ...player,
    expectedVersion: 1,
    target: { hexId: "damocles/M4" },
    via: [],
  };
  const { fastest } = await app.call("world.route", trip);
  await app.call("world.walk", {
    ...trip,
    signature: fastest.signature,
    operation: "start",
    prefer: false,
    commandId: "depart",
  });
  const inspect = () => app.call("world.location", player);
  const { walk } = await inspect();
  await checkWorld(
    app,
    "dm",
    async (ui) => {
      await desk(ui);
      await ui.input(".scene-pick select", drafts[0].id);
      await ui.find(".scene-columns");
      assert.match(
        await ui.evaluate(
          () => document.querySelector(".scene-private input").value,
        ),
        /M4/,
      );
      await ui.input(".scene-target select", characterId);
      await ui.click(".scene-start", "Review opening");
      await ui.find(".adventure-setup [role=alert]", "still traveling");
      await ui.resize(390);
      assert(
        await ui.evaluate(() => {
          const d = document.querySelector(".scene-scroll");
          return d.scrollWidth <= d.clientWidth + 2;
        }),
      );
    },
    "adventure",
  );
  const advance = await travelWorker();
  await advance(app.db, walk.arrival + 86400000, (sides) => sides);
  assert.equal((await inspect()).current.hexId, "damocles/M4");
  const ready = await app.call("character.availability", player, true);
  assert(ready.access.mapAdventure, ready.access.blockers.join(" "));
  const other = {
    sessionToken: await app.login("other"),
    characterId: "other-character",
  };
  async function register(name, sessionToken) {
    const { character } = await app.call("character.register", {
      name,
      sessionToken,
      scores: {
        strength: 16,
        intelligence: 14,
        wisdom: 12,
        dexterity: 16,
        constitution: 15,
        charisma: 11,
      },
      classes: [{ label: "Fighter", level: 1 }],
      clientMutationId: crypto.randomUUID(),
    });
    return { sessionToken, characterId: character.characterId };
  }
  const hilda = await register("Hilda", player.sessionToken);
  await app.call("finance.read", hilda);
  await app.call("gear.change", {
    ...hilda,
    expectedRevision: 0,
    commandId: "equip-hilda",
    change: {
      kind: "add",
      item: { ...catalogGear(catalogById.get("e063")), location: "equipped" },
    },
  });
  const excluded = await register("Ansel", other.sessionToken);
  const board = (who) => app.call("world.party", who);
  const change = async (who, operation, extra = {}) =>
    app.call("world.party.change", {
      ...who,
      stamp: (await board(who)).stamp,
      operation,
      commandId: crypto.randomUUID(),
      ...extra,
    });
  for (const companion of [other, hilda, excluded]) {
    await app.call("world.move", {
      sessionToken: dm,
      characterId: companion.characterId,
      expectedVersion: 0,
      operation: "place",
      commandId: crypto.randomUUID(),
      target: { hexId: "damocles/M4" },
    });
    if (companion !== excluded)
      await edit({ ...stats, strength: 16 }, companion);
    const { sheet } = await app.call("sheet.read", companion, true);
    await change(player, "invite", { name: sheet.name });
    await change(companion, "accept", {
      invite: (await board(companion)).invitations[0].id,
    });
  }
  assert.equal(
    (
      await app.call("chat.list", {
        sessionToken: player.sessionToken,
        view: "active",
      })
    ).active,
    0,
  );
  await checkWorld(
    app,
    "dm",
    async (ui) => {
      await desk(ui);
      await ui.input(".scene-pick select", drafts[0].id);
      await ui.input(".scene-target select", characterId);
      await ui.find(".scene-party", "Ansel");
      await ui.click(".scene-start", "Review opening");
      await ui.find(".scene-party [role=alert]", "Ansel");
      await ui.click(".scene-party label", "Ansel");
      await ui.find(".scene-party", "3 of 4");
      await ui.evaluate(() =>
        document.querySelector(".scene-party").scrollIntoView({ block: "end" }),
      );
      await ui.capture("desktop", ".adventure-setup");
      for (const width of [390, 1366]) {
        await ui.resize(width);
        assert(
          await ui.evaluate(async () => {
            const panel = document.querySelector(".adventure-setup");
            const scroll = panel.querySelector(".scene-scroll");
            scroll.scrollTop = scroll.scrollHeight;
            await new Promise(requestAnimationFrame);
            const box = panel.getBoundingClientRect();
            const header = panel
              .querySelector("header")
              .getBoundingClientRect();
            const action = panel
              .querySelector(".scene-start")
              .getBoundingClientRect();
            return (
              header.top >= box.top - 1 &&
              action.bottom <= box.bottom + 1 &&
              scroll.scrollWidth <= scroll.clientWidth + 1 &&
              document
                .elementFromPoint(action.left + 10, action.top + 10)
                .closest(".scene-start") !== null
            );
          }),
          "Header, roster or review button clipped at " + width,
        );
        if (width === 390) await ui.capture("party-mobile", ".adventure-setup");
      }
      await ui.click(".scene-start", "Review opening");
      await ui.find(".scene-preview", opening);
      await ui.find(".scene-preview", "Staying behind · Ansel");
      await ui.find(".scene-leader", "Test player has 24 hours");
      await ui.absent(".scene-responders");
      await ui.capture("review", ".adventure-setup");
      assert(
        !(
          await ui.evaluate(
            () => document.querySelector(".scene-preview").innerText,
          )
        ).includes(note),
      );
      interrupt("adventure.open");
      await ui.click(".scene-start", "Open adventure");
      await ui.find(".chat-stream", opening);
      await ui.click(".chat-bio summary", "Private notes");
      await ui.find(".chat-bio", note);
      await ui.input(".adventure-notes textarea", privateNotes);
      await ui.click(".adventure-notes button", "Save notes");
      await ui.find(".adventure-notes:not(:has(button))");
      await ui.find(".reference-toggle small", "HP");
      await ui.capture("referee-notes", ".chat-window");
    },
    "adventure",
  );
  const thread = "adventure:" + drafts[0].id;
  const base = { ...player, thread };
  const page = await app.call("chat.read", base);
  assert.equal(page.revision, 1);
  assert(!JSON.stringify(page).includes(privateNotes));
  assert.equal(page.participants.length, 3);
  assert.equal(page.scene.number, 1);
  assert.equal(page.scene.leaderId, player.characterId);
  assert.equal(page.scene.clock.due, page.lines[0].at + 86400000);
  assert(!JSON.stringify(page).includes("Ansel"));
  await app.call("chat.read", { ...excluded, thread }, false, 403);
  await change(player, "disband");
  assert.equal((await board(other)).members.length, 0);
  assert.equal(
    (await app.call("chat.read", { ...other, thread })).participants.length,
    3,
  );
  await app.call("chat.send", {
    ...other,
    thread,
    expectedRevision: 1,
    kind: "say",
    commandId: "scout",
    body: "I watch the door.",
  });
  assert(!JSON.stringify(page).includes(note));
  await checkWorld(
    app,
    "player",
    async (ui) => {
      await ui.click(".chat-trigger");
      await ui.click(".chat-row", title);
      await ui.find(".chat-stream", opening);
      await ui.absent(".chat-end");
      await ui.find(".chat-theirs", "I watch the door.");
      await ui.find(".scene-tracker summary", "Reply as");
      assert.equal(
        await ui.evaluate(
          () => document.querySelector(".scene-links select").value,
        ),
        characterId,
      );
      await ui.capture("mobile", ".chat-window");
      await ui.input(".scene-links select", hilda.characterId);
      assert.equal(
        await ui.evaluate(
          () => document.querySelector(".scene-links select").value,
        ),
        hilda.characterId,
      );
      await ui.find('.chat-controls [title="To the party and DM"]');
      await ui.absent(".scene-modes");
      await ui.input(".chat-form textarea", response);
      await ui.click(".scene-whisper input");
      const draft = () =>
        ui.evaluate(() => document.querySelector(".chat-form textarea").value);
      assert.equal(await draft(), "");
      await ui.input(".chat-form textarea", secret);
      await ui.input(".scene-links select", player.characterId);
      assert.equal(await draft(), "");
      await ui.input(".scene-links select", hilda.characterId);
      assert.equal(await draft(), secret);
      await ui.click(".scene-whisper input");
      assert.equal(await draft(), response);
      await ui.capture("companion", ".chat-window");
      await ui.input(".scene-roll-input input", "2d6+3");
      const beforeHp = (await app.call("chat.read", base)).revision;
      await ui.click(".reference-toggle", "Character sheet");
      await ui.find(".reference-identity button", "Hilda");
      await ui.find(".reference-identity button", "Fighter 1");
      await ui.absent(".reference-full");
      await ui.find(".reference-body summary", "Saving throws");
      await ui.find(".reference-body details", "Speed factor");
      await ui.find(".reference-body .hp-value", "8 / 8");
      for (const width of [320, 430, 390]) {
        await ui.resize(width);
        assert(
          await ui.evaluate(() => {
            const panel = document.querySelector(".reference-drawer");
            const handle = panel.querySelector(".reference-close");
            return (
              panel.open &&
              panel.scrollWidth <= panel.clientWidth + 1 &&
              handle.textContent.trim() === "" &&
              !handle.querySelector("svg") &&
              getComputedStyle(handle).outlineStyle === "none" &&
              getComputedStyle(handle, "::before").outlineStyle === "none" &&
              handle.getBoundingClientRect().height >= 44
            );
          }),
        );
      }
      await ui.capture("reference-mobile", ".reference-drawer");
      await ui.click(".reference-body .hp-value");
      await ui.input(".reference-body .hp-edit input", "5");
      assert(
        await ui.evaluate(() => {
          const form = document.querySelector(".reference-body .hp-edit");
          return (
            form.querySelector("input").offsetTop ===
            form.querySelector('[aria-label="Cancel HP edit"]').offsetTop
          );
        }),
        "Keep the HP edit on one line",
      );
      await ui.capture("reference-hp", ".reference-drawer");
      await ui.click('.reference-body [aria-label="Save HP"]');
      await ui.find(".reference-body .hp-value", "5 / 8");
      assert.equal(
        (await app.call("sheet.read", hilda, true)).sheet.fields.currentHp,
        5,
      );
      assert.equal(
        (await app.call("sheet.read", player, true)).sheet.fields.currentHp,
        8,
      );
      assert.equal((await app.call("chat.read", base)).revision, beforeHp);
      await ui.click(".reference-identity button", "Hilda");
      await ui.find(".scene-sheet .sheet-paper");
      await ui.find(".scene-sheet .sheet-paper", "Hilda");
      await ui.find(".scene-sheet .hp-value", "5 / 8");
      assert(
        await ui.evaluate(() => {
          const d = document.querySelector(".scene-sheet");
          return d.scrollWidth <= d.clientWidth + 2;
        }),
      );
      await ui.click(".scene-sheet button", "Back to reference");
      await ui.click(".reference-close");
      await ui.find(".reference-toggle", "HP 5/8");
      await ui.resize(1366);
      await ui.click(".reference-toggle");
      await ui.find(".reference-body .hp-value", "5 / 8");
      await ui.capture("reference-player", ".chat-window");
      await ui.click(".reference-close");
      await ui.resize(390);
      assert.equal(
        await ui.evaluate(
          () => document.querySelector(".scene-roll-input input").value,
        ),
        "2d6+3",
      );
      await ui.input(".scene-roll-input input", "");
      assert.equal(
        await ui.evaluate(
          () => document.querySelector(".chat-form textarea").value,
        ),
        response,
      );
      await ui.click(".chat-form .chat-send");
      await ui.find(".chat-stream .chat-mine", response);
      await ui.click(".scene-whisper input");
      assert.equal(await draft(), secret);
      await ui.find(".chat-controls", "DM and assistant only");
      await ui.capture("private-draft", ".chat-window");
      interrupt("chat.send");
      await ui.click(".chat-form .chat-send", "Send privately");
      await ui.find('.chat-stream [data-mode="private"]', secret);
      await ui.capture("player", ".chat-window");
    },
    "adventure",
  );
  await app.call("chronicle.delegate", {
    sessionToken: dm,
    commandId: crypto.randomUUID(),
    enabled: true,
    expectedRevision: 0,
  });
  const tool = async (name, args, expectConflict = false) => {
    const input = { grantRevision: 1, ...args };
    const rpc = await app.bot(
      { id: 1, method: "tools/call", params: { name, arguments: input } },
      200,
      { proof: issue(input, {}, name) },
    );
    if (expectConflict) {
      assert.equal(rpc.result?.isError, true);
      return;
    }
    assert(
      rpc.result && !rpc.result.isError,
      JSON.stringify(rpc).slice(0, 450),
    );
    return rpc.result.structuredContent;
  };

  const convo = await tool("lookupCampaign", {
    topic: "chat",
    recordId: thread,
  });
  assert.equal(convo.data.service, "Adventure");
  assert.equal(convo.data.participants.length, 3);
  assert.equal(convo.data.lines.at(-1).characterId, hilda.characterId);
  assert.equal(convo.data.lines.at(-2).body, response);
  assert.equal(convo.data.lines.at(-1).privateWith, hilda.characterId);
  assert.equal(convo.data.scene.leaderId, player.characterId);
  assert.equal(convo.data.scene.clock.lastPostAt, null);
  assert(!JSON.stringify(convo).includes(note));
  assert(!JSON.stringify(convo).includes(privateNotes));
  const reply = {
    channel: "chat",
    thread,
    turn: 4,
    commandId: "narrate",
    body: answer,
  };
  const result = await tool("replyToPlayer", reply);
  assert.deepEqual(await tool("replyToPlayer", reply), result);
  assert.equal(
    (await app.call("chat.read", base)).lines.at(-1).body,
    reply.body,
  );
  const companion = { ...other, thread };
  const visible = await app.call("chat.read", companion);
  assert.equal(visible.revision, 3);
  assert.equal(visible.lines.at(-1).body, response);
  assert(!JSON.stringify(visible).includes(secret));
  assert(!JSON.stringify(visible).includes(answer));
  assert.equal(
    await app.db
      .prepare(
        "SELECT count(*) n FROM character_commitments WHERE released_at IS NULL AND source_id=?",
      )
      .bind(thread)
      .first("n"),
    3,
  );
  await checkWorld(
    app,
    "dm",
    async (ui) => {
      await ui.click(".chat-trigger");
      await ui.click(".chat-row", title);
      await ui.find(".chat-stream", reply.body);
      await ui.find(".scene-tracker summary", "Waiting for Test player");
      await ui.click(".scene-tracker summary");
      await ui.find(".scene-tracker", "Only Test player needs to reply.");
      await ui.capture("tracker", ".chat-window");
      await ui.click(".scene-tracker summary");
      await ui.find(".chat-controls", "To Hilda only");
      await ui.input(".chat-form textarea", "One voice is familiar.");
      await ui.input(".scene-audience", "");
      assert.equal(
        await ui.evaluate(
          () => document.querySelector(".chat-form textarea").value,
        ),
        "",
      );
      await ui.click(".scene-answer", "Reply privately");
      await ui.find(".chat-controls", "To Hilda only");
      await ui.capture("referee", ".chat-window");
      await ui.click(".chat-form .chat-send", "Send privately");
      await ui.find(
        '.chat-stream [data-mode="private"]',
        "One voice is familiar.",
      );
      await ui.input(".scene-audience", ":rule");
      await ui.input(".chat-form textarea", "The lantern goes out.");
      await ui.find(".scene-instruction", "Wait for Test player");
      assert(
        await ui.evaluate(
          () => document.querySelector(".chat-form .chat-send").disabled,
        ),
      );
      await ui.capture("warning", ".chat-window");
      await app.call("chat.send", {
        ...base,
        kind: "whisper",
        expectedRevision: 6,
        commandId: "signal",
        body: "I give the signal.",
      });
      await ui.find(".scene-tracker summary", "Test player last posted");
      await ui.find(".scene-instruction", "Ask Test player a new question");
      assert.equal(
        await ui.evaluate(
          () => document.querySelector(".chat-form textarea").value,
        ),
        "The lantern goes out.",
      );
      await ui.click(".chat-form .chat-send", "Publish ruling");
      await ui.find(".chat-stream", "The lantern goes out.");
      await ui.find(".chat-intro", "Scene 2");
      await ui.input(".scene-audience", ":ask");
      await ui.find(".scene-instruction", "Test player gets 24 hours");
      await ui.input(".chat-form textarea", "Can you reach the bell rope?");
      await ui.capture("request", ".chat-window");
      await ui.click(".chat-form .chat-send", "Ask Test player");
      await ui.find(".scene-tracker summary", "Waiting for Test player");
      const progress = await app.call("chat.read", base);
      assert.equal(progress.scene.leaderId, player.characterId);
      assert.equal(progress.scene.clock.lastPostAt, null);
      assert.equal(
        (await app.call("chat.read", companion)).scene.clock,
        undefined,
      );
      await app.call("chat.send", {
        ...base,
        kind: "whisper",
        expectedRevision: progress.revision,
        body: "I pull the frayed rope.",
        commandId: "rope",
      });
      await ui.find(".scene-tracker summary", "Test player last posted");
      const ruling = {
        channel: "chat",
        thread,
        turn: 10,
        commandId: "bell",
        body: "The bell sounds.",
        sceneTurn: { operation: "rule" },
      };
      const ruled = await tool("replyToPlayer", ruling);
      assert.deepEqual(await tool("replyToPlayer", ruling), ruled);
      await ui.find(".chat-intro", "Scene 3");
      await ui.capture("advance", ".chat-window");
      const before = await app.call("chat.read", companion);
      await ui.input(".chat-form textarea", "Hilda, roll to hit.");
      await ui.click(".scene-dice-presets button", "2d6");
      await ui.find('.chat-stream [data-mode="private"] .scene-result', "2d6");
      assert.deepEqual(
        (await app.call("chat.read", companion)).lines,
        before.lines,
      );
      assert.equal(
        await ui.evaluate(
          () => document.querySelector(".chat-form textarea").value,
        ),
        "Hilda, roll to hit.",
      );
      await ui.click(".chat-form .chat-send", "Send");
      await ui.find(".chat-stream", "Hilda, roll to hit.");
      await ui.capture("table-dm", ".chat-window");
      await ui.absent(".chat-end");
      await ui.find('.scene-roll-input input[placeholder="custom roll"]');
      await ui.input(".scene-roll-input input", "1d20-1");
      await ui.input(".chat-form textarea", "The sentry ducks.");
      await ui.capture("table-modifier", ".chat-window");
      await ui.click(".scene-roll-input button", "Roll");
      await ui.find(
        '.chat-stream article:last-child[data-mode="private"] .scene-faces',
        "Modifier -1",
      );
      const shared = await app.call("chat.read", companion);
      assert.equal(shared.lines.at(-1).body, "Hilda, roll to hit.");
      assert.equal(shared.revision, before.revision + 1);
      assert.equal(
        await ui.evaluate(
          () => document.querySelector(".chat-form textarea").value,
        ),
        "The sentry ducks.",
      );
      await ui.click(".scene-roll-options input[type=checkbox]");
      await ui.click(".scene-dice-presets button", "d20");
      await ui.find(
        '.chat-stream article:last-child[data-mode="dice"] .scene-result',
        "1d20",
      );
      await ui.resize(390);
      await ui.capture("table-mobile-dm", ".chat-window");
      await ui.input(".scene-audience", ":npc");
      assert.equal(
        await ui.evaluate(
          () => document.querySelector(".chat-form textarea").value,
        ),
        "",
      );
      await ui.input(".scene-speaker", "The sentry");
      await ui.input(".chat-form textarea", npcLine);
      await ui.capture("npc-mobile", ".chat-window");
      await ui.click(".chat-form .chat-send", "Send");
      await ui.find(".chat-stream article:last-child strong", "The sentry");
      await ui.input(".scene-audience", "");
      assert.equal(
        await ui.evaluate(
          () => document.querySelector(".chat-form textarea").value,
        ),
        "The sentry ducks.",
      );
    },
    "adventure",
  );
  const afterDM = await app.call("chat.read", { ...base, sessionToken: dm });
  assert.equal(afterDM.refereeNotes.notes, privateNotes);
  assert.equal(afterDM.lines.at(-1).npcName, "The sentry");
  const npcReply = {
    channel: "chat",
    thread,
    turn: afterDM.revision,
    commandId: "assistant-npc",
    body: assistantLine,
    npcName: "Brother Alden",
  };
  await tool(
    "replyToPlayer",
    { ...npcReply, commandId: "stale-assistant", turn: afterDM.revision - 1 },
    true,
  );
  const npcResult = await tool("replyToPlayer", npcReply);
  assert.equal(npcResult.revision, afterDM.revision + 1);
  assert.deepEqual(await tool("replyToPlayer", npcReply), npcResult);
  const dialogue = await tool("lookupCampaign", {
    topic: "chat",
    recordId: thread,
  });
  assert.equal(dialogue.data.lines.at(-1).npcName, "Brother Alden");
  assert(!JSON.stringify(dialogue).includes(privateNotes));
  await checkWorld(
    app,
    "player",
    async (ui) => {
      await ui.click(".chat-trigger");
      await ui.click(".chat-row", title);
      await ui.find(".chat-stream article:last-child strong", "Brother Alden");
      await ui.find(".reference-toggle small", "HP");
      await ui.absent(".adventure-notes");
      await ui.capture("npc-player", ".chat-window");
      await ui.find(".chat-stream", "Hilda, roll to hit.");
      await ui.resize(390);
      await ui.input(".scene-links select", hilda.characterId);
      await ui.click(".scene-dice-presets button", "d20");
      await ui.find(".chat-stream article:last-child strong", "Hilda");
      await ui.input(".chat-form textarea", "2d6+3");
      await ui.input(".scene-roll-input input", "2d6+3");
      await ui.click(".chat-form .chat-send", "Send");
      await ui.find(".chat-stream article:last-child p", "2d6+3");
      assert.equal(
        await ui.evaluate(
          () => document.querySelector(".scene-roll-input input").value,
        ),
        "2d6+3",
      );
      await ui.capture("table-expression", ".chat-window");
      interrupt("chat.send");
      await ui.click(".scene-roll-input button", "Roll");
      await ui.find(".scene-faces", "Modifier +3");
      assert.equal(
        await ui.evaluate(
          () => document.querySelector(".chat-form textarea").value,
        ),
        "",
      );
      await ui.capture("table-player", ".chat-window");
      assert.equal(
        await ui.evaluate(
          () => document.querySelector(".scene-roll-input input").value,
        ),
        "",
      );
      await ui.input(".scene-links select", characterId);
      await ui.input(".chat-form textarea", "I keep watch.");
      await ui.click(".scene-dice-presets button", "d100");
      await ui.find(".chat-stream article:last-child .scene-result", "1d100");
      assert.equal(
        await ui.evaluate(
          () => document.querySelector(".chat-form textarea").value,
        ),
        "I keep watch.",
      );
      assert(
        await ui.evaluate(() => {
          const chat = document.querySelector(".chat-window");
          return (
            !chat.querySelector('[data-mode="private"] .scene-result') &&
            !chat.querySelector(".pending-rolls") &&
            chat.scrollWidth <= chat.clientWidth + 2
          );
        }),
      );
      await ui.capture("table-results", ".chat-window");
    },
    "adventure",
  );
  const referee = { ...base, sessionToken: dm };
  const rolled = await app.call("chat.read", referee);
  assert.equal(rolled.lines.at(-2).dice.characterId, hilda.characterId);
  assert.equal(rolled.lines.at(-2).dice.expression, "2d6+3");
  const { faces, total } = rolled.lines.at(-2).dice;
  assert.equal(total, faces[0] + faces[1] + 3);
  const penalty = rolled.lines.find(
    (l) => l.dice?.expression === "1d20-1",
  ).dice;
  assert.equal(penalty.total, penalty.faces[0] - 1);
  assert(penalty.private);
  assert.equal(rolled.lines.at(-1).dice.characterId, characterId);
  assert.equal(rolled.lines.at(-1).dice.expression, "1d100");
  const ask = {
    channel: "chat",
    thread,
    turn: rolled.revision,
    commandId: "request-roll",
    body: "",
    dice: {
      operation: "request",
      characterId,
      expression: "1d20",
      purpose: "Listen for footsteps",
    },
  };
  const asked = await tool("replyToPlayer", ask);
  assert.deepEqual(await tool("replyToPlayer", ask), asked);
  const lookup = await tool("lookupCampaign", {
    topic: "chat",
    recordId: thread,
  });
  assert.equal(lookup.data.rollRequests.length, 1);
  assert.equal(
    lookup.data.lines.at(-1).dice.requestId,
    lookup.data.rollRequests[0].requestId,
  );
  for (const pc of [player, other, hilda]) {
    const { sheet } = await app.call("sheet.read", pc, true);
    if (sheet.classes[0].xp == null) {
      const book = await app.call("progress.read", pc);
      await app.call("progress.change", {
        ...pc,
        sheetRevision: book.sheetRevision,
        expectedRevision: book.revision,
        commandId: crypto.randomUUID(),
        change: { kind: "start", slot: 1, amount: 0 },
      });
    }
  }
  assert.deepEqual(
    (await app.call("chat.read", referee)).lines.slice(0, -1),
    rolled.lines,
  );
  assert.equal(
    (await app.call("chat.read", referee)).refereeNotes.notes,
    privateNotes,
  );
  await checkWorld(
    app,
    "dm",
    async (ui) => {
      await ui.click(".chat-trigger");
      await ui.click(".chat-row", title);
      await ui.find(".pending-rolls", "Listen for footsteps");
      await ui.input(".chat-form textarea", "I keep my shield up.");
      await ui.input(".scene-roll-input input", "2d6-1");
      await ui.click(".reference-toggle", "Character sheet");
      await ui.find(".reference-side .reference-body");
      await ui.input(".scene-links select", hilda.characterId);
      await ui.find(".reference-side h3", "Hilda");
      await ui.find(".reference-stats", "5 / 8");
      await ui.absent(".reference-body .hp-value");
      await ui.input(".scene-links select", characterId);
      await ui.find(".reference-side h3", "Test player");
      await ui.find(".reference-stats", "8 / 8");
      await ui.find(".pending-rolls", "Listen for footsteps");
      await ui.capture("reference-desktop", ".chat-window");
      await ui.click(".reference-close");
      assert.deepEqual(
        await ui.evaluate(() => [
          document.querySelector(".chat-form textarea").value,
          document.querySelector(".scene-roll-input input").value,
        ]),
        ["I keep my shield up.", "2d6-1"],
      );
      await ui.click(".pending-rolls button", "Roll for Test player");
      await ui.find(
        ".chat-stream article:last-child .scene-result",
        "for Test player",
      );
      await ui.absent(".chat-end");
      await ui.click('[aria-label="Close chats"]');
      await desk(ui);
      await ui.find(".adventure-card", title);
      await ui.find(".adventure-card", "Roll to review");
      await ui.capture("adventure-card", ".adventure-setup");
      await ui.click(".adventure-card .adventure-end", "End adventure");
      await ui.click(".adventure-end-confirm button", "Cancel");
      await ui.find(".adventure-card .adventure-end");
      assert.notEqual((await app.call("chat.read", companion)).kind, "end");
      await ui.resize(390);
      await ui.click(".adventure-card .adventure-end", "End adventure");
      await ui.find(".adventure-end-confirm input[type=date]");
      await ui.input(".ending-totals label:first-child input", "300");
      await ui.input(".ending-totals label:nth-child(3) input", "48");
      await ui.input(
        ".adventure-end-confirm label:last-child textarea",
        "Silver cup",
      );
      await ui.capture("ending-mobile", ".adventure-setup");
      await ui.click(".adventure-end-confirm button", "Review ending");
      await ui.find(".adventure-end-confirm", "100 each");
      await ui.capture("adventure-confirm", ".adventure-setup");
      interrupt("adventure.finish");
      await ui.click(".adventure-end-confirm button", "Confirm end");
      await ui.find(".adventure-setup footer", "has ended");
      await ui.absent(".adventure-card");
    },
    "adventure",
  );
  const transcript = await app.call("chat.read", companion);
  assert.equal(transcript.kind, "end");
  const dice = transcript.lines.filter((l) => l.dice);
  assert.equal(dice.length, 6);
  assert.equal(
    dice.at(-1).dice.requestId,
    lookup.data.rollRequests[0].requestId,
  );
  assert(dice.every((line) => !line.dice.private));
  assert.deepEqual(
    transcript.lines
      .slice(3)
      .filter((l) => !l.dice)
      .map((l) => l.body),
    [
      "The lantern goes out.",
      "Can you reach the bell rope?",
      "The bell sounds.",
      "Hilda, roll to hit.",
      npcLine,
      assistantLine,
      "2d6+3",
      "Adventure concluded.",
    ],
  );
  assert.equal(
    await app.db
      .prepare(
        "SELECT count(*) n FROM character_commitments WHERE released_at IS NULL AND source_id=?",
      )
      .bind(thread)
      .first("n"),
    0,
  );
  assert.equal(transcript.conclusion.coins.gp, 48);
  assert.deepEqual(
    transcript.conclusion.shares.map((p) => p.xp),
    [100, 100, 100],
  );
  await checkWorld(
    app,
    "player",
    async (ui) => {
      await ui.resize(390);
      await ui.click(".chat-trigger");
      await ui.click(".chat-row", title);
      await ui.find(".adventure-after", "Party awards");
      await ui.find(".chat-stream", "Silver cup");
      await ui.find(".reference-toggle", "Character sheet");
      await ui.capture("ending-player", ".chat-window");
      await ui.click(".adventure-return button", "Choose where");
      await ui.input(".adventure-return input", "I5");
      await ui.find(".adventure-return", "Return · I5");
      await ui.capture("ending-return", ".chat-window");
      interrupt("adventure.return");
      await ui.click(".adventure-return button", "Return · I5");
      await ui.find(".adventure-after", "Return confirmed");
      assert.equal(
        (await app.call("world.location", hilda)).current.hexId,
        "damocles/I5",
      );
      await ui.input(".adventure-after textarea", "I will carry the cup.");
      interrupt("adventure.discuss");
      await ui.click(".adventure-after form button", "Send");
      await ui.find(".chat-stream", "I will carry the cup.");
      await ui.capture("ending-chat", ".chat-window");
    },
    "adventure",
  );
  assert.deepEqual(checked, [
    "adventure.open",
    "chat.send",
    "chat.send",
    "adventure.finish",
    "adventure.return",
    "adventure.discuss",
  ]);
  const finalChat = await app.call("chat.read", companion);
  assert.equal(finalChat.lines.at(-1).body, "I will carry the cup.");
  await app.checkRestore(5, {
    reopen: true,
    outbox: await app.db
      .prepare("SELECT count(*) AS n FROM notification_outbox")
      .first("n"),
  });
  assert.deepEqual(
    (await app.call("chat.read", companion)).lines,
    finalChat.lines,
  );
  assert.deepEqual(
    (await app.call("chat.read", referee)).conclusion,
    transcript.conclusion,
  );
  assert.equal(
    (await app.call("chat.read", referee)).refereeNotes.notes,
    privateNotes,
  );
  assert.equal(
    (await app.call("world.location", hilda)).current.hexId,
    "damocles/I5",
  );
  await app.call(
    "adventure.return",
    { ...hilda, thread, commandId: "pick-again", hexId: "damocles/M4" },
    false,
    409,
  );
  // Each login has its own public cursor. Two real clients reply together
  // after a restart. Only the stale client needs to read the winning turn.
  const racers = await Promise.all(
    [base, companion].map(async (pc, i) => ({
      ...pc,
      commandId: "race-" + i,
      body: ["Keep the cup.", "Take the silver."][i],
      expectedRevision: (await app.call("chat.read", pc)).revision,
    })),
  );
  const results = await Promise.all(
    racers.map((turn) =>
      app.call("adventure.discuss", turn, false, [200, 409]),
    ),
  );
  assert.equal(results.filter((r) => r.ok).length, 1);
  const stale = racers[results.findIndex((r) => !r.ok)];
  const latest = await app.call(
    "chat.read",
    stale.characterId === base.characterId ? base : companion,
  );
  await app.call("adventure.discuss", {
    ...stale,
    expectedRevision: latest.revision,
  });
  const resumed = await app.call("chat.read", companion);
  assert.equal(resumed.kind, "end");
  assert.deepEqual(resumed.conclusion, transcript.conclusion);
  assert.deepEqual(
    resumed.lines
      .slice(-2)
      .map((l) => l.body)
      .sort(),
    racers.map((r) => r.body).sort(),
  );
  console.log("PASS simultaneous replies after restore and one return per PC");
  console.log(
    "PASS private preparation and notes, roster, mobile sheet, freeform conversation, DM and assistant NPC speech, restore, leader clock, private leader post, assistant advance, shared and private dice, pending rolls, conclusion, XP, return and discussion",
  );
} finally {
  await app.close();
}
