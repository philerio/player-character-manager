import assert from "node:assert/strict";
import { campaign } from "./campaign.mjs";
import { checkWorld } from "./world-client.mjs";
import { prepareTrip } from "./travel-fixture.mjs";
const app = await campaign();
try {
  const { dm, sessionToken, characterId } = await prepareTrip(app);
  const player = { sessionToken, characterId };
  const hexId = "damocles/M2",
    siteId = "printed/M2";
  await app.call("world.move", {
    sessionToken: dm,
    characterId,
    expectedVersion: 1,
    operation: "place",
    target: { hexId },
    commandId: "visit",
  });
  await app.call("world.site.save", {
    sessionToken: dm,
    siteId,
    expectedVersion: 0,
    commandId: "shops",
    details: {
      name: "Edinshire",
      kind: "Town",
      hexId,
      notes: "",
      panorama: {
        open: true,
        culture: "Lowland",
        entries: [
          { id: "goods", type: "Provisioner" },
          { id: "smith", type: "Smithy" },
          { id: "inn", type: "Inn" },
          { id: "tavern", type: "Tavern" },
          { id: "bank", type: "Moneychanger" },
          { id: "stable", type: "Stable" },
          { id: "secret", type: "Black market" },
          { id: "person", type: "Person", name: "Someone" },
          { id: "place", type: "Landmark", name: "A place" },
        ],
      },
    },
  });
  const { accountId, version } = await app.call("finance.read", player);
  await app.call("finance.post", {
    ...player,
    accountId,
    version,
    commandId: "coins",
    kind: "income",
    amount: 50,
    coin: "gp",
    label: "Supplies",
  });
  await checkWorld(
    app,
    "player",
    async (ui) => {
      const shot = async (name) => {
        await ui.evaluate(async () => {
          await document.fonts.ready;
          await Promise.all(
            [
              ...document.querySelectorAll(
                ".settlement-view img,.settlement-open img",
              ),
            ].map((img) => img.decode()),
          );
          await new Promise((r) => setTimeout(r, 300));
        });
        const overflow = await ui.evaluate(() =>
          [
            ...document.querySelectorAll(
              ".settlement-view,.atlas-index,.walking-route",
            ),
          ]
            .filter((el) => el.scrollWidth > el.clientWidth + 1)
            .map((el) => el.className),
        );
        assert.deepEqual(overflow, []);
        await ui.capture(name, ".atlas-index");
      };
      await ui.find(".settlement-open", "Visit Edinshire");
      await shot("arrival");
      await ui.click(".explore-request button");
      await ui.find(".explore-request", "requested");
      await ui.click(".settlement-open", "Visit Edinshire");
      await ui.find(".service-door", "Provisioner");
      assert.doesNotMatch(
        await ui.evaluate(
          () => document.querySelector(".settlement-view").innerText,
        ),
        /People|Someone|Black market|Landmarks|A place/,
      );
      await shot("services-phone");
      await ui.resize(1366);
      await shot("services");
      await ui.click(".service-door", "Blacksmith");
      await ui.find(".shop-goods button", "Dagger");
      await shot("smith");
      await ui.click(".visit-actions button", "Commission");
      await ui.find(".equipment-service textarea");
      await ui.click(".return-services", "Leave ");
      await ui.click(".service-door", "Provisioner");
      await ui.find(".shop-goods button", "Rations, standard");
      await shot("provisioner");
      await ui.resize(390);
      await shot("provisioner-phone");
      await ui.click(".shop-goods button", "Rations, standard");
      await ui.find(".shop-buy", "Confirm purchase");
      assert.equal((await app.call("finance.read", player)).balance.gp, 50);
      await ui.click(".shop-buy", "Confirm purchase");
      await ui.find(".shop-success", "Purchase complete");
      assert.equal((await app.call("finance.read", player)).balance.gp, 47);
      await ui.click('[aria-label="Close settlement"]');
      await ui.locate("G4");
      await ui.click(".atlas-selection .route-trigger", "Travel here");
      await ui.find(".walk-confirm", "Start walk");
      await shot("route-phone");
      await ui.resize(1366);
      await shot("route");
      await ui.nav("Wallet");
      await ui.find(".wallet-hero");
      await ui.nav("World");
      await ui.find(".walk-confirm", "Start walk");
      await ui.click(".walk-confirm button", "Start walk");
      await ui.click(".walk-confirm button", "Confirm departure");
      await ui.find(".walk-progress", "End journey");
      await ui.absent(
        ".walk-progress .travel-party,.atlas-index [aria-label='Mounts and wagons']",
      );
      await ui.click(".walk-progress button", "End journey");
      await ui.find(".end-question", "M2");
      await ui.click(".end-question button", "Keep travelling");
      await ui.click(".walk-progress button", "End journey");
      await ui.click(".end-question button", "End journey");
      await ui.find(".settlement-open", "Edinshire");
      const at = await app.call("world.location", player);
      assert.equal(at.current.hexId, hexId);
      assert.equal(at.walk, undefined);
    },
    "world-visits",
  );
  console.log(
    "PASS regional services during exploration, private entries, commission, purchase, route, Wallet, end in place",
  );
  const maps = await app.call("world.maps", { sessionToken: dm });
  assert.deepEqual(maps.maps.find((m) => m.hexId === hexId).requests, [
    "Test player",
  ]);
  await checkWorld(
    app,
    "dm",
    async (ui) => {
      await ui.find(".full-atlas", "");
      await ui.click(".requests-link", "Map requests");
      await ui.find(".atlas-quick button", "M2 · Requested by Test player");
      await ui.locate("M2");
      await ui.find(".passing-pc", "Test player");
      await ui.find(".passing-pc button", "Reveal discovery");
      await ui.find('canvas[data-ready="true"]');
      if (process.argv.includes("--screens"))
        await ui.capture("map-request", ".atlas-index");
      await ui.click(".passing-pc button", "Reveal discovery");
      await ui.find(
        ".local-selection",
        "Select a subhex to share with Test player",
      );
    },
    "world-visits",
  );
  console.log("PASS DM request, local character and discovery shortcut");
  await app.checkRestore(3, {
    outbox: await app.db
      .prepare("SELECT count(*) n FROM notification_outbox")
      .first("n"),
  });
} finally {
  await app.close();
}
