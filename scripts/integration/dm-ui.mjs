// Exercise DM navigation in an isolated synthetic campaign.
import assert from "node:assert/strict";
import { campaign } from "./campaign.mjs";
import { checkWorld } from "./world-client.mjs";
import { prepareTrip } from "./travel-fixture.mjs";
const app = await campaign();
try {
  const { dm, sessionToken, characterId } = await prepareTrip(app);
  const call = (action, data) =>
    app.call(action, { sessionToken: dm, ...data });
  await app.call("world.explore", {
    characterId,
    sessionToken,
    hexId: "damocles/M4",
    visit: 1,
    commandId: "ask-for-map",
  });
  await call("world.fact", {
    characterId,
    place: { hexId: "damocles/M4", cellKey: "4.4" },
    terrain: "Forest",
    description: "A wooded valley.",
    activity: "",
    observable: false,
    expectedVersion: 0,
  });
  await app.db.batch([
    app.db.prepare(
      "UPDATE territories SET data=json_set(data,'$.hexNumber','M4','$.name','Alder Wood') WHERE id='territory'",
    ),
    app.db.prepare(
      "INSERT INTO geo_territories VALUES('territory','damocles/M4')",
    ),
  ]);
  await call("mail.send", {
    commandId: "ford",
    subject: "The ford at dusk",
    body: "Look for the blue lantern.",
    from: { voice: "dm" },
    to: { playerId: "player", characterId },
  });
  for (const [id, title, publish] of [
    ["west", "The bridge reopens", true],
    ["watch", "A letter from the watch", false],
  ]) {
    await call("rulings.save", {
      commandId: id,
      publish,
      record: {
        id: "event-" + id,
        revision: 0,
        characterId,
        playerId: "player",
        answerId: null,
        title,
        situation: "The ford is unsafe.",
        location: "Stonebridge",
        notes: "Private ruling notes",
        outcome: "The ferryman signals to the watch.",
        fee: null,
      },
    });
  }
  const requests = await call("decisions.list", { home: true, filter: "all" });
  assert.equal(requests.counts.exploration, 1);
  assert.equal(requests.counts.ruling, 0);
  assert.equal(requests.counts.review, 1);
  const query = { section: "log", includeResolved: true };
  const log = await call("chronicle.list", query);
  assert(
    log.items.some(
      (i) => i.kind === "thread" && i.title === "The ford at dusk",
    ),
  );
  assert(
    log.items.some(
      (i) => i.kind === "entry" && i.title === "The bridge reopens",
    ),
  );
  assert(!JSON.stringify(log).includes("Private ruling notes"));
  assert.deepEqual(
    (await call("chronicle.list", { ...query, search: "ford at dusk" })).items
      .length,
    1,
  );
  assert(
    !(await call("chronicle.list", { section: "log" })).items.some(
      (i) => i.kind === "thread",
    ),
  );
  const first = log.items[0];
  assert.deepEqual(
    (
      await call("chronicle.list", {
        ...query,
        after: { at: first.at, key: first.key },
      })
    ).items,
    log.items.slice(1),
  );
  await checkWorld(
    app,
    "dm",
    async (ui) => {
      const shots = async (name, sel) => {
        for (const width of [320, 390, 800, 1440]) {
          await ui.resize(width);
          await ui.evaluate(async () => {
            window.scrollTo(0, 0);
            await document.fonts.ready;
            await new Promise(requestAnimationFrame);
          });
          assert(
            await ui.evaluate((s) => {
              const el = document.querySelector(s);
              return el && el.scrollWidth <= el.clientWidth + 1;
            }, sel),
            name + " overflow " + width,
          );
          if (width === 390 || width === 1440)
            await ui.capture(name + "-" + width, sel);
        }
      };
      try {
        await ui.find(".atlas-frame");
        await ui.nav("DM Home");
        await ui.find(".dm-feed .dm-link", "A letter from the watch");
        await ui.find(".dm-places .dm-link");
        await ui.find(".dm-dates");
        await ui.find(".dm-feed h2", "Active Events");
        await ui.click(".dm-feed .dm-link", "A letter from the watch");
        await ui.find(
          "dialog.chat-window:modal .ruling-editor h2",
          "A letter from the watch",
        );
        await ui.click('.chat-window [aria-label="Close chats"]');
        await ui.absent(".chat-window[open]");
        await ui.find(".decision-row", "Hex details · M4");
        await ui.absent(".dm-dashboard .dm-directory");
        assert(
          !(await ui.evaluate(() =>
            /Needs a reply|A letter from the watch/.test(
              document.querySelector(".decision-queue").innerText,
            ),
          )),
        );
        await shots("Home", ".dm-home");
        await ui.input(".dm-place-search input", "Port Swansea");
        await ui.click(".dm-places .dm-link", "Port Swansea");
        await ui.find(".place-directory input");
        await ui.find(".place-import", "G16");
        assert(
          !(await ui.evaluate(() =>
            /Effective campaign date|Private DM notes|Origin/.test(
              document.querySelector(".place-directory").innerText,
            ),
          )),
        );
        await shots("Edit-place", ".place-directory");
        await ui.click(".place-import");
        await ui.find(".cart-panel h2", "Import into G16");
        await ui.find('.cart-panel input[type="file"]');
        await ui.nav("DM Home");
        await ui.click(".decision-row", "Hex details · M4");
        await ui.find('.atlas-selection[data-hex-id$="/M4"]');
        await ui.find(".atlas-selection", "Exploration requested");
        await ui.nav("Players");
        await ui.click('[aria-label="Manage characters for Test player"]');
        await ui.find(".player-split button", "Delete player");
        await ui.absent(".dm-wallet-actions");
        await shots("Players", ".dm-players");
        await ui.click(".player-split button", "Delete player");
        await ui.find(".roster-plan legend", "Delete player · Test player");
        await ui.nav("Characters");
        await ui.find(".dm-entry", "M4");
        await ui.absent(".pc-details");
        await shots("Characters", ".dm-roster");
        await ui.nav("Administration");
        await ui.find(".admin-name");
        await shots("Administration", ".dm-home");
        await ui.click(".dm-character-tools summary");
        await ui.input(".dm-directory input", "Test player");
        await ui.find(".dm-directory .dm-link", "Test player");
        await ui.click(".dm-character-tools summary");
        await ui.click(".dm-funds button", "Financial oversight");
        await ui.find(".dm-wallets");
        await ui.click(".dm-funds button", "Holding accounts");
        await ui.find(".economy-view");
        await ui.click('[aria-label="Close economy overview"]');
        await ui.click(".dm-funds button", "Close financial oversight");
        await ui.click(".admin-name button");
        await ui.find("input[name=name]");
        await ui.click(".admin-name button", "Cancel");
        await ui.click(".dm-tools button", "Campaign log");
        await ui.find(".log-conversation", "The ford at dusk");
        await shots("Log", ".chronicle");
        await ui.click(".log-conversation", "The ford at dusk");
        await ui.find(".mail-body", "blue lantern");
        await ui.click(".mail-close");
        await ui.nav("World");
        await ui.locate("M4");
        await ui.find(".holding-status", "Alder Wood");
        await ui.click(".holding-status button", "Holding record");
        await ui.find(".holding-register", "Alder Wood");
        await ui.click('[aria-label="Close holding record"]');
        await ui.find(".atlas-selection", "Alder Wood");
      } catch (e) {
        console.error(
          await ui.evaluate(
            () =>
              document
                .querySelector("dialog[open]")
                ?.innerText?.slice(0, 520) ??
              document.body.innerText.slice(0, 620),
          ),
        );
        throw e;
      }
    },
    "dm-home",
  );
  console.log(
    "PASS DM Home, places, players, character locations, campaign log and World holding record",
  );
} finally {
  await app.close();
}
