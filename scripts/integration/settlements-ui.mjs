import { initializePrintedServices } from "../printed-services.mjs";
import { catalogGear, catalogById } from "../../shared/gear.ts";
import assert from "node:assert/strict";
import { campaign } from "./campaign.mjs";
import { checkWorld } from "./world-client.mjs";

const app = await campaign();
try {
  const dm = await app.login("dm");
  const pc = {
    sessionToken: await app.login("player"),
    characterId: "player-character",
  };
  await app.call("sheet.update", {
    ...pc,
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
  await app.call("world.move", {
    ...pc,
    sessionToken: dm,
    operation: "place",
    expectedVersion: 0,
    target: { hexId: "damocles/J2", siteId: "printed/J2" },
    commandId: "visit",
  });
  const call = (action, options) =>
    app.call(action, { sessionToken: dm, ...options });
  // Even before a directory exists a visitor can speak to a public counter.
  const talk = async (at) => {
    const { thread, revision } = await app.call("chat.read", { ...pc, at });
    await app.call("chat.send", {
      ...pc,
      at,
      thread,
      kind: "say",
      body: "Hello",
      expectedRevision: revision,
      commandId: crypto.randomUUID(),
    });
    const reply = await call("chat.read", {
      characterId: pc.characterId,
      thread,
    });
    assert.equal(reply.place, "Helmfirth");
    assert.equal(reply.speaker, "Circle keeper");
    const roll = {
      characterId: pc.characterId,
      thread,
      kind: "reply",
      body: "",
      expectedRevision: reply.revision,
      dice: { operation: "roll", expression: "2d6+3", visibility: "referee" },
      commandId: "secret",
    };
    const secret = await call("chat.send", roll);
    assert.equal(secret.privateRoll.private, true);
    assert.equal(
      (await app.call("chat.read", { ...pc, thread })).revision,
      reply.revision,
    );
  };
  await talk({
    hexId: "damocles/J2",
    key: "@circle",
    serviceId: "@circle",
    visit: 1,
  });
  assert.equal(
    (await call("world.sites", { query: "Helmfirth" })).sites.length,
    1,
  );
  assert.ok((await initializePrintedServices(call)) > 0);
  assert.equal(await initializePrintedServices(call), 0);
  for (const id of ["e030", "e005", "e007", "e063", "e138", "e128"]) {
    const { revision } = await app.call("gear.read", pc);
    await app.call("gear.change", {
      ...pc,
      expectedRevision: revision,
      commandId: "test-" + id,
      change: { kind: "add", item: catalogGear(catalogById.get(id)) },
    });
  }
  await checkWorld(
    app,
    "player",
    async (ui) => {
      await ui.find(".atlas-art canvas[data-ready=true]");
      await ui.absent(
        ".atlas-index, #atlas-search, .map-character, .regional-reports",
      );
      await ui.locate("J2");
      await ui.find(".regional-explore", "finalized");
      await ui.absent(
        "#atlas-search, .map-character, .regional-reports, .location-info",
      );
      await ui.click(".close-region");
      await ui.absent(".atlas-index");
      for (const w of [1440, 390]) {
        await ui.resize(w);
        await ui.capture("World-" + w, ".atlas-frame");
        await ui.locate("J2");
        await ui.find(".settlement-open", "Visit Helmfirth");
        await ui.capture("Hex-" + w, ".atlas-index");
        if (w === 1440) await ui.click(".close-region");
      }
      await ui.click(".settlement-open", "Visit Helmfirth");
      const capture = async (name, selector = ".settlement-view") => {
        for (const w of [1440, 390]) {
          await ui.resize(w);
          await ui.evaluate(async (sel) => {
            await Promise.all(
              [...document.querySelectorAll(sel + " img")].map((img) =>
                img.decode(),
              ),
            );
          }, selector);
          await ui.capture(name + "-" + w, selector);
        }
      };
      await ui.find(".service-door", "Weaponsmith");
      assert.equal(
        await ui.evaluate(
          () => document.querySelectorAll(".service-door").length,
        ),
        13,
      );
      await capture("Helmfirth");
      for (const [smith, expected] of Object.entries({
        Weaponsmith: ["e030", "e063"],
        Armorer: ["e005", "e007"],
        Blacksmith: ["e030", "e005"],
      })) {
        await ui.click(".service-door", smith);
        await ui.click(".visitor-service button", "Repair");
        await ui.find(".equipment-service select");
        const options = await ui.evaluate(() =>
          [...document.querySelectorAll(".equipment-service select option")]
            .slice(1)
            .map((o) => o.textContent.replace(/^\d+\. /, "")),
        );
        assert.deepEqual(
          options.sort(),
          expected.map((id) => catalogById.get(id).name).sort(),
        );
        if (smith === "Weaponsmith") await capture("Repair");
        await ui.click(".visit-actions .return-services", "Leave " + smith);
      }
      for (const label of [
        "Weaponsmith",
        "Temple",
        "Moneychanger",
        "Teleportation circle",
      ]) {
        await ui.click(".service-door", label);
        const circle = label === "Teleportation circle",
          sel = circle ? ".circle-travel" : ".settlement-view";
        await ui.find(sel + " .talk-link");
        assert.equal(
          await ui.evaluate(
            (sel) => document.querySelectorAll(sel + " .talk-link").length,
            sel,
          ),
          1,
        );
        if (label === "Temple")
          await ui.find(".talk-link", "Request audience/talk");
        if (circle) await ui.find(".circle-fare");
        await capture(label.replaceAll(" ", ""), sel);
        await ui.click(sel + " .talk-link");
        await ui.find(".chat-intro", circle ? "Circle keeper" : label);
        await ui.find(".reference-toggle");
        await ui.find(".scene-roller");
        if (circle) {
          await ui.input(".chat-form textarea", "Draft");
          await ui.input(".scene-roll-input input", "2d6+3");
          await ui.click(".scene-roll-input button");
          await ui.find(".chat-stream", "2d6+3");
          assert.equal(
            await ui.evaluate(
              () => document.querySelector(".chat-form textarea").value,
            ),
            "Draft",
          );
          await ui.input(".chat-form textarea", "");
        }
        await ui.click('[aria-label="Close chats"]');
        assert(
          await ui.evaluate((sel) => {
            const root = document.querySelector(sel);
            const talk = root.querySelector(".talk-link"),
              back = root.querySelector(".return-services");
            return (
              back.getBoundingClientRect().top >=
              talk.getBoundingClientRect().bottom
            );
          }, sel),
        );
        await ui.click(sel + " .return-services", "Leave " + label);
        await ui.find(".service-directory");
      }
      await ui.click(".leave-settlement", "Leave Helmfirth");
      await ui.absent(".atlas-index,.settlement-view");
    },
    "settlements",
  );
  console.log(
    "PASS Helmfirth defaults, open counters, one audience/talk action and return from circle",
  );
  const hexId = "damocles/J2";
  const cells = {};
  for (const [cellKey, name, kind, service, culture] of [
    ["3.3", "Alderbrook", "Village", "Inn", "Lowland"],
    ["6.4", "Northwatch", "Keep", "Training", "Northern"],
    ["4.4", "Quiet Vale", "Town", "Smithy", "Lowland"],
    ["4.5", "Closed Town", "Town", "Inn", "Lowland"],
  ]) {
    const { site } = await call("world.site.save", {
      commandId: crypto.randomUUID(),
      expectedVersion: 0,
      details: {
        hexId,
        cellKey,
        name,
        kind,
        panorama: {
          open: name !== "Closed Town",
          culture,
          entries: [{ id: "counter", type: service }],
        },
      },
    });
    cells[cellKey] = {
      directoryId: site.id,
      siteName: name,
      landmark: kind,
      ...(kind === "Keep" ? { ruled: true } : {}),
      ...(name === "Quiet Vale" ? { access: "private" } : {}),
    };
  }
  const { version, base } = await call("world.editor", { hexId });
  const visit = { ...pc, hexId, visit: 1 };
  const doors = async () => (await app.call("world.local", visit)).settlements;
  await call("world.editor.change", {
    hexId,
    base,
    expectedVersion: version,
    operation: "save",
    draft: { cells },
  });
  assert.deepEqual(
    (await doors()).map((d) => d.name),
    ["Helmfirth"],
  );
  await call("world.editor.change", {
    hexId,
    base,
    expectedVersion: version + 1,
    operation: "publish",
  });
  assert.deepEqual(
    (await doors()).map((d) => d.name),
    ["Helmfirth", "Alderbrook", "Northwatch"],
  );
  await checkWorld(
    app,
    "player",
    async (ui) => {
      await ui.find(".atlas-art canvas[data-ready=true]");
      for (const w of [1440, 390]) {
        await ui.resize(w);
        await ui.locate("J2");
        await ui.find(".settlement-open", "Visit Northwatch");
        await ui.evaluate(async () =>
          Promise.all(
            [...document.querySelectorAll(".settlement-open img")].map((img) =>
              img.decode(),
            ),
          ),
        );
        assert.equal(
          await ui.evaluate(
            () => document.querySelectorAll(".settlement-open").length,
          ),
          3,
        );
        await ui.capture("Settlements-" + w, ".atlas-index");
        for (const [name, label] of [
          ["Helmfirth", "Teleportation circle"],
          ["Alderbrook", "Inn"],
          ["Northwatch", "Training"],
        ]) {
          await ui.click(".settlement-open", "Visit " + name);
          await ui.find(".leave-settlement", "Leave " + name);
          await ui.find(".service-door", label);
          if (name !== "Helmfirth")
            assert.equal(
              await ui.evaluate(() =>
                document
                  .querySelector(".service-directory")
                  .textContent.includes("Teleportation circle"),
              ),
              false,
            );
          if (name === "Northwatch") {
            await ui.click(".leave-settlement", "Leave " + name);
            await ui.absent(".atlas-index,.settlement-view");
          } else {
            await ui.click('[aria-label="Close settlement"]');
            await ui.find(".settlement-options");
          }
        }
      }
    },
    "settlements",
  );
  console.log(
    "PASS printed and published settlements across subhexes, hidden and closed sites excluded, distinct menus, both exits",
  );
} finally {
  await app.close();
}
