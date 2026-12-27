import assert from "node:assert/strict";
import { campaign } from "./campaign.mjs";
import { checkWorld } from "./world-client.mjs";
const app = await campaign();
const check = (role, run) => checkWorld(app, role, run, "world-discoveries");
try {
  const sessionToken = await app.login("dm"),
    player = await app.login("player");
  const hexId = "damocles/F5",
    characterId = "player-character";
  const map = { sessionToken, hexId, base: 0 };
  await app.call("world.editor.change", {
    ...map,
    operation: "save",
    expectedVersion: 0,
    draft: {
      cells: {
        ...Object.fromEntries(
          [5, 6, 7, 8, 9, 8, 7, 6, 5].flatMap((n, row) =>
            Array.from({ length: n }, (_, i) => [
              i + Math.floor((9 - n) / 2) + "." + row,
              { terrain: "Plain" },
            ]),
          ),
        ),
        4.4: {
          terrain: "Forest",
          landmark: "Tower",
          siteName: "Marble Watch",
          access: "private",
          notes: "Private diary",
          inhabitants: "Wolves",
          sites: [
            { landmark: "Dungeon", siteName: "Catacombs", access: "private" },
          ],
        },
      },
    },
  });
  await app.call("world.editor.change", {
    ...map,
    operation: "publish",
    expectedVersion: 1,
  });
  await app.call("world.move", {
    sessionToken,
    characterId,
    operation: "place",
    expectedVersion: 0,
    commandId: crypto.randomUUID(),
    target: { hexId: "damocles/M4" },
  });
  await app.call("sheet.update", {
    sessionToken: player,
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
  const search = (pc = characterId) =>
    app.call("world.discoveries", {
      sessionToken: player,
      characterId: pc,
      query: "Marble",
    });
  let preview;
  await check("dm", async (ui) => {
    await ui.nav("Administration");
    await ui.click(".decision-tools button", "Reveal discovery");
    const d = ".discovery-dialog";
    try {
      for (const level of ["Rumored", "Visited"]) {
        await ui.input(d + " input[list]", "F5");
        await ui.click(d + " button", "Open hex");
        await ui.input(d + " select", "4.4");
        await ui.find(".discovery-preview", "Recipients (0)");
        await ui.input(".discovery-form select", level);
        await ui.input(".discovery-form input[type=search]", "Test player");
        await ui.click(".discovery-pcs input");
        await ui.click(".discovery-form label", "Marble Watch");
        await ui.input(".discovery-form textarea", "The gate is open.");
        await ui.find(".discovery-preview", "The gate is open.");
        preview = await ui.evaluate(
          () => document.querySelector(".discovery-preview p").innerText,
        );
        assert.doesNotMatch(preview, /Catacombs|Wolves|Private diary|Zelda/);
        if (level === "Rumored") {
          assert.doesNotMatch(
            await ui.evaluate(
              () => document.querySelector(".discovery-preview").innerText,
            ),
            /4\.4|Forest/,
          );
        } else {
          await ui.resize(390);
          await ui.evaluate(() =>
            document
              .querySelector(".discovery-preview")
              .scrollIntoView({ block: "center" }),
          );
          assert(
            await ui.evaluate(() => {
              const d = document.querySelector(".discovery-dialog");
              return d.scrollWidth <= d.clientWidth + 1;
            }),
          );
          await ui.capture("preview", d);
        }
        await ui.click(".discovery-form button", "Reveal to 1");
        await ui.find(d + " [role=status]", "Discovery recorded");
        const first = (await search()).sites[0];
        assert.equal(first.level, level);
        assert.equal(first.cellKey, level === "Rumored" ? undefined : "4.4");
        assert.deepEqual((await search("second")).sites, []);
      }
      await ui.input(d + " input[list]", "F5");
      await ui.click(d + " button", "Open hex");
      await ui.input(d + " select", "region");
      await ui.find(".discovery-preview", "Recipients (0)");
      await ui.absent(".discovery-form select");
      await ui.input(".discovery-form input[type=search]", "Test player");
      await ui.click(".discovery-pcs input");
      await ui.input(".discovery-form textarea", "Rumblings in the hills.");
      await ui.find(".discovery-preview", "Rumblings in the hills.");
      await ui.click(".discovery-form button", "Reveal to 1");
      await ui.find(d + " [role=status]", "Discovery recorded");
      await ui.input(d + " input[list]", "F5");
      await ui.click(d + " button", "Open hex");
      await ui.click(d + " button", "Reveal map area");
      await ui.click(".reveal-area button", "Select all 61");
      await ui.click(".reveal-area summary");
      await ui.click(".reveal-cells button", "4.4");
      await ui.find(".reveal-area", "60 of 61");
      assert.doesNotMatch(
        await ui.evaluate(
          () => document.querySelector(".area-report").innerText,
        ),
        /4\.4 · Forest/,
      );
      await ui.click(".reveal-cells button", "4.4");
      await ui.click(".reveal-area label", "Include landmarks");
      await ui.find(".area-report", "4.4 · Forest");
      assert.doesNotMatch(
        await ui.evaluate(
          () => document.querySelector(".area-report").innerText,
        ),
        /Marble|Catacombs|Wolves|Private diary/,
      );
      assert(
        await ui.evaluate(() => {
          const panel = document.querySelector(".discovery-dialog");
          return panel.scrollWidth <= panel.clientWidth + 1;
        }),
      );
      await ui.capture("area", d);
      await ui.input(".discovery-form input[type=search]", "Test player");
      await ui.click(".discovery-pcs input");
      await ui.click(".discovery-form button", "Reveal 61 subhexes to 1");
      await ui.find(d + " [role=status]", "One Inbox report each");
    } catch (e) {
      console.error(
        await ui.evaluate(
          () => document.querySelector(".discovery-dialog")?.innerText,
        ),
      );
      throw e;
    }
  });
  await check("player", async (ui) => {
    await ui.click(".inbox-trigger");
    await ui.find(".mail-row", "Discovery · Rumored · F5");
    await ui.click(".mail-row", "Discovery · Visited · F5");
    await ui.find(".mail-body", "The gate is open.");
    const body = await ui.evaluate(
      () => document.querySelector(".mail-body").innerText,
    );
    assert.equal(body.trim(), preview.trim());
    await ui.find(".mail-actions button", "Mark read");
    await ui.click(".mail-close");
    await ui.input("#atlas-search", "Marble");
    await ui.find(".known-site", "Marble Watch");
    await ui.click(".known-site", "Marble Watch");
    await ui.find(".where-target", "Marble Watch");
    await ui.absent(".local-art, .atlas-selection .atlas-open");
    await ui.evaluate(() =>
      document
        .querySelector(".where-target")
        .scrollIntoView({ block: "center" }),
    );
    await ui.capture("destination", ".where-target");
    await ui.click(".where-target button", "Plan route");
    await ui.find(".route-issue", "The local approach to 4.4 is unconfirmed");
    await ui.find(".route-overlay");
    assert.doesNotMatch(
      await ui.evaluate(
        () => document.querySelector(".walking-route").innerText,
      ),
      /Wolves|Private diary|Catacombs/,
    );
    await ui.absent(".local-art");
    await ui.find(".walk-confirm", "edge");
    await ui.click(".walk-confirm button", "Start walk");
    await ui.click(".walk-confirm button", "Confirm departure");
    await ui.find(".where-current", "In transit to");
    await ui.absent(".local-art, .atlas-selection .atlas-open");
    // The named site is beyond the confirmed walk. The DM records the tabletop approach.
    await app.call("world.move", {
      sessionToken,
      characterId,
      operation: "place",
      commandId: crypto.randomUUID(),
      expectedVersion: 2,
      target: { hexId, cellKey: "4.4" },
    });
    await ui.click('[aria-label="Refresh location"]');
    await ui.find(".where-current", "Currently at");
    await ui.click(".atlas-selection .atlas-open", "Open local map");
    await ui.find(".local-selection", "Marble Watch");
    assert.equal(
      await ui.evaluate(
        () =>
          document.querySelectorAll(
            ".local-map [data-cell] > g[clip-path] > svg",
          ).length,
      ),
      61,
    );
    await ui.absent('.local-map .local-old, .local-map circle[r="11"]');
    assert.doesNotMatch(
      await ui.evaluate(() => document.querySelector(".local-sheet").innerText),
      /Wolves|Private diary|Catacombs/,
    );
    await ui.select("Zelda");
    await ui.ready("Zelda");
    await ui.nav("World");
    await ui.find(".where-current", "Location not set");
    await ui.absent(".known-site, .where-target");
    assert.doesNotMatch(
      await ui.evaluate(() => document.querySelector(".world-atlas").innerText),
      /Marble Watch/,
    );
  });
  await app.checkRestore(3, { outbox: 0, reopen: true });
  assert.equal((await search()).sites[0].level, "Visited");
  assert.equal(
    await app.db
      .prepare(
        "SELECT count(*) n FROM mail_messages WHERE source_kind='map.discovery'",
      )
      .first("n"),
    4,
  );
  console.log(
    "PASS 08.10 DM Home, fresh recipients, exact Inbox preview, rumor, visited travel, PC switch, mobile and restore",
  );
} finally {
  await app.close();
}
