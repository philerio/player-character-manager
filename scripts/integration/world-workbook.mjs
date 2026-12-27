import assert from "node:assert/strict";
import * as xlsx from "xlsx";
import { campaign } from "./campaign.mjs";
import { checkWorld, tap } from "./world-client.mjs";

const app = await campaign();
const hexId = "damocles/F5",
  characterId = "player-character";
async function upload(ui, bytes) {
  await ui.evaluate((bytes) => {
    const input = document.querySelector('[accept=".xlsx"]');
    const transfer = new DataTransfer();
    transfer.items.add(
      new File(
        [Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0))],
        "Inhabitants.xlsx",
      ),
    );
    input.files = transfer.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }, bytes);
  await ui.find(".cart-card", "61 addressed cells");
}
try {
  const sessionToken = await app.login("dm");
  const dm = (name, data) =>
    app.call("world." + name, { sessionToken, hexId, ...data });
  await dm("move", {
    operation: "place",
    characterId,
    expectedVersion: 0,
    commandId: crypto.randomUUID(),
    target: { hexId, cellKey: "4.4" },
  });
  const player = await app.login("player");
  const playerMap = () =>
    app.call("world.local", {
      sessionToken: player,
      hexId,
      characterId,
      visit: 1,
    });
  await checkWorld(
    app,
    "dm",
    async (ui) => {
      await ui.locate("F5");
      await ui.click(".atlas-selection .atlas-open", "Open local map");
      await ui.click(".local-sheet button", "Edit map");
      await ui.click(".cart-head button", "Import");
      await ui.find("a[download]", "Download Inhabitants Template");
      const guideURL = await ui.evaluate(
        () => document.querySelector('a[download$=".md"]').href,
      );
      assert.equal(new URL(guideURL).origin, app.origin);
      const guide = await fetch(guideURL);
      assert.equal(guide.status, 200);
      assert.match(await guide.text(), /Monsters are never taxable/);
      const url = await ui.evaluate(
        () => document.querySelector(".cart-template").href,
      );
      assert.equal(new URL(url).origin, app.origin);
      const response = await fetch(url);
      assert.equal(response.status, 200);
      const book = xlsx.read(await response.arrayBuffer(), { type: "array" });
      const rows = (name) =>
        xlsx.utils.sheet_to_json(book.Sheets[name], { header: 1, defval: "" });
      const blank = rows("Inhabitants"),
        example = rows("Example");
      assert.equal(blank.length, 62);
      assert.deepEqual(blank[0], example[0]);
      assert.ok(
        blank
          .slice(1)
          .every(
            ([key, ...rest]) =>
              typeof key === "string" && rest.every((v) => v === ""),
          ),
      );
      assert.equal(blank[1][0], "2.0");
      xlsx.utils.sheet_add_aoa(book.Sheets.Inhabitants, example.slice(1), {
        origin: "A2",
      });
      xlsx.utils.sheet_add_aoa(
        book.Sheets.Population,
        rows("Population Example").slice(1),
        { origin: "A2" },
      );
      xlsx.utils.sheet_add_aoa(
        book.Sheets.Sites,
        [
          ["4.4", "Castle", "Amber Hall", "Yes", "Automatic"],
          ["4.4", "Cave", "Secret grotto", "", "DM reveal only"],
          ["4.4", "Hamlet", "Mill End", "", "Automatic"],
        ],
        { origin: "A2" },
      );
      const bytes = xlsx.write(book, { type: "base64", bookType: "xlsx" });
      await upload(ui, bytes);
      await ui.find(".cart-card", "0 to check");
      await ui.click(".cart-farms summary", "Established farmland");
      await ui.find(".cart-farms", "3.4, 5.4");
      await ui.find(".cart-farms", "60% cereal, 10% cotton and 30% pasture");
      await ui.click(".cart-farms summary", "Established farmland");
      await ui.click(".cart-card summary", "Check population by site");
      await ui.find(".cart-card li", "Druid Circle");
      await ui.find(".cart-card li", "Briar Fort");
      await ui.click(".cart-card summary", "Check population by site");
      await ui.click(".cart-places summary", "sites on the draft map");
      await ui.find(".cart-places p", "4.4 · Shrine · Wayside Chapel");
      const places = await ui.evaluate(() =>
        Array.from(
          document.querySelectorAll(".cart-places p"),
          (p) => p.textContent,
        ),
      );
      assert.ok(places.some((p) => /Bracken Hall.*On the local map/.test(p)));
      assert.ok(
        places.some((p) => /Wayside Chapel.*Scouting or DM reveal/.test(p)),
      );
      assert.ok(places.some((p) => /The Underkeep.*DM reveal only/.test(p)));
      await ui.click(".cart-places summary", "sites on the draft map");
      await ui.find('[data-site-count="6"]');
      await ui.resize(390);
      await ui.capture("preview-phone", ".cart-panel");
      await ui.resize(1366);
      await ui.capture("preview", ".cartographer");
      assert.equal((await dm("editor")).draft, undefined);
      await ui.click(".cart-card button", "Apply to draft");
      await ui.find(".cart-save", "Draft saved");
      const draft = (await dm("editor")).draft;
      assert.equal(Object.keys(draft.cells).length, 61);
      assert.equal(draft.cells["4.4"].sites.length, 5);
      assert.equal(draft.cells["4.4"].terrain, "Forest");
      assert.equal(draft.cells["4.4"].siteName, "Bracken Hall");
      assert.equal(draft.cells["4.4"].hexPopulation, 36);
      assert.equal(draft.cells["4.4"].taxablePopulation, 0);
      assert.equal(draft.cells["5.4"].taxablePopulation, undefined);
      assert.equal(draft.cells["4.4"].sites[0].siteName, "Wayside Chapel");
      assert.equal(draft.cells["4.4"].sites[1].siteName, "The Underkeep");
      assert.ok(draft.cells["4.4"].drawing & 63);
      assert.ok(draft.cells["4.4"].drawing & 4032);
      assert.ok(draft.cells["3.4"].drawing & 4096);
      assert.equal(draft.cells["3.4"].populationGroups.length, 5);
      assert.doesNotMatch(
        JSON.stringify(await playerMap()),
        /Bracken|Amber|grotto|Mill End|steward|Deer/,
      );
      await ui.click(".cart-head button", "Back to map");
      await ui.click(".local-sheet button", "Edit map");
      await ui.find(".cart-panel", "Secret grotto");
      await ui.click(".cart-population summary", "36 total · 0 taxable");
      await ui.input(".cart-population input[name=taxable]", "37");
      await ui.click(".cart-population button", "Apply counts");
      await ui.find(".cart-population [role=alert]", "cannot exceed");
      await ui.input(".cart-population input[name=taxable]", "19");
      await ui.click(".cart-population button", "Apply counts");
      await ui.find(".cart-population summary", "36 total · 19 taxable");
      await ui.click(".cart-panel button", "Remove site only");
      await ui.find('[data-site-count="5"]');
      await ui.click('[aria-label="Undo"]');
      await ui.find('[data-site-count="6"]');
      await ui.click(".cart-head button", "Preview");
      await ui.input(".cart-panel input[type=search]", "Test player");
      await ui.click(".cart-result", "Test player");
      await ui.find(".cart-read", "Mill End");
      await ui.find('[data-site-count="3"]');
      assert.doesNotMatch(
        await ui.evaluate(
          () => document.querySelector(".cartographer").textContent,
        ),
        /Secret grotto|Shrine|Dungeon|steward|Deer|Wayside Chapel|The Underkeep|Druid Circle|Briar Fort|Bandits|Visiting merchants/,
      );
      await ui.click(".cart-head button", "Edit draft");
      await ui.click(".cart-head button", "Review");
      await ui.click(".cart-panel button", "Publish F5");
      await ui.find(".local-selection", "Bracken Hall");
      await ui.find(".dm-site", "The lower gate is guarded.");
      assert.equal(
        await ui.evaluate(() => document.querySelectorAll(".dm-site").length),
        6,
      );
      await ui.capture("multi", ".local-sheet");
      const inspect = async (key) => {
        await ui.click(".atlas-locate");
        await ui.submit(".local-sheet form", { "local-search": key });
        await ui.find('.local-selection[data-selected="' + key + '"]');
      };
      await inspect("2.7");
      await ui.find(".dm-site", "Willow Court");
      await ui.find(".dm-group", "Potential hostiles · Neutral");
      await ui.find(".dm-group", "32");
      await ui.find(".dm-context", "Herons, frogs");
      await ui.resize(390);
      await ui.evaluate(() =>
        document.querySelector(".dm-site").scrollIntoView({ block: "center" }),
      );
      await ui.capture("community-phone", ".local-selection");
      await ui.resize(1366);
      await inspect("6.7");
      await ui.find(".dm-site", "Circle of the Pines");
      await ui.find(".dm-group", "Tax-exempt residents");
      await inspect("4.4");
      await ui.click(".dm-site-reveal", "Reveal The Underkeep");
      await ui.find(".local-selection .discovery-form");
      const checked = await ui.evaluate(() =>
        Array.from(
          document.querySelectorAll(
            ".local-selection .discovery-form input[type=checkbox]:checked",
          ),
          (el) => el.parentElement.textContent,
        ).join(" "),
      );
      assert.match(checked, /The Underkeep/);
      assert.doesNotMatch(checked, /Bracken Hall|Wayside Chapel|Mill End/);
      await ui.click(".local-selection .discovery-form button", "Cancel");
      await ui.click('.dm-site-edit[aria-label="Edit The Underkeep"]');
      await ui.find(".cart-site-choice[aria-pressed=true]", "The Underkeep");
      assert.equal(
        await ui.evaluate(
          () => document.querySelector(".cart-card textarea").value,
        ),
        "The lower gate is guarded.",
      );
      await ui.click(".cart-head button", "Back to map");
      await ui.find(".local-selection", "Bracken Hall");
      const live = await playerMap(),
        at = live.charted.find((c) => c.place.cellKey === "4.4");
      assert.doesNotMatch(
        JSON.stringify(live),
        /hexPopulation|taxablePopulation|populationGroups|Druid Circle|Briar Fort|Bandits|Visiting merchants|lower gate|siteNotes|Willow Court|Thorn Den|Water sprites|Herons/,
      );
      assert.equal(at.siteCount, 3);
      assert.match(at.description, /Bracken Hall.*Amber Hall.*Mill End/);
      assert.doesNotMatch(
        JSON.stringify(live),
        /Secret grotto|Dungeon|Shrine|steward|Deer|High Bank|Old Beacon|Wolves|Camp|drawing|Wayside Chapel|The Underkeep|Wolf Hollow/,
      );
      assert.deepEqual(
        live.remembered
          .filter((m) => m.terrain)
          .map((m) => [m.place.cellKey, m.terrain]),
        [["4.4", "Forest"]],
      );
      assert.equal(live.observed.length, 0);
      await ui.click(".world-knowledge button", "Reveal discovery");
      await ui.input(".discovery-form input[type=search]", "Test player");
      await ui.click(".discovery-pcs input");
      await ui.click(".discovery-form label", "Forest");
      await ui.click(".discovery-form label", "Shrine");
      await ui.click(".discovery-form button", "Reveal to 1");
      await ui.find(".local-sheet", "Discovery recorded");
      const revealed = await playerMap();
      assert.ok(
        revealed.remembered.some(
          (m) =>
            m.description.includes("Wayside Chapel") && m.landmark === "Shrine",
        ),
      );
      assert.doesNotMatch(
        JSON.stringify(revealed),
        /Secret grotto|Dungeon|steward|Deer|Wolves|Camp|drawing|The Underkeep|Wolf Hollow|populationGroups|Druid Circle|Briar Fort/,
      );
      console.log(
        "PASS remove and undo one site, reveal only the shrine to the selected PC",
      );
      const published = (await dm("editor")).published;
      assert.equal(published.cells["4.4"].taxablePopulation, 19);
      assert.deepEqual(
        published.cells["3.4"].populationGroups,
        draft.cells["3.4"].populationGroups,
      );
      assert.deepEqual(published.cells["4.4"].sites, draft.cells["4.4"].sites);
      await ui.click(".local-sheet button", "Edit map");
      await ui.click(".brush-grid button", "Plain");
      await tap(ui, "4.4");
      await tap(ui, "3.5");
      await ui.click(".cart-head button", "Import");
      await upload(ui, bytes);
      await ui.find(".cart-conflicts", "4.4 · Terrain");
      await ui.click(".cart-conflicts label", "4.4 · Terrain");
      await ui.find(".cart-card", "1 selected");
      await ui.capture("compare", ".cart-panel");
      await ui.click(".cart-card button", "Apply to draft");
      await ui.find(".cart-save", "Draft saved");
      const changed = (await dm("editor")).draft;
      assert.equal(changed.cells["4.4"].taxablePopulation, 19);
      assert.equal(changed.cells["4.4"].terrain, "Forest");
      assert.equal(changed.cells["3.5"].terrain, "Plain");
      assert.deepEqual(changed.cells["4.4"].sites, draft.cells["4.4"].sites);
      assert.deepEqual(
        changed.cells["4.4"].drawing,
        draft.cells["4.4"].drawing,
      );
      console.log(
        "PASS template download, fill, review, mobile, private save, reopen, publish, filtered mixed sites and selective reimport",
      );
    },
    "world-workbook",
  );
  await dm("move", {
    operation: "place",
    characterId,
    expectedVersion: 1,
    commandId: crypto.randomUUID(),
    target: { hexId, cellKey: "3.4" },
  });
  const next = await app.call("world.local", {
    sessionToken: player,
    hexId,
    characterId,
    visit: 2,
  });
  const now = next.charted.find((c) => c.place.cellKey === "4.4");
  assert.equal(now.siteCount, 2);
  assert.doesNotMatch(now.description, /Mill End/);
  assert.ok(
    next.remembered.some(
      (c) => c.description.includes("Mill End") && !c.terrain,
    ),
  );
  assert.doesNotMatch(
    JSON.stringify(next),
    /Secret grotto|Dungeon|steward|Deer|Wolves|Camp|populationGroups|Druid Circle|Briar Fort|Bandits|Visiting merchants/,
  );
  console.log(
    "PASS moving away keeps a dated settlement memory without disclosing private sites",
  );
} finally {
  await app.close();
}
