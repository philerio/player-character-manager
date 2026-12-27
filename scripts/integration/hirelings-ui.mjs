// Exercise the three entry points against a disposable synthetic campaign.
import assert from "node:assert/strict";
import { campaign } from "./campaign.mjs";
import { checkWorld } from "./world-client.mjs";
import { prepareTrip } from "./travel-fixture.mjs";
const app = await campaign();
try {
  const { dm, sessionToken, characterId } = await prepareTrip(app);
  const pc = { sessionToken, characterId };
  await app.call("world.fact", {
    sessionToken: dm,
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
  const privateNote = "Consider offering the upstream ferry.";
  const save = (id, kind, value) =>
    app.call("diplomacy.save", {
      id,
      sessionToken: dm,
      commandId: crypto.randomUUID(),
      expectedVersion: 0,
      edit: { kind, value },
    });
  await save("council", "faction", {
    name: "Council of Ferrymen",
    description:
      "The council speaks for the boatmen of Damocles and keeps the ferry crossings open through winter.",
    hex: "I5",
    headquarters: "Harbor Hall",
    leader: "Mira Vale",
    members: [{ pc: characterId, rank: "Councillor", represent: true }],
    office: "",
    lands: [],
    secret: false,
    notes: privateNote,
  });
  await save("guild", "faction", {
    name: "Merchants of Everwinter",
    description: "A guild of northern traders.",
    hex: "R1",
    headquarters: "Market Square",
    leader: "Duncan Reed",
    members: [],
    office: "",
    lands: [],
    secret: false,
    notes: "",
  });
  const terms = {
    title: "River tolls",
    parties: "Council of Ferrymen and the lord of M4",
    body: "Grain wagons may use the southern ferry at half the usual toll. The agreement covers the harvest and the winter that follows.",
    start: "2025-02-01",
    expires: "",
    status: "Active",
    remind: false,
    lands: [],
    factions: ["council"],
    groups: [],
    readers: [characterId],
    pcs: [characterId],
    npcs: [],
    notes: privateNote,
  };
  await save("tolls", "terms", terms);
  await save("earlier", "terms", {
    ...terms,
    title: "Summer crossing",
    expires: "2025-10-01",
  });
  for (const [name, role, amount, men] of [
    ["Edmund Hawke", "Knight", 20],
    ["Tessa Vale", "Scout", 6],
    ["Oren Ash", "Scribe", 15],
    ["Hilda Grey", "Steward", 30],
    ["Keep guard", "Footman, light", 30, 30],
    ["Northern patrol", "Footman, light", 20, 20],
  ]) {
    await app.call("retainer.create", {
      ...pc,
      commandId: crypto.randomUUID(),
      type: men ? "force" : "individual",
      name,
      role,
      amount,
      costCoin: "gp",
      wageFrequency: "monthly",
      hiringDate: "2026-10-01",
      ...(men ? { roster: [{ soldierType: role, men }] } : {}),
    });
  }
  await checkWorld(
    app,
    "player",
    async (ui) => {
      const shots = async (name, selector, focus = selector) => {
        for (const w of [320, 390, 1440]) {
          await ui.resize(w);
          await ui.evaluate(async (focus) => {
            await document.fonts.ready;
            await Promise.all(
              document
                .getAnimations()
                .filter((a) => a.animationName?.startsWith("dip-"))
                .map((a) => a.finished.catch(() => {})),
            );
            window.scrollTo(0, 0);
            document.querySelector(focus)?.scrollIntoView({ block: "nearest" });
            if (focus === ".local-authority" && innerWidth > 760)
              document.querySelector(".atlas-index").scrollTop = 0;
            await new Promise(requestAnimationFrame);
          }, focus);
          assert(
            await ui.evaluate((selector) => {
              const el = document.querySelector(selector);
              return !!el && el.scrollWidth <= el.clientWidth + 1;
            }, selector),
            name + " overflow at " + w,
          );
          if (w !== 320) await ui.capture(name + "-" + w, selector);
        }
      };
      const close = () => ui.click(".mail-close");
      await ui.find(".atlas-frame");
      await ui.locate("I5");
      await ui.find(".local-authority", "Council of Ferrymen");
      await ui.find(".region-screen .atlas-frame:not(:has(.atlas-note))");
      await shots("World", ".atlas-index", ".local-authority");
      await ui.click(".local-authority button", "Dispatch an envoy");
      await ui.find(".envoy-page");
      assert.equal(
        await ui.evaluate(
          () =>
            document.querySelector('[aria-label="Mission recipient"]').value,
        ),
        "council",
      );
      await close();
      await ui.nav("Hirelings");
      await ui.find(".house-row", "Available");
      await shots("Roster", ".household");
      await ui.input(".house-search input", "edmund");
      await ui.click("button.house-row", "Edmund");
      await ui.input(".house-search input", "");
      await shots("Retainer", ".household");
      await ui.click(".household nav button", "Fighting forces");
      await ui.find(".house-row", "Available");
      await shots("Companies", ".household");
      await ui.click("button.house-row", "Keep guard");
      await shots("Forces", ".household");
      await ui.click(".household nav button", "Retainers");
      await ui.click("button.house-row", "Edmund");
      await ui.click(".house-profile button", "Dispatch as envoy");
      await ui.find(".envoy-page");
      assert.match(
        await ui.evaluate(
          () => document.querySelector(".envoy-option:has(:checked)").innerText,
        ),
        /Edmund/,
      );
      await ui.input('[aria-label="Mission recipient"]', "council");
      await ui.click(".envoy-option", "Negotiator");
      await ui.input(
        ".envoy-page textarea",
        "Will the council extend the winter crossing rights to the northern ferry?",
      );
      await ui.input(
        ".envoy-page label:has(svg) textarea",
        "Offer to repair the landing. Bring any proposed toll back to me.",
      );
      await ui.click(".envoy-heading button", "Choose on map");
      await ui.find(".diplomatic-map button", "Choose Council");
      await shots("Destination", ".diplo");
      await ui.click(".diplomatic-map button", "Choose Council");
      assert.match(
        await ui.evaluate(
          () => document.querySelector(".envoy-page textarea").value,
        ),
        /crossing rights/,
      );
      await ui.click(".envoy-page button", "Review request");
      await ui.find(".dispatch-review", "Expected arrival");
      await shots("Dispatch", ".diplo", ".dispatch-review");
      await ui.click(".dispatch-review button", "Dispatch envoy");
      await ui.find(".mission-legs");
      await shots("Mission", ".diplo");
      await ui.click(".dip-selection button", "View retainer");
      await ui.find(".house-duty", "Outbound");
      await shots("Envoy", ".household");
      await ui.click(".house-duty button", "View mission");
      await ui.find(".mission-legs");
      await ui.resize(390);
      await ui.click(".dip-back");
      await ui.find(".dip-row", "River tolls");
      await shots("Diplomacy", ".mail-panel");

      await ui.click(".mail-writing button", "Reports");
      await ui.find(".mail-catalog");
      await ui.click(".mail-writing button", "Diplomacy");
      await ui.find(".dip-row", "River tolls");
      for (const [action, pane, name] of [
        ["Choose on map", ".diplomatic-map", "MapPane"],
        ["Dispatch an envoy", ".envoy-page", "EnvoyPane"],
        ["Trade", ".holding-desk .county-market", "TradePane"],
      ]) {
        await ui.click(".dip-index nav button", action);
        await ui.find(".dip-selection " + pane);
        await shots(name, ".mail-panel");
        for (const w of [1440, 800, 390, 320]) {
          await ui.resize(w);
          assert(
            await ui.evaluate(() => {
              const left = document.querySelector(".dip-index");
              const right = document.querySelector(".dip-selection");
              const tabs = document.querySelector(".mail-writing");
              return (
                tabs.querySelector('[aria-pressed="true"]').innerText ===
                  "Diplomacy" &&
                tabs.getBoundingClientRect().top >= 0 &&
                right.clientHeight > 0 &&
                right.scrollWidth <= right.clientWidth + 1 &&
                (innerWidth > 760
                  ? left.clientWidth > 0 &&
                    left.getBoundingClientRect().right <=
                      right.getBoundingClientRect().left + 1
                  : !left.clientWidth)
              );
            }),
            action + " pane at " + w,
          );
        }
        if (name === "EnvoyPane")
          await ui.click(".envoy-page button", "Cancel");
        else await ui.click(".dip-selection .dip-back");
        await ui.find(".dip-row", "River tolls");
      }
      await ui.resize(1440);

      await ui.click(".dip-row", "River tolls");
      await shots("Agreement", ".diplo");
      assert(
        !(await ui.evaluate(() => document.body.innerText)).includes(
          privateNote,
        ),
      );
      await close();
      await ui.click(".inbox-trigger");
      await ui.input('[aria-label="Mailbox folder"]', "sent");
      await ui.click(".sent-diplomacy");
      await ui.find(".dip-row", "Summer crossing");
      await ui.absent(".mission-legs");
      await close();
      await ui.nav("World");
      await ui.locate("I5");
      await ui.find(".local-authority", "View diplomatic relations");
      await ui.locate("N5");
      await ui.find(".local-authority", "Local authority");
      await ui.click(".local-authority button", "Send letter");
      await ui.find(".letter-text textarea");
      assert.match(
        await ui.evaluate(
          () => document.querySelector(".letter-text textarea").value,
        ),
        /^To the local authority of Stonebridge/,
      );
      assert.equal(
        await ui.evaluate(
          () => document.querySelector('select[name="to"]').value,
        ),
        "dm",
      );
      await shots("Letter", ".mail-window");
      const book = await app.call("diplomacy.mine", pc);
      assert.equal(book.missions.length, 1);
      assert.equal(book.missions[0].origin, "M4");
      assert.equal(book.envoys.filter((e) => e.busy).length, 1);
      console.log(
        "PASS roster, forces, map dispatch, preserved draft, mission, terms, local authority and phone layouts",
      );
    },
    "hirelings",
  );
} finally {
  await app.close();
}
