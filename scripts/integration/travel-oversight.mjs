// Disposable D1 fixture. Go from DM Home to a changed journey and restore
// while still in transit. No secrets or changes to the development campaign.
import assert from "node:assert/strict";
import { campaign } from "./campaign.mjs";
import { client } from "./client.mjs";
const app = await campaign();
const desk = await client(app.origin, "dm");
try {
  const dm = await app.login("dm"),
    sessionToken = await app.login("player"),
    characterId = "player-character";
  await app.call("sheet.update", {
    sessionToken,
    characterId,
    section: "basics",
    expectedRevision: 1,
    commandId: "ready",
    changes: {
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
    },
  });
  await app.call("world.move", {
    sessionToken: dm,
    characterId,
    expectedVersion: 0,
    target: { hexId: "damocles/M4" },
    operation: "place",
    commandId: "place",
  });
  await app.call("finance.read", { sessionToken, characterId });
  const query = {
    sessionToken,
    characterId,
    expectedVersion: 1,
    target: { hexId: "damocles/G4" },
    via: [],
  };
  const walk = (await app.call("world.route", query)).fastest;
  await app.call("world.walk", {
    ...query,
    operation: "start",
    prefer: false,
    signature: walk.signature,
    commandId: "start",
  });

  await desk.signIn();
  await desk.find(".dm-dates .dm-link", "G4");
  await desk.click(".dm-dates .dm-link", "G4");
  await desk.find(".date-focus", "Overland");
  await desk.click(".date-focus button", "Edit journey");
  const fields = ".date-focus input";
  await desk.find(fields);
  await desk.evaluate(async () => {
    const input = document.querySelector(".date-focus input");
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    ).set.call(input, "I5");
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await new Promise(requestAnimationFrame);
  });
  for (const width of [320, 390, 768, 1280]) {
    await desk.send("Emulation.setDeviceMetricsOverride", {
      width,
      height: 840,
      deviceScaleFactor: 1,
      mobile: width < 760,
    });
    assert(
      await desk.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
      "Overflow at " + width,
    );
  }
  await desk.click(".date-focus button", "Review changes");
  await desk.find(".date-focus", "Review journey");
  await desk.find(".date-focus", "Damocles (I5)");
  await desk.click(".date-focus button", "Save journey");
  await desk.find(".dm-dates", "Journey updated");
  await desk.click(".dm-dates .dm-link", "Damocles (I5)");
  await desk.click(".date-focus button", "Correct location");
  await desk.find("dialog", "Test player");
  await desk.leave();
  await app.checkRestore(3, { outbox: 0, reopen: true });
  const restored = await app.call("world.location", {
    characterId,
    sessionToken: await app.login("player"),
  });
  assert.equal(restored.destination.hexId, "damocles/I5");
  assert.equal(restored.walk.path.at(-1), "I5");
  assert.equal(restored.current, null);
  console.log(
    "PASS 09.15 DM Home reroute, four widths, tabletop correction and restored player destination",
  );
} catch (e) {
  console.error(
    app.responses.slice(-6),
    await desk
      .evaluate(() => document.body.innerText.slice(0, 1400))
      .catch(() => null),
  );
  throw e;
} finally {
  await desk.close();
  await app.close();
}
