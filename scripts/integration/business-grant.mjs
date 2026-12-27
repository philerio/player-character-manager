import assert from "node:assert/strict";
import { campaign } from "./campaign.mjs";
import { checkWorld } from "./world-client.mjs";
const app = await campaign();
try {
  const characterId = "player-character";
  await checkWorld(
    app,
    "dm",
    async (ui) => {
      await ui.nav("Events");
      await ui.click(".deed-box summary", "Manage earnings");
      await ui.click(".deed button", "Grant business");
      for (const [field, value] of Object.entries({
        owner: characterId,
        code: "M4",
        name: "Hilltop Sheep Farm",
        place: "Little Beck",
        monthly: "45",
      }))
        await ui.input('.business-grant [name="' + field + '"]', value);
      for (const width of [1440, 390, 320]) {
        await ui.resize(width);
        await ui.evaluate(async () => {
          await document.fonts.ready;
          await new Promise(requestAnimationFrame);
        });
        assert(
          await ui.evaluate(() => {
            const e = document.querySelector(".business-grant");
            return e.clientWidth > 0 && e.scrollWidth <= e.clientWidth + 1;
          }),
          "Overflow at " + width,
        );
        await ui.evaluate(() =>
          document
            .querySelector(".business-grant")
            .scrollIntoView({ block: "center" }),
        );
        if (width !== 320) await ui.capture("Grant-" + width, ".chat-window");
      }
      await ui.click(".business-grant [type=submit]");
      await ui.find(".deed-row", "Hilltop Sheep Farm");
    },
    "business-grant",
  );
  await checkWorld(
    app,
    "player",
    async (ui) => {
      await ui.nav("Wallet");
      await ui.find(".business-wallet article", "Hilltop Sheep Farm");
      await ui.find(".business-wallet article", "45 gp monthly");
      await ui.find(".business-wallet article", "Little Beck");
      await ui.find(".business-wallet article", "M4");
    },
    "business-grant",
  );
  console.log("DM custom grant and owner’s monthly proceeds passed.");
} finally {
  await app.close();
}
