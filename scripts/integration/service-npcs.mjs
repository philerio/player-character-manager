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
  const hexId = "damocles/J2",
    siteId = "printed/J2";
  const place = (name, entries) => ({
    name,
    kind: "Town",
    hexId,
    notes: "",
    panorama: { open: true, culture: "Lowland", entries },
  });
  const tavern = { type: "Tavern", id: "ale" };
  const save = async (id, version, details) =>
    call("world.site.save", {
      siteId: id,
      expectedVersion: version,
      commandId: crypto.randomUUID(),
      details,
    });
  const read = async () => (await call("world.sites", { siteId })).sites[0];
  await save(
    siteId,
    0,
    place("Helmfirth", [tavern, { id: "inn", type: "Inn" }]),
  );
  await checkWorld(
    app,
    "dm",
    async (ui) => {
      await ui.click(".inbox-trigger");
      await ui.click(".mail-compose-actions button", "NPCs");
      await ui.click(".npc-directory button", "Sync sample NPCs");
      await ui.find(".npc-directory", "J2 · Tavern");
    },
    "service-npcs",
  );
  const initial = await read();
  assert.equal(initial.serviceNpcs.length, 1);
  assert.equal(initial.serviceNpcs[0].automatic, true);
  const { npcId, name } = initial.serviceNpcs[0];
  assert.equal(name, "Alys Reed");
  await app.db
    .prepare(
      "UPDATE npc_sources SET assignment=(SELECT assignment FROM npc_sources WHERE npc_id=?) WHERE source_key='NPC-TEST0003'",
    )
    .bind(npcId)
    .run();
  assert.deepEqual(
    (await read()).serviceNpcs.map((n) => n.automatic),
    [false, false],
  );
  await call("mail.sync");
  assert.equal((await read()).serviceNpcs[0].automatic, true);
  const key = (await app.call("world.local", { ...pc, visit: 1, hexId }))
    .settlements[0].key;
  const at = { visit: 1, hexId, key, serviceId: "ale" };
  const { thread, revision } = await app.call("chat.read", { ...pc, at });
  await app.call("chat.send", {
    ...pc,
    at,
    thread,
    kind: "say",
    body: "Good evening!",
    expectedRevision: revision,
    commandId: crypto.randomUUID(),
  });
  const dmChat = () =>
    call("chat.read", { characterId: pc.characterId, thread });
  assert.match((await dmChat()).profile.tendencies, /Welcomes travelers/);
  assert.doesNotMatch(
    JSON.stringify(await app.call("chat.read", { ...pc, thread })),
    /Alys Reed|former drover|their secrets|tendencies|profile/,
  );
  await checkWorld(
    app,
    "dm",
    async (ui) => {
      await ui.nav("DM Home");
      await ui.input(".dm-places input", "Helmfirth");
      await ui.click(".dm-places .dm-link", "Helmfirth");
      await ui.click(".panorama-editor summary", "Panorama");
      await ui.click(".pan-select", "Alys Reed");
      await ui.click(".pan-sheet-npc summary", "Alys Reed");
      await ui.find(".pan-sheet-npc", "former drover");
      await ui.click(".place-directory button", "Close");
      await ui.nav("Events");
      await ui.click(".chat-row", "Tavern");
      await ui.click(".chat-bio summary", "View bio");
      await ui.find(".chat-bio", "Welcomes travelers");
      for (const w of [1440, 390]) {
        await ui.resize(w);
        await ui.capture("Proprietor-" + w, ".chat-window");
      }
    },
    "service-npcs",
  );
  await save(
    undefined,
    0,
    place("Little Beck", [{ ...tavern, id: "innkeeper" }]),
  );
  assert.equal((await read()).serviceNpcs[0].automatic, false);
  await app.db
    .prepare(
      "UPDATE npc_sources SET assignment=json_set(assignment,'$.place','Helmfirth','$.profile.description','New biography') WHERE npc_id=?",
    )
    .bind(npcId)
    .run();
  assert.equal((await read()).serviceNpcs[0].automatic, true);
  assert.equal((await dmChat()).profile.description, "New biography");
  await app.db
    .prepare(
      "UPDATE npc_sources SET assignment=json_set(assignment,'$.place','Little Beck') WHERE npc_id=?",
    )
    .bind(npcId)
    .run();
  assert.equal((await read()).serviceNpcs, undefined);
  assert.equal((await dmChat()).npc, name);
  await call("mail.sync");
  assert.equal((await read()).serviceNpcs[0].automatic, false);
  await save(
    siteId,
    1,
    place("Helmfirth", [{ ...tavern, npcId, npcName: name }]),
  );
  assert.equal((await read()).panorama.entries[0].npcId, npcId);
  await call("mail.sync");
  assert.equal((await read()).panorama.entries[0].npcId, npcId);
  assert.equal((await dmChat()).npc, name);
  await app.checkRestore(3, {
    outbox: await app.db
      .prepare("SELECT count(*) AS n FROM notification_outbox")
      .first("n"),
    reopen: true,
  });
  assert.equal(
    await app.db.prepare("SELECT npc_id FROM npc_chat_links").first("npc_id"),
    npcId,
  );
  console.log(
    "Verified private profile, printed service, duplicate across settlements, explicit assignment and original speaker.",
  );
} finally {
  await app.close();
}
