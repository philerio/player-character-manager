import assert from "node:assert/strict";
import { campaign } from "./campaign.mjs";
import { client } from "./client.mjs";

// One synthetic credential lives only inside the temporary Worker harness.
// No webhook, real bot, Grok account or local Wrangler database is used.
const app = await campaign("dist", { testBot: true });
let dm;
try {
  const initialize = {
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2025-11-25",
      capabilities: {},
      clientInfo: { name: "test", version: "1" },
    },
  };
  await app.bot(initialize, 403);
  dm = await client(app.origin, "dm");
  await dm.navigate(app.origin + "/");
  await dm.find(".auth-card .eyebrow", "Campaign Manager");
  assert.equal(
    await dm.evaluate(() => document.title),
    "LOCAL · Campaign Manager",
  );
  await dm.signIn();
  await dm.find(".campaign-mark", "Campaign");
  await dm.nav("Administration");
  await dm.click('[aria-label="Campaign records"] button', "Campaign Bot");
  await dm.find(".bot-access", "You are the paired DM.");
  const toggle = '.bot-access button[role="switch"]';
  await dm.click(toggle + '[aria-checked="false"]');
  await dm.find(".bot-access", "API access is allowed");
  assert.equal(
    (await app.bot(initialize)).result.serverInfo.name,
    "campaign-manager",
  );
  await app.bot({ method: "notifications/initialized" }, 202);
  const list = await app.bot({ id: 2, method: "tools/list" });
  assert.deepEqual(
    list.result.tools.map((t) => t.name),
    [
      "readEvents",
      "readWork",
      "resumeWork",
      "confirmSync",
      "readChanges",
      "reviewChange",
    ],
  );
  const events = {
    id: 3,
    method: "tools/call",
    params: { name: "readEvents", arguments: { after: 0 } },
  };
  assert.deepEqual((await app.bot(events)).result.structuredContent.events, []);
  await dm.click(toggle + '[aria-checked="true"]');
  await dm.find(".bot-access", "API access is off");
  await app.bot(events, 403);
  await dm.leave();
  await app.restart();
  await app.bot(initialize, 403);
  console.log(
    "PASS 07.2 Campaign Manager sign-in, paired DM, authenticated local MCP and revocation across restart",
  );
} finally {
  await dm?.close();
  await app.close();
}
